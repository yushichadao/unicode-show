#!/usr/bin/env node
// Replace only the frames whose chart notes changed, then re-encode only the affected segments.
// Unaffected frames/segments are hard-linked from the old output root and never modified.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import { loadConfigFromArg, applyEnvironment, resolveRanges, rangeCount, segmentsFromRanges } from './video-config.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const INDEX = pathToFileURL(path.join(ROOT, 'index.html')).href;
const TOTAL = 0x110000;
const argv = process.argv.slice(2);
const config = loadConfigFromArg(argv);
applyEnvironment(config);
const RANGES = resolveRanges(config);
const DISPLAY_TOTAL = rangeCount(RANGES);
const SEGMENTS = segmentsFromRanges(RANGES, Number(config.collector?.batch) || 6000);

const FFMPEG = process.env.FFMPEG || 'ffmpeg';
const FFPROBE = process.env.FFPROBE || 'ffprobe';
const FPS = Number(config.collector?.fps) || 10;
const CRF = Number(config.collector?.crf ?? 18);
const PRESET = String(config.collector?.preset || 'veryfast');
const ENCODER = String(process.env.UNICODE_VIDEO_ENCODER || config.environment?.videoEncoder || 'libx264');

function parseArgs(list) {
  const opt = {};
  for (let i = 0; i < list.length; i++) {
    const token = list[i];
    if (!token.startsWith('--')) continue;
    const key = token.slice(2);
    const next = list[i + 1];
    if (next != null && !next.startsWith('--')) { opt[key] = next; i++; }
    else opt[key] = true;
  }
  return opt;
}

const opt = parseArgs(argv);
const oldRoot = path.resolve(ROOT, String(opt['old-root'] || 'build/full-atlas'));
const newRoot = path.resolve(ROOT, String(opt['new-root'] || 'build/full-atlas-notesfix'));
const listFile = opt.list ? path.resolve(ROOT, String(opt.list)) : null;
const captureOnly = opt['capture-only'] === true || opt['capture-only'] === 'true';
const limit = Math.max(0, Number(opt.limit) || 0);
const pad = (n, width) => String(n).padStart(width, '0');
const segForCp = (cp) => {
  const found = SEGMENTS.find((seg) => cp >= seg.start && cp < seg.start + seg.count);
  if (!found) throw new Error('code point ' + hex(cp) + ' is outside the configured selection');
  return found;
};
const segNameOf = (seg) => 'seg_' + pad(seg.start, 7) + '_' + pad(seg.start + seg.count, 7);
const frameNumberOf = (seg, cp) => cp - seg.start + 1;
function displayIndexOf(cp) {
  let offset = 0;
  for (const range of RANGES) {
    if (cp < range.start) break;
    if (cp > range.end) { offset += range.end - range.start + 1; continue; }
    return offset + (cp - range.start);
  }
  return cp;
}
const hex = (cp) => 'U+' + cp.toString(16).toUpperCase().padStart(4, '0');

function parseCodePoint(value) {
  const text = String(value).trim();
  if (/^U\+/i.test(text)) return parseInt(text.slice(2), 16);
  if (/^0x/i.test(text)) return parseInt(text.slice(2), 16);
  return Number(text);
}

function loadCodePoints() {
  if (opt.cps) return String(opt.cps).split(/[,\s]+/).filter(Boolean).map(parseCodePoint);
  if (!listFile) throw new Error('provide --list <json> or --cps <list>');
  const data = JSON.parse(fs.readFileSync(listFile, 'utf8'));
  const cps = Array.isArray(data) ? data : data.cps;
  if (!Array.isArray(cps)) throw new Error('code point list missing .cps');
  return cps.map(Number);
}

function loadPlaywright() {
  try {
    return createRequire(path.join(ROOT, 'package.json'))('playwright');
  } catch {
    throw new Error('playwright not found; run npm install in the repository root');
  }
}

function mkdir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function linkOrCopy(from, to) {
  if (fs.existsSync(to)) return;
  try {
    fs.linkSync(from, to);
  } catch (error) {
    if (error.code === 'EPERM' || error.code === 'EXDEV' || error.code === 'EOPNOTSUPP' || error.code === 'EINVAL') {
      fs.copyFileSync(from, to);
      return;
    }
    if (error.code === 'EEXIST') return;
    throw error;
  }
}

function frameFiles(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter((name) => /^frame_\d{7}\.png$/.test(name));
}

function extractFramesFromSegment(video, dir, expected) {
  const result = spawnSync(FFMPEG, [
    '-hide_banner', '-loglevel', 'error', '-y', '-i', video,
    '-fps_mode', 'passthrough', '-start_number', '1', path.join(dir, 'frame_%07d.png')
  ], { stdio: 'inherit', windowsHide: true });
  if (result.error) throw new Error('frame extraction failed: ' + result.error.message);
  if (result.status !== 0) throw new Error('frame extraction failed: ffmpeg exit ' + result.status);
  const files = frameFiles(dir);
  if (files.length !== expected) throw new Error(video + ': extracted ' + files.length + ' frames, expected ' + expected);
}

