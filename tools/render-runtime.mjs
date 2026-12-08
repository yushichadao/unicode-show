#!/usr/bin/env node
// Shared runtime helpers for the cross-platform render GUI: task identity,
// atomic state files, temp-space cleanup, process control and preflight.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import {
  ROOT,
  arg,
  resolveOutput,
  outputRootOf,
  resolveBinary,
  resolveRanges,
  rangeCount,
  MAX_CODE_POINT
} from './video-config.mjs';

export const STATE_NAME = '.render-state.json';

export function statePath(outRoot) {
  return path.join(outRoot, STATE_NAME);
}

export function taskId(config, argv = []) {
  const payload = {
    outRoot: outputRootOf(config, argv),
    selection: config.selection || {},
    fps: config.collector?.fps,
    batch: config.collector?.batch,
    shards: config.collector?.shards,
    parallel: config.collector?.parallel,
    capturers: config.collector?.capturers,
    staggerSec: config.collector?.staggerSec,
    crf: config.collector?.crf,
    preset: config.collector?.preset,
    introFrames: config.introOutro?.introFrames,
    outroFrames: config.introOutro?.outroFrames,
    intro: config.compositor?.intro,
    video: config.compositor?.video,
    outro: config.compositor?.outro,
    output: config.compositor?.output,
    jpeg: !!config.environment?.jpeg
  };
  return crypto.createHash('sha256').update(JSON.stringify(payload)).digest('hex').slice(0, 16);
}

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

export function readState(outRoot) {
  const state = readJson(statePath(outRoot));
  return state && typeof state === 'object' && !Array.isArray(state) ? state : null;
}

export function writeState(outRoot, state) {
  fs.mkdirSync(outRoot, { recursive: true });
  const target = statePath(outRoot);
  const tmp = target + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(state, null, 2) + '\n');
  try {
    fs.renameSync(tmp, target);
  } catch {
    fs.writeFileSync(target, JSON.stringify(state, null, 2) + '\n');
    try { fs.unlinkSync(tmp); } catch { /* ignore */ }
  }
  return state;
}

export function updateState(outRoot, patch) {
  const old = readState(outRoot) || {};
  return writeState(outRoot, {
    ...old,
    ...patch,
    updatedAt: new Date().toISOString()
  });
}

export function initState(outRoot, config, argv = [], extra = {}) {
  const id = extra.taskId || taskId(config, argv);
  const state = {
    taskId: id,
    taskName: extra.taskName || config.runtime?.taskName || 'unicode-atlas',
    status: 'running',
    stage: extra.stage || 'start',
    outRoot,
    config: extra.config || '',
    startedAt: extra.startedAt || new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    totalSegments: Number(extra.totalSegments) || 0,
    doneSegments: 0,
    framesDone: 0,
    framesTotal: 0,
    currentSegment: '',
    currentCodePoint: 0,
    alive: [],
    running: 0,
    freeMB: Math.round(os.freemem() / 1048576),
    pid: extra.pid || null,
    message: '',
    logPath: extra.logPath || path.join(outRoot, 'render.log')
  };
  return writeState(outRoot, state);
}

export function ensureState(outRoot, config, argv = [], extra = {}) {
  return readState(outRoot) || initState(outRoot, config, argv, extra);
}

export function taskLockPath(outRoot) {
  return path.join(outRoot, '.render-task.lock');
}

export function acquireTaskLock(outRoot, pid = process.pid) {
  fs.mkdirSync(outRoot, { recursive: true });
  const file = taskLockPath(outRoot);
  for (;;) {
    try {
      const fd = fs.openSync(file, 'wx');
      fs.writeSync(fd, JSON.stringify({ pid, acquiredAt: new Date().toISOString() }) + '\n');
      fs.closeSync(fd);
      return true;
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      const lock = readJson(file);
      if (lock?.pid && isAlive(lock.pid)) {
        throw new Error('TASK_ALREADY_RUNNING: pid ' + lock.pid + ' is still active in ' + outRoot);
      }
      try { fs.unlinkSync(file); } catch { /* another process removed it */ }
    }
  }
}

