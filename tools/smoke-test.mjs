import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  FIXED_TOOL,
  loadConfig,
  resolveRanges,
  rangeCount,
  parseRangeSpec,
  mergeRanges
} from './video-config.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const failures = [];

function check(condition, message) {
  if (!condition) failures.push(message);
}

function requireFile(name) {
  check(fs.existsSync(path.join(ROOT, name)), `missing file: ${name}`);
}

for (const name of [
  'index.html',
  'atlas.css',
  'atlas.js',
  'unicode-data.js',
  'radical-data.js',
  'chart-glyphs-loader.js',
  'PressStart2P.woff2',
  'README.md',
  'LICENSE',
  'CONTRIBUTING.md',
  'THIRD_PARTY_NOTICES.md',
  'video-config.html',
  'requirements.txt',
  'package.json',
  'tools/serve.py',
  'tools/fetch-data.py',
  'tools/video-config.mjs',
  'tools/render-video.mjs',
  'tools/capture-unicode.mjs',
  'tools/capture-intro-outro.mjs'
]) requireFile(name);

globalThis.window = {};
new Function(fs.readFileSync(path.join(ROOT, 'unicode-data.js'), 'utf8'))();
const data = globalThis.window.UCDATA;

check(data && Array.isArray(data.S), 'unicode-data.js: missing S');
check(data && Array.isArray(data.D), 'unicode-data.js: missing D');
check(data && Array.isArray(data.B), 'unicode-data.js: missing B');
if (!data || !Array.isArray(data.S) || !Array.isArray(data.D) || !Array.isArray(data.B)) {
  console.error(failures.join('\n'));
  process.exit(1);
}

const { S, D, B } = data;
check(D.length === 312389, `unexpected assigned code point count: ${D.length}`);
check(B.length === 353, `unexpected block count: ${B.length}`);
check(S.length >= 49705, `unexpected string table size: ${S.length}`);

const assigned = new Set();
for (const row of D) {
  const cp = row[0];
  check(Number.isInteger(cp) && cp >= 0 && cp <= 0x10FFFF, `bad code point: ${cp}`);
  check(!assigned.has(cp), `duplicate code point: ${cp}`);
  assigned.add(cp);
  check(row[3] >= 0 && row[3] < S.length, `bad block index at U+${cp.toString(16)}`);
}
check(assigned.size === D.length, 'duplicate assigned code points');

let previousEnd = -1;
for (const [first, last, nameIndex] of B) {
  check(first >= 0 && last <= 0x10FFFF && first <= last, `bad block range: ${first}-${last}`);
  check(first > previousEnd, `overlapping block range at ${first.toString(16)}`);
  check(typeof S[nameIndex] === 'string' && S[nameIndex].length > 0, `bad block name index: ${nameIndex}`);
  previousEnd = last;
}
check(B[0][0] === 0, 'first block must start at U+0000');
check(B.at(-1)[1] === 0x10FFFF, 'last block must end at U+10FFFF');

// Reproduce the viewer's virtual block logic and make sure every code point is covered.
const dmap = new Map(D.map((row) => [row[0], row]));
const isNoncharacter = (cp) => (cp >= 0xFDD0 && cp <= 0xFDEF) || ((cp & 0xFFFF) >= 0xFFFE);
let pointer = 0;
let ranges = 0;
let current = null;
for (let cp = 0; cp <= 0x10FFFF; cp++) {
  let name;
  const row = dmap.get(cp);
  if (row) name = S[row[3]];
  else {
    while (pointer < B.length && cp > B[pointer][1]) pointer++;
    const def = B[pointer];
    if (def && cp >= def[0] && cp <= def[1]) name = S[def[2]];
    else if (isNoncharacter(cp)) name = `NONCHARACTER / PLANE ${cp >> 16}`;
    else name = `UNASSIGNED / PLANE ${cp >> 16}`;
  }
  if (!current || current.name !== name || current.last + 1 !== cp) {
    ranges++;
    current = { name, last: cp };
  } else current.last = cp;
}
check(ranges === 430, `unexpected contiguous block count: ${ranges}`);