function prepareFrameDirs(affected) {
  const perSegment = new Map();
  for (const cp of affected) {
    const seg = segForCp(cp);
    if (!perSegment.has(seg.start)) perSegment.set(seg.start, { seg, numbers: new Set() });
    perSegment.get(seg.start).numbers.add(frameNumberOf(seg, cp));
  }
  for (const [start, entry] of perSegment) {
    const { seg, numbers } = entry;
    const name = segNameOf(seg);
    const oldDir = path.join(oldRoot, 'frames', name);
    const newDir = path.join(newRoot, 'frames', name);
    mkdir(newDir);
    const files = frameFiles(oldDir);
    let prepared = 0;
    if (files.length === seg.count) {
      for (let i = 1; i <= seg.count; i++) {
        if (numbers.has(i)) continue;
        const file = 'frame_' + pad(i, 7) + '.png';
        linkOrCopy(path.join(oldDir, file), path.join(newDir, file));
        prepared++;
      }
    } else {
      if (!opt['extract-frames']) {
        throw new Error('old frames missing in ' + oldDir + ' (found ' + files.length + ', expected ' + seg.count + '); pass --extract-frames');
      }
      const video = path.join(oldRoot, 'segments', name + '.mp4');
      if (!fs.existsSync(video)) throw new Error('old segment not found: ' + video);
      extractFramesFromSegment(video, newDir, seg.count);
      prepared = seg.count;
    }
    console.log('prepared', name, '| reused', prepared, '| to capture', numbers.size);
  }
  return perSegment;
}

function collectRuns(cps) {
  const runs = [];
  for (const cp of cps) {
    const last = runs[runs.length - 1];
    if (last && cp === last[last.length - 1] + 1) last.push(cp);
    else runs.push([cp]);
  }
  return runs;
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
    error: window.__FONT_ERROR || ''
  }));
  if (!fonts.ready) throw new Error('REQUIRED FONTS NOT INSTALLED/LOADED: ' + (fonts.error || 'unknown'));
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
      canvas: [document.getElementById('canvas').getBoundingClientRect().width,
        document.getElementById('canvas').getBoundingClientRect().height]
    };
  });
  if (info.total !== TOTAL) throw new Error('unexpected frame total: ' + info.total);
  if (!info.guidesOff) throw new Error('guides off failed');
  if (info.canvas[0] !== 1920 || info.canvas[1] !== 1080) throw new Error('canvas is not 1920x1080');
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
    if (mode.textContent.trim() === 'POS') mode.click();
    const input = document.getElementById('jumpInput');
    input.value = String(p);
    document.getElementById('jumpBtn').click();
  }, position + 1);
  const got = await cursorOf(page);
  if (got !== position) throw new Error('seek failed: wanted ' + position + ', got ' + got);
}

function ensureGlyphShardsExpr(cp) {
  return [
    '(async()=>{',
    'const cp=' + cp + ';',
    'const want=[cp];',
    'const items=(window.RADICAL_DATA&&window.RADICAL_DATA[String(cp)])||[];',
    'for(const item of items){const t=item&&item[1];',
    'if(typeof t==="string"&&/^[0-9A-F]{4,6}$/.test(t)){const n=parseInt(t,16);if(Number.isFinite(n))want.push(n);}',
    'const g=Array.from(String(item&&item[0]||""))[0];if(g){const gc=g.codePointAt(0);if(Number.isFinite(gc))want.push(gc);}}',
    'const sel="#canvas .sysglyph,#canvas .glyph-radicals b,#canvas .jmap .pdfchar";',
    'let bad=document.querySelectorAll(sel).length;let loaded=false;',
    'for(const n of want){if(window.chartShardReady&&window.loadChartShard&&!window.chartShardReady(n)){',
    'const ok=await window.loadChartShard(n);if(ok)loaded=true;}}',
    'if(bad||loaded){document.getElementById("prev").click();document.getElementById("next").click();',
    'bad=document.querySelectorAll(sel).length;}',
    'let wait=0;while(!(window.__NOTE_READY===true && window.__NOTE_CP===cp) && wait++<3000) await new Promise(r=>setTimeout(r,10));',
    'if(!(window.__NOTE_READY===true && window.__NOTE_CP===cp)) throw new Error("NOTE RENDER TIMEOUT @ cp "+cp);',
    'return {loaded:loaded,bad:bad};',
    '})()'
  ].join('');
}

