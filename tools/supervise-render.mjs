#!/usr/bin/env node
// Supervisor for the Unicode atlas render.
// Spawns up to PARALLEL shard collectors, restarts failed shards, and
// concatenates every finished segment into one long MP4 at the end.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { spawn, spawnSync } from 'node:child_process';
import {
  arg,
  loadConfigFromArg,
  resolveRanges,
  resolveOutput,
  outputRootOf,
  applyEnvironment,
  validateConfig,
  segmentsFromRanges,
  rangeCount,
  formatRanges
} from './video-config.mjs';
import {
  ensureState,
  updateState,
  scanSegments,
  tailFile,
  buildRenderPlan,
  autoTune,
  preflight,
  isSegmentStale,
  readRenderControl,
  writeRenderControl
} from './render-runtime.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const SCRIPT = path.join(HERE, 'capture-unicode.mjs');
const argv = process.argv.slice(2);
const CONFIG_FILE = arg(argv, 'config', null);
const config = loadConfigFromArg(argv);
applyEnvironment(config);
const ranges = resolveRanges(config);
validateConfig(config, ranges);

const OUT_ROOT = outputRootOf(config, argv);
const OUT = resolveOutput(config, argv, arg(argv, 'out', config.collector.out));
const STATE = ensureState(OUT_ROOT, config, argv, {
  stage: 'collector',
  totalSegments: segmentsFromRanges(ranges, Number(arg(argv, 'batch', config.collector.batch))).length
});

const ENV_INFO = preflight();
const MISSING_FONTS = Object.entries(ENV_INFO.fonts || {}).filter(([, ok]) => !ok).map(([name]) => name);
if (MISSING_FONTS.length) {
  throw new Error('REQUIRED FONTS MISSING: ' + MISSING_FONTS.join(', ') + ' / RUN npm run fonts THEN npm run setup');
}
const PLAN = buildRenderPlan(config, ENV_INFO);
const BATCH = Number(arg(argv, 'batch', config.collector.batch));
const STAGGER = Math.max(0, Number(arg(argv, 'stagger', config.collector.staggerSec)) || 0) * 1000;
const FPS = Number(arg(argv, 'fps', config.collector.fps)) || 10;
const SEG_TOTAL = segmentsFromRanges(ranges, BATCH).length;
const TARGET = Number(arg(argv, 'target', SEG_TOTAL));

let ACTIVE_PLAN = PLAN;
const CALIBRATION = config.runtime?.calibrate === false ? null : await runCalibration();
if (CALIBRATION) {
  const tuned = autoTune(ENV_INFO, { config, outRoot: OUT_ROOT, calibration: CALIBRATION });
  ACTIVE_PLAN = {
    ...PLAN,
    compute: { ...PLAN.compute, budget: tuned, reasons: tuned.reasons },
    capturer: { ...PLAN.capturer, capturers: tuned.capturers, parallel: tuned.capturers, shards: tuned.shards, staggerSec: tuned.staggerSec },
    merger: { ...PLAN.merger, concurrent: tuned.encoderConcurrent, threads: tuned.threads, mode: tuned.videoEncoder }
  };
  writeRenderControl(OUT_ROOT, {
    capturers: tuned.capturers,
    shards: tuned.shards,
    staggerSec: tuned.staggerSec,
    encoderConcurrent: tuned.encoderConcurrent,
    threads: tuned.threads,
    videoEncoder: tuned.videoEncoder,
    calibration: CALIBRATION,
    requestedBy: 'calibration'
  });
  console.log('calibration applied', JSON.stringify(CALIBRATION), '->', tuned.capturers, 'workers /', tuned.encoderConcurrent, 'encoders');
}

