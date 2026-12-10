#!/usr/bin/env node
// Cross-platform render control GUI. Node-only, no framework and no extra deps.
// Serves the repository and exposes a small API for one-at-a-time render tasks.
import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { promisify } from 'node:util';
import {
  ROOT,
  loadConfig,
  loadConfigFromArg,
  resolveRanges,
  validateConfig,
  resolveOutput,
  applyEnvironment,
  normalizeResumePolicy,
  normalizeComputeMode,
  rangeCount,
  segmentsFromRanges
} from './video-config.mjs';
import {
  taskId,
  taskLockPath,
  readState,
  writeState,
  initState,
  updateState,
  cleanupTemp,
  preflight,
  autoTune,
  COMPUTE_MODE_INFO,
  buildRenderPlan,
  estimateStorage,
  estimateEta,
  tailFile,
  isAlive,
  killProcessTree,
  invalidateSegment,
  readStaleSegments,
  resumeDecision,
  outputCollisions,
  removeOutputCollisions,
  clearRenderControl,
  readRenderControl,
  writeRenderControl,
  environmentReport
} from './render-runtime.mjs';

const execFileAsync = promisify(execFile);
const argv = process.argv.slice(2);
function option(name, fallback) {
  const i = argv.indexOf(name);
  if (i < 0 || !argv[i + 1] || argv[i + 1].startsWith('--')) return fallback;
  return argv[i + 1];
}
const PORT = Number(option('--port', process.env.UNICODE_GUI_PORT || 8787)) || 8787;
const BIND = option('--bind', process.env.UNICODE_GUI_BIND || '127.0.0.1');

if (argv.includes('--preflight')) {
  console.log(JSON.stringify(preflight(), null, 2));
  process.exit(0);
}

let current = null;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.mp4': 'video/mp4',
  '.mp3': 'audio/mpeg'
};

const V = (name, type = 'value') => ({ name, type });
const F = (name) => ({ name, type: 'flag' });
const CLI_COMMANDS = {
  'render-video': {
    script: 'tools/render-video.mjs',
    label: 'FULL PIPELINE',
    options: [V('config'), V('out-root'), V('out'), V('output'), V('fps', 'number'), V('batch', 'number'),
      V('capturers', 'number'), F('dry-run'), F('skip-collector'), F('skip-intro'), F('skip-mux'), F('skip-split'),
      F('skip-glyph-check'), F('no-resume'), F('resume')]
  },
  'capture-unicode': {
    script: 'tools/capture-unicode.mjs',
    label: 'FRAME CAPTURE',
    subcommands: ['sample', 'segment', 'all', 'concat', 'probe', 'watch'],
    options: [V('config'), V('out-root'), V('out'), V('output'), V('fps', 'number'), V('crf', 'number'),
      V('preset'), V('batch', 'number'), V('max', 'number'), V('shards', 'number'), V('shard', 'number'),
      V('capturers', 'number'), V('start', 'number'), V('count', 'number'), V('interval', 'number'), F('no-concat'), F('capture-only'),
      F('keep-frames'), F('no-resume')]
  },
  'supervise-render': {
    script: 'tools/supervise-render.mjs',
    label: 'SHARD SUPERVISOR',
    options: [V('config'), V('out-root'), V('out'), V('output'), V('fps', 'number'), V('batch', 'number'),
      V('shards', 'number'), V('capturers', 'number'), V('parallel', 'number'), V('stagger', 'number'), V('need-mb'), V('target', 'number')]
  },
  'capture-intro-outro': {
    script: 'tools/capture-intro-outro.mjs',
    label: 'INTRO / OUTRO',
    options: [V('config'), V('out-root'), V('intro'), V('outro'), F('nopua'), F('dry-run')]
  },
  'mux-video': {
    script: 'tools/mux-video.mjs',
    label: 'AUDIO + VIDEO MUX',
    options: [V('config'), V('out-root'), V('intro'), V('outro'), V('video'), V('bgm'), V('output'), V('list'),
      F('no-audio'), F('aac'), F('nopua')]
  },
  'split-video': {
    script: 'tools/split-video.mjs',
    label: 'FINAL SPLIT',
    options: [V('config'), V('out-root'), V('input'), V('output'), V('max-hours', 'number'),
      V('segment-seconds', 'number'), F('dry-run')]
  },
  'encode-frames': {
    script: 'tools/encode-frames.mjs',
    label: 'FRAME RECOVERY ENCODER',
    positional: { name: 'out', default: 'build' },
    options: []
  },
  'quality-audit': {
    script: 'tools/quality-audit.mjs',
    label: 'QUALITY AUDIT',
    subcommands: ['glyphs', 'frames'],
    options: [V('config'), V('out-root'), V('video'), V('fps', 'number'), V('intro-frames', 'number'),
      V('crop'), V('scale'), F('allow-missing'), F('allow-blank')]
  },
  'notesfix-capture': {
    script: 'tools/notesfix-capture.mjs',
    label: 'NOTES FRAME PATCH',
    options: [V('config'), V('old-root'), V('new-root'), V('list'), V('cps'), V('limit', 'number'),
      F('extract-frames'), F('capture-only')]
  }
};

