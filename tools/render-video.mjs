#!/usr/bin/env node
// One-command pipeline: collector -> intro/outro -> final mux, driven by video-config.json.
// Writes a machine-readable state file so the render GUI can show live progress.
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  HERE,
  ROOT,
  arg,
  hasArg,
  loadConfigFromArg,
  resolveRanges,
  resolveOutput,
  outputRootOf,
  applyEnvironment,
  validateConfig,
  segmentsFromRanges,
  rangeCount,
  formatRanges,
  normalizeResumePolicy
} from './video-config.mjs';
import {
  initState,
  updateState,
  scanSegments,
  preflight,
  buildRenderPlan,
  acquireTaskLock,
  releaseTaskLock,
  cleanupTemp,
  readState,
  taskId,
  writeRenderManifest,
  clearRenderControl
} from './render-runtime.mjs';

const argv = process.argv.slice(2);
const config = loadConfigFromArg(argv);
applyEnvironment(config);
const ranges = resolveRanges(config);
validateConfig(config, ranges);
const CONFIG_FILE = arg(argv, 'config', null);
const DRY_RUN = hasArg(argv, 'dry-run');
const OUT_ROOT = outputRootOf(config, argv);
const RESUME_POLICY = normalizeResumePolicy(config.runtime?.resumePolicy);
const LOG_PATH = path.join(OUT_ROOT, 'render.log');
const TOTAL_SEGMENTS = segmentsFromRanges(ranges, config.collector.batch).length;
const FRAMES_TOTAL = rangeCount(ranges);
if (!DRY_RUN) {
  clearRenderControl(OUT_ROOT);
  if (RESUME_POLICY === 'clean') cleanupTemp(OUT_ROOT, { frames: true, segments: true, logs: false });
  try {
    acquireTaskLock(OUT_ROOT, process.pid);
  } catch (error) {
    console.error(String(error.message || error));
    process.exit(2);
  }
}
const ENV_INFO = preflight();
const MISSING_FONTS = Object.entries(ENV_INFO.fonts || {}).filter(([, ok]) => !ok).map(([name]) => name);
const PLAN = buildRenderPlan(config, ENV_INFO);
process.env.UNICODE_CAPTURERS = String(PLAN.capturer.parallel);
process.env.UNICODE_ENCODER_CONCURRENT = String(PLAN.merger.concurrent);
process.env.UNICODE_VIDEO_ENCODER = PLAN.merger.mode;
process.env.UNICODE_COMPUTE_MODE = PLAN.compute.mode;
const PRIOR_STATE = DRY_RUN ? null : readState(OUT_ROOT);
const CURRENT_TASK_ID = taskId(config, argv);
const CONFIG_CHANGED = !!(PRIOR_STATE?.taskId && PRIOR_STATE.taskId !== CURRENT_TASK_ID);
const STATE = DRY_RUN ? null : initState(OUT_ROOT, config, argv, {
  stage: 'preflight',
  totalSegments: TOTAL_SEGMENTS,
  framesTotal: FRAMES_TOTAL,
  capturers: PLAN.capturer.capturers,
  compositors: PLAN.merger.concurrent,
  logPath: LOG_PATH,
  config: CONFIG_FILE ? path.resolve(ROOT, String(CONFIG_FILE)) : '',
  plan: PLAN,
  pid: process.pid,
  message: CONFIG_CHANGED
    ? 'CONFIG_CHANGED: previous taskId=' + PRIOR_STATE.taskId + ' current=' + CURRENT_TASK_ID
    : 'PREFLIGHT / GLYPH COVERAGE / ' + PLAN.capturer.capturers + ' WORKERS / ' + PLAN.merger.concurrent + ' ENCODERS'
});
if (MISSING_FONTS.length) {
  const message = 'REQUIRED FONTS MISSING: ' + MISSING_FONTS.join(', ') + ' / RUN npm run fonts THEN npm run setup';
  if (STATE) updateState(OUT_ROOT, { status: 'error', stage: 'preflight', message });
  if (!DRY_RUN) releaseTaskLock(OUT_ROOT, process.pid);
  console.error(message);
  process.exit(2);
}
if (!DRY_RUN && !hasArg(argv, 'skip-collector') && !hasArg(argv, 'skip-glyph-check')) {
  console.log('\nGLYPH COVERAGE CHECK:');
  const reportPath = path.join(OUT_ROOT, '.glyph-coverage.json');
  const glyphCheck = spawnSync(process.execPath,
    [path.join(HERE, 'quality-audit.mjs'), 'glyphs', ...sharedArgs(), '--report', reportPath], {
      stdio: 'inherit', windowsHide: true
    });
  if (glyphCheck.error || glyphCheck.status !== 0) {
    let report = null;
    try { report = JSON.parse(fs.readFileSync(reportPath, 'utf8')); } catch { /* report is optional */ }
    const missing = Array.isArray(report?.missing) ? report.missing : [];
    const missingCount = Number(report?.missingCount) || missing.length;
    const detail = missingCount
      ? missing.slice(0, 12).join(', ') + (missingCount > missing.length ? ' +' + (missingCount - missing.length) + ' MORE' : '')
      : 'no usable PDF glyph path';
    const message = 'GLYPH COVERAGE FAILED / ' + detail + ' / SEE render.log';
    updateState(OUT_ROOT, { status: 'error', stage: 'preflight', message, plan: PLAN });
    releaseTaskLock(OUT_ROOT, process.pid);
    console.error('GLYPH_COVERAGE_FAILED: selected code points have no usable PDF glyph path');
    process.exit(2);
  }
}