const governorPatch = {};
if (config.runtime?.governor === false) governorPatch.governorEnabled = false;
if (Number(config.runtime?.governorCooldownMs) > 0) governorPatch.governorCooldownMs = Math.floor(Number(config.runtime.governorCooldownMs));
for (const [key, controlKey] of [
  ['governorMaxWorkers', 'governorMaxWorkers'],
  ['governorMaxEncoders', 'governorMaxEncoders'],
  ['governorMaxThreads', 'governorMaxThreads']
]) {
  if (Number(config.runtime?.[key]) > 0) governorPatch[controlKey] = Math.floor(Number(config.runtime[key]));
}
if (Object.keys(governorPatch).length) writeRenderControl(OUT_ROOT, governorPatch);

const requestedShards = Math.max(1, Number(arg(argv, 'shards', ACTIVE_PLAN.capturer.shards)) || 1);
// Keep enough shard queues alive for mid-run mode switches. Shard count only slices the
// work queue; it does not decide how many browsers are running at once.
const SHARDS = Math.max(32, Math.min(64, requestedShards));
const capturerArg = arg(argv, 'capturers', null);
const PARALLEL = Math.max(1, Math.min(SHARDS,
  capturerArg !== null ? Number(capturerArg) || 1 : Number(arg(argv, 'parallel', ACTIVE_PLAN.capturer.parallel)) || 1));
const FFMPEG = process.env.FFMPEG || 'ffmpeg';
const FFPROBE = process.env.FFPROBE || 'ffprobe';
if (FFMPEG !== 'ffmpeg' && !fs.existsSync(FFMPEG)) throw new Error(`FFMPEG not found: ${FFMPEG}`);

const TOTAL_MB = Math.round(os.totalmem() / 1048576);
const DEFAULT_NEED_MB = Math.min(3200, Math.max(256, Math.floor(TOTAL_MB * 0.2)));
function configNeedMb(value) {
  const n = Number(value ?? 0);
  if (!Number.isFinite(n) || n === 0) return DEFAULT_NEED_MB;
  return Math.max(0, n);
}
function cliNeedMb(value) {
  const text = String(value ?? 'auto').trim().toLowerCase();
  if (text === 'auto' || text === '') return DEFAULT_NEED_MB;
  const n = Number(text);
  return Number.isFinite(n) ? Math.max(0, n) : DEFAULT_NEED_MB;
}
const needArg = arg(argv, 'need-mb', null);
const NEED_MB = needArg === null ? configNeedMb(config.collector.needMb) : cliNeedMb(needArg);

const segDir = path.join(OUT, 'segments');
const logDir = path.join(OUT, 'logs');
fs.mkdirSync(segDir, { recursive: true });
fs.mkdirSync(logDir, { recursive: true });

const doneSegments = () => fs.readdirSync(segDir).filter((f) =>
  /^seg_\d{7}_\d{7}\.mp4$/.test(f) && !isSegmentStale(OUT_ROOT, f)).length;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function liveControl() {
  const c = readRenderControl(OUT_ROOT);
  const capturers = Math.max(1, Math.min(SHARDS, Math.floor(Number(c.capturers ?? PARALLEL) || PARALLEL)));
  const stagger = Math.max(0, Number(c.staggerSec ?? STAGGER / 1000) || 0) * 1000;
  return {
    capturers,
    stagger,
    frozen: c.frozen === true || c.paused === true,
    frozenShards: Array.isArray(c.frozenShards) ? c.frozenShards.map(Number).filter(Number.isFinite) : [],
    autoFreeze: c.autoFreeze !== false,
    freezeBelowMB: Math.max(512, Number(c.freezeBelowMB) || 2048)
  };
}