function formatCliCommand(args) {
  return args.map((part) => /\s/.test(part) ? JSON.stringify(part) : part).join(' ');
}

function buildCliCommand(body) {
  const entry = CLI_COMMANDS[body.command];
  if (!entry) throw Object.assign(new Error('unknown CLI command: ' + body.command), { status: 400 });
  const args = [process.execPath, path.join(ROOT, entry.script)];
  if (entry.subcommands) {
    if (!entry.subcommands.includes(body.subcommand)) throw Object.assign(new Error('unknown subcommand: ' + body.subcommand), { status: 400 });
    args.push(body.subcommand);
  }
  if (entry.positional) {
    const value = body.positional?.[entry.positional.name] ?? body.args?.[entry.positional.name];
    args.push(String(value || entry.positional.default));
  }
  const values = body.args || {};
  for (const opt of entry.options) {
    const value = values[opt.name];
    if (value === undefined || value === null || value === '') continue;
    if (opt.type === 'flag') {
      if (value === true || value === 'true' || value === 1 || value === '1') args.push('--' + opt.name);
    } else {
      args.push('--' + opt.name, String(value));
    }
  }
  return args;
}

function cliTaskId(outRoot, args) {
  return crypto.createHash('sha256').update(outRoot + '\0' + args.join('\0')).digest('hex').slice(0, 16);
}

function sendJson(res, status, body) {
  const text = JSON.stringify(body, null, 2) + '\n';
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(text),
    'Cache-Control': 'no-store'
  });
  res.end(text);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > 16 * 1024 * 1024) { reject(new Error('request too large')); req.destroy(); return; }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

