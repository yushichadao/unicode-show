#!/usr/bin/env node
// Config-driven intro/outro clips in the same visual style as the atlas video.
// Identity text is limited to video.tool from video-config.json.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  arg,
  FIXED_TOOL,
  FIXED_TOOL_REPO,
  loadConfigFromArg,
  resolvePath,
  resolveOutput,
  outputRootOf,
  applyEnvironment,
  resolveRanges,
  validateConfig,
  intersectRanges,
  NON_PUA_RANGES,
  rangeCount,
  parseSlides,
  formatCodePoint,
  formatRanges,
  autoRuntime
} from './video-config.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const INDEX = pathToFileURL(path.join(ROOT, 'index.html')).href;
const argv = process.argv.slice(2);
const config = loadConfigFromArg(argv);
applyEnvironment(config);
let ranges = resolveRanges(config);
validateConfig(config, ranges);
const OUT_ROOT = outputRootOf(config, argv);

const NO_PUA = argv.includes('--nopua');
if (NO_PUA) ranges = intersectRanges(ranges, NON_PUA_RANGES);
const SUFFIX = NO_PUA ? '-nopua' : '';
const FFMPEG = process.env.FFMPEG || 'ffmpeg';
const FFPROBE = process.env.FFPROBE || (FFMPEG === 'ffmpeg'
  ? 'ffprobe'
  : path.join(path.dirname(FFMPEG), 'ffprobe' + (process.platform === 'win32' ? '.exe' : '')));
const THREADS = Math.max(1, Number(config.environment?.threads) || 2);
const VIDEO_ENCODER = String(process.env.UNICODE_VIDEO_ENCODER || 'libx264');
const FPS = Number(config.collector.fps) || 10;
const W = 1920;
const H = 1080;

function encoderArgs() {
  const crf = Number(config.collector.crf ?? 18);
  const preset = String(config.collector.preset || 'veryfast');
  if (VIDEO_ENCODER === 'h264_qsv') {
    return ['-c:v', 'h264_qsv', '-low_power', '1', '-global_quality', String(crf)];
  }
  if (VIDEO_ENCODER === 'h264_nvenc') {
    return ['-c:v', 'h264_nvenc', '-gpu', '0', '-preset', 'p4', '-tune', 'hq',
      '-rc', 'constqp', '-qp', String(crf)];
  }
  return ['-c:v', 'libx264', '-preset', preset, '-crf', String(crf), '-threads', String(THREADS)];
}

function pixelFormatArgs() {
  return VIDEO_ENCODER === 'h264_qsv' ? [] : ['-pix_fmt', 'yuv420p'];
}

function chromiumGpuArgs() {
  if (process.platform !== 'win32') return ['--enable-gpu', '--ignore-gpu-blocklist'];
  return ['--enable-gpu', '--use-gl=angle', '--use-angle=d3d11', '--ignore-gpu-blocklist',
    '--enable-gpu-rasterization', '--force_high_performance_gpu'];
}

function loadPlaywright() {
  try {
    return createRequire(path.join(ROOT, 'package.json'))('playwright');
  } catch {
    throw new Error('playwright not found; run npm install in the repository root');
  }
}

function pad(n, width) {
  return String(n).padStart(width, '0');
}

function esc(s) {
  return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
}

function removeTree(dir) {
  if (!fs.existsSync(dir)) return;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const target = path.join(dir, entry.name);
    if (entry.isDirectory()) removeTree(target);
    else fs.unlinkSync(target);
  }
  fs.rmdirSync(dir);
}

function withSuffix(file, suffix) {
  if (!suffix) return file;
  const parsed = path.parse(String(file));
  return path.join(parsed.dir, parsed.name + suffix + parsed.ext);
}

