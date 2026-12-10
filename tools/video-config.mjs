#!/usr/bin/env node
// Shared video configuration loader, range parser and validator.
// The GUI at video-config.html writes the same schema.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const HERE = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(HERE, '..');
export const MAX_CODE_POINT = 0x10FFFF;
export const NON_PUA_RANGES = [
  { start: 0x0000, end: 0xDFFF },
  { start: 0xF900, end: 0xEFFFF },
  { start: 0xFFFFE, end: 0xFFFFF },
  { start: 0x10FFFE, end: 0x10FFFF }
];
const PUA_RANGES = [
  { start: 0xE000, end: 0xF8FF },
  { start: 0xF0000, end: 0xFFFFD },
  { start: 0x100000, end: 0x10FFFD }
];

export const FIXED_TOOL = 'UNICODE VIDEO CONFIG';
export const FIXED_TOOL_AUTHOR = 'Yushichadao';
export const FIXED_TOOL_REPO = 'GITHUB.COM/Yushichadao/UNICODE-SHOW';

export const COMPUTE_MODES = ['smart', 'single', 'multi', 'extreme', 'custom'];
export const RESUME_POLICIES = ['ask', 'reuse', 'clean'];

export function normalizeResumePolicy(value) {
  const policy = String(value ?? '').trim().toLowerCase();
  return RESUME_POLICIES.includes(policy) ? policy : 'ask';
}

export function normalizeComputeMode(value) {
  const mode = String(value ?? '').trim().toLowerCase();
  return COMPUTE_MODES.includes(mode) ? mode : 'smart';
}

export const DEFAULT_CONFIG = {
  schemaVersion: 2,
  paths: {
    outputRoot: ''
  },
  environment: {
    ffmpeg: '',
    ffprobe: '',
    chromiumPath: '',
    jpeg: false,
    cdpPipeline: false,
    cdpBatch: 16,
    threads: 2,
    encoderConcurrent: 1,
    videoEncoder: 'libx264',
    computeMode: 'smart'
  },
  runtime: {
    taskName: 'unicode-atlas',
    resume: true,
    resumePolicy: 'ask',
    gcOnSwitch: true,
    calibrate: true,
    governor: true,
    governorCooldownMs: 60000,
    governorMaxWorkers: 0,
    governorMaxEncoders: 0,
    governorMaxThreads: 0
  },
  video: {
    title: 'FULL CHARACTER ATLAS',
    subtitle: 'EVERY UNICODE CODE POINT, ONE FRAME AT A TIME',
    tool: FIXED_TOOL,
    version: 'UNICODE 18.0',
    runtime: 'AUTO',
    author: 'Yushichadao',
    repo: FIXED_TOOL_REPO,
    introAlias: 'FULL CHARACTER ATLAS',
    outroAlias: 'END OF ATLAS',
    script: 'LATIN',
    direction: 'L / ATLAS'
  },
  selection: { mode: 'all' },
  collector: {
    fps: 10,
    batch: 6000,
    shards: 1,
    parallel: 1,
    capturers: 0,
    staggerSec: 0,
    needMb: 0,
    crf: 18,
    preset: 'veryfast',
    out: 'build',
    output: 'unicode-full.mp4',
    keepFrames: false
  },
  introOutro: {
    introFrames: 150,
    outroFrames: 100,
    introSlides: [
      ['INTRO', 'EVERY UNICODE CODE POINT, ONE FRAME AT A TIME'],
      ['AUTHOR', 'Yushichadao'],
      ['DATASET', '1,114,112 CODE POINTS / ALL CHARACTERS'],
      ['COVERAGE', 'U+0000 - U+10FFFF / FULL PLANE RANGE'],
      ['SOURCE', 'UNICODE 18.0 UCD / CODECHARTS PDF'],
      ['START', 'ENTERING THE ATLAS NOW']
    ],
    outroSlides: [
      ['END', 'THE FINAL FRAME OF THE FULL UNICODE SPACE'],
      ['AFTERWORD', '1,114,112 FRAMES / ONE CODE POINT PER FRAME'],
      ['COMPLETE', 'U+0000 - U+10FFFF / ALL PLANES COVERED'],
      ['CREDITS', 'AUTHOR: Yushichadao / UNICODE 18.0'],
      ['REPO', 'SOURCE CODE: GITHUB.COM/Yushichadao/UNICODE-SHOW'],
      ['THANKS', 'THANKS FOR WATCHING']
    ]
  },
  compositor: {
    intro: 'intro.mp4',
    outro: 'outro.mp4',
    video: 'unicode-full.mp4',
    bgm: 'bgm/UFM.mp3',
    output: 'build/unicode-final.mp4',
    noAudio: false,
    aac: false,
    renderIntro: true,
    renderMux: true,
    segmentMaxHours: 9.9,
    segmentOutput: ''
  }
};

