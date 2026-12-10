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
  MAX_CODE_POINT,
  COMPUTE_MODES,
  normalizeComputeMode
} from './video-config.mjs';

export const STATE_NAME = '.render-state.json';
export const STALE_SEGMENTS_NAME = '.stale-segments.json';
export const CONTROL_NAME = '.render-control.json';

export function statePath(outRoot) {
  return path.join(outRoot, STATE_NAME);
}

export function staleSegmentsPath(outRoot) {
  return path.join(outRoot, STALE_SEGMENTS_NAME);
}

export function renderControlPath(outRoot) {
  return path.join(outRoot, CONTROL_NAME);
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
    jpeg: !!config.environment?.jpeg,
    computeMode: normalizeComputeMode(config.environment?.computeMode),
    videoEncoder: config.environment?.videoEncoder || 'libx264'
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

function writeJsonFile(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2) + '\n');
  try {
    fs.renameSync(tmp, file);
  } catch {
    fs.writeFileSync(file, JSON.stringify(value, null, 2) + '\n');
    try { fs.unlinkSync(tmp); } catch { /* ignore */ }
  }
  return value;
}

export function writeState(outRoot, state) {
  return writeJsonFile(statePath(outRoot), state);
}

export function readRenderControl(outRoot) {
  const control = readJson(renderControlPath(outRoot));
  return control && typeof control === 'object' && !Array.isArray(control) ? control : {};
}

export function writeRenderControl(outRoot, patch = {}) {
  const current = readRenderControl(outRoot);
  return writeJsonFile(renderControlPath(outRoot), {
    ...current,
    ...patch,
    updatedAt: new Date().toISOString()
  });
}

export function clearRenderControl(outRoot) {
  try {
    fs.unlinkSync(renderControlPath(outRoot));
    return true;
  } catch {
    return false;
  }
}

export function readStaleSegments(outRoot) {
  const list = readJson(staleSegmentsPath(outRoot));
  if (!Array.isArray(list)) return [];
  return list.filter((name) => typeof name === 'string' && /^seg_\d{7}_\d{7}\.mp4$/.test(name));
}

export function isSegmentStale(outRoot, name) {
  return readStaleSegments(outRoot).includes(String(name));
}

export function markSegmentStale(outRoot, name) {
  const target = String(name || '');
  if (!/^seg_\d{7}_\d{7}\.mp4$/.test(target)) throw new Error('INVALID_SEGMENT_NAME: ' + target);
  const list = readStaleSegments(outRoot);
  if (!list.includes(target)) writeJsonFile(staleSegmentsPath(outRoot), [...list, target]);
  return list;
}