const EXTRA_CSS = `
<style>
.seq{position:absolute;inset:0}
.seq-outro{
  --range-h:272;
  --bg:hsl(272 38% 92%);
  --fg:hsl(272 46% 18%);
  --fg-soft:hsl(272 38% 26%);
  --muted:hsl(272 28% 38% / .90);
  --dim:hsl(272 24% 48% / .85);
  --line:hsl(272 24% 44% / .22);
  --accent:hsl(272 50% 34%);
  background:var(--bg);color:var(--fg);
}
.seq-card{position:absolute;left:var(--center);top:505px;width:760px;height:340px;transform:translate(-50%,-50%);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;background:transparent;transform-origin:center center}
.seq-card svg{position:absolute;inset:0;display:block}
.seq-card rect{fill:none;stroke:var(--accent);stroke-width:4;stroke-dasharray:24 16}
.seq-scan{position:absolute;left:3px;right:3px;height:2px;background:var(--accent);pointer-events:none}
.seq-rail{position:absolute;top:20px;height:300px;width:1px;background:var(--line)}
.seq-rail.l{left:20px}.seq-rail.r{right:20px}
.seq-rail i{position:absolute;left:-7px;width:15px;height:1px;background:var(--line)}
.seq-rail i.on{left:-9px;width:19px;height:3px;background:var(--accent)}
.seq-kicker{font:12px/1.4 var(--pixel);color:var(--muted);letter-spacing:.12em}
.seq-big{font-family:var(--pixel);line-height:1;color:var(--fg);white-space:nowrap;text-align:center}
.seq-rule{height:2px;background:var(--accent);margin:2px 0}
.seq-sub{font:17px/1.6 var(--pixel);color:var(--fg-soft);width:720px;text-align:center;white-space:normal;min-height:56px}
.seq-badge{font:12px/1.4 var(--pixel);color:var(--dim);letter-spacing:.08em}
.seq-ribbon{position:absolute;left:50%;top:390px;transform:translateX(-50%);width:860px;height:28px;overflow:hidden;white-space:nowrap;border-top:1px solid var(--line);border-bottom:1px solid var(--line);font:12px/26px var(--pixel);color:var(--muted);pointer-events:none}
.seq-ribbon > span{display:inline-block;white-space:nowrap}
.cursor{color:var(--accent)}
</style>`;

function buildClips() {
  const video = config.video || {};
  const io = config.introOutro || {};
  const total = rangeCount(ranges);
  const first = ranges[0].start;
  const last = ranges[ranges.length - 1].end;
  const title = String(video.title || 'FULL CHARACTER ATLAS');
  const subtitle = String(video.subtitle || 'EVERY UNICODE CODE POINT, ONE FRAME AT A TIME');
  const tool = FIXED_TOOL;
  const version = String(video.version || 'UNICODE 18.0');
  const runtime = autoRuntime(config, ranges);
  const author = String(video.author || 'Yushichadao');
  const repo = FIXED_TOOL_REPO;
  const introAlias = String(video.introAlias || title || 'FULL CHARACTER ATLAS');
  const outroAlias = String(video.outroAlias || title || 'END OF ATLAS');
  const script = String(video.script || 'LATIN');
  const direction = String(video.direction || 'L / ATLAS');
  const coverage = ranges.length === 1
    ? formatCodePoint(first) + ' ~ ' + formatCodePoint(last)
    : formatRanges(ranges, 4);
  const common = {
    frames: 1,
    total,
    first,
    last,
    title,
    subtitle,
    tool,
    coverage,
    ribbonTokens: ribbonTokens()
  };
  const meta = [];
  if (version) meta.push(['VERSION', version]);
  meta.push(['ALIAS', introAlias], ['AUTHOR', author], ['RUNTIME', runtime]);
  const metaOutro = meta.map(([label, value]) => label === 'ALIAS' ? ['ALIAS', outroAlias] : [label, value]);
  const stats = [
    ['PERCENT', ''],
    ['FRAME RATE', FPS + ' FPS'],
    ['DATABASE TOTAL', total.toLocaleString('en-US')]
  ];
  const encoding = [
    ['DECIMAL', first + ' - ' + last],
    ['HEX', formatCodePoint(first).replace(/^U\+/, '') + ' - ' + formatCodePoint(last).replace(/^U\+/, '')],
    ['FPS', String(FPS)],
    ['TOTAL', total.toLocaleString('en-US')]
  ];
  const props = [
    ['CODE POINT', formatCodePoint(first)],
    ['CATEGORY', 'INTRO'],
    ['SCRIPT', script],
    ['DIRECTION', direction],
    ['REPO', repo]
  ];
  const encodingOutro = [
    ['DECIMAL', String(last)],
    ['HEX', formatCodePoint(last).replace(/^U\+/, '')],
    ['FPS', String(FPS)],
    ['TOTAL', total.toLocaleString('en-US')]
  ];
  const propsOutro = props.map(([label, value], i) => {
    if (i === 0) return ['CODE POINT', formatCodePoint(last)];
    if (label === 'CATEGORY') return ['CATEGORY', 'OUTRO'];
    return [label, value];
  });
  const customIntro = parseSlides(io.introSlides);
  const customOutro = parseSlides(io.outroSlides);
  const introSlides = customIntro.length ? customIntro : [
    ['INTRO', subtitle],
    ['AUTHOR', author],
    ['DATASET', total.toLocaleString('en-US') + ' CODE POINTS / ALL CHARACTERS'],
    ['COVERAGE', 'U+0000 - U+10FFFF / FULL PLANE RANGE'],
    ['SOURCE', version + ' UCD / CODECHARTS PDF'],
    ['START', 'ENTERING THE ATLAS NOW']
  ].filter((row) => row[1]);
  const outroSlides = customOutro.length ? customOutro : [
    ['END', 'THE FINAL FRAME OF THE FULL UNICODE SPACE'],
    ['AFTERWORD', total.toLocaleString('en-US') + ' FRAMES / ONE CODE POINT PER FRAME'],
    ['COMPLETE', 'U+0000 - U+10FFFF / ALL PLANES COVERED'],
    ['CREDITS', 'AUTHOR: ' + author + ' / ' + version],
    ['REPO', 'SOURCE CODE: ' + repo],
    ['THANKS', 'THANKS FOR WATCHING']
  ].filter((row) => row[1]);

  return {
    intro: {
      ...common,
      frames: Math.max(1, Number(io.introFrames) || 150),
      label: 'INTRO',
      meta,
      stats,
      plane: [['PLANE', 'INTRO SEQUENCE'], ['RANGE', coverage]],
      block: [['NAME', introAlias], ['RANGE', coverage], ['BLOCK', 'OPENING SEQUENCE']],
      encoding,
      props,
      slides: introSlides
    },
    outro: {
      ...common,
      frames: Math.max(1, Number(io.outroFrames) || 100),
      label: 'OUTRO',
      meta: metaOutro,
      stats,
      plane: [['PLANE', 'FINAL SEQUENCE'], ['RANGE', coverage]],
      block: [['NAME', outroAlias], ['RANGE', coverage], ['BLOCK', 'CLOSING SEQUENCE']],
      encoding: encodingOutro,
      props: propsOutro,
      slides: outroSlides
    }
  };
}

