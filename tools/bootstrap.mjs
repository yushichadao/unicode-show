#!/usr/bin/env node
// Cross-project onboarding entry point: environment report, setup, launchers
// and optional full PDF glyph generation. Node built-ins only.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn, spawnSync } from 'node:child_process';
import { resolveBinary, clearBinaryCache } from './video-config.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const VENV_DIR = path.join(ROOT, '.venv');
const VENV_PY = process.platform === 'win32'
  ? path.join(VENV_DIR, 'Scripts', 'python.exe')
  : path.join(VENV_DIR, 'bin', 'python');

const argv = process.argv.slice(2);
const command = argv[0] || 'help';
const flags = new Set(argv.slice(1));
const dryRun = flags.has('--dry-run');
const noOpen = flags.has('--no-open');

function cmdText(commandName, args) {
  return [commandName, ...args]
    .map((part) => /\s/.test(String(part)) ? JSON.stringify(String(part)) : String(part))
    .join(' ');
}

function run(commandName, args, options = {}) {
  console.log('$ ' + cmdText(commandName, args));
  if (dryRun) return { status: 0, error: null, dryRun: true };
  const result = spawnSync(commandName, args, {
    cwd: ROOT,
    stdio: 'inherit',
    windowsHide: true,
    ...options
  });
  if (result.error) console.error('COMMAND FAILED: ' + result.error.message);
  return result;
}

function capture(commandName, args) {
  return spawnSync(commandName, args, {
    cwd: ROOT,
    encoding: 'utf8',
    windowsHide: true
  });
}

function commandAvailable(commandName, prefix = []) {
  const probe = capture(commandName, [...prefix, '--version']);
  return !probe.error && probe.status === 0;
}

function nodeMajor() {
  const match = /^v(\d+)/.exec(process.version);
  return match ? Number(match[1]) : 0;
}

function isPython3(commandName, prefix) {
  const probe = capture(commandName, [...prefix, '--version']);
  if (probe.error || probe.status !== 0) return false;
  return /Python\s+3\./.test(String(probe.stdout || '') + String(probe.stderr || ''));
}

function findPython() {
  const candidates = [
    ['python3', []],
    ['python', []],
    ['py', ['-3']]
  ];
  for (const [commandName, prefix] of candidates) {
    if (isPython3(commandName, prefix)) return { command: commandName, prefix };
  }
  return null;
}

function pythonVersionText() {
  const python = venvPython() || findPython();
  if (!python) return '';
  const result = capture(python.command, [...python.prefix, '--version']);
  return String(result.stdout || result.stderr || '').trim();
}

