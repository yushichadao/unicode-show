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
  const candidates = [process.env.FFMPEG, 'ffmpeg'].filter(Boolean);
  let ffmpeg = null;
  for (const bin of candidates) {
    const version = commandVersion(bin);
    if (version) { ffmpeg = { bin, version }; break; }
  }
  const probeCandidates = [process.env.FFPROBE, ffmpeg && ffmpeg.bin !== 'ffmpeg' ? path.join(path.dirname(ffmpeg.bin), 'ffprobe' + (process.platform === 'win32' ? '.exe' : '')) : null, 'ffprobe'].filter(Boolean);
  let ffprobe = null;
  for (const bin of probeCandidates) {
    const version = commandVersion(bin);
    if (version) { ffprobe = { bin, version }; break; }
  }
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
    bgm,
    ready: !!(ffmpeg && ffprobe && playwright && data['index.html'] && data['unicode-data.js'])
  };
}

export function autoTune(info = preflight()) {
  const cpus = Math.max(1, Number(info.cpus) || 2);
  const memGB = Math.max(1, Math.round((Number(info.totalMB) || 4096) / 1024));
  const lowMem = memGB < 8;
  const shards = !lowMem && cpus >= 8 ? 3 : 1;
  const parallel = shards > 1 ? Math.min(2, Math.max(1, cpus - 1)) : 1;
  return {
    fps: 10,
    batch: lowMem ? 1000 : 6000,
    shards,
    parallel,
    staggerSec: shards > 1 ? 60 : 0,
    needMb: 0,
    crf: lowMem ? 23 : 18,
    preset: 'veryfast',
    threads: 2,
    cdpBatch: 16,
    jpeg: false,
    cdpPipeline: false,
    aac: !info.bgm
  };
}

export function buildRenderPlan(config, info = preflight()) {
  const tuned = autoTune(info);
  const c = config.collector || {};
  const e = config.environment || {};
  const mx = config.compositor || {};
  const shards = Math.max(1, Number(c.shards) || tuned.shards);
  const parallel = Math.max(1, Math.min(shards, Number(c.parallel) || tuned.parallel));
  return {
    capturer: {
      mode: e.cdpPipeline ? 'cdp-pipeline' : 'frame-screenshot',
      shards,
      parallel,
      batch: Math.max(1, Number(c.batch) || tuned.batch),
      staggerSec: Math.max(0, Number(c.staggerSec) || 0),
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
      concurrent: 1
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
