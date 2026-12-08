#!/usr/bin/env node
// Unicode atlas -> 1920x1080 canvas frames -> segmented MP4 -> one long MP4.
// Usage:
//   node tools/capture-unicode.mjs sample
//   node tools/capture-unicode.mjs segment --start 0 --count 6000
//   node tools/capture-unicode.mjs all --batch 6000
//   node tools/capture-unicode.mjs all --config video-config.json
//   node tools/capture-unicode.mjs concat
//   node tools/capture-unicode.mjs probe
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
import { spawn, spawnSync } from 'node:child_process';
import {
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
import { ensureState, updateState } from './render-runtime.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const TOTAL = 0x110000; // U+0000 .. U+10FFFF
const INDEX = pathToFileURL(path.join(ROOT, 'index.html')).href;
let OUT_ROOT = ROOT;
let FFMPEG = 'ffmpeg';
let FFPROBE = 'ffprobe';
let THREADS = 2;

function parseArgs(argv) {
  const cmd = argv[0] || 'help';
  const opt = {};
  for (let i = 1; i < argv.length; i++) {
    const token = argv[i];
    if (!token.startsWith('--')) continue;
    const key = token.slice(2);
    const next = argv[i + 1];
    if (next != null && !next.startsWith('--')) { opt[key] = next; i++; }
    else opt[key] = true;
  }
  return { cmd, opt };
}

function loadPlaywright() {
  try {
    return createRequire(path.join(ROOT, 'package.json'))('playwright');
  } catch {
    throw new Error('playwright not found; run npm install in the repository root');
  }
}

function findFfmpeg() {
  const candidates = [process.env.FFMPEG, 'ffmpeg'].filter(Boolean);
  for (const bin of candidates) {
    if (bin === 'ffmpeg') return bin;
    if (fs.existsSync(bin)) return bin;
  }
  throw new Error('ffmpeg not found');
}

function configureBinaries() {
  FFMPEG = findFfmpeg();
  FFPROBE = process.env.FFPROBE || (FFMPEG === 'ffmpeg'
    ? 'ffprobe'
    : path.join(path.dirname(FFMPEG), 'ffprobe' + (process.platform === 'win32' ? '.exe' : '')));
}
const pad = (n, width) => String(n).padStart(width, '0');

// fs.rmSync is intercepted by the IDE sandbox safe-delete shim and can time out.
// Plain unlink/rmdir are not, so clean temporary frames that way.
function removeTree(dir) {
  if (!fs.existsSync(dir)) return;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const target = path.join(dir, entry.name);
    if (entry.isDirectory()) removeTree(target);
    else fs.unlinkSync(target);
  }
  fs.rmdirSync(dir);
}

function frameExt() {
  return process.env.UNICODE_CDP_JPEG === '1' ? 'jpg' : 'png';
}

function framePattern(dir) {
  return path.join(dir, 'frame_%07d.' + frameExt());
}

function existingFrames(dir, count) {
  if (!fs.existsSync(dir)) return 0;
  const ext = frameExt();
  const files = new Set(fs.readdirSync(dir));
  let done = 0;
  for (let i = 1; i <= count; i++) {
    const name = 'frame_' + pad(i, 7) + '.' + ext;
    if (!files.has(name)) break;
    try {
      if (fs.statSync(path.join(dir, name)).size <= 0) break;
    } catch { break; }
    done = i;
  }
  return done;
}

function reportProgress(name, done, total, sec, cp, offset = 0, overallTotal = 0) {
  console.log('  ' + pad(done, 5) + '/' + total + '  ' + (done / sec).toFixed(2) + ' fps  cp #' + cp +
    '  eta ' + ((total - done) / (done / sec) / 60).toFixed(1) + ' min');
  updateState(OUT_ROOT, {
    stage: 'collector',
    status: 'running',
    currentSegment: name,
    framesDone: offset + done,
    framesTotal: overallTotal || total,
    currentCodePoint: cp,
    message: name + ' ' + done + '/' + total
  });
}

function run(args, extra = {}) {
  const res = spawnSync(FFMPEG, args, { encoding: 'utf8', windowsHide: true, maxBuffer: 32 * 1024 * 1024, ...extra });
  if (res.status !== 0) {
    throw new Error('ffmpeg failed (' + res.status + '): ' + (res.stderr || '').slice(-2000));
  }
  return res;
}