export function arg(argv, name, fallback) {
  const i = argv.indexOf('--' + name);
  if (i < 0) return fallback;
  const value = argv[i + 1];
  return value && !value.startsWith('--') ? value : 'true';
}

export function hasArg(argv, name) {
  return argv.includes('--' + name);
}

function merge(base, extra) {
  if (extra === undefined) return base;
  if (Array.isArray(extra)) return extra.slice();
  if (!extra || typeof extra !== 'object') return extra;
  const out = base && typeof base === 'object' && !Array.isArray(base) ? { ...base } : {};
  for (const [key, value] of Object.entries(extra)) out[key] = merge(base?.[key], value);
  return out;
}

export function resolvePath(name) {
  return path.isAbsolute(name) ? name : path.resolve(ROOT, name);
}

export function normalizeUserPath(value) {
  let text = String(value ?? '').trim();
  if (!text) return '';
  if (text === '~') text = os.homedir();
  else if (text.startsWith('~/') || text.startsWith('~\\')) text = path.join(os.homedir(), text.slice(2));
  text = text.replace(/\$\{([A-Za-z_][A-Za-z0-9_]*)\}/g, (_, key) => process.env[key] || '');
  text = text.replace(/\$([A-Za-z_][A-Za-z0-9_]*)/g, (_, key) => process.env[key] || '');
  text = text.replace(/%([^%]+)%/g, (_, key) => process.env[key] || '');
  return path.normalize(text);
}

export function outputRootOf(config, argv = []) {
  const raw = arg(argv, 'out-root', config?.paths?.outputRoot ?? '');
  if (!raw || raw === 'true') return ROOT;
  const target = normalizeUserPath(raw);
  return path.isAbsolute(target) ? target : path.resolve(ROOT, target);
}

const binaryCache = new Map();

function binaryWorks(bin) {
  if (!bin) return false;
  const result = spawnSync(bin, ['-version'], {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 10000,
    maxBuffer: 1024 * 1024
  });
  return !result.error && result.status === 0;
}

function windowsPathEntries() {
  const script = [
    "$paths = @([Environment]::GetEnvironmentVariable('Path','Machine'), [Environment]::GetEnvironmentVariable('Path','User'));",
    "foreach ($p in $paths) { if ($p) { $p -split ';' } }"
  ].join(' ');
  const result = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 10000
  });
  if (result.error || result.status !== 0) return [];
  return String(result.stdout || '').split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
}

function windowsWingetCandidates(name, exe) {
  const root = path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'Microsoft', 'WinGet', 'Packages');
  if (!fs.existsSync(root)) return [];
  const script = "Get-ChildItem -LiteralPath '" + root.replace(/'/g, "''") + "' -Recurse -Filter '" + exe + "' -ErrorAction SilentlyContinue | Select-Object -First 8 -ExpandProperty FullName";
  const result = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 15000
  });
  if (result.error || result.status !== 0) return [];
  return String(result.stdout || '').split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
}

function binaryCandidates(name) {
  const exe = process.platform === 'win32' ? name + '.exe' : name;
  const candidates = [process.env[name.toUpperCase()], name];
  if (process.platform === 'win32') {
    candidates.push(...windowsPathEntries());
    const roots = [
      path.join(process.env.ProgramFiles || 'C:\\Program Files', 'ffmpeg', 'bin'),
      path.join(process.env.ProgramFiles || 'C:\\Program Files', 'ffmpeg-full_build', 'bin'),
      'C:\\ffmpeg\\bin',
      'C:\\Tools\\ffmpeg\\bin',
      path.join(process.env.ProgramData || 'C:\\ProgramData', 'chocolatey', 'bin'),
      path.join(os.homedir(), 'scoop', 'shims')
    ];
    for (const root of roots) candidates.push(path.join(root, exe));
    candidates.push(...windowsWingetCandidates(name, exe));
  } else if (process.platform === 'darwin') {
    candidates.push('/opt/homebrew/bin/' + name, '/usr/local/bin/' + name);
  } else {
    candidates.push('/usr/bin/' + name, '/usr/local/bin/' + name, '/snap/bin/' + name);
  }
  return candidates.filter(Boolean);
}