function runCalibration() {
  const mode = String(PLAN.compute?.mode || '');
  if (mode === 'custom' || mode === 'single') return null;
  const count = Math.max(30, Math.min(600, Math.round(FPS * 8)));
  const args = [SCRIPT, 'calibrate', '--out-root', OUT_ROOT, '--count', String(count), '--no-resume'];
  if (CONFIG_FILE && CONFIG_FILE !== 'true') args.push('--config', String(CONFIG_FILE));
  const res = spawnSync(process.execPath, args, { cwd: ROOT, encoding: 'utf8', timeout: 240000, windowsHide: true });
  const line = String(res.stdout || '').split(/\r?\n/).reverse().find((text) => text.startsWith('CALIBRATION '));
  if (res.error || res.status !== 0 || !line) {
    console.log('calibration skipped:', res.error?.message || String(res.stderr || 'no result').trim().split(/\r?\n/).slice(-1)[0]);
    return null;
  }
  try {
    const data = JSON.parse(line.slice('CALIBRATION '.length));
    if (!data || data.ok !== true || !Number.isFinite(data.fps) || data.fps <= 0) return null;
    const baseWorkers = Math.max(1, Number(PLAN.compute?.budget?.capturers || PLAN.capturer?.capturers) || 1);
    const speedRatio = data.fps >= FPS ? 1.5 : data.fps >= FPS * 0.6 ? 1 : 0.5;
    const perWorkerMB = Math.max(256, Number(data.peakMB) || 1200);
    const memoryMB = Number(ENV_INFO.memory?.limitMB || ENV_INFO.totalMB) || 4096;
    const memoryWorkers = Math.max(1, Math.floor((memoryMB * 0.55) / perWorkerMB));
    const memoryRatio = Math.min(2, Math.max(0.5, memoryWorkers / baseWorkers));
    return { ...data, speedRatio: Number(Math.min(speedRatio, memoryRatio).toFixed(2)) };
  } catch {
    return null;
  }
}

function governorDecision(rate, free, failuresDelta, runningCount) {
  const control = readRenderControl(OUT_ROOT);
  const mode = String(control.computeMode || PLAN.compute?.mode || '');
  if (mode === 'custom' || control.governorEnabled === false || control.locked === true) return null;
  const now = Date.now();
  const cooldownMs = Math.max(30000, Number(control.governorCooldownMs) || 60000);
  if (now - (Number(control.governorLastAt) || 0) < cooldownMs) return null;
  const lim = liveControl();
  if (lim.frozen || runningCount < lim.capturers) return null;
  const current = Math.max(1, lim.capturers);
  const maxWorkers = Math.max(current, Math.min(SHARDS,
    Number(control.governorMaxWorkers) || Number(PLAN.compute?.budget?.capturers) || SHARDS));
  const maxEncoders = Math.max(1,
    Number(control.governorMaxEncoders) || Number(PLAN.compute?.budget?.encoderConcurrent) || 8);
  const maxThreads = Math.max(1,
    Number(control.governorMaxThreads) || Number(PLAN.compute?.budget?.threads) || 4);
  let diskFreeGB = null;
  try {
    const st = fs.statfsSync(OUT_ROOT);
    diskFreeGB = (Number(st.bavail ?? st.bfree) * Number(st.bsize || 4096)) / 1073741824;
  } catch { /* advisory */ }
  const expected = Math.max(0.0001, current * FPS / Math.max(1, BATCH));
  const ratio = rate / expected;
  let direction = 0;
  let reason = '';
  if (free < lim.freezeBelowMB) { direction = -1; reason = 'LOW MEMORY'; }
  else if (failuresDelta > 0) { direction = -1; reason = 'SHARD FAILURE'; }
  else if (diskFreeGB != null && diskFreeGB < 10) { direction = -1; reason = 'LOW DISK'; }
  else if (ratio < 0.55) { direction = -1; reason = 'THROUGHPUT ' + Math.round(ratio * 100) + '% OF TARGET'; }
  else if (ratio > 1.15) { direction = 1; reason = 'HEADROOM ' + Math.round(ratio * 100) + '% OF TARGET'; }
  if (!direction) return null;
  const nextWorkers = Math.max(1, Math.min(maxWorkers, current + direction));
  if (nextWorkers === current) return null;
  const currentEncoders = Math.max(1, Number(control.encoderConcurrent || PLAN.merger?.concurrent || 1));
  const nextEncoders = Math.max(1, Math.min(maxEncoders, currentEncoders + direction));
  const currentThreads = Math.max(1, Number(control.threads || PLAN.merger?.threads || 1));
  const nextThreads = Math.max(1, Math.min(maxThreads, currentThreads + direction));
  return {
    direction,
    reason,
    current,
    next: nextWorkers,
    currentEncoders,
    nextEncoders,
    patch: {
      capturers: nextWorkers,
      encoderConcurrent: nextEncoders,
      threads: nextThreads,
      governorLastAt: now,
      governorReason: reason,
      requestedBy: 'governor'
    }
  };
}