function ribbonTokens() {
  const out = [];
  for (const range of ranges) {
    out.push(range.start);
    if (range.end !== range.start) out.push(range.end);
    if (out.length >= 6) break;
  }
  if (out.length < 2) out.push(ranges[0].end);
  return [...new Set(out)].slice(0, 6);
}

function clamp01(v) {
  return Math.max(0, Math.min(1, v));
}

function ease(v) {
  const t = clamp01(v);
  return t * t * (3 - 2 * t);
}

function fmtPct(v) {
  return v < 1 ? v.toFixed(4) : v.toFixed(2);
}

function typeText(text, local, start, span, cursor = false) {
  const n = Math.min(text.length, Math.floor(ease((local - start) / span) * text.length));
  const body = esc(text.slice(0, n));
  return body + (cursor && n < text.length && Math.floor(local) % 4 < 2 ? '<span class="cursor">_</span>' : '');
}

function rows(pairs, reveal = 999, step = 3, span = 3, hold = 0) {
  return pairs.map(([label, value], i) => {
    const a = (0.28 + 0.72 * ease((Math.max(reveal, hold) - i * step) / span)).toFixed(3);
    return `<div class="row"><span class="label" style="opacity:${a}">${esc(label)}:</span><span class="value" style="opacity:${a}">${esc(value)}</span></div>`;
  }).join('');
}

function lineRows(pairs, reveal = 999, step = 3, span = 3, hold = 0) {
  return pairs.map(([label, value], i) => {
    const a = (0.28 + 0.72 * ease((Math.max(reveal, hold) - i * step) / span)).toFixed(3);
    return `<div class="line"><span class="label" style="opacity:${a}">${esc(label)}:</span><span class="value" style="opacity:${a}">${esc(value)}</span></div>`;
  }).join('');
}

function rail(frame, total, side) {
  const active = Math.floor((frame / total) * 9) % 9;
  return `<div class="seq-rail ${side}">${Array.from({ length: 9 }, (_, i) =>
    `<i class="${i === active ? 'on' : ''}" style="top:${(i / 8) * 100}%"></i>`).join('')}</div>`;
}

