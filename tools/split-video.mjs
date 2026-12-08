#!/usr/bin/env node
// Split the final MP4 into adjustable, platform-safe parts by max duration.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { ROOT, arg, hasArg, loadConfigFromArg, resolveOutput, outputRootOf, applyEnvironment } from './video-config.mjs';

const argv = process.argv.slice(2);
const config = loadConfigFromArg(argv);
applyEnvironment(config);
const OUT_ROOT = outputRootOf(config, argv);
const composite = config.compositor || {};

function resolve(name) {
  return resolveOutput(config, argv, name);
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
  '-map', '0:v:0', '-map', '0:a:0?',
  '-c:v', 'copy',
  '-c:a', 'aac', '-b:a', '128k', '-ar', '44100', '-ac', '2',
  '-avoid_negative_ts', 'make_zero',
  '-f', 'segment',
  '-segment_time', String(segmentSeconds),
  '-reset_timestamps', '1',
  '-segment_format', 'mp4',
  '-segment_format_options', 'video_track_timescale=1000:movflags=+faststart',
  pattern
];

console.log('split max hours:', maxHours, '| segment seconds:', segmentSeconds);
console.log('split profile: BILIBILI_SAFE / video copy + AAC 44.1kHz 128k / timescale 1000');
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

function probeCommand() {
  if (process.env.FFPROBE) return process.env.FFPROBE;
  if (FFMPEG !== 'ffmpeg') {
    const candidate = path.join(path.dirname(FFMPEG), process.platform === 'win32' ? 'ffprobe.exe' : 'ffprobe');
    if (fs.existsSync(candidate)) return candidate;
  }
  return 'ffprobe';
}

function probeFrames(file) {
  const result = spawnSync(probeCommand(), [
    '-v', 'error', '-select_streams', 'v:0',
    '-show_entries', 'stream=nb_frames', '-of', 'csv=p=0', file
  ], { encoding: 'utf8', windowsHide: true });
  if (result.error || result.status !== 0) return null;
  const value = Number(String(result.stdout || '').trim().split(/\s+/)[0]);
  return Number.isFinite(value) && value > 0 ? value : null;
}

const dir = path.dirname(pattern);
const base = path.basename(pattern);
const matcher = new RegExp('^' + escapeRegExp(base).replace(/%0?\d*d/, '\\d+') + '$');
const files = fs.existsSync(dir)
  ? fs.readdirSync(dir).filter((name) => matcher.test(name)).sort().map((name) => path.join(dir, name))
  : [];
console.log('SPLIT_DONE', files.length, 'part(s)');
files.forEach((file) => console.log('  ' + file));

const inputFrames = probeFrames(input);
const outputFrames = files.reduce((sum, file) => sum + (probeFrames(file) || 0), 0);
if (inputFrames !== null && outputFrames > 0) {
  console.log('split frames:', inputFrames, 'input /', outputFrames, 'output');
  if (inputFrames !== outputFrames) {
    console.error('SPLIT_FRAME_MISMATCH: output frames do not match the source video');
    process.exit(1);
  }
} else {
  console.log('split frames: verification unavailable (ffprobe or nb_frames missing)');
}