export function releaseTaskLock(outRoot, pid = process.pid) {
  const file = taskLockPath(outRoot);
  const lock = readJson(file);
  if (lock && lock.pid !== pid) return false;
  try { fs.unlinkSync(file); return true; } catch { return false; }
}

export function scanSegments(outRoot, expected = 0) {
  const dirs = [path.join(outRoot, 'segments'), path.join(outRoot, 'build', 'segments')];
  const names = new Set();
  for (const dir of dirs) {
    if (!fs.existsSync(dir)) continue;
    for (const name of fs.readdirSync(dir)) {
      if (/^seg_\d{7}_\d{7}\.mp4$/.test(name)) names.add(name);
    }
  }
  const count = names.size;
  const state = readState(outRoot);
  if (state) {
    updateState(outRoot, {
      doneSegments: count,
      totalSegments: Number(expected) || state.totalSegments || count,
      status: state.status === 'running' ? 'running' : state.status
    });
  }
  return count;
}

function removeTree(dir) {
  if (!dir || !fs.existsSync(dir)) return;
  let stat;
  try { stat = fs.lstatSync(dir); } catch { return; }
  if (!stat.isDirectory()) {
    try { fs.unlinkSync(dir); } catch { /* ignore */ }
    return;
  }
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    removeTree(path.join(dir, entry.name));
  }
  try { fs.rmdirSync(dir); } catch { /* ignore */ }
}

export function cleanupTemp(outRoot, options = {}) {
  const { frames = true, segments = true, logs = true } = options;
  const build = path.join(outRoot, 'build');
  const targets = [];
  if (frames) {
    targets.push(
      path.join(outRoot, 'frames'),
      path.join(build, 'frames'),
      path.join(outRoot, 'sample', 'frames'),
      path.join(build, 'sample', 'frames'),
      path.join(outRoot, 'intro', 'frames'),
      path.join(build, 'intro', 'frames'),
      path.join(outRoot, 'outro', 'frames'),
      path.join(build, 'outro', 'frames')
    );
  }
  if (segments) targets.push(path.join(outRoot, 'segments'), path.join(build, 'segments'));
  if (logs) targets.push(path.join(outRoot, 'logs'), path.join(build, 'logs'));
  targets.push(path.join(outRoot, 'encode.lock'), path.join(build, 'encode.lock'));
  for (const target of targets) removeTree(target);
  for (const dir of [outRoot, build]) {
    if (!fs.existsSync(dir)) continue;
    for (const name of fs.readdirSync(dir)) {
      if (/\.(tmp|part)$/i.test(name)) removeTree(path.join(dir, name));
    }
  }
  const state = readState(outRoot);
  if (state) {
    updateState(outRoot, {
      status: state.status === 'running' ? 'stopped' : state.status,
      message: 'temporary data cleaned',
      framesDone: 0,
      currentSegment: ''
    });
  }
  return { outRoot, frames, segments, logs };
}

export function tailFile(file, lines = 80) {
  try {
    const stat = fs.statSync(file);
    const size = Math.min(stat.size, 256 * 1024);
    const start = Math.max(0, stat.size - size);
    const fd = fs.openSync(file, 'r');
    const buffer = Buffer.alloc(size);
    fs.readSync(fd, buffer, 0, size, start);
    fs.closeSync(fd);
    const text = buffer.toString('utf8').split(/\r?\n/).filter(Boolean);
    return text.slice(-lines).join('\n');
  } catch {
    return '';
  }
}

export function isAlive(pid) {
  if (!pid || !Number.isInteger(Number(pid))) return false;
  try {
    process.kill(Number(pid), 0);
    return true;
  } catch (error) {
    return error?.code === 'EPERM';
  }
}

export function killProcessTree(pid, signal = 'SIGTERM') {
  if (!pid) return false;
  const numeric = Number(pid);
  if (!Number.isInteger(numeric)) return false;
  if (process.platform === 'win32') {
    const res = spawnSync('taskkill', ['/PID', String(numeric), '/T', '/F'], { windowsHide: true, encoding: 'utf8' });
    return res.status === 0 || /no running instance|not found/i.test(String(res.stderr || ''));
  }
  try {
    process.kill(-numeric, signal);
    return true;
  } catch {
    try {
      process.kill(numeric, signal);
      return true;
    } catch {
      return false;
    }
  }
}