const indexHtml = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const atlasJs = fs.readFileSync(path.join(ROOT, 'atlas.js'), 'utf8');
check(indexHtml.includes('id="aboutPanel"'), 'index.html: About panel missing');
check(indexHtml.includes('id="aboutBtn"'), 'index.html: About button missing');
check(atlasJs.includes("el('aboutPanel')"), 'atlas.js: About panel not wired');

const loader = fs.readFileSync(path.join(ROOT, 'chart-glyphs-loader.js'), 'utf8');
const shards = [...loader.matchAll(/chart-glyphs-\d+\.js/g)].map((m) => m[0]);
check(shards.length === 7, `unexpected chart shard count: ${shards.length}`);
const missingShards = [...new Set(shards)].filter((name) => !fs.existsSync(path.join(ROOT, name)));
const generatedFonts = ['pdf-unihaninfo.woff2', 'pdf-cjkradicals.woff2', 'pdf-sealradicals.woff2'];
const presentFonts = generatedFonts.filter((name) => fs.existsSync(path.join(ROOT, name)));

const config = loadConfig();
const defaultRanges = resolveRanges(config);
check(rangeCount(defaultRanges) === 0x110000, 'video config: default selection must cover all code points');
const customRanges = mergeRanges([
  parseRangeSpec('U+0000-U+007F'),
  parseRangeSpec('U+4E00-U+4E1F'),
  parseRangeSpec('U+1F600-U+1F60F')
]);
check(rangeCount(customRanges) === 176, 'video config: custom range parsing/count failed');
check(config.video.tool === FIXED_TOOL, 'video config: tool must be fixed');
check(config.video.author === 'Yushichadao' && config.video.repo === 'GITHUB.COM/Yushichadao/UNICODE-SHOW', 'video config: original copy defaults missing');
check(config.collector.parallel === 1 && config.collector.staggerSec === 0 && config.collector.needMb === 0,
  'video config: collector parallel defaults missing');
const guiHtml = fs.readFileSync(path.join(ROOT, 'video-config.html'), 'utf8');
check(guiHtml.includes('id="tool"'), 'video-config.html: TOOL field missing');
check(/id="tool"[^>]*readonly/.test(guiHtml), 'video-config.html: TOOL field must be readonly');
check(guiHtml.includes('id="author"') && guiHtml.includes('id="repo"'), 'video-config.html: original copy fields missing');
check(guiHtml.includes('id="parallel"') && guiHtml.includes('id="needMb"') && guiHtml.includes('id="noSplit"') &&
  guiHtml.includes('id="presetRecommended"'), 'video-config.html: parallel/split controls missing');
const renderJs = fs.readFileSync(path.join(ROOT, 'tools/render-video.mjs'), 'utf8');
check(/'--parallel'/.test(renderJs) && /'--need-mb'/.test(renderJs), 'render-video.mjs: parallel options not forwarded');
const introJs = fs.readFileSync(path.join(ROOT, 'tools/capture-intro-outro.mjs'), 'utf8');
check(/FIXED_TOOL/.test(introJs), 'capture-intro-outro.mjs: fixed tool import missing');
check(/\['REPO', repo\]/.test(introJs), 'capture-intro-outro.mjs: original REPO copy missing');
const supervisorJs = fs.readFileSync(path.join(ROOT, 'tools/supervise-render.mjs'), 'utf8');
check(/DEFAULT_NEED_MB/.test(supervisorJs) && /need-mb/.test(supervisorJs), 'supervise-render.mjs: adaptive memory threshold missing');

if (failures.length) {
  console.error('smoke test failed:');
  for (const failure of failures) console.error('  - ' + failure);
  process.exit(1);
}

console.log('smoke test ok');
console.log(`  code points: ${D.length.toLocaleString('en-US')} assigned / 1,114,112 total`);
console.log(`  blocks: ${B.length} named / ${ranges} displayed ranges`);
console.log(`  glyph shards: ${shards.length - missingShards.length}/${shards.length} present`);
console.log(`  generated fonts: ${presentFonts.length}/${generatedFonts.length} present`);
if (missingShards.length || presentFonts.length < generatedFonts.length) {
  console.log('  note: generated shards/fonts are expected to be absent in a clean clone; run `npm run data:charts`.');
}