function ribbon(frame, label, tokens) {
  const ordered = label === 'INTRO' ? tokens : [...tokens].reverse();
  const line = Array.from({ length: 3 }, (_, r) =>
    ordered.map((cp, i) => formatCodePoint(cp) + ' / ' + pad((cp + frame * 31 + r * 977 + i) % 1114112, 7)).join('   ')
  ).join('   ');
  return `<div class="seq-ribbon"><span style="transform:translateX(${-(frame * 17) % 720}px)">${esc(line)}</span></div>`;
}

function markup(clip, frame) {
  const total = clip.frames;
  const pct = ((frame + 1) / total) * 100;
  const per = total / clip.slides.length;
  const idx = Math.min(clip.slides.length - 1, Math.floor(frame / per));
  const local = frame - idx * per;
  const [bigRaw, subRaw] = clip.slides[idx];
  const cardAlpha = (0.72 + 0.28 * ease((local + 1) / 3)) * (0.72 + 0.28 * ease((per - local + 1) / 3));
  const stretchX = (0.62 + 0.38 * ease(local / 8)).toFixed(3);
  const ruleWidth = (520 * ease((local + 2) / 8)).toFixed(1);
  const big = typeText(bigRaw, local, -4, 8, true);
  const sub = typeText(subRaw, local, 2, 10);
  const fontSize = Math.min(96, Math.floor(540 / bigRaw.length));
  const dashOffset = -(frame * 4) % 40;
  const scanTop = (6 + (local / per) * 328).toFixed(1);
  const cp = clip.label === 'INTRO' ? clip.first : clip.last;
  const codePoint = formatCodePoint(cp).replace(/^U\+/, '');
  const kicker = clip.label === 'INTRO' ? 'UNICODE ATLAS / OPENING SEQUENCE' : 'UNICODE ATLAS / CLOSING SEQUENCE';
  const badge = clip.label === 'INTRO' ? `CP ${codePoint} / ${pad(total, 4)} FRAMES` : `CP ${codePoint} / COMPLETE`;
  const stats = clip.stats.map(([label, value], i) => i === 0 ? [label, fmtPct(pct) + '%'] : [label, value]);
  const props = clip.props.map(([label, value], i) => i === 0 ? [label, formatCodePoint(cp)] : [label, value]);
  const cls = clip.label === 'INTRO' ? 'seq seq-intro' : 'seq seq-outro';
  return `${EXTRA_CSS}
<div class="${cls}">
<div class="progress"><div class="fill" style="width:${pct.toFixed(4)}%"></div><span class="pl">${pad(frame + 1, 7)} / ${pad(total, 7)}</span><span class="pr">${fmtPct(pct)}%</span></div>
<div class="meta">${rows(clip.meta, local + 1, 3, 3, frame)}</div>
<div class="pct">${rows(stats, local + 3, 3, 3, frame)}</div>
<div class="plane">${rows(clip.plane, local + 5, 3, 3, frame)}</div>
<div class="seq-card" style="opacity:${cardAlpha.toFixed(3)};transform:translate(-50%,-50%) scaleX(${stretchX})">${rail(frame, total, 'l')}${rail(frame, total, 'r')}<svg width="760" height="340" viewBox="0 0 760 340"><rect x="3" y="3" width="754" height="334" stroke-dashoffset="${dashOffset}"/></svg><div class="seq-scan" style="top:${scanTop}px;opacity:${(0.14 + 0.18 * cardAlpha).toFixed(3)}"></div><div class="seq-kicker">${kicker}</div><div class="seq-big" style="font-size:${fontSize}px">${big}</div><div class="seq-rule" style="width:${ruleWidth}px"></div><div class="seq-sub">${sub}</div><div class="seq-badge">${badge}</div>${ribbon(frame, clip.label, clip.ribbonTokens)}</div>
<div class="block">${rows(clip.block, local + 7, 3, 3, frame)}</div>
<div class="encoding">${lineRows(clip.encoding, local + 9, 3, 3, frame)}</div>
<div class="props">${rows(props, local + 11, 3, 3, frame)}</div>
</div>`;
}