function commandVersion(bin, args = ['-version']) {
  try {
    const res = spawnSync(bin, args, { encoding: 'utf8', windowsHide: true, timeout: 8000 });
    if (res.error || res.status !== 0) return null;
    return String(res.stdout || res.stderr || '').split(/\r?\n/)[0] || 'ok';
  } catch {
    return null;
  }
}

export function preflight() {
  const ffmpegBin = resolveBinary(process.env.FFMPEG || 'ffmpeg', 'ffmpeg');
  const ffprobeBin = resolveBinary(process.env.FFPROBE || 'ffprobe', 'ffprobe');
  const ffmpegVersion = commandVersion(ffmpegBin);
  const ffprobeVersion = commandVersion(ffprobeBin);
  const ffmpeg = ffmpegBin && ffmpegVersion ? { bin: ffmpegBin, version: ffmpegVersion } : null;
  const ffprobe = ffprobeBin && ffprobeVersion ? { bin: ffprobeBin, version: ffprobeVersion } : null;
  let playwright = false;
  try {
    createRequire(path.join(ROOT, 'package.json'))('playwright');
    playwright = true;
  } catch { /* missing */ }
  const chromiumCandidates = [process.env.UNICODE_CHROMIUM_PATH];
  if (process.platform === 'win32') {
    chromiumCandidates.push(
      'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
      'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
      'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
      'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe'
    );
  } else if (process.platform === 'darwin') {
    chromiumCandidates.push('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge');
  } else {
    chromiumCandidates.push('/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/microsoft-edge');
  }
  const chromium = chromiumCandidates.filter(Boolean).map((bin) => ({ bin, exists: fs.existsSync(bin) }));
  const dataFiles = ['index.html', 'unicode-data.js', 'radical-data.js', 'chart-notes.js', 'chart-glyphs-loader.js'];
  const data = Object.fromEntries(dataFiles.map((name) => [name, fs.existsSync(path.join(ROOT, name))]));
  const fontFiles = ['PressStart2P.woff2', 'pdf-unihaninfo.woff2', 'pdf-cjkradicals.woff2', 'pdf-sealradicals.woff2'];
  const fonts = Object.fromEntries(fontFiles.map((name) => [name, fs.existsSync(path.join(ROOT, name))]));
  const bgm = fs.existsSync(path.join(ROOT, 'bgm', 'UFM.mp3'));
  return {
    node: process.version,
    platform: process.platform,
    arch: process.arch,
    cpus: os.cpus().length,
    totalMB: Math.round(os.totalmem() / 1048576),
    freeMB: Math.round(os.freemem() / 1048576),
    ffmpeg,
    ffprobe,
    playwright,
    chromium,
    data,
    fonts,
    bgm,
    ready: !!(ffmpeg && ffprobe && playwright && data['index.html'] && data['unicode-data.js'] &&
      fontFiles.every((name) => fonts[name]))
  };
}

function diskSpaceFor(dir) {
  let target = path.resolve(dir || ROOT);
  while (!fs.existsSync(target)) {
    const parent = path.dirname(target);
    if (parent === target) break;
    target = parent;
  }
  try {
    const stat = fs.statfsSync(target);
    const blockSize = Number(stat.bsize || stat.frsize || 4096);
    return {
      path: target,
      freeBytes: Math.max(0, Number(stat.bavail ?? stat.bfree ?? 0) * blockSize),
      totalBytes: Math.max(0, Number(stat.blocks || 0) * blockSize)
    };
  } catch {
    return { path: target, freeBytes: 0, totalBytes: 0 };
  }
}