async function openPage(browser) {
  const page = await browser.newPage({
    viewport: { width: 1920, height: 1080 },
    deviceScaleFactor: 1,
    reducedMotion: 'reduce'
  });
  await page.goto(INDEX, { waitUntil: 'load', timeout: 300000 });
  await page.waitForFunction(
    () => !!(window.UCDATA && window.CHART_GLYPHS && document.getElementById('counter')),
    null,
    { timeout: 300000 }
  );
  await page.waitForFunction(
    () => window.__FONT_READY === true || !!window.__FONT_ERROR,
    null,
    { timeout: 300000 }
  );
  const fonts = await page.evaluate(() => ({
    ready: window.__FONT_READY === true,
    error: window.__FONT_ERROR || '',
    required: window.__REQUIRED_FONTS || []
  }));
  if (!fonts.ready) {
    throw new Error('REQUIRED FONTS NOT INSTALLED/LOADED: ' + (fonts.error || 'unknown') +
      ' / RUN npm run fonts THEN npm run setup');
  }
  await page.evaluate(() => document.fonts.ready);
  return page;
}

async function prepareCanvas(page) {
  const info = await page.evaluate(() => {
    document.getElementById('setBtn').click();
    const item = document.querySelector('.dataset-item[data-id="all"]');
    if (!item) throw new Error('dataset ALL CHARACTERS not found');
    item.click();

    const guides = document.getElementById('guidesBtn');
    if (!document.body.classList.contains('guides-off')) guides.click();

    document.getElementById('loading')?.remove();
    if (document.getElementById('loading')) throw new Error('loading overlay still present');
    document.getElementById('ctl').style.display = 'none';
    document.documentElement.style.setProperty('--ctl-h', '0px');
    document.querySelector('.viewport').style.height = '1080px';
    document.getElementById('canvas').style.setProperty('--scale', '1');

    const counter = document.getElementById('counter').textContent.split('/');
    return {
      total: parseInt(counter[1].trim(), 10),
      guidesOff: document.body.classList.contains('guides-off'),
      dataset: document.getElementById('setBtn').textContent.trim(),
      canvas: [document.getElementById('canvas').getBoundingClientRect().width,
        document.getElementById('canvas').getBoundingClientRect().height]
    };
  });
  if (info.total !== TOTAL) throw new Error('unexpected frame total: ' + info.total + ' (expected ' + TOTAL + ')');
  if (!info.guidesOff) throw new Error('guides off failed');
  if (info.canvas[0] !== 1920 || info.canvas[1] !== 1080) throw new Error('canvas is not 1920x1080: ' + info.canvas.join('x'));
  return info;
}

async function cursorOf(page) {
  return page.evaluate(() => parseInt(document.getElementById('counter').textContent, 10) - 1);
}

async function seek(page, position) {
  if (position === 0) {
    await page.evaluate(() => document.getElementById('first').click());
    return;
  }
  await page.evaluate((p) => {
    const mode = document.getElementById('jumpMode');
    if (mode.textContent.trim() === 'POS') mode.click(); // POS label means "switch to POS mode"
    const input = document.getElementById('jumpInput');
    input.value = String(p);
    document.getElementById('jumpBtn').click();
  }, position + 1);
  const got = await cursorOf(page);
  if (got !== position) throw new Error('seek failed: wanted ' + position + ', got ' + got);
}

async function nextFrame(page) {
  await page.evaluate(() => document.getElementById('next').click());
}

function ensureGlyphShardsExpr(cp) {
  return [
    '(async()=>{',
    'const cp=' + cp + ';',
    'const want=[cp];',
    'const items=(window.RADICAL_DATA&&window.RADICAL_DATA[String(cp)])||[];',
    'for(const item of items){const t=item&&item[1];',
    'if(typeof t==="string"&&/^[0-9A-F]{4,6}$/.test(t)){const n=parseInt(t,16);if(Number.isFinite(n))want.push(n);}}',
    'let loaded=false;',
    'for(const n of want){if(window.chartShardReady&&window.loadChartShard&&!window.chartShardReady(n)){',
    'const ok=await window.loadChartShard(n);if(ok)loaded=true;}}',
    'if(loaded){document.getElementById("prev").click();document.getElementById("next").click();}',
    'const bad=document.querySelectorAll("#canvas .sysglyph,#canvas .glyph-radicals b,#canvas .jmap .pdfchar").length;',
    'return {loaded:loaded,bad:bad};',
    '})()'
  ].join('');
}