async function jsonBody(req) {
  const text = await readBody(req);
  if (!text.trim()) return {};
  try {
    const parsed = JSON.parse(text);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch (error) {
    throw new Error('invalid JSON body: ' + error.message);
  }
}

function resolveOutRoot(value) {
  const text = String(value || '').trim();
  if (!text) return ROOT;
  const target = text.startsWith('~')
    ? path.join(process.env.USERPROFILE || process.env.HOME || ROOT, text.slice(1).replace(/^[\\/]/, ''))
    : text;
  return path.isAbsolute(target) ? path.normalize(target) : path.resolve(ROOT, target);
}

function configPathFor(outRoot) {
  return path.join(outRoot, 'video-config.json');
}

function readManifestOutputs(outRoot) {
  const candidates = [outRoot, ROOT];
  for (const root of candidates) {
    if (!root) continue;
    try {
      const parsed = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8'));
      if (parsed && parsed.outputs && typeof parsed.outputs === 'object' && Object.keys(parsed.outputs).length) {
        const current = readState(outRoot);
        const outputs = {};
        for (const [key, value] of Object.entries(parsed.outputs)) {
          const values = Array.isArray(value) ? value : [value];
          const present = values.filter((item) => item && typeof item === 'object' &&
            item.path && fs.existsSync(item.path));
          if (!present.length) continue;
          outputs[key] = Array.isArray(value) ? present : present[0];
        }
        return {
          outputs,
          taskId: parsed.taskId || '',
          generatedAt: parsed.generatedAt || '',
          stale: !!(parsed.taskId && current?.taskId && parsed.taskId !== current.taskId)
        };
      }
    } catch {
      /* try the next manifest location */
    }
  }
  return { outputs: {}, taskId: '', generatedAt: '', stale: false };
}

function psLiteral(value) {
  return "'" + String(value || '').replace(/'/g, "''") + "'";
}

async function localIdentity() {
  const envAuthor = String(process.env.UNICODE_SHOW_AUTHOR || '').trim();
  const envRepo = String(process.env.UNICODE_SHOW_REPO || process.env.GITHUB_REPOSITORY || '').trim();
  let gitAuthor = '';
  try {
    const { stdout } = await execFileAsync('git', ['config', 'user.name'], { windowsHide: true, timeout: 5000 });
    gitAuthor = String(stdout || '').trim();
  } catch { /* git identity is optional */ }
  let repo = envRepo;
  if (!repo) {
    try {
      const gitConfig = fs.readFileSync(path.join(ROOT, '.git', 'config'), 'utf8');
      const match = /\[remote\s+"origin"\][\s\S]*?url\s*=\s*(\S+)/i.exec(gitConfig);
      if (match) repo = match[1];
    } catch { /* repository identity is optional */ }
  }
  if (repo) {
    repo = repo
      .replace(/^git@github\.com:/i, 'https://github.com/')
      .replace(/^git@([^:]+):/i, 'https://$1/')
      .replace(/\.git$/i, '')
      .replace(/^https?:\/\//i, '');
  }
  return {
    author: envAuthor || gitAuthor || os.userInfo?.().username || '',
    repo,
    source: envAuthor || envRepo ? 'ENV' : gitAuthor ? 'GIT' : 'LOCAL'
  };
}

async function pickOutputFile(body = {}) {
  const current = String(body.current || '').trim();
  let initialDir = ROOT;
  if (current) {
    const candidate = fs.existsSync(current) && fs.statSync(current).isDirectory() ? current : path.dirname(current);
    if (fs.existsSync(candidate) && fs.statSync(candidate).isDirectory()) initialDir = candidate;
  }
  const script = [
    'Add-Type -AssemblyName System.Windows.Forms',
    '$dialog = New-Object System.Windows.Forms.SaveFileDialog',
    "$dialog.Title = 'Select final video output'",
    "$dialog.Filter = 'MP4 video (*.mp4)|*.mp4|All files (*.*)|*.*'",
    "$dialog.FileName = 'unicode-final-atlas.mp4'",
    '$dialog.InitialDirectory = ' + psLiteral(initialDir),
    'if ($dialog.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) { [Console]::Write($dialog.FileName) } else { exit 2 }'
  ].join('\n');
  try {
    const { stdout } = await execFileAsync(
      'powershell.exe',
      ['-NoProfile', '-STA', '-Command', script],
      { windowsHide: true, timeout: 120000 }
    );
    const selected = String(stdout || '').trim();
    if (!selected) throw new Error('save dialog returned an empty path');
    return { cancelled: false, path: selected, dir: path.dirname(selected), name: path.basename(selected) };
  } catch (error) {
    const message = String(error?.message || error);
    if (Number(error?.code) === 2 || /exit code 2/i.test(message)) return { cancelled: true };
    throw new Error('native save dialog failed: ' + message);
  }
}

async function pickOutputDir(body = {}) {
  const current = String(body.current || '').trim();
  let initialDir = ROOT;
  if (current) {
    const candidate = fs.existsSync(current) && fs.statSync(current).isDirectory() ? current : path.dirname(current);
    if (fs.existsSync(candidate) && fs.statSync(candidate).isDirectory()) initialDir = candidate;
  }
  const script = [
    'Add-Type -AssemblyName System.Windows.Forms',
    '$dialog = New-Object System.Windows.Forms.FolderBrowserDialog',
    "$dialog.Description = 'Select output directory'",
    '$dialog.SelectedPath = ' + psLiteral(initialDir),
    'if ($dialog.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) { [Console]::Write($dialog.SelectedPath) } else { exit 2 }'
  ].join('\n');
  try {
    const { stdout } = await execFileAsync(
      'powershell.exe',
      ['-NoProfile', '-STA', '-Command', script],
      { windowsHide: false, timeout: 120000 }
    );
    const selected = String(stdout || '').trim();
    if (!selected) throw new Error('folder dialog returned an empty path');
    return { cancelled: false, path: selected };
  } catch (error) {
    const message = String(error?.message || error);
    if (Number(error?.code) === 2 || /exit code 2/i.test(message)) return { cancelled: true };
    throw new Error('native folder dialog failed: ' + message);
  }
}


function spawnDetached(command, args, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: 'ignore', detached: true, windowsHide: true, ...options });
    let settled = false;
    child.once('error', (error) => {
      if (settled) return;
      settled = true;
      reject(error);
    });
    child.once('spawn', () => {
      if (settled) return;
      settled = true;
      child.unref();
      resolve();
    });
  });
}

async function openOutputPath(body = {}) {
  const target = path.resolve(String(body.path || '').trim());
  if (!target) throw new Error('no path supplied');
  if (!/\.(mp4|m4v|mov|mkv|webm)$/i.test(target)) throw new Error('only video files can be opened');
  if (!fs.existsSync(target) || !fs.statSync(target).isFile()) throw new Error('video file not found: ' + target);
  if (body.folder === true) {
    const folder = path.dirname(target);
    if (!fs.existsSync(folder) || !fs.statSync(folder).isDirectory()) throw new Error('output folder not found: ' + folder);
    if (process.platform === 'win32') {
      try { await spawnDetached('explorer.exe', [folder], { windowsHide:false }); }
      catch (error) { throw new Error('failed to open output folder: ' + (error?.message || error)); }
    } else if (process.platform === 'darwin') {
      await execFileAsync('open', [folder], { timeout: 10000 });
    } else {
      await execFileAsync('xdg-open', [folder], { timeout: 10000 });
    }
    return { opened: true, folder, path: target };
  }
  if (process.platform === 'win32') {
    try {
      // explorer.exe exits with status 1 after a successful /select launch, so
      // treat a successful spawn as the completion signal instead of its exit code.
      await spawnDetached('explorer.exe', ['/select,' + target], { windowsHide:false });
    } catch (error) {
      throw new Error('failed to reveal video in file manager: ' + (error?.message || error));
    }
  } else if (process.platform === 'darwin') {
    await execFileAsync('open', ['-R', target], { timeout: 10000 });
  } else {
    await execFileAsync('xdg-open', [path.dirname(target)], { timeout: 10000 });
  }
  return { opened: true, path: target };
}