export function estimateStorage(config, outRoot = ROOT) {
  const c = config?.collector || {};
  const io = config?.introOutro || {};
  const mx = config?.compositor || {};
  const ranges = resolveRanges(config || {});
  const selectedFrames = rangeCount(ranges);
  const extraFrames = mx.renderIntro === false ? 0 : (Number(io.introFrames) || 0) + (Number(io.outroFrames) || 0);
  const frames = selectedFrames + extraFrames;
  const fps = Math.max(1, Number(c.fps) || 10);
  const durationSec = frames / fps;
  const keepFrames = !!c.keepFrames;
  const jpeg = !!config?.environment?.jpeg;
  const frameBytesEach = jpeg ? 350000 : 1100000;
  const batch = Math.max(1, Number(c.batch) || 6000);
  const peakFrames = keepFrames ? frames : Math.min(frames, batch * 2);
  const frameBytes = peakFrames * frameBytesEach;
  const crf = Number(c.crf || 18);
  const mbps = crf <= 18 ? 8 : crf <= 23 ? 5 : 3;
  const videoBytes = durationSec * mbps * 1000000 / 8;
  const segmentBytes = videoBytes * 1.15;
  const splitBytes = Number(mx.segmentMaxHours) > 0 ? videoBytes : 0;
  const safetyBytes = 2 * 1024 * 1024 * 1024;
  const requiredBytes = frameBytes + segmentBytes + videoBytes + splitBytes + safetyBytes;
  const disk = diskSpaceFor(outRoot);
  const freeGB = disk.freeBytes / 1073741824;
  const requiredGB = requiredBytes / 1073741824;
  const warning = freeGB < requiredGB * 1.2
    ? 'LOW DISK SPACE: free space is below the projected peak plus safety margin'
    : '';
  return {
    outRoot: path.resolve(outRoot),
    inspectedPath: disk.path,
    frames,
    keepFrames,
    jpeg,
    freeGB: Math.round(freeGB * 10) / 10,
    totalGB: Math.round(disk.totalBytes / 1073741824 * 10) / 10,
    frameGB: Math.round(frameBytes / 1073741824 * 10) / 10,
    videoGB: Math.round((segmentBytes + videoBytes + splitBytes) / 1073741824 * 10) / 10,
    requiredGB: Math.round(requiredGB * 10) / 10,
    warning
  };
}

