#!/usr/bin/env node
// Standalone serial encoder: turns complete frame directories into segment MP4s.
// Kept separate from the collectors because spawning ffmpeg from a hidden-window
// node process fails with exit code 5; in this process ffmpeg is reliable.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const OUT = path.resolve(ROOT, String(process.argv[2] || 'build'));
const FPS = 10;
const framesRoot = path.join(OUT, 'frames');
const segDir = path.join(OUT, 'segments');
const FFMPEG = process.env.FFMPEG || 'ffmpeg';
const FFPROBE = process.env.FFPROBE || (FFMPEG === 'ffmpeg'
  ? 'ffprobe'
  : path.join(path.dirname(FFMPEG), 'ffprobe' + (process.platform === 'win32' ? '.exe' : '')));
const verified = new Set();

function acquireDirLock(dir) {
  const lp = dir + '.lock';
  for (;;) {
    try {
      const fd = fs.openSync(lp, 'wx');
      fs.writeSync(fd, String(process.pid));
      return fd;
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      let pid = 0;
      try { pid = Number(fs.readFileSync(lp, 'utf8').trim()) || 0; } catch { /* ignore */ }
      let alive = false;
      if (pid) { try { process.kill(pid, 0); alive = true; } catch { /* dead */ } }
      if (!alive) { try { fs.unlinkSync(lp); } catch { /* ignore */ } continue; }
      return null;
    }
  }
}

function releaseDirLock(dir, fd) {
  try { fs.closeSync(fd); } catch { /* ignore */ }
  try { fs.unlinkSync(dir + '.lock'); } catch { /* ignore */ }
}

fs.mkdirSync(segDir, { recursive: true });

function removeTree(dir) {
  if (!fs.existsSync(dir)) return;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const target = path.join(dir, entry.name);
    if (entry.isDirectory()) removeTree(target);
    else fs.unlinkSync(target);
  }
  fs.rmdirSync(dir);
}

function verifyMp4(out, count) {
  if (!fs.existsSync(out) || fs.statSync(out).size === 0) return { ok: false, reason: 'missing' };
  const r = spawnSync(FFPROBE, ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=nb_frames', '-of', 'default=nw=1:nk=1', out],
    { encoding: 'utf8', windowsHide: true });
  const frames = Number(String(r.stdout || '').trim()) || 0;
  if (r.status !== 0 || frames !== count) return { ok: false, reason: 'frames ' + frames + '/' + count };
  const d = spawnSync(FFMPEG, ['-v', 'error', '-i', out, '-f', 'null', '-'],
    { encoding: 'utf8', windowsHide: true, maxBuffer: 32 * 1024 * 1024 });
  if (d.status !== 0 || String(d.stderr || '').trim() !== '') {
    return { ok: false, reason: 'decode: ' + String(d.stderr || '').trim().slice(0, 300) };
  }
  return { ok: true, frames };
}

function frameExt(dir) {
  return fs.existsSync(path.join(dir, 'frame_0000001.jpg')) ? 'jpg' : 'png';
}

function framesComplete(dir, count) {
  try {
    const ext = frameExt(dir);
    const files = fs.readdirSync(dir).filter((f) => new RegExp('^frame_\\d{7}\\.' + ext + '$').test(f));
    return files.length >= count &&
      fs.existsSync(path.join(dir, 'frame_0000001.' + ext)) &&
      fs.existsSync(path.join(dir, 'frame_' + String(count).padStart(7, '0') + '.' + ext));
  } catch (error) {
    if (error.code === 'ENOENT') return false;
    throw error;
  }
}

function encodeOne(dir) {
  const name = path.basename(dir);
  const match = name.match(/^seg_(\d{7})_(\d{7})$/);
  if (!match) return;
  const start = Number(match[1]);
  const count = Number(match[2]) - start;
  const out = path.join(segDir, name + '.mp4');
  const lock = acquireDirLock(dir);
  if (lock === null) return;
  try {
    if (verified.has(name)) return;
    const check = verifyMp4(out, count);
    if (check.ok) {
      verified.add(name);
      console.log(new Date().toISOString(), 'verified', name, check.frames + '/' + count);
      if (fs.existsSync(dir)) removeTree(dir);
      return;
    }
    if (!framesComplete(dir, count)) {
      console.log(new Date().toISOString(), 'invalid mp4 but incomplete frames', name, check.reason);
      return;
    }
    if (fs.existsSync(out)) console.log(new Date().toISOString(), 're-encoding', name, check.reason);
    console.log(new Date().toISOString(), 'encoding', name, count, 'frames');
    const ext = frameExt(dir);
    const res = spawnSync(FFMPEG, [
      '-y', '-loglevel', 'error', '-framerate', String(FPS),
      '-i', path.join(dir, 'frame_%07d.' + ext),
      '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-threads', '2',
      '-pix_fmt', 'yuv420p', '-r', String(FPS), '-movflags', '+faststart', out
    ], { encoding: 'utf8', windowsHide: true, maxBuffer: 32 * 1024 * 1024 });
    if (res.status !== 0) {
      console.error(new Date().toISOString(), 'FAILED', name, 'exit', res.status, (res.stderr || '').slice(-300));
      return;
    }
    const after = verifyMp4(out, count);
    if (!after.ok) {
      console.error(new Date().toISOString(), 'FAILED validation', name, after.reason);
      return;
    }
    verified.add(name);
    console.log(new Date().toISOString(), 'done', name, Math.round(fs.statSync(out).size / 1048576) + 'MB');
    removeTree(dir);
  } finally {
    releaseDirLock(dir, lock);
  }
}

for (;;) {
  if (fs.existsSync(framesRoot)) {
    for (const entry of fs.readdirSync(framesRoot, { withFileTypes: true })) {
      if (entry.isDirectory()) encodeOne(path.join(framesRoot, entry.name));
    }
  }
  await new Promise((resolve) => setTimeout(resolve, 10000));
}