function displayProgressExpr(cp) {
  const index = displayIndexOf(cp) + 1;
  const total = DISPLAY_TOTAL;
  const pct = (index / total * 100).toFixed(4);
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

async function captureRun(page, cdp, run, shotOpts, fallbackOpts, onFrame) {
  await seek(page, run[0]);
  const locator = page.locator('#canvas');
  for (let j = 0; j < run.length; j++) {
    const cp = run[j];
    if (j > 0) {
      const expr = "document.getElementById('next').click()";
      if (cdp) await cdp.send('Runtime.evaluate', { expression: expr });
      else await page.evaluate(expr);
    }
    const expr = ensureGlyphShardsExpr(cp);
    let checked;
    if (cdp) checked = await cdp.send('Runtime.evaluate', { expression: expr, awaitPromise: true });
    else checked = await page.evaluate(expr);
    if (cdp && checked.exceptionDetails) {
      throw new Error('SHARD/FONT CHECK FAILED @ ' + hex(cp) + ': ' +
        (checked.exceptionDetails.exception?.description || checked.exceptionDetails.text || 'unknown'));
    }
    const value = cdp ? checked.result?.value : checked;
    if (value?.bad) throw new Error('SYSTEM FONT FALLBACK DETECTED @ ' + hex(cp) + ': ' + value.bad + ' node(s)');
    const progress = displayProgressExpr(cp);
    if (cdp) await cdp.send('Runtime.evaluate', { expression: progress });
    else await page.evaluate(progress);
    let buffer;
    if (cdp) {
      const shot = await cdp.send('Page.captureScreenshot', shotOpts);
      buffer = Buffer.from(shot.data, 'base64');
    } else {
      buffer = await locator.screenshot(fallbackOpts);
    }
    if (!buffer.length) throw new Error('empty screenshot @ ' + hex(cp));
    onFrame(cp, buffer);
  }
}

function encoderArgs() {
  if (ENCODER === 'h264_qsv') {
    return ['-c:v', 'h264_qsv', '-low_power', '1', '-global_quality', String(CRF)];
  }
  if (ENCODER === 'h264_nvenc') {
    return ['-c:v', 'h264_nvenc', '-gpu', '0', '-preset', 'p4', '-tune', 'hq',
      '-rc', 'constqp', '-qp', String(CRF)];
  }
  return ['-c:v', 'libx264', '-preset', PRESET, '-crf', String(CRF), '-threads', '2'];
}

function pixelFormatArgs() {
  return ENCODER === 'h264_qsv' ? [] : ['-pix_fmt', 'yuv420p'];
}

function run(bin, args, label) {
  const result = spawnSync(bin, args, { stdio: 'inherit', windowsHide: true });
  if (result.error) throw new Error(label + ': ' + result.error.message);
  if (result.status !== 0) throw new Error(label + ': exit ' + result.status);
}

function probeFrames(file) {
  const result = spawnSync(FFPROBE, [
    '-v', 'error', '-select_streams', 'v:0',
    '-show_entries', 'stream=nb_frames', '-of', 'default=nw=1:nk=1', file
  ], { encoding: 'utf8', windowsHide: true });
  const frames = Number(String(result.stdout || '').trim());
  return Number.isFinite(frames) ? frames : 0;
}

function linkUnchangedSegments(affectedStarts) {
  const oldDir = path.join(oldRoot, 'segments');
  const newDir = path.join(newRoot, 'segments');
  mkdir(newDir);
  const names = fs.readdirSync(oldDir).filter((name) => /^seg_\d{7}_\d{7}\.mp4$/.test(name));
  let linked = 0;
  for (const name of names) {
    const match = /^seg_(\d{7})_/.exec(name);
    const start = match ? Number(match[1]) : -1;
    if (affectedStarts.has(start)) continue;
    linkOrCopy(path.join(oldDir, name), path.join(newDir, name));
    linked++;
  }
  for (const name of ['intro.mp4', 'outro.mp4']) {
    const from = [path.join(oldRoot, name), path.join(path.dirname(oldRoot), name)].find((file) => fs.existsSync(file));
    if (from) linkOrCopy(from, path.join(newRoot, name));
  }
  console.log('linked unchanged segments:', linked, '| affected:', affectedStarts.size);
}

function encodeAffectedSegments(perSegment) {
  for (const [start, entry] of [...perSegment.entries()].sort((a, b) => a[0] - b[0])) {
    const name = segNameOf(entry.seg);
    const expected = entry.seg.count;
    const frames = path.join(newRoot, 'frames', name, 'frame_%07d.png');
    const out = path.join(newRoot, 'segments', name + '.mp4');
    if (!captureOnly && fs.existsSync(out) && probeFrames(out) === expected) {
      console.log('segment exists, skip:', name);
      continue;
    }
    console.log('encoding:', name);
    run(FFMPEG, [
      '-y', '-framerate', String(FPS), '-i', frames,
      ...encoderArgs(), ...pixelFormatArgs(), '-r', String(FPS),
      '-movflags', '+faststart', out
    ], 'ffmpeg ' + name);
    const count = probeFrames(out);
    if (count !== expected) throw new Error(name + ': frame count ' + count + ', expected ' + expected);
  }
}

async function main() {
  const raw = loadCodePoints();
  const cps = [...new Set(raw)].filter((cp) => Number.isInteger(cp) && cp >= 0 && cp < TOTAL).sort((a, b) => a - b);
  if (!cps.length) throw new Error('no valid code points');
  const selected = limit ? cps.slice(0, limit) : cps;
  const affectedStarts = new Set(selected.map((cp) => segForCp(cp).start));
  console.log('notesfix:', selected.length, 'frames /', affectedStarts.size, 'segments | display total', DISPLAY_TOTAL, '|',
    'old', oldRoot, '-> new', newRoot);

  const perSegment = prepareFrameDirs(selected);
  const runs = collectRuns(selected);
  console.log('capture runs:', runs.length);

  const shotOpts = { format: 'png', fromSurface: true, captureBeyondViewport: false,
    clip: { x: 0, y: 0, width: 1920, height: 1080, scale: 1 } };
  const fallbackOpts = { type: 'png', animations: 'disabled' };
  let cdp = null;
  try {
    const chromium = loadPlaywright().chromium;
    const launchOptions = {
      headless: true,
      args: ['--no-sandbox', '--force-color-profile=srgb', '--hide-scrollbars',
        '--font-render-hinting=none', '--enable-gpu', '--use-gl=angle',
        '--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu-rasterization',
        '--force_high_performance_gpu']
    };
    if (process.env.UNICODE_CHROMIUM_PATH) launchOptions.executablePath = process.env.UNICODE_CHROMIUM_PATH;
    const browser = await chromium.launch(launchOptions);
    try {
      const page = await openPage(browser);
      const info = await prepareCanvas(page);
      console.log('page ready:', info.total, 'frames | canvas', info.canvas.join('x'));
      try {
        cdp = await page.context().newCDPSession(page);
        await cdp.send('Page.enable');
        await cdp.send('Runtime.enable');
        await cdp.send('Page.captureScreenshot', shotOpts);
      } catch (error) {
        if (cdp) await cdp.detach().catch(() => {});
        cdp = null;
        console.log('CDP screenshots unavailable, using locator fallback:', error.message);
      }
      const started = Date.now();
      let done = 0;
      const writeFrame = (cp, buffer) => {
        const seg = segForCp(cp);
        const number = pad(frameNumberOf(seg, cp), 7);
        fs.writeFileSync(path.join(newRoot, 'frames', segNameOf(seg), 'frame_' + number + '.png'), buffer);
        done++;
        if (done % 100 === 0 || done === selected.length) {
          const sec = Math.max(0.001, (Date.now() - started) / 1000);
          console.log('  ' + done + '/' + selected.length + '  ' + (done / sec).toFixed(2) +
            ' fps  cp ' + hex(cp));
        }
      };
      for (const run of runs) {
        await captureRun(page, cdp, run, shotOpts, fallbackOpts, writeFrame);
      }
      if (cdp) await cdp.detach().catch(() => {});
    } finally {
      await browser.close().catch(() => {});
    }
  } catch (error) {
    console.error('CAPTURE ERROR:', error.stack || error.message);
    process.exitCode = 1;
    return;
  }

  for (const [start, entry] of perSegment) {
    const name = segNameOf(entry.seg);
    const dir = path.join(newRoot, 'frames', name);
    const files = new Set(frameFiles(dir));
    const missing = [...entry.numbers].filter((n) => !files.has('frame_' + pad(n, 7) + '.png'));
    if (missing.length) throw new Error(name + ': missing ' + missing.length + ' patched frames');
    if (files.size !== entry.seg.count) throw new Error(name + ': frame count ' + files.size + ', expected ' + entry.seg.count);
  }

  if (!captureOnly) {
    linkUnchangedSegments(affectedStarts);
    encodeAffectedSegments(perSegment);
    const report = {
      oldRoot,
      newRoot,
      frames: selected.length,
      segments: [...affectedStarts].sort((a, b) => a - b),
      encoder: ENCODER,
      fps: FPS,
      crf: CRF
    };
    fs.writeFileSync(path.join(newRoot, 'notesfix-report.json'), JSON.stringify(report, null, 2));
    console.log('NOTESFIX_DONE', path.join(newRoot, 'notesfix-report.json'));
  } else {
    console.log('NOTESFIX_CAPTURE_ONLY_DONE', selected.length);
  }
}

main().catch((error) => {
  console.error('ERROR:', error.stack || error.message);
  process.exitCode = 1;
});
