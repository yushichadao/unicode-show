#!/usr/bin/env node
// Capture intro/outro clips in the same visual style as the Unicode atlas video.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const INDEX = path.join(ROOT, 'index.html').replace(/\\/g, '/');
const FFMPEG = process.env.FFMPEG || 'ffmpeg';
const FFPROBE = process.env.FFPROBE || (FFMPEG === 'ffmpeg' ? 'ffprobe' : path.join(path.dirname(FFMPEG), 'ffprobe.exe'));
const FPS = 10;
const W = 1920;
const H = 1080;
const MODE = process.argv.includes('--nopua') ? 'nopua' : 'full';
const SUFFIX = MODE === 'nopua' ? '-nopua' : '';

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

const CLIPS = {
  intro: {
    frames: 150,
    label: 'INTRO',
    meta: [
      ['VERSION', 'UNICODE 18.0'],
      ['ALIAS', 'FULL CHARACTER ATLAS'],
      ['AUTHOR', 'Yushichadao'],
      ['RUNTIME', '30:57:16.2']
    ],
    stats: [
      ['PERCENT', ''],
      ['FRAME RATE', '10 FPS'],
      ['DATABASE TOTAL', '1,114,112']
    ],
    plane: [['PLANE', 'INTRO SEQUENCE'], ['RANGE', 'U+0000 ~ U+10FFFF']],
    block: [['NAME', 'FULL CHARACTER ATLAS'], ['RANGE', 'U+0000 ~ U+10FFFF'], ['BLOCK', 'OPENING SEQUENCE']],
    encoding: [['DECIMAL', '0 - 1114111'], ['HEX', '0000 - 10FFFF'], ['FPS', '10'], ['TOTAL', '1,114,112']],
    props: [
      ['CODE POINT', 'U+0000'],
      ['CATEGORY', 'INTRO'],
      ['SCRIPT', 'LATIN'],
      ['DIRECTION', 'L / ATLAS'],
      ['REPO', 'GITHUB.COM/Yushichadao/UNICODE-SHOW']
    ],
    slides: [
      ['INTRO', 'EVERY UNICODE CODE POINT, ONE FRAME AT A TIME'],
      ['AUTHOR', 'Yushichadao'],
      ['DATASET', '1,114,112 CODE POINTS / ALL CHARACTERS'],
      ['COVERAGE', 'U+0000 - U+10FFFF / FULL PLANE RANGE'],
      ['SOURCE', 'UNICODE 18.0 UCD / CODECHARTS PDF'],
      ['START', 'ENTERING THE ATLAS NOW']
    ]
  },
  outro: {
    frames: 100,
    label: 'OUTRO',
    meta: [
      ['VERSION', 'UNICODE 18.0'],
      ['ALIAS', 'END OF ATLAS'],
      ['AUTHOR', 'Yushichadao'],
      ['RUNTIME', '30:57:16.2']
    ],
    stats: [
      ['PERCENT', '100.0000%'],
      ['FRAME RATE', '10 FPS'],
      ['DATABASE TOTAL', '1,114,112']
    ],
    plane: [['PLANE', 'FINAL SEQUENCE'], ['RANGE', 'U+0000 ~ U+10FFFF']],
    block: [['NAME', 'FULL CHARACTER ATLAS'], ['RANGE', 'U+0000 ~ U+10FFFF'], ['BLOCK', 'CLOSING SEQUENCE']],
    encoding: [['DECIMAL', '1114111'], ['HEX', '10FFFF'], ['FPS', '10'], ['TOTAL', '1,114,112']],
    props: [
      ['CODE POINT', 'U+10FFFF'],
      ['CATEGORY', 'OUTRO'],
      ['SCRIPT', 'LATIN'],
      ['DIRECTION', 'L / ATLAS'],
      ['REPO', 'GITHUB.COM/Yushichadao/UNICODE-SHOW']
    ],
    slides: [
      ['END', 'THE FINAL FRAME OF THE FULL UNICODE SPACE'],
      ['AFTERWORD', '1,114,112 FRAMES / ONE CODE POINT PER FRAME'],
      ['COMPLETE', 'U+0000 - U+10FFFF / ALL PLANES COVERED'],
      ['CREDITS', 'AUTHOR: Yushichadao / UNICODE 18.0'],
      ['REPO', 'SOURCE CODE: GITHUB.COM/Yushichadao/UNICODE-SHOW'],
      ['THANKS', 'THANKS FOR WATCHING']
    ]
  }
};

