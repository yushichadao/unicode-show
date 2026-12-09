#!/usr/bin/env node
// Final mux for the Unicode atlas video: intro + main video + outro + looping BGM.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { arg, hasArg, loadConfigFromArg, outputRootOf, resolveOutput, applyEnvironment } from './video-config.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const argv = process.argv.slice(2);
const config = loadConfigFromArg(argv);
applyEnvironment(config);
const OUT_ROOT = outputRootOf(config, argv);
const CONFIG_FILE = arg(argv, 'config', null);

function withSuffix(file, suffix) {
  if (!suffix) return file;
  const parsed = path.parse(String(file));
  return path.join(parsed.dir, parsed.name + suffix + parsed.ext);
}

function input(name, label) {
  const candidates = [];
  const add = (file) => { if (file && !candidates.includes(file)) candidates.push(file); };
  add(resolveOutput(config, argv, name));
  if (!path.isAbsolute(String(name))) {
    add(path.resolve(ROOT, String(name)));
    if (CONFIG_FILE && CONFIG_FILE !== 'true') {
      add(path.resolve(path.dirname(path.resolve(ROOT, String(CONFIG_FILE))), String(name)));
    }
  }
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  console.error(`missing ${label}: ${name}`);
  console.error('searched: ' + candidates.join(' | '));
  process.exit(1);
}

const FFMPEG = process.env.FFMPEG || 'ffmpeg';
const FFPROBE = process.env.FFPROBE || 'ffprobe';
if (FFMPEG !== 'ffmpeg' && !fs.existsSync(FFMPEG)) {
  console.error(`FFMPEG not found: ${FFMPEG}`);
  process.exit(1);
}

function probeVideo(file, label) {
  const result = spawnSync(FFPROBE, [
    '-v', 'error', '-select_streams', 'v:0',
    '-show_entries', 'stream=nb_frames,width,height,r_frame_rate',
    '-of', 'json', file
  ], { encoding: 'utf8', windowsHide: true });
  let stream = null;
  try { stream = JSON.parse(result.stdout || '{}').streams?.[0] || null; } catch { /* invalid probe output */ }
  const frames = Number(stream?.nb_frames);
  if (result.error || result.status !== 0 || !stream || !Number.isFinite(frames) || frames <= 0) {
    console.error(`cannot probe ${label}: ${file}`);
    if (result.stderr) console.error(String(result.stderr).trim());
    process.exit(1);
  }
  return { file, label, frames, width: stream.width, height: stream.height, fps: stream.r_frame_rate };
}

const NOPua = hasArg(argv, 'nopua');
const suffix = NOPua ? '-nopua' : '';
const introName = arg(argv, 'intro', null) ?? withSuffix(config.compositor.intro, suffix);
const outroName = arg(argv, 'outro', null) ?? withSuffix(config.compositor.outro, suffix);
const intro = input(introName, 'intro video');
const video = input(arg(argv, 'video', config.compositor.video), 'main video');
const outro = input(outroName, 'outro video');
const inputs = [probeVideo(intro, 'intro video'), probeVideo(video, 'main video'), probeVideo(outro, 'outro video')];
const expectedFrames = inputs.reduce((sum, item) => sum + item.frames, 0);
const reference = inputs[0];
for (const item of inputs.slice(1)) {
  if (item.width !== reference.width || item.height !== reference.height || item.fps !== reference.fps) {
    console.error(`MUX_INPUT_MISMATCH: ${item.label} ${item.width}x${item.height} ${item.fps} != ${reference.width}x${reference.height} ${reference.fps}`);
    process.exit(1);
  }
}
console.log('MUX inputs:', inputs.map((item) => `${item.label}=${item.frames}`).join(' '), '| expected output frames:', expectedFrames);
const noAudio = hasArg(argv, 'no-audio') || !!config.compositor.noAudio;
const aacAudio = hasArg(argv, 'aac') || !!config.compositor.aac;
const bgm = noAudio ? null : input(arg(argv, 'bgm', config.compositor.bgm), 'BGM');
const out = resolveOutput(config, argv, arg(argv, 'output', config.compositor.output));
const listArg = arg(argv, 'list', null);
const list = listArg && listArg !== 'true'
  ? resolveOutput(config, argv, listArg)
  : path.join(path.dirname(out), 'mux', 'video-list.txt');

fs.mkdirSync(path.dirname(out), { recursive: true });
fs.mkdirSync(path.dirname(list), { recursive: true });

const quote = (value) => "'" + value.replace(/\\/g, '/').replace(/'/g, "'\\''") + "'";
fs.writeFileSync(list, [intro, video, outro].map((file) => 'file ' + quote(file)).join('\n') + '\n');

const args = ['-y', '-f', 'concat', '-safe', '0', '-i', list];
if (bgm) {
  args.push('-stream_loop', '-1', '-i', bgm, '-map', '0:v:0', '-map', '1:a:0', '-c:v', 'copy');
  if (aacAudio) args.push('-c:a', 'aac', '-b:a', '192k');
  else args.push('-c:a', 'copy');
  args.push('-shortest');
} else {
  args.push('-map', '0:v:0', '-an', '-c:v', 'copy');
}
args.push(out);

const result = spawnSync(FFMPEG, args, { stdio: 'inherit', windowsHide: true });
if (result.error) {
  console.error(result.error.message);
  process.exit(1);
}
if (result.status !== 0) {
  console.error('ffmpeg exit ' + result.status);
  process.exit(1);
}
const outputFrames = probeVideo(out, 'mux output').frames;
if (outputFrames !== expectedFrames) {
  console.error(`MUX_FRAME_MISMATCH: output=${outputFrames} expected=${expectedFrames}`);
  process.exit(1);
}
console.log('MUX_DONE', out, '| frames:', outputFrames);