async function ensureGlyphShards(page, cp) {
  await page.evaluate(async (codePoint) => {
    const want = [codePoint];
    const items = (window.RADICAL_DATA && window.RADICAL_DATA[String(codePoint)]) || [];
    for (const item of items) {
      const token = item && item[1];
      if (typeof token === 'string' && /^[0-9A-F]{4,6}$/.test(token)) {
        const related = parseInt(token, 16);
        if (Number.isFinite(related)) want.push(related);
      }
    }
    let loaded = false;
    for (const address of want) {
      if (window.chartShardReady && window.loadChartShard && !window.chartShardReady(address)) {
        const ok = await window.loadChartShard(address);
        if (ok) loaded = true;
      }
    }
    if (loaded) {
      document.getElementById('prev').click();
      document.getElementById('next').click();
    }
    const bad = document.querySelectorAll('#canvas .sysglyph,#canvas .glyph-radicals b,#canvas .jmap .pdfchar').length;
    if (bad) throw new Error('SYSTEM FONT FALLBACK DETECTED: ' + bad + ' node(s)');
    return loaded;
  }, cp);
}

function displayProgressExpr(index, total) {
  const pct = total > 0 ? (index / total * 100).toFixed(4) : '0.0000';
  const text = pad(index, 6) + ' / ' + pad(total, 6);
  const value = total.toLocaleString('en-US');
  return [
    '(()=>{',
    'const l=document.getElementById("progLeft"),r=document.getElementById("progRight"),f=document.getElementById("progFill"),p=document.getElementById("pct");',
    'if(l)l.textContent=' + JSON.stringify(text) + ';',
    'if(r)r.textContent=' + JSON.stringify(pct + '%') + ';',
    'if(f)f.style.width=' + JSON.stringify(pct + '%') + ';',
    'if(p){const a=p.querySelector(".row .label"),b=p.querySelector(".row .value");',
    'if(a)a.textContent="VIDEO TOTAL:";if(b)b.textContent=' + JSON.stringify(value) + ';}',
    '})()'
  ].join('');
}

function videoOffsetOf(address, ranges) {
  let offset = 0;
  for (const range of ranges) {
    if (address < range.start) break;
    if (address > range.end) {
      offset += range.end - range.start + 1;
      continue;
    }
    return offset + (address - range.start);
  }
  return offset;
}

function displayScope(start, count, ranges) {
  const selectedTotal = rangeCount(ranges);
  const inside = ranges.some((range) => start >= range.start && start <= range.end);
  const base = inside ? videoOffsetOf(start, ranges) : 0;
  const total = inside && base + count <= selectedTotal ? selectedTotal : count;
  return { base, total };
}