const NON_PUA_TOTAL = 976644;
const NON_PUA_RANGES = [
  [0x0000, 0xDFFF],
  [0xF900, 0xEFFFF],
  [0xFFFFE, 0xFFFFF],
  [0x10FFFE, 0x10FFFF]
];

function nonPuaAt(index) {
  let rest = Math.max(0, Math.min(NON_PUA_TOTAL - 1, index));
  for (const [lo, hi] of NON_PUA_RANGES) {
    const size = hi - lo + 1;
    if (rest < size) return lo + rest;
    rest -= size;
  }
  return 0x10FFFF;
}

if (MODE === 'nopua') {
  const intro = CLIPS.intro;
  intro.meta[3][1] = '27:08:09.4';
  intro.stats[2][1] = '976,644';
  intro.plane[0][1] = 'NON-PUA SEQUENCE';
  intro.plane[1][1] = 'PUA EXCLUDED';
  intro.block[2][1] = 'NON-PUA OPENING';
  intro.encoding[3][1] = '976,644';
  intro.props[1][1] = 'INTRO / NO PUA';
  intro.slides = [
    ['INTRO', 'EVERY NON-PUA CODE POINT, ONE FRAME AT A TIME'],
    ['AUTHOR', 'Yushichadao'],
    ['DATASET', '976,644 CODE POINTS / PUA EXCLUDED'],
    ['COVERAGE', 'U+0000 - U+10FFFF / NON-PUA ONLY'],
    ['SOURCE', 'UNICODE 18.0 UCD / CODECHARTS PDF'],
    ['START', 'ENTERING THE ATLAS NOW']
  ];

  const outro = CLIPS.outro;
  outro.meta[3][1] = '27:08:09.4';
  outro.stats[2][1] = '976,644';
  outro.plane[0][1] = 'NON-PUA SEQUENCE';
  outro.plane[1][1] = 'PUA EXCLUDED';
  outro.block[2][1] = 'NON-PUA CLOSING';
  outro.encoding[3][1] = '976,644';
  outro.props[1][1] = 'OUTRO / NO PUA';
  outro.slides = [
    ['END', 'THE FINAL NON-PUA FRAME OF THE UNICODE SPACE'],
    ['AFTERWORD', '976,644 FRAMES / ONE CODE POINT PER FRAME'],
    ['COMPLETE', 'U+0000 - U+10FFFF / NON-PUA COVERED'],
    ['CREDITS', 'AUTHOR: Yushichadao / UNICODE 18.0'],
    ['REPO', 'SOURCE CODE: GITHUB.COM/Yushichadao/UNICODE-SHOW'],
    ['THANKS', 'THANKS FOR WATCHING']
  ];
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

function ribbon(frame, label) {
  const tokens = label === 'INTRO'
    ? ['U+0000', 'U+0041', 'U+4E00', 'U+AC00', 'U+1F600', 'U+20000', 'U+10FFFF']
    : ['U+10FFFF', 'U+20000', 'U+1F600', 'U+AC00', 'U+4E00', 'U+0041', 'U+0000'];
  const line = Array.from({ length: 3 }, (_, r) =>
    tokens.map((t) => t + ' / ' + pad((frame * 31 + r * 977) % 1114112, 7)).join('   ')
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
  const codePoint = clip.label === 'INTRO' ? '0000' : '10FFFF';
  const kicker = clip.label === 'INTRO' ? 'UNICODE ATLAS / OPENING SEQUENCE' : 'UNICODE ATLAS / CLOSING SEQUENCE';
  const badge = clip.label === 'INTRO' ? `CP ${codePoint} / ${pad(total, 4)} FRAMES` : 'CP 10FFFF / COMPLETE';
  const stats = clip.stats.map(([label, value], i) => i === 0 ? [label, fmtPct(pct) + '%'] : [label, value]);
  const props = clip.props.map(([label, value], i) => i === 0 ? [label, 'U+' + codePoint] : [label, value]);
  const cls = clip.label === 'INTRO' ? 'seq seq-intro' : 'seq seq-outro';
  return `${EXTRA_CSS}
<div class="${cls}">
<div class="progress"><div class="fill" style="width:${pct.toFixed(4)}%"></div><span class="pl">${pad(frame + 1, 7)} / ${pad(total, 7)}</span><span class="pr">${fmtPct(pct)}%</span></div>
<div class="meta">${rows(clip.meta, local + 1, 3, 3, frame)}</div>
<div class="pct">${rows(stats, local + 3, 3, 3, frame)}</div>
<div class="plane">${rows(clip.plane, local + 5, 3, 3, frame)}</div>
<div class="seq-card" style="opacity:${cardAlpha.toFixed(3)};transform:translate(-50%,-50%) scaleX(${stretchX})">${rail(frame, total, 'l')}${rail(frame, total, 'r')}<svg width="760" height="340" viewBox="0 0 760 340"><rect x="3" y="3" width="754" height="334" stroke-dashoffset="${dashOffset}"/></svg><div class="seq-scan" style="top:${scanTop}px;opacity:${(0.14 + 0.18 * cardAlpha).toFixed(3)}"></div><div class="seq-kicker">${kicker}</div><div class="seq-big" style="font-size:${fontSize}px">${big}</div><div class="seq-rule" style="width:${ruleWidth}px"></div><div class="seq-sub">${sub}</div><div class="seq-badge">${badge}</div>${ribbon(frame, clip.label)}</div>
<div class="block">${rows(clip.block, local + 7, 3, 3, frame)}</div>
<div class="encoding">${lineRows(clip.encoding, local + 9, 3, 3, frame)}</div>
<div class="props">${rows(props, local + 11, 3, 3, frame)}</div>
</div>`;
}

async function captureClip(name, clip) {
  const { chromium } = loadPlaywright();
  const framesDir = path.join(ROOT, 'build', name + SUFFIX, 'frames');
  const out = path.join(ROOT, name + SUFFIX + '.mp4');
  removeTree(framesDir);
  fs.mkdirSync(framesDir, { recursive: true });

  const browser = await chromium.launch({
    headless: true,
    args: ['--no-sandbox', '--force-color-profile=srgb', '--hide-scrollbars', '--font-render-hinting=none']
  });
  try {
    const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1, reducedMotion: 'reduce' });
    await page.goto('file:///' + INDEX, { waitUntil: 'load', timeout: 300000 });
    await page.waitForFunction(() => !!(window.UCDATA && window.CHART_GLYPHS && document.getElementById('counter')), null, { timeout: 300000 });
    await page.evaluate(() => document.fonts.ready);
    await page.evaluate(() => {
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
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-threads', '2',
    '-pix_fmt', 'yuv420p', '-r', String(FPS), '-movflags', '+faststart', out
  ], { encoding: 'utf8', windowsHide: true, maxBuffer: 32 * 1024 * 1024 });
  if (res.status !== 0) throw new Error('ffmpeg failed: ' + (res.stderr || '').slice(-1000));

  const probe = spawnSync(FFPROBE, [
    '-v', 'error', '-select_streams', 'v:0',
    '-show_entries', 'stream=nb_frames,width,height,r_frame_rate',
    '-show_entries', 'format=duration,size', '-of', 'json', out
  ], { encoding: 'utf8', windowsHide: true });
  console.log(name + ':', out, probe.stdout.trim());
}

for (const name of ['intro', 'outro']) {
  await captureClip(name, CLIPS[name]);
}