function stateResponse(outRoot) {
  const state = readState(outRoot) || { status: 'idle', taskId: '', outRoot };
  const lock = JSON.parse((() => { try { return fs.readFileSync(taskLockPath(outRoot), 'utf8'); } catch { return '{}'; } })());
  const alive = !!current && current.outRoot === outRoot && isAlive(current.pid);
  const lockAlive = !!(lock?.pid && isAlive(lock.pid));
  const running = alive || lockAlive;
  const visibleState = state.status === 'running' && !running
    ? { ...state, status: 'interrupted', message: state.message ? state.message + ' (process gone)' : 'render process gone' }
    : state;
  const configFile = configPathFor(outRoot);
  const config = fs.existsSync(configFile) ? loadConfig(configFile) : null;
  return {
    state: visibleState,
    running,
    currentPid: alive ? current.pid : null,
    lockPid: lock?.pid || null,
    staleSegments: readStaleSegments(outRoot),
    eta: estimateEta(visibleState),
    storage: config ? estimateStorage(config, outRoot) : null,
    log: tailFile(state.logPath || path.join(outRoot, 'render.log'), 120),
    manifest: readManifestOutputs(outRoot)
  };
}

function stopCurrent(reason = 'interrupted') {
  if (!current) return false;
  const { pid, outRoot } = current;
  killProcessTree(pid, 'SIGTERM');
  const state = readState(outRoot);
  if (state && state.status === 'running') {
    updateState(outRoot, {
      status: reason,
      stage: reason,
      message: 'render ' + reason + ' by user',
      pid: null
    });
  }
  current = null;
  return true;
}

const MIN_TOTAL_MB = 4096;
const MIN_CPUS = 2;
const ENV_KEYS = ['FFMPEG', 'FFPROBE', 'UNICODE_CHROMIUM_PATH', 'UNICODE_CDP_JPEG', 'UNICODE_CDP_PIPELINE', 'UNICODE_CDP_BATCH', 'UNICODE_CAPTURERS'];

function withConfigEnv(config, fn) {
  const saved = Object.fromEntries(ENV_KEYS.map((key) => [key, process.env[key]]));
  try {
    applyEnvironment(config || {});
    return fn();
  } finally {
    for (const key of ENV_KEYS) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
  }
}

function guardEnvironment(config, checkBinaries = true) {
  const info = withConfigEnv(config || {}, preflight);
  if (info.ffmpeg?.bin) process.env.FFMPEG = info.ffmpeg.bin;
  if (info.ffprobe?.bin) process.env.FFPROBE = info.ffprobe.bin;
  const problems = [];
  if ((Number(info.totalMB) || 0) < MIN_TOTAL_MB) problems.push('RAM ' + (Number(info.totalMB) || 0) + ' MB < 4096 MB');
  if ((Number(info.cpus) || 0) < MIN_CPUS) problems.push('CPU ' + (Number(info.cpus) || 0) + ' < 2 cores');
  if (checkBinaries && !info.playwright) problems.push('PLAYWRIGHT MISSING');
  if (checkBinaries && !info.ffmpeg) problems.push('FFMPEG MISSING');
  if (checkBinaries && !info.ffprobe) problems.push('FFPROBE MISSING');
  for (const [name, ok] of Object.entries(info.fonts || {})) {
    if (!ok) problems.push('FONT MISSING: ' + name + ' / RUN npm run fonts');
  }
  if (problems.length) {
    throw Object.assign(new Error('UNSUPPORTED_ENVIRONMENT: ' + problems.join(' · ')), { status: 409, info, problems });
  }
  return info;
}

function cliConfigFor(body, outRoot) {
  if (body.config) return body.config;
  const name = body.args?.config;
  if (name && name !== 'true') {
    const file = path.isAbsolute(String(name)) ? String(name) : path.resolve(ROOT, String(name));
    if (fs.existsSync(file)) return loadConfig(file);
  }
  return { paths: { outputRoot: outRoot } };
}

function assertSingleTask(outRoot, id, gcOnSwitch = true) {
  if (current && isAlive(current.pid)) {
    if (current.taskId === id && current.outRoot === outRoot) {
      throw Object.assign(new Error('TASK_ALREADY_RUNNING: same task is still active'), { status: 409 });
    }
    const previous = current;
    stopCurrent('interrupted');
    if (previous.config?.runtime?.gcOnSwitch !== false) cleanupTemp(previous.outRoot, { segments: true, frames: true, logs: false });
  }
  const lock = JSON.parse((() => { try { return fs.readFileSync(taskLockPath(outRoot), 'utf8'); } catch { return '{}'; } })());
  if (lock?.pid && isAlive(lock.pid)) {
    throw Object.assign(new Error('TASK_ALREADY_RUNNING: pid ' + lock.pid + ' is still active in ' + outRoot), { status: 409 });
  }
  const oldState = readState(outRoot);
  if (oldState && oldState.taskId !== id && gcOnSwitch !== false) {
    cleanupTemp(outRoot, { segments: true, frames: true, logs: false });
  }
}

