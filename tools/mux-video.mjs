#!/usr/bin/env node
// Final mux for the Unicode atlas video: intro + main video + outro + looping BGM.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');

function arg(name, fallback) {
  const i = process.argv.indexOf('--' + name);
  if (i < 0) return fallback;
  const v = process.argv[i + 1];
  return v && !v.startsWith('--') ? v : 'true';
}

function input(name, label) {
  const target = path.resolve(ROOT, name);
  if (!fs.existsSync(target)) {
    console.error(`missing ${label}: ${target}`);
    process.exit(1);
  }
  return target;
}

const FFMPEG = process.env.FFMPEG || 'ffmpeg';
if (FFMPEG !== 'ffmpeg' && !fs.existsSync(FFMPEG)) {
  console.error(`FFMPEG not found: ${FFMPEG}`);
  process.exit(1);
}

const NOPua = process.argv.includes('--nopua');
const intro = input(arg('intro', 'intro' + (NOPua ? '-nopua' : '') + '.mp4'), 'intro video');
const video = input(arg('video', 'unicode-full.mp4'), 'main video');
const outro = input(arg('outro', 'outro' + (NOPua ? '-nopua' : '') + '.mp4'), 'outro video');
const noAudio = process.argv.includes('--no-audio');
const aacAudio = process.argv.includes('--aac');
const bgm = noAudio ? null : input(arg('bgm', 'bgm/UFM.mp3'), 'BGM');
const out = path.resolve(ROOT, String(arg('output', 'build/unicode-final.mp4')));
const list = path.resolve(ROOT, String(arg('list', 'build/mux/video-list.txt')));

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
console.log('MUX_DONE', out);
