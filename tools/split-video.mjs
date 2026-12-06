#!/usr/bin/env node
// Split the final MP4 into adjustable, platform-safe parts by max duration.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { ROOT, arg, hasArg, loadConfigFromArg, resolvePath } from './video-config.mjs';

const argv = process.argv.slice(2);
const config = loadConfigFromArg(argv);
const composite = config.compositor || {};

function resolve(name) {
  return path.isAbsolute(String(name)) ? String(name) : path.resolve(ROOT, String(name));
}

function splitPattern(output, custom) {
  if (custom && String(custom).trim() && /%0?\d*d/.test(String(custom))) return String(custom);
  const parsed = path.parse(String(output));
  const ext = parsed.ext || '.mp4';
  return path.join(parsed.dir, parsed.name + '-part-%03d' + ext);
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const maxHoursRaw = Number(arg(argv, 'max-hours', composite.segmentMaxHours ?? 9.9));
const maxHours = Number.isFinite(maxHoursRaw) ? maxHoursRaw : 9.9;
if (maxHours <= 0) {
  console.log('SPLIT_SKIPPED max-hours=0');
  process.exit(0);
}

const input = resolve(arg(argv, 'input', composite.output));
if (!fs.existsSync(input)) {
  console.error('input video not found: ' + input);
  process.exit(1);
}

const pattern = resolve(arg(argv, 'output', composite.segmentOutput || splitPattern(input, composite.segmentOutput)));
const guardSeconds = 120;
const secondsOverride = Number(arg(argv, 'segment-seconds', 0));
const segmentSeconds = Number.isFinite(secondsOverride) && secondsOverride > 0
  ? Math.floor(secondsOverride)
  : Math.max(60, Math.floor(maxHours * 3600) - guardSeconds);
const FFMPEG = process.env.FFMPEG || 'ffmpeg';
if (FFMPEG !== 'ffmpeg' && !fs.existsSync(FFMPEG)) {
  console.error('FFMPEG not found: ' + FFMPEG);
  process.exit(1);
}

const args = [
  '-y', '-i', input,
  '-map', '0', '-c', 'copy',
  '-f', 'segment',
  '-segment_time', String(segmentSeconds),
  '-reset_timestamps', '1',
  '-segment_format', 'mp4',
  pattern
];

console.log('split max hours:', maxHours, '| segment seconds:', segmentSeconds);
console.log('split pattern:', pattern);
if (hasArg(argv, 'dry-run')) {
  console.log([FFMPEG, ...args].join(' '));
  process.exit(0);
}

const result = spawnSync(FFMPEG, args, { stdio: 'inherit', windowsHide: true });
if (result.error) {
  console.error(result.error.message);
  process.exit(1);
}
if (result.status !== 0) {
  console.error('ffmpeg exit ' + result.status);
  process.exit(1);
}

const dir = path.dirname(pattern);
const base = path.basename(pattern);
const matcher = new RegExp('^' + escapeRegExp(base).replace(/%0?\d*d/, '\\d+') + '$');
const files = fs.existsSync(dir)
  ? fs.readdirSync(dir).filter((name) => matcher.test(name)).sort().map((name) => path.join(dir, name))
  : [];
console.log('SPLIT_DONE', files.length, 'part(s)');
files.forEach((file) => console.log('  ' + file));