function failureMessageFromLog(logPath, code) {
  const tail = tailFile(logPath, 80);
  const lines = tail.split('\n').map((line) => line.trim()).filter(Boolean);
  const fatal = lines.reverse().find((line) =>
    /^(GLYPH_COVERAGE_FAILED|REQUIRED FONTS MISSING|TASK_ALREADY_RUNNING|CONFIG_CHANGED|FATAL|[A-Z0-9_]+_FAILED\b)/.test(line));
  if (fatal && fatal.startsWith('GLYPH_COVERAGE_FAILED')) {
    let report = null;
    try {
      report = JSON.parse(fs.readFileSync(path.join(path.dirname(logPath), '.glyph-coverage.json'), 'utf8'));
    } catch {
      try {
        const blocks = tail.match(/\{[\s\S]*?"missingCount"\s*:\s*\d+[\s\S]*?\}/g) || [];
        report = JSON.parse(blocks[blocks.length - 1]);
      } catch { /* keep generic detail */ }
    }
    const missing = Array.isArray(report?.missing) ? report.missing : [];
    const count = Number(report?.missingCount) || missing.length;
    const detail = count
      ? missing.slice(0, 12).join(', ') + (count > missing.length ? ' +' + (count - missing.length) + ' MORE' : '')
      : 'no usable PDF glyph path';
    return 'GLYPH COVERAGE FAILED / ' + detail + ' / SEE render.log';
  }
  return fatal ? fatal.slice(0, 500) : 'command exited with ' + code;
}

function launchProcess({ outRoot, args, id, taskName, config, configFile = '', stage = 'starting', logName = 'render.log', message = 'task started', totalSegments = 0, framesTotal = 0, plan = null }) {
  const logPath = path.join(outRoot, logName);
  const fd = fs.openSync(logPath, 'a');
  const activePlan = plan || config.plan || null;
  const launchMessage = activePlan
    ? message + ' / ' + activePlan.capturer.capturers + ' WORKERS / ' + activePlan.merger.concurrent + ' ENCODERS'
    : message;
  initState(outRoot, config, ['--out-root', outRoot], {
    taskId: id,
    taskName,
    config: configFile,
    stage,
    totalSegments,
    framesTotal,
    capturers: activePlan?.capturer?.capturers || 0,
    compositors: activePlan?.merger?.concurrent || 0,
    logPath,
    pid: null,
    message: launchMessage,
    plan: activePlan
  });
  const child = spawn(args[0], args.slice(1), {
    cwd: ROOT,
    stdio: ['ignore', fd, fd],
    windowsHide: true,
    detached: process.platform !== 'win32'
  });
  current = {
    pid: child.pid,
    child,
    taskId: id,
    outRoot,
    config,
    configFile,
    startedAt: new Date().toISOString()
  };
  updateState(outRoot, { pid: child.pid, status: 'running', stage, message: launchMessage });
  child.on('close', (code) => {
    if (current?.child === child) current = null;
    try { fs.closeSync(fd); } catch { /* already closed */ }
    const latest = readState(outRoot);
    if (latest && latest.status === 'running') {
      const message = code === 0 ? 'command finished' : failureMessageFromLog(logPath, code);
      updateState(outRoot, {
        status: code === 0 ? 'done' : 'error',
        stage: code === 0 ? 'done' : 'error',
        pid: null,
        message
      });
    }
  });
  child.on('error', (error) => {
    updateState(outRoot, { status: 'error', stage: 'error', message: String(error.message || error) });
  });
  return { taskId: id, pid: child.pid, outRoot, configFile, logPath, plan: activePlan, totalSegments, framesTotal };
}