export function resolveBinary(value, name) {
  const key = name + '\0' + String(value || '');
  if (binaryCache.has(key)) return binaryCache.get(key);
  const raw = String(value || '').trim();
  let found = '';
  if (raw && (path.isAbsolute(raw) || raw.includes('/') || raw.includes('\\'))) {
    const target = path.isAbsolute(raw) ? path.normalize(raw) : path.resolve(ROOT, raw);
    if (fs.existsSync(target)) found = target;
  } else {
    if (raw && binaryWorks(raw)) found = raw;
    if (!found) {
      for (const candidate of binaryCandidates(name)) {
        if (binaryWorks(candidate)) { found = candidate; break; }
      }
    }
  }
  binaryCache.set(key, found);
  return found;
}

export function clearBinaryCache() {
  binaryCache.clear();
}

export function resolveOutput(config, argv, value) {
  const name = normalizeUserPath(value);
  if (!name) return '';
  if (path.isAbsolute(name)) return path.normalize(name);
  return path.resolve(outputRootOf(config, argv), name);
}

export function applyEnvironment(config) {
  const env = config?.environment || {};
  const ffmpeg = resolveBinary(env.ffmpeg || process.env.FFMPEG || 'ffmpeg', 'ffmpeg');
  const ffprobe = resolveBinary(env.ffprobe || process.env.FFPROBE || 'ffprobe', 'ffprobe');
  if (ffmpeg) process.env.FFMPEG = ffmpeg;
  if (ffprobe) process.env.FFPROBE = ffprobe;
  if (env.chromiumPath) process.env.UNICODE_CHROMIUM_PATH = resolveOutput(config, [], env.chromiumPath);
  if (env.jpeg) process.env.UNICODE_CDP_JPEG = '1';
  else if (process.env.UNICODE_CDP_JPEG === '1') delete process.env.UNICODE_CDP_JPEG;
  if (env.cdpPipeline) process.env.UNICODE_CDP_PIPELINE = '1';
  else if (process.env.UNICODE_CDP_PIPELINE === '1') delete process.env.UNICODE_CDP_PIPELINE;
  const batch = Number(env.cdpBatch ?? 16);
  if (Number.isFinite(batch) && batch > 0) process.env.UNICODE_CDP_BATCH = String(Math.floor(batch));
  const capturers = Number(config?.collector?.capturers || 0);
  if (Number.isFinite(capturers) && capturers > 0) process.env.UNICODE_CAPTURERS = String(Math.floor(capturers));
  process.env.UNICODE_COMPUTE_MODE = normalizeComputeMode(env.computeMode);
  process.env.UNICODE_RESUME_POLICY = normalizeResumePolicy(config?.runtime?.resumePolicy);
  const encoderConcurrent = Number(env.encoderConcurrent || 0);
  if (Number.isFinite(encoderConcurrent) && encoderConcurrent > 0) {
    process.env.UNICODE_ENCODER_CONCURRENT = String(Math.floor(encoderConcurrent));
  }
  process.env.UNICODE_VIDEO_ENCODER = String(env.videoEncoder || 'libx264');
  return process.env;
}

export function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

let dataCache = null;
function unicodeData() {
  if (dataCache) return dataCache;
  const file = path.join(ROOT, 'unicode-data.js');
  const code = fs.readFileSync(file, 'utf8');
  const previous = globalThis.window;
  const local = {};
  globalThis.window = local;
  try {
    new Function(code)();
  } finally {
    globalThis.window = previous;
  }
  if (!local.UCDATA || !Array.isArray(local.UCDATA.B) || !Array.isArray(local.UCDATA.S)) {
    throw new Error('unicode-data.js did not expose UCDATA.B/UCDATA.S');
  }
  dataCache = local.UCDATA;
  return dataCache;
}