function stopSignal(signal) {
  if (!STATE) return;
  updateState(OUT_ROOT, {
    status: 'interrupted',
    stage: 'interrupted',
    message: 'render interrupted by ' + signal + '; resume or discard from the GUI'
  });
  releaseTaskLock(OUT_ROOT, process.pid);
  console.error('\nRENDER_INTERRUPTED', signal);
  process.exit(130);
}
process.once('SIGINT', () => stopSignal('SIGINT'));
process.once('SIGTERM', () => stopSignal('SIGTERM'));

function sharedArgs() {
  const args = ['--out-root', OUT_ROOT];
  if (CONFIG_FILE && CONFIG_FILE !== 'true') args.push('--config', String(CONFIG_FILE));
  return args;
}

function resumeArgs() {
  if (RESUME_POLICY === 'clean') return ['--no-resume'];
  if (RESUME_POLICY === 'reuse') return [];
  return hasArg(argv, 'no-resume') || config.runtime?.resume === false ? ['--no-resume'] : [];
}

function collectorVideo() {
  return resolveOutput(config, argv, arg(argv, 'output', config.collector.output));
}

function collectorCommand() {
  const shards = Math.max(1, PLAN.capturer.shards || 1);
  const common = [
    ...sharedArgs(),
    ...resumeArgs(),
    '--capturers', String(PLAN.capturer.parallel),
    '--batch', String(arg(argv, 'batch', config.collector.batch)),
    '--out', resolveOutput(config, argv, arg(argv, 'out', config.collector.out)),
    '--output', collectorVideo(),
    '--fps', String(arg(argv, 'fps', config.collector.fps))
  ];
  if (shards > 1) {
    const parallel = Math.max(1, Math.min(shards, PLAN.capturer.parallel));
    const stagger = Math.max(0, PLAN.capturer.staggerSec);
    const needMb = Number(PLAN.capturer.needMb);
    const needArg = needMb < 0 ? '0' : needMb === 0 ? 'auto' : String(needMb);
    return [process.execPath, path.join(HERE, 'supervise-render.mjs'), ...common,
      '--shards', String(shards), '--parallel', String(parallel),
      '--stagger', String(stagger), '--need-mb', needArg];
  }
  return [process.execPath, path.join(HERE, 'capture-unicode.mjs'), 'all', ...common];
}

function introCommand() {
  return [process.execPath, path.join(HERE, 'capture-intro-outro.mjs'), ...sharedArgs()];
}

function muxCommand() {
  return [process.execPath, path.join(HERE, 'mux-video.mjs'), ...sharedArgs(), '--video', collectorVideo()];
}