async function startTask(body) {
  const outRoot = resolveOutRoot(body.outRoot || body.config?.paths?.outputRoot || ROOT);
  fs.mkdirSync(outRoot, { recursive: true });
  const configFile = configPathFor(outRoot);
  const raw = body.config || {};
  raw.paths = { ...(raw.paths || {}), outputRoot: outRoot };
  const resumePolicy = normalizeResumePolicy(body.resumePolicy || raw.runtime?.resumePolicy);
  raw.runtime = {
    taskName: body.taskName || raw.runtime?.taskName || 'unicode-atlas',
    resumePolicy,
    resume: resumePolicy === 'clean' ? false : (body.resume !== false && raw.runtime?.resume !== false),
    gcOnSwitch: body.gcOnSwitch !== false && raw.runtime?.gcOnSwitch !== false
  };
  clearRenderControl(outRoot);
  if (resumePolicy === 'clean') {
    cleanupTemp(outRoot, { frames: true, segments: true, logs: false });
  }
  const removedOutputs = body.cleanOutputs ? removeOutputCollisions(outRoot, raw) : [];
  fs.writeFileSync(configFile, JSON.stringify(raw, null, 2) + '\n');
  const config = loadConfig(configFile);
  const ranges = resolveRanges(config);
  validateConfig(config, ranges);
  const totalSegments = segmentsFromRanges(ranges, config.collector.batch).length;
  const framesTotal = rangeCount(ranges);
  const envInfo = guardEnvironment(config);
  const plan = buildRenderPlan(config, envInfo);
  process.env.UNICODE_CAPTURERS = String(plan.capturer.parallel);
  process.env.UNICODE_ENCODER_CONCURRENT = String(plan.merger.concurrent);
  process.env.UNICODE_VIDEO_ENCODER = plan.merger.mode;
  process.env.UNICODE_COMPUTE_MODE = plan.compute.mode;
  const id = taskId(config, ['--out-root', outRoot]);
  assertSingleTask(outRoot, id, raw.runtime.gcOnSwitch);
  const launched = launchProcess({
    outRoot,
    args: [process.execPath, path.join(ROOT, 'tools', 'render-video.mjs'), '--config', configFile, '--out-root', outRoot],
    id,
    taskName: raw.runtime.taskName,
    config: { ...config, plan },
    configFile,
    stage: 'preflight',
    logName: 'render.log',
    message: 'render task started',
    totalSegments,
    framesTotal,
    plan
  });
  launched.removedOutputs = removedOutputs;
  return launched;
}

function startCli(body) {
  const outRoot = resolveOutRoot(body.outRoot || body.args?.['out-root'] || ROOT);
  fs.mkdirSync(outRoot, { recursive: true });
  const args = buildCliCommand(body);
  const id = cliTaskId(outRoot, args);
  const gcOnSwitch = body.gcOnSwitch !== false;
  const cliConfig = cliConfigFor(body, outRoot);
  const dryRun = body.args?.['dry-run'] === true || body.args?.['dry-run'] === 'true';
  guardEnvironment(cliConfig, !dryRun);
  assertSingleTask(outRoot, id, gcOnSwitch);
  const config = {
    paths: { outputRoot: outRoot },
    runtime: { taskName: body.taskName || 'cli-' + body.command, gcOnSwitch }
  };
  return launchProcess({
    outRoot,
    args,
    id,
    taskName: config.runtime.taskName,
    config,
    configFile: '',
    stage: 'cli:' + body.command,
    logName: 'cli-' + body.command + '.log',
    message: 'CLI ' + formatCliCommand(args)
  });
}