let assignedRangeCache = null;
function assignedRanges() {
  if (assignedRangeCache) return assignedRangeCache;
  const codePoints = unicodeData().D.map((row) => row[0]).sort((a, b) => a - b);
  const ranges = [];
  let start = null;
  let previous = null;
  for (const cp of codePoints) {
    if (start === null) { start = cp; previous = cp; continue; }
    if (cp === previous + 1) { previous = cp; continue; }
    ranges.push({ start, end: previous });
    start = cp;
    previous = cp;
  }
  if (start !== null) ranges.push({ start, end: previous });
  assignedRangeCache = mergeRanges(ranges);
  return assignedRangeCache;
}

export function linkCollectorOutput(config) {
  const mainVideo = config?.collector?.output;
  if (mainVideo && config?.compositor) config.compositor.video = mainVideo;
  return config;
}

export function loadConfig(file) {
  if (!file || file === 'true') {
    const config = merge(DEFAULT_CONFIG, {});
    config.video.tool = FIXED_TOOL;
    config.video.repo = FIXED_TOOL_REPO;
    linkCollectorOutput(config);
    try {
      config.video.runtime = autoRuntime(config);
    } catch {
      config.video.runtime = 'AUTO';
    }
    return config;
  }
  const target = resolvePath(String(file));
  if (!fs.existsSync(target)) throw new Error('config not found: ' + target);
  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(target, 'utf8'));
  } catch (error) {
    throw new Error('invalid JSON in ' + target + ': ' + error.message);
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('config must be a JSON object: ' + target);
  }
  const config = merge(DEFAULT_CONFIG, parsed);
  config.video.tool = FIXED_TOOL;
  config.video.repo = FIXED_TOOL_REPO;
  config.environment.computeMode = normalizeComputeMode(config.environment?.computeMode);
  config.runtime.resumePolicy = normalizeResumePolicy(config.runtime?.resumePolicy);
  linkCollectorOutput(config);
  try {
    config.video.runtime = autoRuntime(config);
  } catch {
    config.video.runtime = 'AUTO';
  }
  return config;
}

export function loadConfigFromArg(argv) {
  return loadConfig(arg(argv, 'config', null));
}

export function parseCodePoint(value) {
  const raw = String(value ?? '').trim().toUpperCase().replace(/^U\+/, '').replace(/^0X/, '');
  if (!/^[0-9A-F]+$/.test(raw)) throw new Error('invalid code point: ' + value);
  const cp = parseInt(raw, 16);
  if (!Number.isInteger(cp) || cp < 0 || cp > MAX_CODE_POINT) throw new Error('code point out of range: ' + value);
  return cp;
}

export function parseRangeSpec(spec) {
  if (spec && typeof spec === 'object') {
    const start = parseCodePoint(spec.start);
    const end = parseCodePoint(spec.end ?? spec.start);
    if (start > end) throw new Error('range start is after end: ' + JSON.stringify(spec));
    return { start, end };
  }
  const raw = String(spec ?? '').trim();
  if (!raw) throw new Error('empty range');
  const parts = raw.split(/\.\.|-|–|~/).map((part) => part.trim()).filter(Boolean);
  if (parts.length === 1) {
    const cp = parseCodePoint(parts[0]);
    return { start: cp, end: cp };
  }
  if (parts.length !== 2) throw new Error('invalid range: ' + raw);
  const start = parseCodePoint(parts[0]);
  const end = parseCodePoint(parts[1]);
  if (start > end) throw new Error('range start is after end: ' + raw);
  return { start, end };
}

export function mergeRanges(list) {
  const clean = list
    .filter(Boolean)
    .map((range) => ({
      start: Math.max(0, Math.min(MAX_CODE_POINT, range.start)),
      end: Math.max(0, Math.min(MAX_CODE_POINT, range.end))
    }))
    .filter((range) => range.start <= range.end);
  clean.sort((a, b) => a.start - b.start || a.end - b.end);
  const out = [];
  for (const range of clean) {
    const last = out[out.length - 1];
    if (last && range.start <= last.end + 1) last.end = Math.max(last.end, range.end);
    else out.push({ start: range.start, end: range.end });
  }
  return out;
}

