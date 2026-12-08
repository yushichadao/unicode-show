#!/usr/bin/env node
// One-command pipeline: collector -> intro/outro -> final mux, driven by video-config.json.
// Writes a machine-readable state file so the render GUI can show live progress.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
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
  formatRanges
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
  readState
} from './render-runtime.mjs';

const argv = process.argv.slice(2);
const config = loadConfigFromArg(argv);
applyEnvironment(config);
const ranges = resolveRanges(config);
validateConfig(config, ranges);
const CONFIG_FILE = arg(argv, 'config', null);
const DRY_RUN = hasArg(argv, 'dry-run');
const OUT_ROOT = outputRootOf(config, argv);
const LOG_PATH = path.join(OUT_ROOT, 'render.log');
const TOTAL_SEGMENTS = segmentsFromRanges(ranges, config.collector.batch).length;
if (!DRY_RUN) {
  try {
    acquireTaskLock(OUT_ROOT, process.pid);
  } catch (error) {
    console.error(String(error.message || error));
    process.exit(2);
  }
}
const ENV_INFO = preflight();
const MISSING_FONTS = Object.entries(ENV_INFO.fonts || {}).filter(([, ok]) => !ok).map(([name]) => name);
if (MISSING_FONTS.length) {
  console.error('REQUIRED FONTS MISSING: ' + MISSING_FONTS.join(', ') + ' / RUN npm run fonts THEN npm run setup');
  process.exit(2);
}
const PLAN = buildRenderPlan(config, ENV_INFO);
process.env.UNICODE_CAPTURERS = String(PLAN.capturer.parallel);
process.env.UNICODE_ENCODER_CONCURRENT = String(PLAN.merger.concurrent);
const STATE = DRY_RUN ? null : initState(OUT_ROOT, config, argv, {
  stage: 'start',
  totalSegments: TOTAL_SEGMENTS,
  framesTotal: rangeCount(ranges),
  logPath: LOG_PATH,
  config: CONFIG_FILE ? path.resolve(ROOT, String(CONFIG_FILE)) : '',
  plan: PLAN,
  pid: process.pid
});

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
  if (!DRY_RUN && !config.collector.keepFrames) cleanupTemp(OUT_ROOT, { frames: true, segments: false, logs: false });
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
