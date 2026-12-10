#!/usr/bin/env node
// Pre-render glyph coverage check and post-render blank-frame audit.
// Usage:
//   node tools/quality-audit.mjs glyphs --config video-config.json
//   node tools/quality-audit.mjs frames --config video-config.json --video build/final.mp4
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  ROOT,
  arg,
  hasArg,
  loadConfigFromArg,
  resolveRanges,
  rangeCount,
  resolveOutput,
  formatCodePoint,
  applyEnvironment
} from './video-config.mjs';

const argv = process.argv.slice(2);
const cmd = argv[0] || 'help';
const reportFile = arg(argv, 'report', '');
const config = loadConfigFromArg(argv);
applyEnvironment(config);
const ranges = resolveRanges(config);
const codePoints = [];
for (const range of ranges) {
  for (let cp = range.start; cp <= range.end; cp++) codePoints.push(cp);
}

function parseSet(source, name) {
  const match = source.match(new RegExp('const ' + name + ' = new Set\\((\\[[^\\]]*\\])\\)'));
  if (!match) throw new Error('cannot parse ' + name + ' from atlas.js');
  return new Set(JSON.parse(match[1].replace(/'/g, '"')));
}

function parseShards() {
  const loader = fs.readFileSync(path.join(ROOT, 'chart-glyphs-loader.js'), 'utf8');
  const match = loader.match(/window\.CHART_SHARDS\s*=\s*(\[\[[\s\S]*?\]\]);/);
  if (!match) throw new Error('cannot parse CHART_SHARDS from chart-glyphs-loader.js');
  return JSON.parse(match[1]);
}

function glyphCoverage() {
  const source = fs.readFileSync(path.join(ROOT, 'atlas.js'), 'utf8');
  const invalidFonts = parseSet(source, 'INVALID_FONTS');
  const radicalFonts = parseSet(source, 'RADICAL_FONTS');
  const pending = new Set(codePoints);
  const shardsUsed = [];
  for (const shard of parseShards()) {
    if (!codePoints.some((cp) => cp >= shard[0] && cp <= shard[1])) continue;
    const local = shard[2].split('?')[0];
    const file = path.join(ROOT, local);
    if (!fs.existsSync(file)) throw new Error('missing glyph shard: ' + local + ' / run npm run data:charts');
    shardsUsed.push(local);
    const text = fs.readFileSync(file, 'utf8');
    const entry = /"(\d+)":\[([\s\S]*?)\](?=,"\d+":\[|\}\);)/g;
    let match = null;
    while ((match = entry.exec(text))) {
      const cp = Number(match[1]);
      if (!pending.has(cp) || cp < shard[0] || cp > shard[1]) continue;
      const paths = [...match[2].matchAll(/"p":"([^"]*)"/g)].map((item) => item[1]);
      const fonts = [...match[2].matchAll(/"f":"([^"]*)"/g)].map((item) => item[1]);
      const tags = [...match[2].matchAll(/"t":"([^"]*)"/g)].map((item) => item[1]);
      const radicalCp = cp >= 0x2E80 && cp <= 0x2FD5;
      const usable = fonts.some((font, index) => paths[index] && paths[index].length &&
        !invalidFonts.has(font) && (radicalCp || !radicalFonts.has(font) || tags[index]));
      if (usable) pending.delete(cp);
    }
  }
  const missing = [...pending].sort((a, b) => a - b);
  const report = {
    ok: missing.length === 0,
    selected: codePoints.length,
    shards: shardsUsed,
    missingCount: missing.length,
    missing: missing.slice(0, 100).map((cp) => formatCodePoint(cp))
  };
  if (reportFile) {
    const target = path.resolve(ROOT, reportFile);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, JSON.stringify(report, null, 2) + '\n');
  }
  console.log(JSON.stringify(report, null, 2));
  if (missing.length && !hasArg(argv, 'allow-missing')) process.exitCode = 1;
}

function frameAudit() {
  const videoArg = arg(argv, 'video', null);
  if (!videoArg) throw new Error('frames requires --video <file>');
  const video = resolveOutput(config, argv, videoArg);
  if (!fs.existsSync(video)) throw new Error('video not found: ' + video);
  const fps = Number(arg(argv, 'fps', config.collector?.fps ?? 10)) || 10;
  const introFrames = Number(arg(argv, 'intro-frames', config.introOutro?.introFrames ?? 150)) || 0;
  const expected = rangeCount(ranges);
  const crop = String(arg(argv, 'crop', '600:600:660:220'));
  const scale = String(arg(argv, 'scale', '60:60'));
  const [width, height] = scale.split(':').map(Number);
  if (!Number.isFinite(width) || !Number.isFinite(height) || width * height <= 0) {
    throw new Error('invalid --scale: ' + scale);
  }
  const ffmpeg = process.env.FFMPEG || 'ffmpeg';
  const child = spawn(ffmpeg, [
    '-v', 'error', '-ss', String(introFrames / fps), '-i', video, '-an',
    '-vf', 'crop=' + crop + ',scale=' + scale + ':flags=area,format=gray',
    '-frames:v', String(expected), '-f', 'rawvideo', '-pix_fmt', 'gray', '-'
  ], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });

  const frameSize = width * height;
  let buffer = Buffer.alloc(0);
  let index = 0;
  let blankCount = 0;
  const samples = [];
  let stderr = '';
  child.stderr.on('data', (chunk) => { stderr += String(chunk); });
  child.stdout.on('data', (chunk) => {
    buffer = Buffer.concat([buffer, chunk]);
    while (buffer.length >= frameSize && index < expected) {
      const frame = buffer.subarray(0, frameSize);
      buffer = buffer.subarray(frameSize);
      let sum = 0;
      let sum2 = 0;
      let dark = 0;
      for (let i = 0; i < frameSize; i++) {
        const value = frame[i];
        sum += value;
        sum2 += value * value;
        if (value < 140) dark++;
      }
      const mean = sum / frameSize;
      const sd = Math.sqrt(Math.max(0, sum2 / frameSize - mean * mean));
      if (dark < 20 || sd < 3) {
        blankCount++;
        if (samples.length < 100) samples.push(formatCodePoint(codePoints[index]));
      }
      index++;
    }
  });

  child.on('error', (error) => { throw error; });
  child.on('close', (code) => {
    if (code !== 0) {
      console.error(stderr.trim());
      process.exitCode = 1;
      return;
    }
    const report = {
      ok: blankCount === 0 && index === expected,
      video,
      expectedFrames: expected,
      scannedFrames: index,
      blankCount,
      blankSamples: samples
    };
    console.log(JSON.stringify(report, null, 2));
    if ((blankCount && !hasArg(argv, 'allow-blank')) || index !== expected) process.exitCode = 1;
  });
}

if (cmd === 'glyphs') glyphCoverage();
else if (cmd === 'frames') frameAudit();
else {
  console.log('glyphs [--config file] [--allow-missing]');
  console.log('frames --video <file> [--config file] [--fps N] [--intro-frames N] [--crop W:H:X:Y] [--scale WxH] [--allow-blank]');
}