export function intersectRanges(left, right) {
  const out = [];
  for (const a of left) {
    for (const b of right) {
      const start = Math.max(a.start, b.start);
      const end = Math.min(a.end, b.end);
      if (start <= end) out.push({ start, end });
    }
  }
  return mergeRanges(out);
}

export function excludePua(ranges) {
  return intersectRanges(ranges, NON_PUA_RANGES);
}

export function resolveRanges(config) {
  const selection = config.selection || {};
  const mode = selection.mode || (Array.isArray(selection.ranges) ? 'ranges' : 'all');
  let list = [];
  if (mode === 'all') {
    list = [{ start: 0, end: MAX_CODE_POINT }];
  } else if (mode === 'nonPua') {
    list = NON_PUA_RANGES.map((range) => ({ ...range }));
  } else if (mode === 'blocks' || mode === 'mixed') {
    const { S, B } = unicodeData();
    const byName = new Map(B.map(([first, last, index]) => [S[index], { start: first, end: last }]));
    const wanted = Array.isArray(selection.blocks) ? selection.blocks : [];
    for (const name of wanted) {
      const found = byName.get(name);
      if (!found) throw new Error('unknown Unicode block: ' + name);
      list.push({ ...found });
    }
    if (mode === 'mixed' && Array.isArray(selection.ranges)) list.push(...selection.ranges.map(parseRangeSpec));
  } else if (mode === 'ranges') {
    const specs = Array.isArray(selection.ranges) ? selection.ranges : [];
    if (!specs.length) throw new Error('selection.mode is ranges but selection.ranges is empty');
    list = specs.map(parseRangeSpec);
  } else {
    throw new Error('unknown selection.mode: ' + mode);
  }
  const merged = intersectRanges(mergeRanges(list), assignedRanges());
  if (!merged.length) throw new Error('selection resolved to no assigned code points');
  return merged;
}

export function rangeCount(ranges) {
  return ranges.reduce((total, range) => total + range.end - range.start + 1, 0);
}

export function formatCodePoint(cp, minDigits = 4) {
  const digits = Math.max(minDigits, cp > 0xFFFF ? 5 : 4);
  return 'U+' + cp.toString(16).toUpperCase().padStart(digits, '0');
}

export function formatRanges(ranges, limit = 4) {
  const shown = ranges.slice(0, limit).map((range) =>
    formatCodePoint(range.start) + (range.start === range.end ? '' : '-' + formatCodePoint(range.end))
  );
  if (ranges.length > limit) shown.push('+' + (ranges.length - limit) + ' more');
  return shown.join(' / ');
}

export function segmentsFromRanges(ranges, batch) {
  const size = Math.max(1, Number(batch) || 6000);
  const out = [];
  for (const range of ranges) {
    for (let start = range.start; start <= range.end; start += size) {
      const end = Math.min(range.end + 1, start + size);
      out.push({ start, count: end - start });
    }
  }
  return out;
}