function suspendProcess(child, freeze) {
  const pid = child.pid;
  if (!pid) return false;
  if (process.platform !== 'win32') {
    try { child.kill(freeze ? 'SIGSTOP' : 'SIGCONT'); return true; } catch { return false; }
  }
  const typeDef = 'using System; using System.Runtime.InteropServices; public static class RenderProcCtl {' +
    ' [DllImport("ntdll.dll")] public static extern uint NtSuspendProcess(IntPtr h);' +
    ' [DllImport("ntdll.dll")] public static extern uint NtResumeProcess(IntPtr h);' +
    ' [DllImport("kernel32.dll")] public static extern IntPtr OpenProcess(int a, bool b, int p);' +
    ' [DllImport("kernel32.dll")] public static extern bool CloseHandle(IntPtr h); }';
  const method = freeze ? 'NtSuspendProcess' : 'NtResumeProcess';
  const script = '$ErrorActionPreference="Stop"; Add-Type -TypeDefinition \'' + typeDef + '\'; ' +
    '$h=[RenderProcCtl]::OpenProcess(0x1F0FFF,$false,' + pid + '); ' +
    'if($h -eq [IntPtr]::Zero){throw "open failed"}; ' +
    'try{ $rc=[RenderProcCtl]::' + method + '($h); if($rc -ne 0){throw ("status "+$rc)} } ' +
    'finally{ [RenderProcCtl]::CloseHandle($h) | Out-Null }';
  const result = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
    windowsHide: true, timeout: 8000, encoding: 'utf8'
  });
  return !result.error && result.status === 0;
}

function launchShard(shard) {
  const out = fs.openSync(path.join(logDir, 'shard' + shard + '.log'), 'a');
  // NOTE: detached:true makes the chromium child die instantly with exit code 5
  // (stdin is dropped before the launch handshake), so the shard must stay attached.
  const childArgs = [
    SCRIPT, 'all',
    '--out-root', OUT_ROOT,
    '--batch', String(BATCH),
    '--shards', String(SHARDS),
    '--shard', String(shard),
    '--no-concat'
  ];
  if (CONFIG_FILE && CONFIG_FILE !== 'true') childArgs.push('--config', String(CONFIG_FILE));
  if (config.runtime?.resume === false) childArgs.push('--no-resume');
  const child = spawn(process.execPath, childArgs, { cwd: ROOT, stdio: ['ignore', out, out], windowsHide: true });
  return child;
}