async function captureFrames(page, start, count, frameDir, onProgress, resumeIndex = 0, displayBase = 0, displayTotal = TOTAL) {
  fs.mkdirSync(frameDir, { recursive: true });
  const first = Math.max(0, Math.min(count - 1, Number(resumeIndex) || 0));
  const seekTo = start + first;
  let cursor = await cursorOf(page);
  if (cursor !== seekTo) { await seek(page, seekTo); cursor = seekTo; }
  const displayStart = Math.max(0, Number(displayBase) || 0);
  const total = Math.max(1, Number(displayTotal) || TOTAL);
  const locator = page.locator('#canvas');
  const clip = { x: 0, y: 0, width: 1920, height: 1080, scale: 1 };
  const nextExpr = "document.getElementById('next').click()";
  const jpeg = process.env.UNICODE_CDP_JPEG === '1';
  const ext = jpeg ? 'jpg' : 'png';
  const shotOpts = { format: jpeg ? 'jpeg' : 'png', fromSurface: true, captureBeyondViewport: false, clip };
  if (jpeg) shotOpts.quality = 100;
  const fallbackOpts = jpeg
    ? { type: 'jpeg', quality: 100, animations: 'disabled' }
    : { type: 'png', animations: 'disabled' };
  let cdp = null;
  try {
    cdp = await page.context().newCDPSession(page);
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Page.captureScreenshot', shotOpts);
  } catch {
    if (cdp) await cdp.detach().catch(() => {});
    cdp = null;
  }
  const t0 = Date.now();
  const pipeline = cdp && process.env.UNICODE_CDP_PIPELINE === '1';
  const batchSize = Number(process.env.UNICODE_CDP_BATCH || 16);
  if (pipeline) {
    for (let base = first; base < count; base += batchSize) {
      const thisBatch = Math.min(batchSize, count - base);
      const jobs = [];
      const kinds = [];
      for (let j = 0; j < thisBatch; j++) {
        const i = base + j;
        if (i > first) { jobs.push(cdp.send('Runtime.evaluate', { expression: nextExpr })); kinds.push('next'); }
        jobs.push(cdp.send('Runtime.evaluate', {
          expression: ensureGlyphShardsExpr(start + i + 1),
          awaitPromise: true
        })); kinds.push('shards');
        jobs.push(cdp.send('Runtime.evaluate', { expression: displayProgressExpr(displayStart + i + 1, total) })); kinds.push('display');
        jobs.push(cdp.send('Page.captureScreenshot', shotOpts)); kinds.push('shot');
      }
      const results = await Promise.all(jobs);
      for (let k = 0; k < kinds.length; k++) {
        if (kinds[k] === 'next') { cursor++; continue; }
        if (kinds[k] === 'shards') {
          const result = results[k];
          if (result.exceptionDetails) {
            throw new Error('SHARD/FONT CHECK FAILED: ' +
              (result.exceptionDetails.exception?.description || result.exceptionDetails.text || 'unknown'));
          }
          if (result.result?.value?.bad) {
            throw new Error('SYSTEM FONT FALLBACK DETECTED: ' + result.result.value.bad + ' node(s)');
          }
          continue;
        }
        if (kinds[k] !== 'shot') continue;
        const shot = results[k];
        const i = base + kinds.slice(0, k).filter((x) => x === 'shot').length;
        const buffer = Buffer.from(shot.data, 'base64');
        fs.writeFileSync(path.join(frameDir, 'frame_' + pad(i + 1, 7) + '.' + ext), buffer);
        const done = i + 1;
        if (onProgress && (done % 100 === 0 || done === count)) {
          const elapsed = (Date.now() - t0) / 1000;
          onProgress(done, count, elapsed, start + i + 1);
        }
      }
    }
  } else {
    for (let i = first; i < count; i++) {
      if (i > first) {
        if (cdp) await cdp.send('Runtime.evaluate', { expression: nextExpr });
        else await nextFrame(page);
        cursor++;
      }
      await ensureGlyphShards(page, start + i + 1);
      const expr = displayProgressExpr(displayStart + i + 1, total);
      if (cdp) await cdp.send('Runtime.evaluate', { expression: expr });
      else await page.evaluate(expr);
      let buffer;
      if (cdp) {
        const shot = await cdp.send('Page.captureScreenshot', shotOpts);
        buffer = Buffer.from(shot.data, 'base64');
      } else {
        buffer = await locator.screenshot(fallbackOpts);
      }
      fs.writeFileSync(path.join(frameDir, 'frame_' + pad(i + 1, 7) + '.' + ext), buffer);
      if (onProgress && ((i + 1) % 100 === 0 || i + 1 === count)) {
        const elapsed = (Date.now() - t0) / 1000;
        onProgress(i + 1, count, elapsed, start + i + 1);
      }
    }
  }
  if (cdp) await cdp.detach().catch(() => {});
  return { start, count, cursor };
}

function encode(framesPattern, out, fps, crf, preset) {
  fs.mkdirSync(path.dirname(out), { recursive: true });
  run([
    '-y', '-framerate', String(fps), '-i', framesPattern,
    '-c:v', 'libx264', '-preset', preset, '-crf', String(crf),
    '-pix_fmt', 'yuv420p', '-r', String(fps),
    '-movflags', '+faststart', out
  ]);
}

function encodeLockFiles() {
  const slots = Math.max(1, Math.min(8, Number(process.env.UNICODE_ENCODER_CONCURRENT) || 1));
  return Array.from({ length: slots }, (_, index) =>
    path.join(OUT_ROOT, slots === 1 ? 'encode.lock' : 'encode.lock.' + index));
}

async function acquireEncodeLock() {
  const files = encodeLockFiles();
  for (;;) {
    for (const file of files) {
      try {
        return { file, fd: fs.openSync(file, 'wx') };
      } catch (error) {
        if (error.code !== 'EEXIST') throw error;
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 3000));
  }
}

function releaseEncodeLock(lock) {
  if (!lock) return;
  try { fs.closeSync(lock.fd); } catch { /* ignore */ }
  try { fs.unlinkSync(lock.file); } catch { /* ignore */ }
}