function clockLabel(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return '';
  const total = Math.round(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return h + ':' + String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0');
}

export function estimateEta(state, nowMs = Date.now()) {
  if (!state || state.status !== 'running') return { elapsedSec: 0, remainingSec: null, label: '-' };
  const started = Date.parse(state.startedAt || '');
  const elapsedSec = Number.isFinite(started) ? Math.max(0, (nowMs - started) / 1000) : 0;
  let remainingSec = null;
  const doneFrames = Number(state.framesDone) || 0;
  const totalFrames = Number(state.framesTotal) || 0;
  if (elapsedSec > 0 && doneFrames > 0 && totalFrames > doneFrames) {
    remainingSec = elapsedSec / doneFrames * (totalFrames - doneFrames);
  } else {
    const doneSegments = Number(state.doneSegments) || 0;
    const totalSegments = Number(state.totalSegments) || 0;
    if (elapsedSec > 0 && doneSegments > 0 && totalSegments > doneSegments) {
      remainingSec = elapsedSec / doneSegments * (totalSegments - doneSegments);
    }
  }
  return {
    elapsedSec: Math.round(elapsedSec),
    remainingSec: remainingSec == null ? null : Math.round(remainingSec),
    label: remainingSec == null ? 'CALCULATING' : clockLabel(remainingSec)
  };
}

function clampInt(value, min, max) {
  const n = Math.floor(Number(value));
  if (!Number.isFinite(n)) return min;
  return Math.min(max, Math.max(min, n));
}

export function autoTune(info = preflight(), options = {}) {
  const cpus = clampInt(info.cpus, 1, 64);
  const totalMB = Math.max(1024, Number(info.totalMB) || 4096);
  const freeMB = Number(info.freeMB) > 0 ? Number(info.freeMB) : Math.round(totalMB * 0.5);
  const cpuBudget = Math.max(1, cpus - 2);
  const usableGB = Math.max(0, freeMB / 1024 - 4);
  const config = options.config || null;
  const outRoot = options.outRoot || (config ? outputRootOf(config) : ROOT);
  let storage = null;
  if (config) {
    try { storage = estimateStorage(config, outRoot); } catch { /* storage is advisory */ }
  }
  const lowDisk = !!storage?.warning || (storage && storage.freeGB < 30);
  const capturerByCpu = clampInt(Math.ceil(cpuBudget / 3), 1, 8);
  const capturerByMemory = clampInt(Math.floor(usableGB / 1.25), 1, 8);
  const capturers = lowDisk ? 1 : Math.min(capturerByCpu, capturerByMemory);
  const encoderConcurrent = lowDisk ? 1 : clampInt(Math.floor(cpuBudget / 5), 1, 4);
  const shards = Math.max(1, capturers * 2);
  return {
    fps: 10,
    batch: lowDisk || freeMB < 6144 ? 1000 : 6000,
    shards,
    parallel: capturers,
    capturers,
    staggerSec: capturers > 1 ? 45 : 0,
    needMb: 0,
    crf: freeMB < 6144 ? 23 : 18,
    preset: 'veryfast',
    threads: clampInt(Math.floor(cpuBudget / Math.max(2, encoderConcurrent * 2)), 1, 4),
    encoderConcurrent,
    cdpBatch: 16,
    jpeg: false,
    cdpPipeline: false,
    aac: !info.bgm,
    storage
  };
}

export function buildRenderPlan(config, info = preflight()) {
  const tuned = autoTune(info, { config, outRoot: outputRootOf(config) });
  const c = config.collector || {};
  const e = config.environment || {};
  const mx = config.compositor || {};
  const explicitCapturers = clampInt(c.capturers, 0, 16);
  const explicitParallel = clampInt(c.parallel, 0, 16);
  const explicitEncoders = clampInt(e.encoderConcurrent, 0, 8);
  const encoderConcurrent = explicitEncoders > 0 ? explicitEncoders : tuned.encoderConcurrent;
  const capturers = explicitCapturers > 0
    ? explicitCapturers
    : explicitParallel > 1
      ? explicitParallel
      : tuned.capturers;
  const shards = clampInt(c.shards, 1, 64) > 1
    ? clampInt(c.shards, 1, 64)
    : Math.max(tuned.shards, capturers, capturers * 2);
  return {
    capturer: {
      mode: e.cdpPipeline ? 'cdp-pipeline' : 'frame-screenshot',
      shards,
      parallel: Math.min(shards, capturers),
      capturers: Math.min(shards, capturers),
      auto: explicitCapturers === 0 && explicitParallel <= 1,
      batch: Math.max(1, Number(c.batch) || tuned.batch),
      staggerSec: Number(c.staggerSec) > 0 ? Number(c.staggerSec) : tuned.staggerSec,
      needMb: Number(c.needMb ?? tuned.needMb),
      jpeg: !!e.jpeg,
      cdpBatch: Math.max(1, Number(e.cdpBatch) || tuned.cdpBatch),
      resume: config.runtime?.resume !== false
    },
    merger: {
      mode: 'libx264',
      threads: Math.max(1, Number(e.threads) || tuned.threads),
      crf: Number(c.crf ?? tuned.crf),
      preset: String(c.preset || tuned.preset),
      concurrent: encoderConcurrent,
      modeLabel: encoderConcurrent > 1 ? encoderConcurrent + ' / PARALLEL' : 'SERIAL'
    },
    concat: {
      mode: 'stream-copy',
      fps: Math.max(1, Number(c.fps) || tuned.fps),
      faststart: true,
      verifyFrames: true
    },
    mux: {
      mode: mx.noAudio ? 'silent' : (mx.aac ? 'aac-copy' : 'stream-copy'),
      bgm: mx.bgm || 'bgm/UFM.mp3',
      intro: mx.intro || 'intro.mp4',
      outro: mx.outro || 'outro.mp4'
    }
  };
}

export function rangeSummary(config) {
  const selection = config.selection || {};
  const mode = selection.mode || 'all';
  if (mode === 'all') return 'U+0000-U+10FFFF';
  if (mode === 'nonPua') return 'NON-PUA';
  if (mode === 'blocks') return (selection.blocks || []).slice(0, 4).join(', ') || '(no blocks)';
  return (selection.ranges || []).slice(0, 4).join(', ') || '(no ranges)';
}

export { MAX_CODE_POINT, arg, resolveOutput, outputRootOf, ROOT };