export function clearSegmentStale(outRoot, name) {
  const target = String(name || '');
  const list = readStaleSegments(outRoot);
  if (!list.includes(target)) return list;
  const next = list.filter((item) => item !== target);
  if (next.length) writeJsonFile(staleSegmentsPath(outRoot), next);
  else {
    try { fs.unlinkSync(staleSegmentsPath(outRoot)); } catch { /* ignore */ }
  }
  return next;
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
    framesTotal: Number(extra.framesTotal) || 0,
    capturers: Number(extra.capturers) || 0,
    compositors: Number(extra.compositors) || 0,
    currentSegment: '',
    currentCodePoint: 0,
    alive: [],
    running: 0,
    freeMB: Math.round(os.freemem() / 1048576),
    pid: extra.pid || null,
    message: extra.message || '',
    plan: extra.plan || null,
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
  const stale = new Set(readStaleSegments(outRoot));
  const names = new Set();
  for (const dir of dirs) {
    if (!fs.existsSync(dir)) continue;
    for (const name of fs.readdirSync(dir)) {
      if (/^seg_\d{7}_\d{7}\.mp4$/.test(name) && !stale.has(name)) names.add(name);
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

export function segmentNames(outRoot) {
  const dirs = [path.join(outRoot, 'segments'), path.join(outRoot, 'build', 'segments')];
  const stale = new Set(readStaleSegments(outRoot));
  const names = new Set();
  for (const dir of dirs) {
    if (!fs.existsSync(dir)) continue;
    for (const name of fs.readdirSync(dir)) {
      if (/^seg_\d{7}_\d{7}\.mp4$/.test(name) && !stale.has(name)) names.add(name);
    }
  }
  return [...names].sort();
}

export function outputCollisions(outRoot, config) {
  const root = path.resolve(outRoot);
  const seen = new Set();
  const result = [];
  const candidates = [
    { key: 'final', label: 'FINAL VIDEO', value: config?.compositor?.output },
    { key: 'main', label: 'MAIN VIDEO', value: config?.compositor?.video },
    { key: 'intro', label: 'INTRO VIDEO', value: config?.compositor?.intro },
    { key: 'outro', label: 'OUTRO VIDEO', value: config?.compositor?.outro },
    { key: 'collector', label: 'COLLECTOR OUTPUT', value: config?.collector?.output }
  ];
  for (const candidate of candidates) {
    const file = resolveOutput(config, ['--out-root', root], candidate.value);
    if (!file || seen.has(file)) continue;
    seen.add(file);
    try {
      const stat = fs.statSync(file);
      if (!stat.isFile()) continue;
      result.push({ key: candidate.key, label: candidate.label, path: file, bytes: stat.size });
    } catch { /* output does not exist yet */ }
  }
  return result;
}

export function removeOutputCollisions(outRoot, config) {
  const root = path.resolve(outRoot);
  const removed = [];
  for (const item of outputCollisions(outRoot, config)) {
    const file = path.resolve(item.path);
    if (file !== root && !file.startsWith(root + path.sep)) continue;
    try {
      fs.unlinkSync(file);
      removed.push(item);
    } catch { /* another process may own the file */ }
  }
  return removed;
}

export function resumeDecision(outRoot, config) {
  const state = readState(outRoot);
  const stale = readStaleSegments(outRoot);
  const segments = segmentNames(outRoot);
  const collisions = outputCollisions(outRoot, config);
  const id = taskId(config, ['--out-root', outRoot]);
  const done = Number(state?.doneSegments) || 0;
  const framesDone = Number(state?.framesDone) || 0;
  const taskMatches = state?.taskId === id;
  const hasPartial = !!state && state.status !== 'done' &&
    (done > 0 || framesDone > 0 || segments.length > 0);
  const hasDone = state?.status === 'done';
  const warnings = [];
  if (state && !taskMatches) warnings.push('TASK ID DIFFERS / SAVED=' + (state.taskId || 'none') + ' NEW=' + id);
  if (collisions.length) warnings.push(collisions.length + ' OUTPUT FILE(S) ALREADY EXIST');
  let recommendation = 'none';
  let reason = 'NO OLD RENDER DATA';
  if (warnings.length) {
    recommendation = 'clean';
    reason = warnings.join(' / ') + ' / CONFIRM BEFORE START';
  } else if (stale.length) {
    recommendation = 'clean';
    reason = stale.length + ' SEGMENT(S) MARKED STALE / REBUILD THEM';
  } else if (hasDone) {
    recommendation = 'clean';
    reason = 'PREVIOUS TASK IS COMPLETE / CLEAN FOR A FRESH RUN';
  } else if (hasPartial) {
    recommendation = 'resume';
    reason = 'SAME TASK / ' + done + ' SEGMENT(S) AND ' + framesDone + ' FRAME(S) CAN BE REUSED';
  }
  return {
    needsChoice: recommendation !== 'none',
    recommendation,
    reason,
    hasState: !!state,
    taskId: id,
    savedTaskId: state?.taskId || '',
    taskMatches,
    status: state?.status || 'idle',
    doneSegments: done,
    framesDone,
    segments: segments.length,
    staleSegments: stale.length,
    outputCollisions: collisions,
    outputCollisionCount: collisions.length
  };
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
  if (segments) targets.push(path.join(outRoot, 'segments'), path.join(build, 'segments'), staleSegmentsPath(outRoot));
  if (logs) targets.push(path.join(outRoot, 'logs'), path.join(build, 'logs'));
  targets.push(path.join(outRoot, 'encode.lock'), path.join(build, 'encode.lock'), renderControlPath(outRoot));
  for (const target of targets) removeTree(target);
  for (const dir of [outRoot, build]) {
    if (!fs.existsSync(dir)) continue;
    for (const name of fs.readdirSync(dir)) {
      if (/^encode\.lock(?:\.\d+)?$/i.test(name)) removeTree(path.join(dir, name));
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

export function invalidateSegment(outRoot, segment) {
  const stem = String(segment || '').trim().replace(/\.mp4$/i, '');
  if (!/^seg_\d{7}_\d{7}$/.test(stem)) throw new Error('INVALID_SEGMENT_NAME: ' + segment);
  const name = stem + '.mp4';
  markSegmentStale(outRoot, name);
  const video = path.join(outRoot, 'segments', name);
  const frames = path.join(outRoot, 'frames', stem);
  const list = path.join(outRoot, 'segments', 'concat-list.txt');
  let removedVideo = false;
  let removedFrames = false;
  let removedConcatList = false;
  try {
    if (fs.existsSync(video)) { fs.unlinkSync(video); removedVideo = true; }
  } catch { /* ignore */ }
  if (fs.existsSync(frames)) {
    removeTree(frames);
    removedFrames = true;
  }
  try {
    if (fs.existsSync(list)) { fs.unlinkSync(list); removedConcatList = true; }
  } catch { /* ignore */ }
  updateState(outRoot, {
    status: 'interrupted',
    stage: 'collector',
    doneSegments: scanSegments(outRoot),
    currentSegment: '',
    message: 'segment invalidated: ' + name
  });
  return { outRoot, segment: name, removedVideo, removedFrames, removedConcatList };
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

const encoderCache = new Map();
const encoderProbeCache = new Map();

function readCgroupText(file) {
  try { return fs.readFileSync(file, 'utf8').trim(); } catch { return null; }
}

export function cpuEnvironment() {
  const logical = Math.max(1, Number(os.cpus().length) || 1);
  const available = typeof os.availableParallelism === 'function'
    ? Math.max(1, Number(os.availableParallelism()) || logical)
    : logical;
  let quotaCores = null;
  let source = 'os';
  const v2 = readCgroupText('/sys/fs/cgroup/cpu.max');
  if (v2) {
    const [quota, period] = v2.split(/\s+/);
    if (quota !== 'max' && Number(quota) > 0 && Number(period) > 0) {
      quotaCores = Number(quota) / Number(period);
      source = 'cgroup-v2';
    }
  }
  if (quotaCores == null) {
    const quota = Number(readCgroupText('/sys/fs/cgroup/cpu/cpu.cfs_quota_us'));
    const period = Number(readCgroupText('/sys/fs/cgroup/cpu/cpu.cfs_period_us'));
    if (quota > 0 && period > 0) {
      quotaCores = quota / period;
      source = 'cgroup-v1';
    }
  }
  const cores = Math.max(1, Math.min(logical, Math.floor(available || logical)));
  return { logical, available, quotaCores, source, cores };
}

export function memoryEnvironment() {
  const hostMB = Math.max(1, Math.round(os.totalmem() / 1048576));
  let limitBytes = null;
  let source = 'os';
  const v2 = readCgroupText('/sys/fs/cgroup/memory.max');
  if (v2 && v2 !== 'max' && Number(v2) > 0) {
    limitBytes = Number(v2);
    source = 'cgroup-v2';
  }
  if (limitBytes == null) {
    const v1 = Number(readCgroupText('/sys/fs/cgroup/memory/memory.limit_in_bytes'));
    if (Number.isFinite(v1) && v1 > 0 && v1 < 1e15) {
      limitBytes = v1;
      source = 'cgroup-v1';
    }
  }
  const limitMB = Math.max(1, Math.round((limitBytes || os.totalmem()) / 1048576));
  const freeMB = Math.max(0, Math.round(os.freemem() / 1048576));
  const current = Number(readCgroupText('/sys/fs/cgroup/memory.current'));
  const usedMB = Number.isFinite(current) && current > 0 ? Math.round(current / 1048576) : null;
  const availableMB = usedMB != null && limitBytes != null
    ? Math.max(0, limitMB - usedMB)
    : freeMB;
  return { hostMB, limitMB, freeMB, availableMB, source, usedMB };
}

function availableEncoders(bin) {
  if (!bin) return { qsv: false, nvenc: false };
  if (encoderCache.has(bin)) return encoderCache.get(bin);
  const text = commandVersion(bin, ['-hide_banner', '-encoders']) || '';
  const result = { qsv: /\bh264_qsv\b/.test(text), nvenc: /\bh264_nvenc\b/.test(text) };
  encoderCache.set(bin, result);
  return result;
}

export function probeEncoder(bin, codec) {
  const key = bin + '|' + codec;
  if (encoderProbeCache.has(key)) return encoderProbeCache.get(key);
  const result = { codec, ok: false, skipped: false, detail: 'PROBE FAILED' };
  if (bin && (codec === 'h264_qsv' || codec === 'h264_nvenc')) {
    const args = ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi',
      '-i', 'color=c=black:s=64x64:r=1', '-frames:v', '1', '-c:v', codec, '-f', 'null', '-'];
    const res = spawnSync(bin, args, { encoding: 'utf8', timeout: 8000, windowsHide: true });
    result.ok = !res.error && res.status === 0;
    result.detail = result.ok ? 'PROBE OK'
      : String(res.stderr || res.error?.message || 'PROBE FAILED').trim().split(/\r?\n/).slice(-1)[0].slice(0, 200);
  } else {
    result.skipped = true;
    result.detail = 'PROBE SKIPPED';
  }
  encoderProbeCache.set(key, result);
  return result;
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
  const cpu = cpuEnvironment();
  const memory = memoryEnvironment();
  const encoders = availableEncoders(ffmpegBin);
  const encoderProbes = {
    qsv: encoders.qsv ? probeEncoder(ffmpegBin, 'h264_qsv') : {
      codec: 'h264_qsv', ok: false, skipped: !ffmpeg, detail: 'ENCODER NOT LISTED'
    },
    nvenc: encoders.nvenc ? probeEncoder(ffmpegBin, 'h264_nvenc') : {
      codec: 'h264_nvenc', ok: false, skipped: !ffmpeg, detail: 'ENCODER NOT LISTED'
    }
  };
  return {
    node: process.version,
    platform: process.platform,
    arch: process.arch,
    cpus: cpu.cores,
    totalMB: memory.limitMB,
    freeMB: memory.availableMB,
    cpu,
    memory,
    ffmpeg,
    ffprobe,
    playwright,
    chromium,
    data,
    fonts,
    bgm,
    encoders,
    encoderProbes,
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

export const COMPUTE_MODE_INFO = [
  { id: 'smart', label: 'SMART', hint: 'AUTO FROM CPU / RAM / DISK · MANUAL VALUES STILL HONOURED' },
  { id: 'single', label: 'SINGLE', hint: '1 WORKER / 1 ENCODER / 1 THREAD · LOWEST LOAD' },
  { id: 'multi', label: 'MULTI', hint: 'BALANCED PARALLEL WORKERS + ENCODERS' },
  { id: 'extreme', label: 'EXTREME', hint: 'GPU-FIRST / MAX SAFE WORKERS · DISK GUARD STAYS ON' },
  { id: 'custom', label: 'CUSTOM', hint: 'MANUAL CONCURRENCY VALUES FROM THE CONFIG' }
];

const MODE_LIMITS = {
  smart: { capturers: 8, encoders: 4, threads: 4, reserveCpu: 2, reserveMemGB: 4, perWorkerGB: 1.25, cpuPerWorker: 3, cpuPerEncoder: 5, stagger: 45, shardFactor: 2 },
  single: { capturers: 1, encoders: 1, threads: 1, reserveCpu: 0, reserveMemGB: 1.5, perWorkerGB: 1, cpuPerWorker: 1, cpuPerEncoder: 1, stagger: 0, shardFactor: 1 },
  multi: { capturers: 8, encoders: 4, threads: 4, reserveCpu: 2, reserveMemGB: 4, perWorkerGB: 1.25, cpuPerWorker: 2, cpuPerEncoder: 4, stagger: 45, shardFactor: 2 },
  extreme: { capturers: 16, encoders: 8, threads: 4, reserveCpu: 1, reserveMemGB: 2, perWorkerGB: 0.8, cpuPerWorker: 1.5, cpuPerEncoder: 3, stagger: 0, shardFactor: 2 },
  custom: { capturers: 8, encoders: 4, threads: 4, reserveCpu: 2, reserveMemGB: 4, perWorkerGB: 1.25, cpuPerWorker: 3, cpuPerEncoder: 5, stagger: 45, shardFactor: 2 }
};

const PRESET_MODES = new Set(['single', 'multi', 'extreme']);

function encoderProbeFor(info, codec) {
  const key = codec === 'h264_qsv' ? 'qsv' : codec === 'h264_nvenc' ? 'nvenc' : null;
  return key ? info?.encoderProbes?.[key] || null : null;
}

function encoderProbeFailed(info, codec) {
  const probe = encoderProbeFor(info, codec);
  return !!(probe && probe.skipped === false && probe.ok === false);
}

function encoderProbePassed(info, codec) {
  const probe = encoderProbeFor(info, codec);
  return !!(probe && probe.skipped === false && probe.ok === true);
}

function recommendedEncoder(info, mode, config) {
  const explicit = String(config?.environment?.videoEncoder || '').trim().toLowerCase();
  const valid = ['h264_qsv', 'h264_nvenc', 'libx264'];
  const requested = valid.includes(explicit) ? explicit : 'libx264';
  const fallback = (codec) => codec !== 'libx264' && encoderProbeFailed(info, codec) ? 'libx264' : codec;
  if (mode !== 'extreme') return fallback(requested);
  if (explicit === 'h264_qsv' || explicit === 'h264_nvenc' || explicit === 'libx264') return fallback(requested);
  if (process.platform === 'win32' && info?.encoders?.qsv && encoderProbePassed(info, 'h264_qsv')) return 'h264_qsv';
  return 'libx264';
}

function limitsFor(mode, info) {
  const base = MODE_LIMITS[mode] || MODE_LIMITS.smart;
  if (mode === 'single') return base;
  const cpus = Number(info?.cpu?.cores || info?.cpus) || 1;
  const memGB = (Number(info?.memory?.limitMB || info?.totalMB) || 4096) / 1024;
  const high = cpus >= 24 && memGB >= 24;
  const veryHigh = cpus >= 48 && memGB >= 48;
  if (!high) return base;
  const scale = veryHigh ? 2 : 1.5;
  return {
    ...base,
    capturers: Math.min(veryHigh ? 32 : 24, Math.ceil(base.capturers * scale)),
    encoders: Math.min(veryHigh ? 16 : 12, Math.ceil(base.encoders * scale)),
    threads: Math.min(8, Math.ceil(base.threads * scale))
  };
}

export function autoTune(info = preflight(), options = {}) {
  const config = options.config || null;
  const mode = normalizeComputeMode(config?.environment?.computeMode);
  const limits = limitsFor(mode, info);
  const cpu = info.cpu || { cores: info.cpus, available: info.cpus, source: 'os', quotaCores: null };
  const mem = info.memory || { limitMB: info.totalMB, availableMB: info.freeMB, source: 'os' };
  const cpus = clampInt(cpu.cores || info.cpus, 1, 128);
  const totalMB = Math.max(1024, Number(mem.limitMB || info.totalMB) || 4096);
  const freeMB = Number(mem.availableMB) > 0 ? Number(mem.availableMB)
    : (Number(info.freeMB) > 0 ? Number(info.freeMB) : Math.round(totalMB * 0.5));
  const freeGB = freeMB / 1024;
  const cpuBudget = mode === 'single' ? 1 : Math.max(1, cpus - limits.reserveCpu);
  const usableGB = Math.max(0, freeGB - limits.reserveMemGB);
  const outRoot = options.outRoot || (config ? outputRootOf(config) : ROOT);
  let storage = null;
  if (config) {
    try { storage = estimateStorage(config, outRoot); } catch { /* storage is advisory */ }
  }
  const lowDisk = !!storage?.warning || (storage && storage.freeGB < 30);
  let capturers;
  if (mode === 'single') {
    capturers = 1;
  } else {
    const byCpu = clampInt(Math.ceil(cpuBudget / limits.cpuPerWorker), 1, limits.capturers);
    const byMemory = usableGB > 0
      ? clampInt(Math.floor(usableGB / limits.perWorkerGB), 1, limits.capturers)
      : 1;
    capturers = Math.min(byCpu, byMemory);
  }
  if (lowDisk) capturers = 1;
  let encoderConcurrent = mode === 'single'
    ? 1
    : clampInt(Math.floor(cpuBudget / limits.cpuPerEncoder), 1, limits.encoders);
  if (lowDisk) encoderConcurrent = 1;
  const calibration = options.calibration && typeof options.calibration === 'object' ? options.calibration : null;
  let calibrationRatio = 1;
  if (calibration && calibration.ok !== false && mode !== 'single' && !lowDisk) {
    calibrationRatio = Math.min(2, Math.max(0.5, Number(calibration.speedRatio) || 1));
    capturers = clampInt(Math.floor(capturers * calibrationRatio), 1, limits.capturers);
    encoderConcurrent = clampInt(Math.floor(encoderConcurrent * calibrationRatio), 1, limits.encoders);
  }
  const threads = mode === 'single'
    ? 1
    : clampInt(Math.floor(cpuBudget / Math.max(2, encoderConcurrent * 2)), 1, limits.threads);
  const shards = mode === 'single'
    ? 1
    : Math.max(1, Math.min(limits.capturers * limits.shardFactor, capturers * limits.shardFactor));
  const videoEncoder = recommendedEncoder(info, mode, config);
  const explicitEncoder = String(config?.environment?.videoEncoder || '').trim().toLowerCase();
  const tier = cpus <= 2 || totalMB <= 4096 ? 'safe'
    : (cpus >= 24 && totalMB >= 24576 ? 'performance' : 'balanced');
  const reasons = [
    'MODE ' + mode.toUpperCase() + ' / TIER ' + tier.toUpperCase(),
    cpus + ' CPU (' + cpu.source + (cpu.quotaCores ? ' / QUOTA ' + (Math.round(cpu.quotaCores * 10) / 10) : '') + ') / ' +
      Math.round(totalMB / 1024) + ' GB RAM (' + mem.source + ') / ' + (Math.round(freeGB * 10) / 10) + ' GB AVAILABLE'
  ];
  if (lowDisk) reasons.push('LOW DISK: CLAMPED TO 1 WORKER / 1 ENCODER');
  if (calibrationRatio !== 1) reasons.push('CALIBRATION SCALE ' + Math.round(calibrationRatio * 100) + '%');
  if (mode === 'single') reasons.push('SINGLE WORKER / SINGLE ENCODER / 1 THREAD');
  if (videoEncoder !== 'libx264') reasons.push('GPU ENCODER ' + videoEncoder.toUpperCase());
  else if (explicitEncoder && explicitEncoder !== 'libx264' && encoderProbeFailed(info, explicitEncoder)) {
    reasons.push('GPU ENCODER ' + explicitEncoder.toUpperCase() + ' FAILED PROBE · FALLBACK LIBX264');
  }
  return {
    mode,
    tier,
    videoEncoder,
    reasons,
    fps: Math.max(1, Number(config?.collector?.fps) || 10),
    batch: lowDisk || freeMB < 6144 ? 1000 : 6000,
    shards,
    parallel: capturers,
    capturers,
    staggerSec: capturers > 1 ? limits.stagger : 0,
    needMb: 0,
    crf: mode === 'single' || freeMB < 6144 ? 23 : 18,
    preset: 'veryfast',
    threads,
    encoderConcurrent,
    cdpBatch: 16,
    jpeg: false,
    cdpPipeline: false,
    aac: !info.bgm,
    storage,
    cpuSource: cpu.source,
    quotaCores: cpu.quotaCores,
    memorySource: mem.source,
    availableMB: freeMB,
    calibration: calibration ? { speedRatio: calibration.speedRatio, fps: calibration.fps, peakMB: calibration.peakMB } : null
  };
}

export function buildRenderPlan(config, info = preflight()) {
  const tuned = autoTune(info, { config, outRoot: outputRootOf(config) });
  const mode = normalizeComputeMode(config?.environment?.computeMode);
  const preset = PRESET_MODES.has(mode);
  const c = config.collector || {};
  const e = config.environment || {};
  const mx = config.compositor || {};
  const explicitCapturers = clampInt(c.capturers, 0, 64);
  const explicitParallel = clampInt(c.parallel, 0, 64);
  const explicitEncoders = clampInt(e.encoderConcurrent, 0, 16);
  const encoderConcurrent = preset ? tuned.encoderConcurrent
    : explicitEncoders > 0 ? explicitEncoders : tuned.encoderConcurrent;
  const capturers = preset ? tuned.capturers
    : explicitCapturers > 0 ? explicitCapturers
      : explicitParallel > 1 ? explicitParallel : tuned.capturers;
  const shards = preset ? tuned.shards
    : clampInt(c.shards, 1, 64) > 1
      ? clampInt(c.shards, 1, 64)
      : Math.max(tuned.shards, capturers, capturers * 2);
  const threads = preset ? tuned.threads : Math.max(1, Number(e.threads) || tuned.threads);
  const videoEncoder = preset ? tuned.videoEncoder : String(e.videoEncoder || tuned.videoEncoder);
  const staggerSec = preset ? tuned.staggerSec
    : Number(c.staggerSec) > 0 ? Number(c.staggerSec) : tuned.staggerSec;
  const capturerCount = Math.min(shards, capturers);
  return {
    compute: {
      mode,
      label: (COMPUTE_MODE_INFO.find((item) => item.id === mode) || {}).label || mode.toUpperCase(),
      source: preset ? 'preset' : (explicitCapturers > 0 || explicitParallel > 1 || explicitEncoders > 0 ? 'manual' : 'auto'),
      reasons: tuned.reasons,
      budget: tuned
    },
    capturer: {
      mode: e.cdpPipeline ? 'cdp-pipeline' : 'frame-screenshot',
      shards,
      parallel: capturerCount,
      capturers: capturerCount,
      auto: preset || (explicitCapturers === 0 && explicitParallel <= 1),
      batch: preset ? tuned.batch : Math.max(1, Number(c.batch) || tuned.batch),
      staggerSec,
      needMb: Number(c.needMb ?? tuned.needMb),
      jpeg: !!e.jpeg,
      cdpBatch: Math.max(1, Number(e.cdpBatch) || tuned.cdpBatch),
      resume: config.runtime?.resume !== false
    },
    merger: {
      mode: videoEncoder,
      threads,
      crf: preset ? tuned.crf : Number(c.crf ?? tuned.crf),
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

export function writeRenderManifest(outRoot, config, argv, plan, ranges, outputs) {
  const configArg = arg(argv, 'config', null);
  const configPath = configArg && configArg !== 'true' ? path.resolve(ROOT, String(configArg)) : '';
  const configBytes = configPath && fs.existsSync(configPath)
    ? fs.readFileSync(configPath)
    : Buffer.from(JSON.stringify(config));
  const configSha256 = crypto.createHash('sha256').update(configBytes).digest('hex').slice(0, 16);
  let gitCommit = '';
  try {
    const result = spawnSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: ROOT, encoding: 'utf8', windowsHide: true });
    if (result.status === 0) gitCommit = String(result.stdout || '').trim();
  } catch { /* git is optional */ }
  const label = (cp) => 'U+' + cp.toString(16).toUpperCase().padStart(cp > 0xFFFF ? 5 : 4, '0');
  const describe = (file) => {
    if (!file || !fs.existsSync(file)) return null;
    return { path: file, bytes: fs.statSync(file).size };
  };
  const manifest = {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    taskId: taskId(config, argv),
    config: configPath || '(defaults)',
    configSha256,
    gitCommit: gitCommit || null,
    outputRoot: outRoot,
    selection: {
      mode: config.selection?.mode || 'all',
      ranges: ranges.map((range) => ({ start: label(range.start), end: label(range.end), count: range.end - range.start + 1 })),
      frames: rangeCount(ranges)
    },
    settings: {
      fps: config.collector?.fps,
      videoEncoder: plan.merger.mode,
      computeMode: plan.compute?.mode || normalizeComputeMode(config.environment?.computeMode),
      resumePolicy: config.runtime?.resumePolicy || 'ask',
      capturers: plan.capturer.capturers,
      encoderConcurrent: plan.merger.concurrent,
      introFrames: config.introOutro?.introFrames,
      outroFrames: config.introOutro?.outroFrames,
      segmentMaxHours: config.compositor?.segmentMaxHours
    },
    compute: {
      mode: plan.compute?.mode || normalizeComputeMode(config.environment?.computeMode),
      label: plan.compute?.label || 'SMART',
      source: plan.compute?.source || 'auto',
      reasons: plan.compute?.reasons || [],
      budget: plan.compute?.budget || null
    },
    modes: { collector: plan.capturer.mode, merger: plan.merger.mode },
    outputs: Object.fromEntries(Object.entries(outputs || {}).map(([key, value]) => [
      key,
      Array.isArray(value) ? value.map(describe).filter(Boolean) : describe(value)
    ]))
  };
  fs.mkdirSync(outRoot, { recursive: true });
  const manifestPath = path.join(outRoot, 'manifest.json');
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n');
  return manifestPath;
}

export function environmentReport(info = preflight(), plan = null, control = null, extra = null) {
  const tuned = plan?.compute?.budget || null;
  const mode = plan?.compute?.mode || normalizeComputeMode(info?.environment?.computeMode);
  const optional = extra && typeof extra === 'object' ? extra : null;
  const detected = {
    node: info.node,
    platform: info.platform,
    arch: info.arch,
    cpuLogical: info.cpu?.logical ?? info.cpus,
    cpuAvailable: info.cpu?.available ?? info.cpus,
    cpuQuota: info.cpu?.quotaCores ?? null,
    cpuSource: info.cpu?.source || 'os',
    totalMB: info.memory?.limitMB ?? info.totalMB,
    availableMB: info.memory?.availableMB ?? info.freeMB,
    memorySource: info.memory?.source || 'os',
    ffmpeg: info.ffmpeg?.version || null,
    encoders: info.encoders || null,
    encoderProbes: info.encoderProbes || null,
    optional
  };
  const decision = {
    mode,
    tier: tuned?.tier || null,
    label: plan?.compute?.label || String(mode).toUpperCase(),
    source: plan?.compute?.source || 'auto',
    reasons: plan?.compute?.reasons || [],
    capturers: plan?.capturer?.capturers ?? tuned?.capturers ?? null,
    shards: plan?.capturer?.shards ?? tuned?.shards ?? null,
    encoderConcurrent: plan?.merger?.concurrent ?? tuned?.encoderConcurrent ?? null,
    threads: plan?.merger?.threads ?? tuned?.threads ?? null,
    videoEncoder: plan?.merger?.mode || tuned?.videoEncoder || 'libx264',
    calibration: tuned?.calibration || null
  };
  const current = {
    capturers: control?.capturers ?? decision.capturers,
    encoderConcurrent: control?.encoderConcurrent ?? decision.encoderConcurrent,
    threads: control?.threads ?? decision.threads,
    frozen: control?.frozen === true || control?.paused === true,
    frozenShards: Array.isArray(control?.frozenShards) ? control.frozenShards : [],
    governorEnabled: control?.governorEnabled !== false,
    governorLastAt: control?.governorLastAt || null,
    governorReason: control?.governorReason || null,
    requestedBy: control?.requestedBy || null
  };
  const lines = [
    'DETECTED  ' + detected.cpuLogical + ' logical CPU / ' + detected.cpuAvailable + ' available / source ' + detected.cpuSource +
      (detected.cpuQuota ? ' / quota ' + detected.cpuQuota : ''),
    'MEMORY    ' + Math.round(detected.totalMB / 1024) + ' GB limit / ' + Math.round(detected.availableMB / 1024) + ' GB available / source ' + detected.memorySource,
    'ENCODER   ' + decision.videoEncoder.toUpperCase() +
      (detected.encoderProbes ? ' / qsv ' + (detected.encoderProbes.qsv?.ok ? 'OK' : 'NO') + ' / nvenc ' + (detected.encoderProbes.nvenc?.ok ? 'OK' : 'NO') : ''),
    'TIER      ' + String(decision.tier || '-').toUpperCase() + ' / MODE ' + String(decision.mode).toUpperCase() + ' / SOURCE ' + String(decision.source).toUpperCase(),
    'REASONS   ' + (decision.reasons.join(' · ') || '-'),
    'DECIDED   ' + decision.capturers + ' workers / ' + decision.shards + ' shards / ' + decision.encoderConcurrent + ' encoders / ' + decision.threads + ' threads',
    'CURRENT   ' + current.capturers + ' workers / ' + current.encoderConcurrent + ' encoders / ' + current.threads + ' threads' +
      (current.frozen ? ' / FROZEN' : ''),
    'GOVERNOR  ' + (current.governorEnabled ? 'ON' : 'OFF') + (current.governorReason ? ' / ' + current.governorReason : '')
  ];
  if (optional) lines.push('OPTIONAL  ' + JSON.stringify(optional));
  return { detected, decision, current, text: lines.join('\n') };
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