function npmCommand() {
  const cli = path.join(path.dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js');
  if (fs.existsSync(cli)) return { command: process.execPath, prefix: [cli] };
  return { command: process.platform === 'win32' ? 'npm.cmd' : 'npm', prefix: [] };
}

function npxCommand() {
  const cli = path.join(path.dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npx-cli.js');
  if (fs.existsSync(cli)) return { command: process.execPath, prefix: [cli] };
  return { command: process.platform === 'win32' ? 'npx.cmd' : 'npx', prefix: [] };
}

function npmAvailable() {
  const npm = npmCommand();
  if (npm.prefix.length) return true;
  const result = capture(npm.command, [...npm.prefix, '--version']);
  return !result.error && result.status === 0;
}

function venvPython() {
  return fs.existsSync(VENV_PY) ? { command: VENV_PY, prefix: [] } : null;
}

function pythonForScripts() {
  return venvPython() || findPython();
}

function binaryVersion(bin) {
  if (!bin) return '';
  const result = capture(bin, ['-version']);
  if (result.error || result.status !== 0) return '';
  return String(result.stdout || result.stderr || '').split(/\r?\n/)[0] || 'ok';
}

function ffmpegInfo() {
  const ffmpeg = resolveBinary(process.env.FFMPEG || 'ffmpeg', 'ffmpeg');
  const ffprobe = resolveBinary(process.env.FFPROBE || 'ffprobe', 'ffprobe');
  const ffmpegVersion = binaryVersion(ffmpeg);
  const ffprobeVersion = binaryVersion(ffprobe);
  return {
    ffmpeg,
    ffprobe,
    ffmpegVersion,
    ffprobeVersion,
    ready: !!(ffmpeg && ffprobe && ffmpegVersion && ffprobeVersion)
  };
}

function ffmpegReady() {
  return ffmpegInfo().ready;
}

function refreshWindowsPath() {
  if (process.platform !== 'win32') return;
  const script = [
    "$paths = @([Environment]::GetEnvironmentVariable('Path','Machine'), [Environment]::GetEnvironmentVariable('Path','User'));",
    "foreach ($p in $paths) { if ($p) { $p -split ';' } }"
  ].join(' ');
  const result = capture('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script]);
  if (result.error || result.status !== 0) return;
  const entries = String(result.stdout || '').split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const current = String(process.env.PATH || '').split(path.delimiter).filter(Boolean);
  process.env.PATH = Array.from(new Set([...current, ...entries])).join(path.delimiter);
}

async function playwrightReady() {
  try {
    const playwright = await import('playwright');
    const executable = playwright.chromium.executablePath();
    return !!executable && fs.existsSync(executable);
  } catch {
    return false;
  }
}

function dataReady() {
  return ['unicode-data.js', 'radical-data.js', 'chart-index.js']
    .every((name) => fs.existsSync(path.join(ROOT, name)));
}

const GLYPH_FILES = ['chart-glyphs-0.js', 'PressStart2P.woff2', 'pdf-unihaninfo.woff2', 'pdf-cjkradicals.woff2', 'pdf-sealradicals.woff2'];

function missingGlyphFiles() {
  return GLYPH_FILES.filter((name) => !fs.existsSync(path.join(ROOT, name)));
}

function glyphsReady() {
  return missingGlyphFiles().length === 0;
}

function pythonDepsReady() {
  const python = pythonForScripts();
  if (!python) return false;
  const result = capture(python.command, [...python.prefix, '-c', 'import fitz, fontTools, brotli; print("ok")']);
  return !result.error && result.status === 0;
}

function pythonInstallHint() {
  if (process.platform === 'win32') return 'Install Python 3.10+ from https://www.python.org/ and re-open the terminal.';
  if (process.platform === 'darwin') return 'Install Python 3 with: brew install python@3';
  return 'Install Python 3.10+ with your package manager, e.g. sudo apt install -y python3 python3-venv.';
}

function ffmpegInstallHint() {
  if (process.platform === 'win32') return 'winget install --id Gyan.FFmpeg -e   (or: choco install ffmpeg)';
  if (process.platform === 'darwin') return 'brew install ffmpeg';
  return 'sudo apt update && sudo apt install -y ffmpeg   (or: dnf install ffmpeg)';
}

function line(label, ok, detail) {
  console.log((ok ? '[OK]      ' : '[MISSING] ') + label + (detail ? ' -- ' + detail : ''));
}

async function report() {
  const pw = await playwrightReady();
  const ff = ffmpegInfo();
  console.log('ENVIRONMENT REPORT');
  line('Node.js 20+', nodeMajor() >= 20, process.version);
  line('npm', npmAvailable(), 'npm is required for setup');
  line('Python 3.10+', !!findPython() || !!venvPython(), pythonVersionText() || pythonInstallHint());
  line('Python glyph deps', pythonDepsReady(), 'node tools/bootstrap.mjs setup');
  line('ffmpeg / ffprobe', ff.ready, ff.ready
    ? path.basename(ff.ffmpeg) + ' + ' + path.basename(ff.ffprobe) + ' / ' + ff.ffmpegVersion
    : ffmpegInstallHint());
  if (ff.ready) {
    console.log('  ffmpeg:      ' + ff.ffmpeg);
    console.log('  ffprobe:     ' + ff.ffprobe);
  }
  line('Playwright Chromium', pw, 'npx playwright install chromium');
  line('Viewer data', dataReady(), 'npm run start:viewer will build the minimal data');
  line('Full PDF glyphs', glyphsReady(), 'npm run fonts');
  if (!ff.ready) console.log('MANUAL ACTION REQUIRED: run npm run setup, then re-run npm run doctor.');
}

async function ensureNodeModules() {
  if (fs.existsSync(path.join(ROOT, 'node_modules'))) return true;
  const npm = npmCommand();
  const result = run(npm.command, [...npm.prefix, 'ci']);
  return result.dryRun || result.status === 0;
}

async function ensurePlaywright() {
  if (await playwrightReady()) return true;
  const npx = npxCommand();
  const result = run(npx.command, [...npx.prefix, 'playwright', 'install', 'chromium']);
  return result.dryRun || result.status === 0;
}

async function ensurePythonVenv() {
  if (venvPython() || dryRun) return true;
  const python = findPython();
  if (!python) {
    console.error('PYTHON 3 NOT FOUND. ' + pythonInstallHint());
    return false;
  }
  const result = run(python.command, [...python.prefix, '-m', 'venv', VENV_DIR]);
  return result.dryRun || fs.existsSync(VENV_PY);
}

async function ensurePythonDeps() {
  if (!(await ensurePythonVenv())) return false;
  const python = pythonForScripts();
  if (!python && !dryRun) return false;
  const commandName = python ? python.command : 'python3';
  const prefix = python ? python.prefix : [];
  const result = run(commandName, [...prefix, '-m', 'pip', 'install', '-r', 'requirements.txt']);
  return result.dryRun || result.status === 0;
}

async function ensureFfmpeg() {
  console.log('STEP 4/4: FFMPEG / FFPROBE');
  console.log('  Purpose: ffmpeg encodes captured frames into videos; ffprobe verifies the results.');
  let info = ffmpegInfo();
  if (info.ready) {
    console.log('  Already ready: ' + info.ffmpeg + ' / ' + info.ffprobe);
    return true;
  }
  console.log('  Not found on PATH or in common install locations. Attempting a local package-manager install.');
  console.log('  Install command: ' + ffmpegInstallHint());
  if (dryRun) return true;
  if (process.platform === 'win32') {
    if (commandAvailable('winget')) {
      const result = run('winget', ['install', '--id', 'Gyan.FFmpeg', '-e',
        '--accept-source-agreements', '--accept-package-agreements', '--disable-interactivity']);
      if (result.status !== 0 && commandAvailable('choco')) run('choco', ['install', 'ffmpeg', '-y']);
    } else if (commandAvailable('choco')) {
      run('choco', ['install', 'ffmpeg', '-y']);
    } else {
      console.log('  No winget or choco available. Skipping automatic ffmpeg install.');
    }
  } else if (process.platform === 'darwin') {
    if (commandAvailable('brew')) run('brew', ['install', 'ffmpeg']);
    else console.log('  Homebrew not available. Skipping automatic ffmpeg install.');
  } else {
    if (commandAvailable('sudo')) {
      const result = run('sudo', ['apt-get', 'update']);
      if (result.status === 0) run('sudo', ['apt-get', 'install', '-y', 'ffmpeg']);
      else if (commandAvailable('apt-get')) run('apt-get', ['install', '-y', 'ffmpeg']);
    } else if (commandAvailable('apt-get')) {
      run('apt-get', ['install', '-y', 'ffmpeg']);
    } else {
      console.log('  No sudo/apt-get available. Skipping automatic ffmpeg install.');
    }
  }
  refreshWindowsPath();
  clearBinaryCache();
  info = ffmpegInfo();
  if (info.ready) {
    process.env.FFMPEG = info.ffmpeg;
    process.env.FFPROBE = info.ffprobe;
    console.log('  Installed and verified: ' + info.ffmpegVersion + ' / ' + info.ffprobeVersion);
    return true;
  }
  console.warn('  FFMPEG / FFPROBE NOT READY. Setup will finish with a warning; install manually before rendering: ' + ffmpegInstallHint());
  return true;
}

async function runPythonScript(script, args = []) {
  const python = pythonForScripts();
  if (!python && !dryRun) {
    console.error('PYTHON 3 NOT FOUND. ' + pythonInstallHint());
    return false;
  }
  const commandName = python ? python.command : 'python3';
  const prefix = python ? python.prefix : [];
  const result = run(commandName, [...prefix, path.join(ROOT, 'tools', script), ...args]);
  return result.dryRun || result.status === 0;
}

async function ensureMinimalData() {
  if (dataReady()) return true;
  if (!(await ensurePythonVenv())) return false;
  if (!(await runPythonScript('fetch-data.py', ['--skip-charts', '--skip-bgm']))) return false;
  if (!(await runPythonScript('build-unicode-data.py'))) return false;
  return dryRun || dataReady();
}

async function ensureFullGlyphs() {
  console.log('FULL GLYPH BUILD / STEP 1/5: NODE DEPENDENCIES');
  if (!(await ensureNodeModules())) return false;
  console.log('FULL GLYPH BUILD / STEP 2/5: PYTHON ENVIRONMENT');
  if (!(await ensurePythonDeps())) return false;
  console.log('FULL GLYPH BUILD / STEP 3/5: DOWNLOAD UCD, CODE CHARTS PDF AND BGM');
  if (!(await runPythonScript('fetch-data.py'))) return false;
  console.log('FULL GLYPH BUILD / STEP 4/5: BUILD UNICODE DATA');
  if (!(await runPythonScript('build-unicode-data.py'))) return false;
  console.log('FULL GLYPH BUILD / STEP 5/5: EXPORT PDF GLYPHS AND CHART NOTES');
  if (!(await runPythonScript('export-codecharts.py'))) return false;
  if (!(await runPythonScript('build-chart-notes.py'))) return false;
  if (!dryRun) {
    const missing = missingGlyphFiles();
    if (missing.length) {
      console.error('  ERROR: build finished but these files are missing: ' + missing.join(', '));
      return false;
    }
  }
  return true;
}

function openUrl(url) {
  if (noOpen || dryRun) return;
  try {
    let commandName;
    let args;
    if (process.platform === 'win32') {
      commandName = 'explorer.exe';
      args = [url];
    } else if (process.platform === 'darwin') {
      commandName = 'open';
      args = [url];
    } else {
      commandName = 'xdg-open';
      args = [url];
    }
    const child = spawn(commandName, args, { detached: true, stdio: 'ignore', windowsHide: true });
    child.on('error', () => {});
    child.unref();
  } catch { /* opening the browser is best-effort */ }
}

function startProcess(commandName, args, label) {
  if (dryRun) {
    console.log('[DRY RUN] would start ' + label + ': ' + cmdText(commandName, args));
    return null;
  }
  console.log('START ' + label);
  const child = spawn(commandName, args, {
    cwd: ROOT,
    stdio: 'inherit',
    windowsHide: true
  });
  child.on('error', (error) => console.error(label + ' FAILED: ' + error.message));
  return child;
}

function waitForChild(child) {
  return new Promise((resolve) => {
    if (!child) { resolve(0); return; }
    child.once('exit', (code, signal) => {
      if (signal) console.log('\n' + signal + ' received.');
      resolve(code == null ? 1 : code);
    });
  });
}

async function startViewer() {
  if (!(await ensureMinimalData())) return 1;
  const python = pythonForScripts();
  if (!python && !dryRun) return 1;
  const commandName = python ? python.command : 'python3';
  const prefix = python ? python.prefix : [];
  const child = startProcess(commandName, [...prefix, path.join(ROOT, 'tools', 'serve.py'), '--port', '8000'], 'VIEWER');
  console.log('VIEWER READY: http://127.0.0.1:8000/');
  openUrl('http://127.0.0.1:8000/');
  return waitForChild(child);
}

async function startGui() {
  if (!(await ensureNodeModules())) return 1;
  if (!(await ensurePlaywright())) console.warn('WARN: Playwright Chromium is not ready. The GUI still opens, but a real render can be refused.');
  if (!ffmpegReady()) console.warn('WARN: ffmpeg/ffprobe missing. ' + ffmpegInstallHint());
  const child = startProcess(process.execPath, [path.join(ROOT, 'tools', 'render-gui.mjs')], 'RENDER GUI');
  console.log('GUI READY: http://127.0.0.1:8787/video-config.html');
  openUrl('http://127.0.0.1:8787/video-config.html');
  return waitForChild(child);
}

async function startAll() {
  if (!(await ensureNodeModules())) return 1;
  if (!(await ensureMinimalData())) return 1;
  if (!(await ensurePlaywright())) console.warn('WARN: Playwright Chromium is not ready. The GUI still opens, but a real render can be refused.');
  if (!ffmpegReady()) console.warn('WARN: ffmpeg/ffprobe missing. ' + ffmpegInstallHint());
  const python = pythonForScripts();
  const pyCommand = python ? python.command : 'python3';
  const pyPrefix = python ? python.prefix : [];
  const viewer = startProcess(pyCommand, [...pyPrefix, path.join(ROOT, 'tools', 'serve.py'), '--port', '8000'], 'VIEWER');
  const gui = startProcess(process.execPath, [path.join(ROOT, 'tools', 'render-gui.mjs')], 'RENDER GUI');
  console.log('VIEWER READY: http://127.0.0.1:8000/');
  console.log('GUI READY: http://127.0.0.1:8787/video-config.html');
  openUrl('http://127.0.0.1:8000/');
  openUrl('http://127.0.0.1:8787/video-config.html');
  const children = [viewer, gui].filter(Boolean);
  let stopping = false;
  const stop = () => {
    if (stopping) return;
    stopping = true;
    for (const child of children) {
      try { child.kill('SIGTERM'); } catch { /* already gone */ }
    }
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  const code = await Promise.race(children.map(waitForChild));
  stop();
  return code == null ? 1 : code;
}

async function setup() {
  console.log('SETUP / REPAIR');
  console.log('WHAT THIS DOES: prepares the local tools needed by the viewer and the render GUI.');
  console.log('It does not render a video, generate glyphs from PDF, or upload anything.');
  if (nodeMajor() < 20) {
    console.error('NODE 20+ REQUIRED. Download: https://nodejs.org/');
    return 1;
  }
  console.log('STEP 1/4: NODE DEPENDENCIES');
  console.log('  Purpose: installs the Playwright library from package.json into node_modules.');
  if (!(await ensureNodeModules())) return 1;
  console.log('STEP 2/4: PLAYWRIGHT CHROMIUM');
  console.log('  Purpose: downloads the headless browser used to capture one frame per code point.');
  if (!(await ensurePlaywright())) console.warn('WARN: Playwright Chromium download failed. Run: npx playwright install chromium');
  console.log('STEP 3/4: PYTHON VENV + GLYPH DEPENDENCIES');
  console.log('  Purpose: creates .venv and installs fitz / fontTools / brotli from requirements.txt.');
  if (!(await ensurePythonDeps())) return 1;
  if (!(await ensureFfmpeg())) return 1;
  console.log('SETUP DONE. Run npm run doctor to review the final environment.');
  await report();
  return 0;
}

function help() {
  console.log('USAGE');
  console.log('  node tools/bootstrap.mjs doctor              read-only environment report');
  console.log('  node tools/bootstrap.mjs setup               install/repair npm, Chromium, Python deps, ffmpeg/ffprobe');
  console.log('  node tools/bootstrap.mjs viewer              start local viewer only');
  console.log('  node tools/bootstrap.mjs gui                 start render GUI only');
  console.log('  node tools/bootstrap.mjs all                 start viewer + render GUI');
  console.log('  node tools/bootstrap.mjs fonts               fetch PDF + generate full glyphs');
  console.log('OPTIONS');
  console.log('  --dry-run                                   print commands without executing');
  console.log('  --no-open                                   do not open a browser');
}

async function main() {
  switch (command) {
    case 'doctor':
    case 'check':
      await report();
      return 0;
    case 'setup':
      return setup();
    case 'viewer':
      return startViewer();
    case 'gui':
      return startGui();
    case 'all':
    case 'start':
      return startAll();
    case 'fonts':
    case 'full-glyphs': {
      console.log('FULL GLYPH BUILD / START');
      const ok = await ensureFullGlyphs();
      console.log(ok
        ? 'FULL GLYPH BUILD DONE. Run "npm run start:gui" for the render GUI or "npm run start:viewer" for the viewer.'
        : 'FULL GLYPH BUILD FAILED. See the error above.');
      return ok ? 0 : 1;
    }
    default:
      help();
      return 0;
  }
}

main().then((code) => { process.exitCode = code; }).catch((error) => {
  console.error('BOOTSTRAP FAILED: ' + (error && error.message ? error.message : String(error)));
  process.exitCode = 1;
});
