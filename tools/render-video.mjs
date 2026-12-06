#!/usr/bin/env node
// One-command pipeline: collector -> intro/outro -> final mux, driven by video-config.json.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import {
  HERE,
  ROOT,
  arg,
  hasArg,
  loadConfigFromArg,
  resolveRanges,
  validateConfig,
  rangeCount,
  formatRanges
} from './video-config.mjs';

const argv = process.argv.slice(2);
const config = loadConfigFromArg(argv);
const ranges = resolveRanges(config);
validateConfig(config, ranges);
const CONFIG_FILE = arg(argv, 'config', null);
const DRY_RUN = hasArg(argv, 'dry-run');
const FFMPEG = process.env.FFMPEG || 'ffmpeg';
if (FFMPEG !== 'ffmpeg' && !fs.existsSync(FFMPEG)) throw new Error('FFMPEG not found: ' + FFMPEG);

function configArgs() {
  return CONFIG_FILE && CONFIG_FILE !== 'true' ? ['--config', String(CONFIG_FILE)] : [];
}

function collectorCommand() {
  const shards = Math.max(1, Number(config.collector.shards) || 1);
  const common = [
    ...configArgs(),
    '--batch', String(config.collector.batch),
    '--out', String(config.collector.out),
    '--output', String(config.collector.output),
    '--fps', String(config.collector.fps)
  ];
  if (shards > 1) {
    const parallel = Math.max(1, Math.min(shards, Number(config.collector.parallel) || 1));
    const stagger = Math.max(0, Number(config.collector.staggerSec) || 0);
    const needMb = Number(config.collector.needMb ?? 0);
    const needArg = needMb < 0 ? '0' : needMb === 0 ? 'auto' : String(needMb);
    return [process.execPath, path.join(HERE, 'supervise-render.mjs'), ...common,
      '--shards', String(shards), '--parallel', String(parallel),
      '--stagger', String(stagger), '--need-mb', needArg];
  }
  return [process.execPath, path.join(HERE, 'capture-unicode.mjs'), 'all', ...common];
}

function introCommand() {
  return [process.execPath, path.join(HERE, 'capture-intro-outro.mjs'), ...configArgs()];
}

function muxCommand() {
  return [process.execPath, path.join(HERE, 'mux-video.mjs'), ...configArgs()];
}

function splitCommand() {
  return [process.execPath, path.join(HERE, 'split-video.mjs'), ...configArgs()];
}

function run(label, command) {
  console.log('\n' + label + ':', command.map((part) => /\s/.test(part) ? JSON.stringify(part) : part).join(' '));
  if (DRY_RUN) return;
  const result = spawnSync(command[0], command.slice(1), { cwd: ROOT, stdio: 'inherit', windowsHide: true });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(label + ' exited with ' + result.status);
}

const segmentMaxHours = Number(config.compositor.segmentMaxHours ?? 0);
const commands = [];
if (!hasArg(argv, 'skip-collector')) commands.push(['COLLECTOR', collectorCommand()]);
if (config.compositor.renderIntro !== false && !hasArg(argv, 'skip-intro')) commands.push(['INTRO / OUTRO', introCommand()]);
if (config.compositor.renderMux !== false && !hasArg(argv, 'skip-mux')) commands.push(['MUX', muxCommand()]);
if (Number.isFinite(segmentMaxHours) && segmentMaxHours > 0 && !hasArg(argv, 'skip-split')) commands.push(['SPLIT OUTPUT', splitCommand()]);

console.log('render config:', CONFIG_FILE || '(defaults)');
console.log('selection:', formatRanges(ranges), '| frames:', rangeCount(ranges));
console.log('identity:', config.video.tool || '(none)', '| final:', config.compositor.output);
console.log('segments:', Number.isFinite(segmentMaxHours) && segmentMaxHours > 0 ? segmentMaxHours + 'h max' : 'disabled');
for (const [label, command] of commands) run(label, command);
console.log('\nRENDER_DONE', path.resolve(ROOT, config.compositor.output));