async function captureClip(name, clip, out) {
  const { chromium } = loadPlaywright();
  const framesDir = path.resolve(OUT_ROOT, name + SUFFIX, 'frames');
  removeTree(framesDir);
  fs.mkdirSync(framesDir, { recursive: true });
  fs.mkdirSync(path.dirname(out), { recursive: true });

  const launchOptions = {
    headless: true,
    args: ['--no-sandbox', '--force-color-profile=srgb', '--hide-scrollbars', '--font-render-hinting=none',
      ...chromiumGpuArgs()]
  };
  if (process.env.UNICODE_CHROMIUM_PATH) launchOptions.executablePath = process.env.UNICODE_CHROMIUM_PATH;
  const browser = await chromium.launch(launchOptions);
  try {
    const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1, reducedMotion: 'reduce' });
    await page.goto(INDEX, { waitUntil: 'load', timeout: 300000 });
    await page.waitForFunction(() => !!(window.UCDATA && window.CHART_GLYPHS && document.getElementById('counter')), null, { timeout: 300000 });
    await page.waitForFunction(() => window.__FONT_READY === true || !!window.__FONT_ERROR, null, { timeout: 300000 });
    const fonts = await page.evaluate(() => ({
      ready: window.__FONT_READY === true,
      error: window.__FONT_ERROR || ''
    }));
    if (!fonts.ready) {
      throw new Error('REQUIRED FONTS NOT INSTALLED/LOADED: ' + (fonts.error || 'unknown') +
        ' / RUN npm run fonts THEN npm run setup');
    }
    await page.evaluate(() => document.fonts.ready);
    await page.evaluate(() => {
      document.getElementById('loading')?.remove();
      document.getElementById('setBtn')?.click();
      document.querySelector('.dataset-item[data-id="all"]')?.click();
      document.body.classList.add('guides-off');
      const ctl = document.getElementById('ctl');
      if (ctl) ctl.style.display = 'none';
      document.documentElement.style.setProperty('--ctl-h', '0px');
      const vp = document.querySelector('.viewport');
      if (vp) vp.style.height = '1080px';
      const canvas = document.getElementById('canvas');
      canvas.style.setProperty('--scale', '1');
      canvas.style.width = '1920px';
      canvas.style.height = '1080px';
    });

    for (let i = 0; i < clip.frames; i++) {
      const html = markup(clip, i);
      await page.evaluate((value) => { document.getElementById('canvas').innerHTML = value; }, html);
      await page.screenshot({
        path: path.join(framesDir, 'frame_' + pad(i + 1, 7) + '.png'),
        clip: { x: 0, y: 0, width: W, height: H },
        animations: 'disabled'
      });
      if ((i + 1) % 25 === 0) console.log(name, i + 1 + '/' + clip.frames);
    }
  } finally {
    await browser.close().catch(() => {});
  }

  const res = spawnSync(FFMPEG, [
    '-y', '-loglevel', 'error', '-framerate', String(FPS),
    '-i', path.join(framesDir, 'frame_%07d.png'),
    ...encoderArgs(),
    ...pixelFormatArgs(), '-r', String(FPS), '-movflags', '+faststart', out
  ], { encoding: 'utf8', windowsHide: true, maxBuffer: 32 * 1024 * 1024 });
  if (res.status !== 0) throw new Error('ffmpeg failed: ' + (res.stderr || '').slice(-1000));

  const probe = spawnSync(FFPROBE, [
    '-v', 'error', '-select_streams', 'v:0',
    '-show_entries', 'stream=nb_frames,width,height,r_frame_rate',
    '-show_entries', 'format=duration,size', '-of', 'json', out
  ], { encoding: 'utf8', windowsHide: true });
  console.log(name + ':', out, probe.stdout.trim());
  removeTree(framesDir);
}

const clips = buildClips();
const introOut = resolveOutput(config, argv, withSuffix(arg(argv, 'intro', config.compositor.intro), SUFFIX));
const outroOut = resolveOutput(config, argv, withSuffix(arg(argv, 'outro', config.compositor.outro), SUFFIX));
console.log('selection:', formatRanges(ranges), '| frames:', rangeCount(ranges), '| identity:', config.video.tool || '(none)');
if (argv.includes('--dry-run')) {
  console.log(JSON.stringify(clips, null, 2));
  process.exit(0);
}
await captureClip('intro', clips.intro, introOut);
await captureClip('outro', clips.outro, outroOut);
console.log('INTRO_OUTRO_DONE', introOut, outroOut);
