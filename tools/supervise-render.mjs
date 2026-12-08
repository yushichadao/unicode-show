#!/usr/bin/env node
// Supervisor for the Unicode atlas render.
// Spawns up to PARALLEL shard collectors, restarts failed shards, and
// concatenates every finished segment into one long MP4 at the end.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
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
import { ensureState, updateState, scanSegments, tailFile, buildRenderPlan, preflight } from './render-runtime.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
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
const SHARDS = Math.max(1, Number(arg(argv, 'shards', PLAN.capturer.shards)) || 1);
const capturerArg = arg(argv, 'capturers', null);
const PARALLEL = Math.max(1, Math.min(SHARDS,
  capturerArg !== null ? Number(capturerArg) || 1 : Number(arg(argv, 'parallel', PLAN.capturer.parallel)) || 1));
const STAGGER = Math.max(0, Number(arg(argv, 'stagger', config.collector.staggerSec)) || 0) * 1000;
const FPS = Number(arg(argv, 'fps', config.collector.fps));
const SEG_TOTAL = segmentsFromRanges(ranges, BATCH).length;
const TARGET = Number(arg(argv, 'target', SEG_TOTAL));
const SCRIPT = path.join(HERE, 'capture-unicode.mjs');
const FFMPEG = process.env.FFMPEG || 'ffmpeg';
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

const doneSegments = () => fs.readdirSync(segDir).filter((f) => /^seg_\d{7}_\d{7}\.mp4$/.test(f)).length;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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
  let nextShard = 0;
  let failures = 0;
  let retryPasses = 0;

  async function maybeLaunch() {
    while (running.size < PARALLEL) {
      let shard;
      if (pending.length) shard = pending.shift();
      else if (nextShard < SHARDS) shard = nextShard++;
      else break;
      await waitForMemory(NEED_MB);
      const child = launchShard(shard);
      running.set(shard, child);
      console.log('launched shard', shard, 'pid', child.pid, 'free', freeMB() + 'MB',
        'running', running.size + '/' + PARALLEL);
      if (STAGGER > 0 && (pending.length || nextShard < SHARDS)) await sleep(STAGGER);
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
  }

  await maybeLaunch();
  for (;;) {
    await sleep(20000);
    const done = doneSegments();
    const alive = [...running.keys()];
    console.log(new Date().toISOString(), 'segments', done + '/' + TARGET, 'alive', alive.join(',') || '-',
      'running', running.size + '/' + PARALLEL, 'free', freeMB() + 'MB');
    updateState(OUT_ROOT, {
      stage: 'collector',
      status: 'running',
      doneSegments: done,
      totalSegments: TARGET,
      alive,
      running: running.size,
      capturers: PARALLEL,
      compositors: 1,
      freeMB: freeMB(),
      message: 'segments ' + done + '/' + TARGET
    });
    if (done >= TARGET) break;

    for (const [shard, child] of [...running]) {
      if (child.exitCode === null) continue;
      running.delete(shard);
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
    const files = fs.readdirSync(segDir).filter((f) => /^seg_\d{7}_\d{7}\.mp4$/.test(f)).sort();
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