async function main() {
  console.log('supervisor start | capturers=' + PARALLEL + ' shards=' + SHARDS + ' parallel=' + PARALLEL + ' batch=' + BATCH +
    ' segments=' + SEG_TOTAL + ' fps=' + FPS + ' frames=' + rangeCount(ranges) +
    ' selection=' + formatRanges(ranges) + ' stagger=' + (STAGGER / 1000) + 's' +
    ' need-mb=' + NEED_MB + ' total-mb=' + TOTAL_MB);

  const freeMB = () => Math.round(os.freemem() / 1048576);
  const waitForMemory = async (needMB) => {
    if (needMB <= 0) return freeMB();
    for (;;) {
      const free = freeMB();
      if (free >= needMB) return free;
      console.log('waiting for memory: free', free + 'MB, need', needMB + 'MB');
      await sleep(15000);
    }
  };

  const running = new Map();
  const pending = [];
  const finished = new Set();
  const frozenShards = new Set();
  let nextShard = 0;
  let failures = 0;
  let retryPasses = 0;
  let lastLimit = PARALLEL;
  let lastTickAt = Date.now();
  let lastDone = doneSegments();
  let lastFailures = failures;

  async function maybeLaunch() {
    const lim = liveControl();
    if (lim.frozen) return;
    if (lim.capturers !== lastLimit) {
      console.log('dynamic capturers', lastLimit, '->', lim.capturers);
      lastLimit = lim.capturers;
    }
    while (running.size < lim.capturers) {
      let shard;
      if (pending.length) shard = pending.shift();
      else if (nextShard < SHARDS) shard = nextShard++;
      else break;
      await waitForMemory(NEED_MB);
      const child = launchShard(shard);
      running.set(shard, child);
      console.log('launched shard', shard, 'pid', child.pid, 'free', freeMB() + 'MB',
        'running', running.size + '/' + lim.capturers);
      if (lim.stagger > 0 && (pending.length || nextShard < SHARDS)) await sleep(lim.stagger);
    }
  }

  function applyFreeze(lim, free) {
    const wanted = new Set();
    if (lim.frozen) {
      for (const shard of running.keys()) wanted.add(shard);
    } else {
      for (const shard of lim.frozenShards) if (running.has(shard)) wanted.add(shard);
      if (lim.autoFreeze && free < lim.freezeBelowMB) {
        const list = [...running.keys()].sort((a, b) => b - a);
        const keep = Math.max(1, Math.floor(list.length / 2));
        for (const shard of list.slice(keep)) wanted.add(shard);
      }
    }
    for (const [shard, child] of [...running]) {
      const shouldFreeze = wanted.has(shard);
      if (shouldFreeze && !frozenShards.has(shard)) {
        if (suspendProcess(child, true)) {
          frozenShards.add(shard);
          console.log('frozen shard', shard, 'free', free + 'MB');
        }
      } else if (!shouldFreeze && frozenShards.has(shard)) {
        if (suspendProcess(child, false)) {
          frozenShards.delete(shard);
          console.log('thawed shard', shard, 'free', free + 'MB');
        }
      }
    }
  }

  function stopRunning() {
    for (const [shard, child] of [...running]) {
      if (child.exitCode === null) {
        child.kill();
        console.log('stopped shard', shard);
      }
    }
    running.clear();
    frozenShards.clear();
  }

  await maybeLaunch();
  for (;;) {
    await sleep(20000);
    const done = doneSegments();
    const alive = [...running.keys()];
    const free = freeMB();
    const lim = liveControl();
    applyFreeze(lim, free);
    const now = Date.now();
    const elapsedSec = Math.max(1, (now - lastTickAt) / 1000);
    const rate = Math.max(0, (done - lastDone) / elapsedSec);
    const failuresDelta = Math.max(0, failures - lastFailures);
    const decision = governorDecision(rate, free, failuresDelta, running.size);
    if (decision) {
      writeRenderControl(OUT_ROOT, decision.patch);
      console.log('governor', decision.reason, decision.current, '->', decision.next, 'workers /',
        decision.currentEncoders, '->', decision.nextEncoders, 'encoders');
      updateState(OUT_ROOT, { message: 'GOVERNOR ' + decision.reason + ' · ' + decision.next + ' WORKERS' });
    }
    lastTickAt = now;
    lastDone = done;
    lastFailures = failures;
    const effective = lim.frozen ? 0 : lim.capturers;
    console.log(new Date().toISOString(), 'segments', done + '/' + TARGET, 'alive', alive.join(',') || '-',
      'running', running.size + '/' + effective, 'frozen', [...frozenShards].join(',') || '-', 'free', free + 'MB');
    updateState(OUT_ROOT, {
      stage: 'collector',
      status: 'running',
      doneSegments: done,
      totalSegments: TARGET,
      alive,
      running: running.size,
      capturers: effective,
      compositors: 1,
      frozen: [...frozenShards],
      freeMB: free,
      message: 'segments ' + done + '/' + TARGET + (frozenShards.size ? ' / FROZEN ' + frozenShards.size : '')
    });
    if (done >= TARGET) break;

    for (const [shard, child] of [...running]) {
      if (child.exitCode === null) continue;
      running.delete(shard);
      frozenShards.delete(shard);
      if (child.exitCode === 0) {
        finished.add(shard);
        console.log('shard', shard, 'finished');
        updateState(OUT_ROOT, { message: 'shard ' + shard + ' finished', logTail: tailFile(path.join(logDir, 'shard' + shard + '.log'), 40) });
      } else {
        failures++;
        console.log('shard', shard, 'exited with', child.exitCode, '- retrying');
        updateState(OUT_ROOT, { message: 'shard ' + shard + ' failed, retrying', logTail: tailFile(path.join(logDir, 'shard' + shard + '.log'), 40) });
        if (failures > 60) throw new Error('too many shard failures');
        pending.push(shard);
      }
    }
    await maybeLaunch();

    if (!running.size && !pending.length && nextShard >= SHARDS && done < TARGET) {
      retryPasses++;
      if (retryPasses > 3) throw new Error('all shards finished but segments are missing');
      console.log('all shards finished but segments', done + '/' + TARGET, '- retry pass', retryPasses);
      for (let shard = 0; shard < SHARDS; shard++) pending.push(shard);
      await maybeLaunch();
    }
  }

  console.log('all segments done, concatenating...');
  stopRunning();
  const out = resolveOutput(config, argv, arg(argv, 'output', config.collector.output));
  await new Promise((resolve, reject) => {
    const listPath = path.join(segDir, 'concat-list.txt');
    const files = fs.readdirSync(segDir).filter((f) =>
      /^seg_\d{7}_\d{7}\.mp4$/.test(f) && !isSegmentStale(OUT_ROOT, f)).sort();
    for (const file of files) {
      const video = path.join(segDir, file);
      const match = /^seg_(\d{7})_(\d{7})\.mp4$/.exec(file);
      const expected = match ? Number(match[2]) - Number(match[1]) : 0;
      const probed = spawnSync(FFPROBE, [
        '-v', 'error', '-select_streams', 'v:0',
        '-show_entries', 'stream=nb_frames', '-of', 'default=nw=1:nk=1', video
      ], { encoding: 'utf8', windowsHide: true });
      const videoFrames = Number((probed.stdout || '').trim());
      if (probed.status !== 0 || !Number.isFinite(videoFrames) || videoFrames <= 0) {
        throw new Error('invalid segment video: ' + file);
      }
      if (expected && videoFrames !== expected) {
        throw new Error('segment frame count: ' + file + ' video=' + videoFrames + ' expected=' + expected);
      }
      const framesDir = path.join(OUT_ROOT, 'frames', path.parse(file).name);
      if (fs.existsSync(framesDir)) {
        const frameCount = fs.readdirSync(framesDir).filter((name) => /^frame_\d{7}\.(png|jpg)$/.test(name)).length;
        if (frameCount && (videoFrames !== frameCount || (expected && frameCount !== expected))) {
          throw new Error('segment frame mismatch: ' + file + ' video=' + videoFrames + ' frames=' + frameCount + ' expected=' + expected);
        }
      }
    }
    fs.writeFileSync(listPath, files.map((f) => "file '" + f + "'").join('\n') + '\n');
    const child = spawn(FFMPEG, ['-y', '-f', 'concat', '-safe', '0', '-i', listPath, '-c', 'copy', '-r', String(FPS), '-movflags', '+faststart', out],
      { cwd: ROOT, stdio: 'inherit', windowsHide: true });
    child.on('close', (code) => (code === 0 ? resolve() : reject(new Error('ffmpeg exit ' + code))));
    child.on('error', reject);
  });
  updateState(OUT_ROOT, { status: 'done', stage: 'collector-done', doneSegments: scanSegments(OUT_ROOT, TARGET), message: 'SUPERVISOR_DONE ' + out });
  console.log('SUPERVISOR_DONE', out);
}

main().catch((e) => {
  updateState(OUT_ROOT, { status: 'error', stage: 'collector-error', message: (e && (e.stack || e.message)) || String(e) });
  console.error('SUPERVISOR_ERR', e.stack || e.message);
  process.exit(1);
});