function serveStatic(req, res, pathname) {
  let rel = decodeURIComponent(pathname);
  if (rel === '/' || rel === '') rel = '/index.html';
  const target = path.resolve(ROOT, '.' + rel);
  if (target !== ROOT && !target.startsWith(ROOT + path.sep)) {
    res.writeHead(403); res.end('forbidden'); return;
  }
  let file = target;
  try {
    if (fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
  } catch {
    res.writeHead(404); res.end('not found'); return;
  }
  const ext = path.extname(file).toLowerCase();
  fs.readFile(file, (error, data) => {
    if (error) { res.writeHead(404); res.end('not found'); return; }
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Content-Length': data.length,
      'Cache-Control': 'no-store'
    });
    res.end(data);
  });
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    const pathname = url.pathname;

    if (req.method === 'GET' && pathname === '/api/preflight') {
      sendJson(res, 200, preflight());
      return;
    }
    if (req.method === 'GET' && pathname === '/api/render/modes') {
      sendJson(res, 200, { modes: COMPUTE_MODE_INFO });
      return;
    }
    if (req.method === 'GET' && pathname === '/api/render/state') {
      const outRoot = resolveOutRoot(url.searchParams.get('outRoot'));
      sendJson(res, 200, stateResponse(outRoot));
      return;
    }
    if (req.method === 'GET' && pathname === '/api/cli/options') {
      sendJson(res, 200, CLI_COMMANDS);
      return;
    }
    if (req.method === 'POST' && pathname === '/api/storage/estimate') {
      const body = await jsonBody(req);
      const outRoot = resolveOutRoot(body.outRoot || body.config?.paths?.outputRoot || ROOT);
      const config = body.config && Object.keys(body.config).length
        ? body.config
        : (fs.existsSync(configPathFor(outRoot)) ? loadConfig(configPathFor(outRoot)) : { paths: { outputRoot: outRoot } });
      sendJson(res, 200, estimateStorage(config, outRoot));
      return;
    }
    if (req.method === 'POST' && pathname === '/api/cli/preview') {
      const body = await jsonBody(req);
      const args = buildCliCommand(body);
      sendJson(res, 200, { args, command: formatCliCommand(args), taskId: cliTaskId(resolveOutRoot(body.outRoot), args) });
      return;
    }
    if (req.method === 'POST' && pathname === '/api/cli/run') {
      const body = await jsonBody(req);
      sendJson(res, 200, startCli(body));
      return;
    }
    if (req.method === 'POST' && pathname === '/api/render/inspect') {
      const body = await jsonBody(req);
      const outRoot = resolveOutRoot(body.outRoot || body.config?.paths?.outputRoot || ROOT);
      const config = body.config && Object.keys(body.config).length
        ? body.config
        : (fs.existsSync(configPathFor(outRoot)) ? loadConfig(configPathFor(outRoot)) : { paths: { outputRoot: outRoot } });
      sendJson(res, 200, resumeDecision(outRoot, config));
      return;
    }
    if (req.method === 'POST' && pathname === '/api/render/retune') {
      const body = await jsonBody(req);
      const outRoot = resolveOutRoot(body.outRoot || body.config?.paths?.outputRoot || ROOT);
      const configFile = configPathFor(outRoot);
      const config = body.config && Object.keys(body.config).length
        ? body.config
        : (fs.existsSync(configFile) ? loadConfig(configFile) : { paths: { outputRoot: outRoot } });
      if (body.computeMode) {
        config.environment = { ...(config.environment || {}), computeMode: normalizeComputeMode(body.computeMode) };
      }
      const plan = buildRenderPlan(config, preflight());
      const control = writeRenderControl(outRoot, {
        computeMode: plan.compute.mode,
        label: plan.compute.label,
        reasons: plan.compute.reasons,
        capturers: plan.capturer.capturers,
        shards: plan.capturer.shards,
        staggerSec: plan.capturer.staggerSec,
        encoderConcurrent: plan.merger.concurrent,
        threads: plan.merger.threads,
        videoEncoder: plan.merger.mode,
        requestedBy: 'gui'
      });
      updateState(outRoot, {
        message: 'RETUNE APPLIED / ' + plan.compute.label + ' / ' + plan.capturer.capturers + ' WORKERS / ' +
          plan.merger.concurrent + ' ENCODERS',
        capturers: plan.capturer.capturers,
        compositors: plan.merger.concurrent
      });
      sendJson(res, 200, { control, plan: { ...config, plan }, recommended: autoTune(preflight(), { config, outRoot }) });
      return;
    }
    if (req.method === 'POST' && pathname === '/api/render/freeze') {
      const body = await jsonBody(req);
      const outRoot = resolveOutRoot(body.outRoot || ROOT);
      const patch = {};
      if (typeof body.frozen === 'boolean') patch.frozen = body.frozen;
      if (Array.isArray(body.frozenShards)) {
        patch.frozenShards = body.frozenShards.map(Number).filter((n) => Number.isFinite(n) && n >= 0);
      }
      if (typeof body.autoFreeze === 'boolean') patch.autoFreeze = body.autoFreeze;
      if (body.freezeBelowMB != null && Number.isFinite(Number(body.freezeBelowMB))) {
        patch.freezeBelowMB = Math.max(512, Math.floor(Number(body.freezeBelowMB)));
      }
      const control = writeRenderControl(outRoot, patch);
      updateState(outRoot, {
        message: patch.frozen === true ? 'WORKERS FROZEN BY USER'
          : patch.frozen === false ? 'WORKERS THAWED BY USER' : 'FREEZE POLICY UPDATED'
      });
      sendJson(res, 200, { control });
      return;
    }
    if (req.method === 'POST' && pathname === '/api/render/plan') {
      const body = await jsonBody(req);
      const outRoot = resolveOutRoot(body.outRoot || body.config?.paths?.outputRoot || ROOT);
      const config = body.config && Object.keys(body.config).length ? body.config : loadConfig(configPathFor(outRoot));
      const info = preflight();
      const patch = autoTune(info, { config, outRoot });
      sendJson(res, 200, {
        modes: COMPUTE_MODE_INFO,
        plan: buildRenderPlan(config, info),
        recommended: patch
      });
      return;
    }
    if (req.method === 'POST' && pathname === '/api/render/environment') {
      const body = await jsonBody(req);
      const outRoot = resolveOutRoot(body.outRoot || body.config?.paths?.outputRoot || ROOT);
      const config = body.config && Object.keys(body.config).length
        ? body.config
        : (fs.existsSync(configPathFor(outRoot)) ? loadConfig(configPathFor(outRoot)) : { paths: { outputRoot: outRoot } });
      const info = preflight();
      const plan = buildRenderPlan(config, info);
      const control = readRenderControl(outRoot);
      let optional = null;
      try {
        const si = createRequire(path.join(ROOT, 'package.json'))('systeminformation');
        const [osInfo, cpuInfo, memInfo] = await Promise.all([si.osInfo(), si.cpu(), si.mem()]);
        optional = {
          os: osInfo?.distro || osInfo?.platform || null,
          release: osInfo?.release || null,
          cpuModel: [cpuInfo?.manufacturer, cpuInfo?.brand].filter(Boolean).join(' ') || null,
          physicalCores: cpuInfo?.physicalCores ?? null,
          totalMB: Math.round((Number(memInfo?.total) || 0) / 1048576),
          freeMB: Math.round((Number(memInfo?.available) || 0) / 1048576)
        };
      } catch { /* optional probe is advisory */ }
      sendJson(res, 200, environmentReport(info, plan, control, optional));
      return;
    }
    if (req.method === 'GET' && pathname === '/api/identity') {
      sendJson(res, 200, await localIdentity());
      return;
    }
    if (req.method === 'POST' && pathname === '/api/output/pick') {
      sendJson(res, 200, await pickOutputFile(await jsonBody(req)));
      return;
    }
    if (req.method === 'POST' && pathname === '/api/output/pick-dir') {
      sendJson(res, 200, await pickOutputDir(await jsonBody(req)));
      return;
    }
    if (req.method === 'POST' && pathname === '/api/output/open') {
      sendJson(res, 200, await openOutputPath(await jsonBody(req)));
      return;
    }
    if (req.method === 'POST' && pathname === '/api/render/start') {
      sendJson(res, 200, await startTask(await jsonBody(req)));
      return;
    }
    if (req.method === 'POST' && pathname === '/api/render/stop') {
      const body = await jsonBody(req);
      const stopped = stopCurrent('interrupted');
      if (body.outRoot) {
        const outRoot = resolveOutRoot(body.outRoot);
        updateState(outRoot, { status: 'interrupted', stage: 'interrupted', message: 'render interrupted by user', pid: null });
      }
      sendJson(res, 200, { stopped });
      return;
    }
    if (req.method === 'POST' && pathname === '/api/render/invalidate-segment') {
      const body = await jsonBody(req);
      const outRoot = resolveOutRoot(body.outRoot || current?.outRoot || ROOT);
      const lock = JSON.parse((() => { try { return fs.readFileSync(taskLockPath(outRoot), 'utf8'); } catch { return '{}'; } })());
      if (lock?.pid && isAlive(lock.pid)) {
        throw Object.assign(new Error('TASK_ALREADY_RUNNING: pid ' + lock.pid + ' is still active in ' + outRoot), { status: 409 });
      }
      const result = invalidateSegment(outRoot, body.segment || body.segmentName);
      sendJson(res, 200, result);
      return;
    }
    if (req.method === 'POST' && pathname === '/api/render/discard') {
      const body = await jsonBody(req);
      const outRoot = resolveOutRoot(body.outRoot || current?.outRoot || ROOT);
      if (current?.outRoot === outRoot) stopCurrent('interrupted');
      cleanupTemp(outRoot, { segments: true, frames: true, logs: false });
      writeState(outRoot, {
        ...(readState(outRoot) || {}),
        status: 'discarded',
        stage: 'discarded',
        message: 'task discarded, temporary data removed',
        doneSegments: 0,
        framesDone: 0,
        currentSegment: '',
        pid: null
      });
      sendJson(res, 200, { discarded: true, outRoot });
      return;
    }
    if (req.method === 'POST' && pathname === '/api/render/clean') {
      const body = await jsonBody(req);
      const outRoot = resolveOutRoot(body.outRoot || ROOT);
      if (current?.outRoot === outRoot) stopCurrent('interrupted');
      const result = cleanupTemp(outRoot, { segments: true, frames: true, logs: true });
      sendJson(res, 200, result);
      return;
    }
    if (req.method === 'GET' && pathname === '/api/render/gui-config') {
      const outRoot = resolveOutRoot(url.searchParams.get('outRoot'));
      const candidates = [configPathFor(outRoot), path.join(ROOT, 'video-config.json')];
      const found = candidates.find((file) => fs.existsSync(file));
      if (!found) { sendJson(res, 404, { error: 'no saved config' }); return; }
      sendJson(res, 200, { config: loadConfig(found), file: found });
      return;
    }
    if (pathname.startsWith('/api/')) {
      sendJson(res, 404, { error: 'unknown api' });
      return;
    }
    if (req.method === 'GET' || req.method === 'HEAD') serveStatic(req, res, pathname);
    else { res.writeHead(405); res.end('method not allowed'); }
  } catch (error) {
    const status = Number(error?.status) || 400;
    sendJson(res, status, { error: String(error.message || error) });
  }
});

server.listen(PORT, BIND, () => {
  console.log('UNICODE RENDER GUI');
  console.log('open http://' + BIND + ':' + PORT + '/video-config.html');
  console.log('out root default:', ROOT);
});

function shutdown() {
  stopCurrent('interrupted');
  server.close(() => process.exit(0));
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