export function validateConfig(config, ranges = resolveRanges(config)) {
  const errors = [];
  const c = config.collector || {};
  const io = config.introOutro || {};
  const checkNumber = (value, name, min, max) => {
    const n = Number(value);
    if (!Number.isFinite(n) || n < min || n > max) errors.push(`${name} must be between ${min} and ${max}`);
  };
  checkNumber(c.fps, 'collector.fps', 1, 60);
  checkNumber(c.batch, 'collector.batch', 1, MAX_CODE_POINT + 1);
  checkNumber(c.shards, 'collector.shards', 0, 64);
  checkNumber(c.parallel, 'collector.parallel', 1, 64);
  checkNumber(c.capturers ?? 0, 'collector.capturers', 0, 16);
  checkNumber(c.staggerSec, 'collector.staggerSec', 0, 3600);
  checkNumber(c.needMb, 'collector.needMb', -1, 1048576);
  checkNumber(c.crf, 'collector.crf', 0, 51);
  const env = config.environment || {};
  checkNumber(env.cdpBatch, 'environment.cdpBatch', 1, 256);
  checkNumber(env.threads, 'environment.threads', 1, 64);
  checkNumber(env.encoderConcurrent, 'environment.encoderConcurrent', 0, 8);
  checkNumber(io.introFrames, 'introOutro.introFrames', 0, 100000);
  checkNumber(io.outroFrames, 'introOutro.outroFrames', 0, 100000);
  if (!ranges.length) errors.push('selection resolved to no code points');
  if (rangeCount(ranges) > MAX_CODE_POINT + 1) errors.push('selection exceeds the Unicode code point space');
  for (const key of ['output', 'out', 'preset']) {
    if (typeof c[key] !== 'string' || !c[key].trim()) errors.push('collector.' + key + ' must be a non-empty string');
  }
  const mx = config.compositor || {};
  for (const key of ['intro', 'outro', 'video', 'bgm', 'output']) {
    if (typeof mx[key] !== 'string' || !mx[key].trim()) errors.push('compositor.' + key + ' must be a non-empty string');
  }
  if (mx.segmentMaxHours !== undefined && mx.segmentMaxHours !== null && mx.segmentMaxHours !== '') {
    const hours = Number(mx.segmentMaxHours);
    if (!Number.isFinite(hours) || hours < 0 || hours > 24) errors.push('compositor.segmentMaxHours must be between 0 and 24 (0 disables splitting)');
  }
  if (mx.segmentOutput !== undefined && mx.segmentOutput !== null && typeof mx.segmentOutput !== 'string') {
    errors.push('compositor.segmentOutput must be a string');
  }
  const paths = config.paths || {};
  if (paths.outputRoot !== undefined && paths.outputRoot !== null && typeof paths.outputRoot !== 'string') {
    errors.push('paths.outputRoot must be a string');
  }
  const runtime = config.runtime || {};
  if (runtime.resume !== undefined && typeof runtime.resume !== 'boolean') errors.push('runtime.resume must be a boolean');
  if (runtime.gcOnSwitch !== undefined && typeof runtime.gcOnSwitch !== 'boolean') errors.push('runtime.gcOnSwitch must be a boolean');
  if (runtime.calibrate !== undefined && typeof runtime.calibrate !== 'boolean') errors.push('runtime.calibrate must be a boolean');
  if (runtime.governor !== undefined && typeof runtime.governor !== 'boolean') errors.push('runtime.governor must be a boolean');
  for (const key of ['governorCooldownMs', 'governorMaxWorkers', 'governorMaxEncoders', 'governorMaxThreads']) {
    if (runtime[key] === undefined) continue;
    const n = Number(runtime[key]);
    if (!Number.isFinite(n) || n < 0) errors.push('runtime.' + key + ' must be a non-negative number');
  }
  if (errors.length) throw new Error('invalid config:\n  - ' + errors.join('\n  - '));
  return config;
}

export function parseSlides(value) {
  if (Array.isArray(value)) {
    return value.map((row) => {
      if (Array.isArray(row) && row.length >= 2) return [String(row[0]), String(row[1])];
      if (row && typeof row === 'object') return [String(row.label || 'SLIDE'), String(row.text ?? row.value ?? '')];
      return null;
    }).filter((row) => row && row[0] && row[1]);
  }
  return String(value || '').split(/\r?\n/).map((line) => {
    const raw = line.trim();
    if (!raw || raw[0] === '#') return null;
    const at = raw.indexOf('|');
    const label = at < 0 ? 'SLIDE' : raw.slice(0, at).trim().toUpperCase();
    const text = at < 0 ? raw : raw.slice(at + 1).trim();
    return label && text ? [label, text] : null;
  }).filter(Boolean);
}

export function runtimeLabel(frames, fps) {
  const rate = Math.max(1, Number(fps) || 1);
  const tenths = Math.max(0, Math.round((Math.max(0, Number(frames) || 0) / rate) * 10));
  const h = Math.floor(tenths / 36000);
  const m = Math.floor((tenths % 36000) / 600);
  const s = Math.floor((tenths % 600) / 10);
  const d = tenths % 10;
  return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${d}`;
}

export function autoRuntime(config, ranges = resolveRanges(config)) {
  const io = config.introOutro || {};
  const intro = Math.max(0, Number(io.introFrames) || 0);
  const outro = Math.max(0, Number(io.outroFrames) || 0);
  const frames = rangeCount(ranges) + intro + outro;
  return runtimeLabel(frames, config.collector?.fps);
}
