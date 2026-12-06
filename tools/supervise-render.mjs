#!/usr/bin/env node
// Supervisor for the Unicode atlas render.
// Spawns N shard collectors as detached child processes, restarts them when they
// die, and concatenates every finished segment into one long MP4 at the end.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const TOTAL = 0x110000;

function arg(name, fallback) {
  const i = process.argv.indexOf('--' + name);
  if (i < 0) return fallback;
  const v = process.argv[i + 1];
  return v && !v.startsWith('--') ? v : 'true';
}

const BATCH = Number(arg('batch', 6000));
const SHARDS = Number(arg('shards', 3));
const OUT = path.resolve(ROOT, String(arg('out', 'build')));
const FPS = Number(arg('fps', 10));
const SEG_TOTAL = Math.ceil(TOTAL / BATCH);
const TARGET = Number(arg('target', SEG_TOTAL));
const STAGGER = Number(arg('stagger', 90)) * 1000;
const MAX_PARALLEL = Number(arg('parallel', SHARDS));
const SCRIPT = path.join(HERE, 'capture-unicode.mjs');
const FFMPEG = process.env.FFMPEG || 'ffmpeg';
if (FFMPEG !== 'ffmpeg' && !fs.existsSync(FFMPEG)) throw new Error(`FFMPEG not found: ${FFMPEG}`);

const segDir = path.join(OUT, 'segments');
const logDir = path.join(OUT, 'logs');
fs.mkdirSync(segDir, { recursive: true });
fs.mkdirSync(logDir, { recursive: true });

const doneSegments = () => fs.readdirSync(segDir).filter((f) => /^seg_\d{7}_\d{7}\.mp4$/.test(f)).length;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function launchShard(shard) {
  const out = fs.openSync(path.join(logDir, 'shard' + shard + '.log'), 'a');
  // NOTE: detached:true makes the chromium child die instantly with exit code 5
  // (stdin is dropped before the launch handshake), so the shard must stay attached.
  const child = spawn(process.execPath, [
    SCRIPT, 'all',
    '--batch', String(BATCH),
    '--shards', String(SHARDS),
    '--shard', String(shard),
    '--no-concat'
  ], { cwd: ROOT, stdio: ['ignore', out, out], windowsHide: true });
  return child;
}

async function main() {
  console.log('supervisor start | shards=' + SHARDS + ' batch=' + BATCH + ' segments=' + SEG_TOTAL + ' fps=' + FPS +
    ' stagger=' + (STAGGER / 1000) + 's');
  const running = new Map();

  const freeMB = () => Math.round(os.freemem() / 1048576);
  const waitForMemory = async (needMB) => {
    for (;;) {
      const free = freeMB();
      if (free >= needMB) return free;
      console.log('waiting for memory: free', free + 'MB, need', needMB + 'MB');
      await sleep(15000);
    }
  };

  const startShard = async (shard) => {
    await waitForMemory(Number(arg('need-mb', 3200)));
    const child = launchShard(shard);
    running.set(shard, child);
    console.log('launched shard', shard, 'pid', child.pid, 'free', freeMB() + 'MB');
    await sleep(STAGGER);
  };

  for (let shard = 0; shard < SHARDS; shard++) await startShard(shard);

  let failures = 0;
  for (;;) {
    await sleep(20000);
    const done = doneSegments();
    const alive = [...running.keys()].filter((s) => running.get(s).exitCode === null && !running.get(s).killed);
    console.log(new Date().toISOString(), 'segments', done + '/' + TARGET, 'alive', alive.join(',') || '-',
      'free', freeMB() + 'MB');
    if (done >= TARGET) break;

    for (const [shard, child] of [...running]) {
      if (child.exitCode !== null) {
        failures++;
        console.log('shard', shard, 'exited with', child.exitCode, '- restarting');
        if (failures > 60) { console.log('too many failures, giving up'); return; }
        await sleep(5000);
        await startShard(shard);
      }
    }
  }

  console.log('all segments done, concatenating...');
  const out = path.resolve(ROOT, String(arg('output', 'unicode-full.mp4')));
  await new Promise((resolve, reject) => {
    const listPath = path.join(segDir, 'concat-list.txt');
    const files = fs.readdirSync(segDir).filter((f) => /^seg_\d{7}_\d{7}\.mp4$/.test(f)).sort();
    fs.writeFileSync(listPath, files.map((f) => "file '" + f + "'").join('\n') + '\n');
    const child = spawn(FFMPEG, ['-y', '-f', 'concat', '-safe', '0', '-i', listPath, '-c', 'copy', '-r', String(FPS), '-movflags', '+faststart', out],
      { cwd: ROOT, stdio: 'inherit', windowsHide: true });
    child.on('close', (code) => (code === 0 ? resolve() : reject(new Error('ffmpeg exit ' + code))));
    child.on('error', reject);
  });
  console.log('SUPERVISOR_DONE', out);
}

main().catch((e) => { console.error('SUPERVISOR_ERR', e.stack || e.message); process.exit(1); });