function splitCommand() {
  return [process.execPath, path.join(HERE, 'split-video.mjs'), ...sharedArgs()];
}

async function run(label, command) {
  console.log('\n' + label + ':', command.map((part) => /\s/.test(part) ? JSON.stringify(part) : part).join(' '));
  if (DRY_RUN) return;
  fs.mkdirSync(OUT_ROOT, { recursive: true });
  updateState(OUT_ROOT, { stage: label.toLowerCase(), status: 'running', message: '' });
  const fd = fs.openSync(LOG_PATH, 'a');
  try {
    await new Promise((resolve, reject) => {
      const child = spawn(command[0], command.slice(1), {
        cwd: ROOT,
        stdio: ['ignore', fd, fd],
        windowsHide: true
      });
      child.on('error', reject);
      child.on('close', (code) => {
        if (code === 0) resolve();
        else reject(new Error(label + ' exited with ' + code));
      });
    });
  } finally {
    fs.closeSync(fd);
  }
}

const segmentMaxHours = Number(config.compositor.segmentMaxHours ?? 0);
const commands = [];
if (!hasArg(argv, 'skip-collector')) commands.push(['COLLECTOR', collectorCommand()]);
if (config.compositor.renderIntro !== false && !hasArg(argv, 'skip-intro')) commands.push(['INTRO / OUTRO', introCommand()]);
if (config.compositor.renderMux !== false && !hasArg(argv, 'skip-mux')) commands.push(['MUX', muxCommand()]);
if (Number.isFinite(segmentMaxHours) && segmentMaxHours > 0 && !hasArg(argv, 'skip-split')) commands.push(['SPLIT OUTPUT', splitCommand()]);

console.log('render config:', CONFIG_FILE || '(defaults)');
console.log('output root:', OUT_ROOT);
console.log('selection:', formatRanges(ranges), '| frames:', rangeCount(ranges));
console.log('identity:', config.video.tool || '(none)', '| final:', resolveOutput(config, argv, config.compositor.output));
console.log('segments:', Number.isFinite(segmentMaxHours) && segmentMaxHours > 0 ? segmentMaxHours + 'h max' : 'disabled');

try {
  for (const [label, command] of commands) {
    await run(label, command);
    if (label === 'COLLECTOR' && STATE) scanSegments(OUT_ROOT, TOTAL_SEGMENTS);
  }
  const final = resolveOutput(config, argv, config.compositor.output);
  const ext = path.extname(final);
  const partPrefix = path.basename(final, ext) + '-part-';
  const partsDir = path.dirname(final);
  const parts = fs.existsSync(partsDir)
    ? fs.readdirSync(partsDir).filter((name) => name.startsWith(partPrefix) && name.endsWith(ext)).sort()
      .map((name) => path.join(partsDir, name))
    : [];
  if (!DRY_RUN && !config.collector.keepFrames) cleanupTemp(OUT_ROOT, { frames: true, segments: false, logs: false });
  const manifestPath = !DRY_RUN
    ? writeRenderManifest(OUT_ROOT, config, argv, PLAN, ranges, {
      collector: collectorVideo(),
      intro: resolveOutput(config, argv, config.compositor.intro),
      outro: resolveOutput(config, argv, config.compositor.outro),
      final,
      parts
    })
    : '(dry-run: no file written)';
  console.log('MANIFEST', manifestPath);
  if (STATE) updateState(OUT_ROOT, {
    status: 'done',
    stage: 'done',
    doneSegments: scanSegments(OUT_ROOT, TOTAL_SEGMENTS),
    framesDone: readState(OUT_ROOT)?.framesTotal || 0,
    currentSegment: '',
    message: 'RENDER_DONE ' + final
  });
  releaseTaskLock(OUT_ROOT, process.pid);
  console.log('\nRENDER_DONE', final);
} catch (error) {
  if (STATE) updateState(OUT_ROOT, {
    status: 'error',
    stage: 'error',
    message: (error && (error.stack || error.message)) || String(error)
  });
  releaseTaskLock(OUT_ROOT, process.pid);
  throw error;
}