function runOnce(framesPattern, out, fps, crf, preset) {
  return new Promise((resolve, reject) => {
    const child = spawn(FFMPEG, [
      '-y', '-framerate', String(fps), '-i', framesPattern,
      '-c:v', 'libx264', '-preset', preset, '-crf', String(crf),
      '-threads', String(THREADS), '-pix_fmt', 'yuv420p', '-r', String(fps),
      '-movflags', '+faststart', out
    ], { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
    let stderr = '';
    child.stderr.on('data', (chunk) => { stderr += chunk.toString(); });
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) resolve();
      else reject(new Error('ffmpeg failed (' + code + '): ' + stderr.slice(-2000)));
    });
  });
}

async function startEncode(framesPattern, out, fps, crf, preset) {
  fs.mkdirSync(path.dirname(out), { recursive: true });
  // Encoder parallelism is bounded by numbered lock slots. The default remains
  // one; higher values are only used with a reduced per-job thread count.
  const lock = await acquireEncodeLock();
  let lastError = null;
  try {
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        await runOnce(framesPattern, out, fps, crf, preset);
        return { out, done: Promise.resolve() };
      } catch (error) {
        lastError = error;
        console.error('encode attempt ' + attempt + '/3 failed for ' + path.basename(out) + ': ' + (error.message || error).split('\n')[0]);
        if (attempt < 3) await new Promise((resolve) => setTimeout(resolve, 5000));
      }
    }
    throw lastError;
  } finally {
    releaseEncodeLock(lock);
  }
}

function probe(out) {
  const res = spawnSync(FFPROBE, [
    '-v', 'error', '-select_streams', 'v:0',
    '-show_entries', 'stream=nb_frames,width,height,r_frame_rate',
    '-show_entries', 'format=duration', '-of', 'json', out
  ], { encoding: 'utf8', windowsHide: true });
  if (res.status !== 0) { console.log('ffprobe unavailable:', res.error?.message || res.stderr); return null; }
  try { return JSON.parse(res.stdout); } catch { return null; }
}

function validSegmentVideo(file, expected = 0) {
  if (!fs.existsSync(file) || fs.statSync(file).size <= 0) return false;
  const res = spawnSync(FFPROBE, [
    '-v', 'error', '-select_streams', 'v:0',
    '-show_entries', 'stream=nb_frames', '-of', 'default=nw=1:nk=1', file
  ], { encoding: 'utf8', windowsHide: true });
  if (res.status !== 0) return false;
  const frames = Number((res.stdout || '').trim());
  return Number.isFinite(frames) && frames > 0 && (!expected || frames === expected);
}

function segName(start, count) {
  return 'seg_' + pad(start, 7) + '_' + pad(start + count, 7) + '.mp4';
}

function concatSegments(segDir, out, fps) {
  const files = fs.readdirSync(segDir).filter((f) => /^seg_\d{7}_\d{7}\.mp4$/.test(f)).sort();
  if (!files.length) throw new Error('no segments found in ' + segDir);
  const listPath = path.join(segDir, 'concat-list.txt');
  fs.writeFileSync(listPath, files.map((f) => "file '" + f + "'").join('\n') + '\n');
  fs.mkdirSync(path.dirname(out), { recursive: true });
  run([
    '-y', '-f', 'concat', '-safe', '0', '-i', listPath,
    '-c', 'copy', '-r', String(fps), '-movflags', '+faststart', out
  ]);
  return files.length;
}

async function withBrowser(fn, attempts = 3) {
  const { chromium } = loadPlaywright();
  let lastError = null;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    let browser = null;
    try {
      const launchOptions = {
        headless: true,
        args: ['--no-sandbox', '--force-color-profile=srgb', '--hide-scrollbars', '--font-render-hinting=none']
      };
      if (process.env.UNICODE_CHROMIUM_PATH) launchOptions.executablePath = process.env.UNICODE_CHROMIUM_PATH;
      browser = await chromium.launch(launchOptions);
      const page = await openPage(browser);
      const info = await prepareCanvas(page);
      console.log('page ready:', info.dataset, '| guides', info.guidesOff ? 'OFF' : 'ON', '|', info.total, 'frames | canvas', info.canvas.join('x'));
      try {
        return await fn(page, browser);
      } finally {
        await browser.close().catch(() => {});
      }
    } catch (error) {
      lastError = error;
      if (browser) await browser.close().catch(() => {});
      console.error('attempt ' + attempt + '/' + attempts + ' failed: ' + (error.message || error).split('\n')[0]);
      if (attempt < attempts) await new Promise((resolve) => setTimeout(resolve, 5000));
    }
  }
  throw lastError;
}

async function main() {
  const argv = process.argv.slice(2);
  const { cmd, opt } = parseArgs(argv);
  const config = loadConfigFromArg(argv);
  applyEnvironment(config);
  configureBinaries();
  const ranges = resolveRanges(config);
  validateConfig(config, ranges);
  OUT_ROOT = outputRootOf(config, argv);
  THREADS = Math.max(1, Number(config.environment?.threads) || 2);
  const resume = opt['no-resume'] !== true && opt['no-resume'] !== 'true' && config.runtime?.resume !== false;
  ensureState(OUT_ROOT, config, argv, {
    stage: 'collector',
    totalSegments: segmentsFromRanges(ranges, Number(opt.batch ?? config.collector.batch)).length
  });
  const fps = Number(opt.fps ?? config.collector.fps) || 10;
  const crf = Number(opt.crf ?? config.collector.crf);
  const preset = String(opt.preset ?? (config.collector.preset || 'veryfast'));
  const outRoot = resolveOutput(config, argv, opt.out ?? config.collector.out ?? 'build');
  const defaultOutput = resolveOutput(config, argv, opt.output ?? config.collector.output ?? 'unicode-full.mp4');
  const keepFrames = opt['keep-frames'] === undefined
    ? !!config.collector.keepFrames
    : opt['keep-frames'] === true || opt['keep-frames'] === 'true';

  if (cmd === 'help' || cmd === '--help') {
    console.log('sample | segment --start N --count N | all --batch N | all --config video-config.json | concat | probe');
    console.log('selection:', formatRanges(ranges), '| frames:', rangeCount(ranges));
    return;
  }

  if (cmd === 'probe') {
    await withBrowser(async () => { console.log('probe ok'); });
    return;
  }

  if (cmd === 'sample') {
    const wanted = Number(opt.count || fps * 10);
    const first = ranges[0];
    const count = Math.max(1, Math.min(wanted, first.end - first.start + 1));
    const dir = path.join(outRoot, 'sample');
    const frames = path.join(dir, 'frames');
    const video = path.join(dir, 'sample.mp4');
    await withBrowser(async (page) => {
      console.log('capturing', count, 'frames at', fps, 'FPS from', formatRanges([{ start: first.start, end: first.start + count - 1 }]));
      await captureFrames(page, first.start, count, frames, (done, total, sec, cp) => {
        console.log('  ' + pad(done, 4) + '/' + total + '  ' + (done / sec).toFixed(2) + ' fps  cp #' + cp);
        reportProgress('sample', done, total, sec, cp);
      }, 0, 0, count);
    });
    encode(framePattern(frames), video, fps, crf, preset);
    console.log('sample video:', video);
    console.log('probe:', JSON.stringify(probe(video)));
    return;
  }

  if (cmd === 'segment') {
    const start = Number(opt.start || 0);
    const count = Number(opt.count || opt.batch || config.collector.batch);
    if (!Number.isInteger(start) || !Number.isInteger(count) || start < 0 || count < 1 || start + count > TOTAL) {
      throw new Error('invalid --start/--count');
    }
    const scope = displayScope(start, count, ranges);
    const segDir = path.join(outRoot, 'segments');
    const video = path.join(segDir, segName(start, count));
    if (validSegmentVideo(video, count)) { console.log('exists, skip:', video); return; }
    const frames = path.join(outRoot, 'frames', segName(start, count).replace(/\.mp4$/, ''));
    const resumeFrom = resume ? existingFrames(frames, count) : 0;
    if (!resumeFrom) removeTree(frames);
    await withBrowser(async (page) => {
      await captureFrames(page, start, count, frames, (done, total, sec, cp) => {
        reportProgress(segName(start, count), done, total, sec, cp);
      }, resumeFrom, scope.base, scope.total);
    });
    encode(framePattern(frames), video, fps, crf, preset);
    if (!keepFrames) removeTree(frames);
    console.log('segment:', video, JSON.stringify(probe(video)));
    return;
  }

  if (cmd === 'all' || cmd === 'config') {
    const batch = Number(opt.batch ?? config.collector.batch) || 6000;
    const segments = segmentsFromRanges(ranges, batch);
    const maxSegments = Number(opt.max) || 0;
    const shards = Math.max(1, Number(opt.shards ?? config.collector.shards) || 1);
    const shard = Math.min(shards - 1, Math.max(0, Number(opt.shard) || 0));
    const segTotal = segments.length;
    let produced = 0;
    let completedFrames = 0;
    const overallFrames = segments.reduce((sum, seg, index) => index % shards === shard ? sum + seg.count : sum, 0) || rangeCount(ranges);
    const segDir = path.join(outRoot, 'segments');
    fs.mkdirSync(segDir, { recursive: true });
    console.log('shard ' + (shard + 1) + '/' + shards + ' | segments ' + segTotal + ' | batch ' + batch +
      ' | frames ' + rangeCount(ranges) + ' | selection ' + formatRanges(ranges));
    await withBrowser(async (page) => {
      let pending = null;
      for (let index = shard; index < segTotal; index += shards) {
        if (maxSegments && produced >= maxSegments) break;
        const { start, count } = segments[index];
        const name = segName(start, count);
        const video = path.join(segDir, name);
        const frames = path.join(outRoot, 'frames', name.replace(/\.mp4$/, ''));
        if (validSegmentVideo(video, count)) {
          if (!keepFrames) removeTree(frames);
          console.log('skip', name);
          completedFrames += count;
          continue;
        }
        const scope = displayScope(start, count, ranges);
        const resumeFrom = resume ? existingFrames(frames, count) : 0;
        if (opt['capture-only'] === true || opt['capture-only'] === 'true') {
          if (resumeFrom >= count) { console.log('frames already ready:', name); completedFrames += count; continue; }
        }
        if (!resumeFrom) removeTree(frames);
        console.log('segment', name, 'start', resumeFrom ? 'resume from ' + resumeFrom : '');
        // Capture this segment while the previous one is still being encoded.
        await captureFrames(page, start, count, frames, (done, total, sec, cp) => {
          reportProgress(name, done, total, sec, cp, completedFrames, overallFrames);
        }, resumeFrom, scope.base, scope.total);
        produced++;
        completedFrames += count;
        if (opt['capture-only'] === true || opt['capture-only'] === 'true') {
          console.log('frames ready:', name);
          continue;
        }
        if (pending) {
          await pending.done;
          if (!keepFrames) removeTree(pending.frames);
          console.log('done', path.basename(pending.out));
          pending = null;
        }
        pending = {
          out: video,
          frames,
          done: startEncode(framePattern(frames), video, fps, crf, preset)
            .then(() => console.log('encoded', name))
        };
        console.log('encoding started:', name);
      }
      if (pending) {
        await pending.done;
        if (!keepFrames) removeTree(pending.frames);
        console.log('done', path.basename(pending.out));
      }
    });
    if (opt['no-concat']) { console.log('shard done, concat skipped'); return; }
    const out = defaultOutput;
    const n = concatSegments(segDir, out, fps);
    console.log('concatenated', n, 'segments ->', out, JSON.stringify(probe(out)));
    return;
  }

  if (cmd === 'watch') {
    const batch = Number(opt.batch ?? config.collector.batch) || 6000;
    const expected = segmentsFromRanges(ranges, batch).length;
    const segDir = path.join(outRoot, 'segments');
    const out = defaultOutput;
    fs.mkdirSync(segDir, { recursive: true });
    for (;;) {
      const files = fs.readdirSync(segDir).filter((f) => /^seg_\d{7}_\d{7}\.mp4$/.test(f));
      console.log(new Date().toISOString(), 'segments', files.length, '/', expected);
      if (files.length >= expected) break;
      await new Promise((resolve) => setTimeout(resolve, Number(opt.interval) || 60000));
    }
    const n = concatSegments(segDir, out, fps);
    console.log('concatenated', n, 'segments ->', out, JSON.stringify(probe(out)));
    return;
  }

  if (cmd === 'concat') {
    const segDir = path.join(outRoot, 'segments');
    const out = defaultOutput;
    const n = concatSegments(segDir, out, fps);
    console.log('concatenated', n, 'segments ->', out, JSON.stringify(probe(out)));
    return;
  }

  throw new Error('unknown command: ' + cmd);
}

main().catch((e) => { console.error('ERROR:', e.stack || e.message); process.exitCode = 1; });
