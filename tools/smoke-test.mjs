import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  FIXED_TOOL,
  autoRuntime,
  loadConfig,
  linkCollectorOutput,
  resolveRanges,
  rangeCount,
  parseRangeSpec,
  mergeRanges
} from './video-config.mjs';
import { estimateStorage, estimateEta, buildRenderPlan } from './render-runtime.mjs';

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
  'chart-notes.js',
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
const atlasCss = fs.readFileSync(path.join(ROOT, 'atlas.css'), 'utf8');
check(indexHtml.includes('id="aboutPanel"'), 'index.html: About panel missing');
check(indexHtml.includes('id="aboutBtn"'), 'index.html: About button missing');
check(atlasJs.includes("el('aboutPanel')"), 'atlas.js: About panel not wired');
check(indexHtml.includes('id="jmap"'), 'index.html: J region missing');
check(!/rel="preload"[^>]*pdf-unihaninfo\.woff2/.test(indexHtml), 'index.html: PDF font preload must be removed');
check(!/rel="preload"[^>]*pdf-chart-notes\.woff2/.test(indexHtml), 'index.html: note glyph font preload must be removed');
check(/font-family:"PDFUnihanInfo"/.test(atlasCss), 'atlas.css: PDF font face missing');
check(/\['J', 'NOTES', '#jmap'\]/.test(atlasJs), 'atlas.js: J region guide missing');
check(/function renderNotes\(/.test(atlasJs) && /renderNotes\(cp\)/.test(atlasJs),
  'atlas.js: J region notes not rendered');
check(atlasJs.includes('CHART NOTES:') && !atlasJs.includes('CHART NOTES：') && !atlasJs.includes('J / CHART NOTES'),
  'atlas.js: J region title must use a pixel-font ASCII colon');
check(/function percent\(value\)\s*\{\s*return value\.toFixed\(4\) \+ '%';/.test(atlasJs),
  'atlas.js: progress percent must keep four decimals');
check(!/PDFChartNotes|pdf-chart-notes\.woff2/.test(atlasCss), 'atlas.css: note glyph font must not be referenced');
check(!/PDFChartNotes|pdf-chart-notes\.woff2/.test(atlasJs), 'atlas.js: note glyph font must not be loaded');
check(!/systemGlyphMarkup|SYSTEM FONT FALLBACK/.test(atlasJs), 'atlas.js: system font fallback must be disabled');
check(!/\.sysglyph|system-ui|font-family:serif/.test(atlasCss), 'atlas.css: system font fallback must be removed');
check(/__FONT_READY/.test(atlasJs), 'atlas.js: required font gate missing');
check(/REQUIRED FONTS NOT INSTALLED\/LOADED/.test(fs.readFileSync(path.join(ROOT, 'tools', 'capture-unicode.mjs'), 'utf8')),
  'capture-unicode.mjs: required font gate missing');
check(/--font/.test(fs.readFileSync(path.join(ROOT, 'tools', 'build-chart-notes.py'), 'utf8')),
  'build-chart-notes.py: note font generation missing');

const loader = fs.readFileSync(path.join(ROOT, 'chart-glyphs-loader.js'), 'utf8');
const shards = [...loader.matchAll(/chart-glyphs-\d+\.js/g)].map((m) => m[0]);
check(shards.length === 10, `unexpected chart shard count: ${shards.length}`);
const shardTable = loader.match(/window\.CHART_SHARDS\s*=\s*(\[\[[\s\S]*?\]\]);/);
check(!!shardTable, 'chart-glyphs-loader.js: numeric CHART_SHARDS table missing');
if (shardTable) {
  const ranges = JSON.parse(shardTable[1]);
  check(ranges.length === 10, `unexpected chart shard range count: ${ranges.length}`);
  let expectedFirst = 0;
  let contiguous = true;
  for (const range of ranges) {
    if (!Array.isArray(range) || range.length !== 3 || !Number.isInteger(range[0]) ||
        !Number.isInteger(range[1]) || range[0] !== expectedFirst ||
        range[1] < range[0] || typeof range[2] !== 'string') {
      contiguous = false;
      break;
    }
    expectedFirst = range[1] + 1;
  }
  check(contiguous && expectedFirst === 0x110000,
    'chart-glyphs-loader.js: shard bounds must be numeric, contiguous and cover U+0000-U+10FFFF');
}
const missingShards = [...new Set(shards)].filter((name) => !fs.existsSync(path.join(ROOT, name)));
const generatedFonts = ['pdf-unihaninfo.woff2', 'pdf-cjkradicals.woff2', 'pdf-sealradicals.woff2'];
const presentFonts = generatedFonts.filter((name) => fs.existsSync(path.join(ROOT, name)));
check(/unicodeLowMemory/.test(loader) && /then\(step\)/.test(loader),
  'chart-glyphs-loader.js: low-memory sequential shard loading missing');
const requirements = fs.readFileSync(path.join(ROOT, 'requirements.txt'), 'utf8');
check(/^brotli>=/m.test(requirements), 'requirements.txt: brotli is required for woff2 output');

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
check(config.video.runtime === '30:57:16.2', 'video config: runtime must be derived from frames, intro, outro and fps');
const runtimeTemp = fs.mkdtempSync(path.join(os.tmpdir(), 'unicode-runtime-'));
try {
  const runtimeConfigPath = path.join(runtimeTemp, 'manual-runtime.json');
  fs.writeFileSync(runtimeConfigPath, JSON.stringify({ video: { runtime: '99:99:99.9' } }));
  const runtimeConfig = loadConfig(runtimeConfigPath);
  check(runtimeConfig.video.runtime === '30:57:16.2', 'video config: manual runtime must be ignored');
  const shortConfig = loadConfig(runtimeConfigPath);
  shortConfig.selection = { mode: 'ranges', ranges: ['U+0000-U+007F'] };
  check(autoRuntime(shortConfig, [parseRangeSpec('U+0000-U+007F')]) === '0:00:37.8',
    'video config: runtime must follow selected frames');
} finally {
  fs.rmSync(runtimeTemp, { recursive: true, force: true });
}
check(config.video.author === 'Yushichadao' && config.video.repo === 'GITHUB.COM/Yushichadao/UNICODE-SHOW', 'video config: original copy defaults missing');
check(config.collector.parallel === 1 && config.collector.capturers === 0 &&
  config.collector.staggerSec === 0 && config.collector.needMb === 0,
  'video config: collector capturer defaults missing');
const renderPlan = buildRenderPlan(config, { cpus: 8, totalMB: 16384, freeMB: 8192, bgm: true });
check(renderPlan.capturer.parallel >= 1 && renderPlan.capturer.parallel <= 4 &&
  renderPlan.capturer.auto === true && renderPlan.merger.concurrent === 1 &&
  renderPlan.merger.modeLabel === 'SERIAL',
  'render runtime: capturers must auto-size while compositor stays serial');
check(config.paths.outputRoot === '' && config.environment.threads === 2 && config.runtime.resume === true,
  'video config: cross-platform path/environment/runtime defaults missing');
check(config.collector.keepFrames === false, 'video config: raw frame retention must default to off');
for (const name of ['video-config.full-atlas.json', 'video-config.full-keepframes.json', 'video-config.unicode18-new.json']) {
  const clientConfig = JSON.parse(fs.readFileSync(path.join(ROOT, name), 'utf8'));
  check(clientConfig.collector.keepFrames === false, name + ': raw frame retention must default to off');
  check(path.basename(clientConfig.compositor.video) === path.basename(clientConfig.collector.output),
    name + ': mux input must follow collector output');
}
const linkedLegacy = linkCollectorOutput({ collector: { output: 'auto-main.mp4' }, compositor: { video: 'old.mp4' } });
check(linkedLegacy.compositor.video === 'auto-main.mp4',
  'video config: legacy mux input must auto-follow collector output');
const renderVideoSource = fs.readFileSync(path.join(ROOT, 'tools', 'render-video.mjs'), 'utf8');
check(/['"]--video['"]\s*,?\s*collectorVideo\(\)/.test(renderVideoSource),
  'render-video: mux must use the collector output explicitly');
check(/if \(!DRY_RUN && !config\.collector\.keepFrames\) cleanupTemp\(OUT_ROOT, \{ frames: true, segments: false, logs: false \}\)/.test(renderVideoSource),
  'render-video: successful tasks must sweep leftover frame directories without touching dry runs');
const storageEstimate = estimateStorage(config, ROOT);
check(storageEstimate.requiredGB > 0 && typeof storageEstimate.warning === 'string',
  'render runtime: storage estimate missing or invalid');
const etaEstimate = estimateEta({
  status: 'running',
  startedAt: new Date(Date.now() - 60000).toISOString(),
  framesDone: 10,
  framesTotal: 110
});
check(etaEstimate.remainingSec === 600 && /^0:10:00$/.test(etaEstimate.label),
  'render runtime: remaining-time estimate missing or invalid');
const guiHtml = fs.readFileSync(path.join(ROOT, 'video-config.html'), 'utf8');
check(/function syncMainVideoName\(\)\{[\s\S]*?data-cli-name="output"[\s\S]*?data-cli-name="video"/.test(guiHtml) &&
  /setOn\('renderMux', mx\.renderMux !== false\);\s*syncMainVideoName\(\);/.test(guiHtml),
  'video-config.html: main video name must auto-follow collector source in compositor and CLI');
check(guiHtml.includes('id="tool"'), 'video-config.html: TOOL field missing');
check(/id="tool"[^>]*readonly/.test(guiHtml), 'video-config.html: TOOL field must be readonly');
check(/id="runtime"[^>]*readonly/.test(guiHtml), 'video-config.html: RUNTIME field must be readonly');
check(/runtime:runtimeLabel\(/.test(guiHtml), 'video-config.html: RUNTIME must be computed on export');
check(/\.grid\{[^}]*align-items:start/.test(guiHtml) && /\.field\{[^}]*align-content:start/.test(guiHtml),
  'video-config.html: field rows must align to the top');
check(/\.hero code\{[^}]*background:var\(--accent-soft\)/.test(guiHtml),
  'video-config.html: inline code background must be explicit');
check(/input\[readonly\]\{color:var\(--fg\)/.test(guiHtml),
  'video-config.html: readonly inputs need readable text color');
check(guiHtml.includes('id="author"') && guiHtml.includes('id="repo"'), 'video-config.html: original copy fields missing');
check(guiHtml.includes('id="parallel"') && guiHtml.includes('CAPTURERS / 0=AUTO') &&
  guiHtml.includes('id="needMb"') && guiHtml.includes('id="noSplit"') &&
  guiHtml.includes('id="presetRecommended"'), 'video-config.html: capturer/split controls missing');
check(guiHtml.includes('id="concurrencyCapturers"') && guiHtml.includes('id="concurrencyCompositor"') &&
  guiHtml.includes('1 / SERIAL'), 'video-config.html: serial compositor summary missing');
check(guiHtml.includes('id="outRoot"') && guiHtml.includes('id="startBtn"') &&
  guiHtml.includes('id="discardBtn"') && guiHtml.includes('id="renderFill"'),
  'video-config.html: render control panel missing');
check(guiHtml.includes('id="cliCommand"') && guiHtml.includes('id="cliPreviewBtn"') &&
  guiHtml.includes('id="cliRunBtn"') && guiHtml.includes('id="cliFields"'),
  'video-config.html: CLI parity panel missing');
check(guiHtml.includes('QUICK HELP') && guiHtml.includes('README.md / ZH'),
  'video-config.html: English help card / original DOCS button missing');
check(guiHtml.includes('id="tierRow"') && guiHtml.includes('data-tier-only="advanced"') &&
  guiHtml.includes('UNSUPPORTED ENVIRONMENT'), 'video-config.html: basic/advanced tiers or hardware guard missing');
check(guiHtml.includes('id="spaceFree"') && guiHtml.includes('id="spaceNeeded"') &&
  guiHtml.includes('/api/storage/estimate'), 'video-config.html: free-space warning panel missing');
check(guiHtml.includes('id="renderElapsed"') && guiHtml.includes('id="renderEta"'),
  'video-config.html: remaining-time prediction panel missing');
check(/id="keepFrames"[^>]*data-tier-only="advanced"/.test(guiHtml) &&
  /keepFrames:document\.body\.getAttribute\('data-tier'\) === 'advanced'/.test(guiHtml),
  'video-config.html: frame retention must be advanced-only and off in basic');
const readme = fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8');
check(readme.includes('## Quick start (English)') && readme.includes('### GUI / CLI reference (English)'),
  'README.md: English onboarding docs missing');
const packageJson = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
check(packageJson.scripts.gui === 'node tools/render-gui.mjs' && packageJson.scripts['check:env'],
  'package.json: GUI entry points missing');
const bootstrapJs = fs.readFileSync(path.join(ROOT, 'tools/bootstrap.mjs'), 'utf8');
check(bootstrapJs.includes('WHAT THIS DOES') && bootstrapJs.includes('STEP 1/4') &&
  bootstrapJs.includes('STEP 4/4') && bootstrapJs.includes('Gyan.FFmpeg'),
  'bootstrap.mjs: setup must explain steps and repair ffmpeg/ffprobe');
const guiServerJs = fs.readFileSync(path.join(ROOT, 'tools/render-gui.mjs'), 'utf8');
check(/\/api\/render\/state/.test(guiServerJs) && /\/api\/render\/discard/.test(guiServerJs) &&
  /\/api\/cli\/options/.test(guiServerJs) && /\/api\/cli\/run/.test(guiServerJs) &&
  /\/api\/storage\/estimate/.test(guiServerJs) && /estimateEta/.test(guiServerJs) &&
  /TASK_ALREADY_RUNNING/.test(guiServerJs) && /UNSUPPORTED_ENVIRONMENT/.test(guiServerJs) &&
  /MIN_TOTAL_MB/.test(guiServerJs) && /guardEnvironment/.test(guiServerJs),
  'render-gui.mjs: single-task, CLI or hardware guard APIs missing');
const runtimeJs = fs.readFileSync(path.join(ROOT, 'tools/render-runtime.mjs'), 'utf8');
check(/acquireTaskLock/.test(runtimeJs) && /buildRenderPlan/.test(runtimeJs) && /killProcessTree/.test(runtimeJs),
  'render-runtime.mjs: lock/plan/process helpers missing');
const renderJs = fs.readFileSync(path.join(ROOT, 'tools/render-video.mjs'), 'utf8');
check(/'--capturers'/.test(renderJs) && /'--parallel'/.test(renderJs) && /'--need-mb'/.test(renderJs),
  'render-video.mjs: capturer options not forwarded');
check(/acquireTaskLock/.test(renderJs) && /buildRenderPlan/.test(renderJs) && /RENDER_INTERRUPTED/.test(renderJs) &&
  /no-resume/.test(renderJs), 'render-video.mjs: single-task lock/plan/interrupt support missing');
const captureJs = fs.readFileSync(path.join(ROOT, 'tools/capture-unicode.mjs'), 'utf8');
check(/existingFrames/.test(captureJs) && /framePattern/.test(captureJs) && /no-resume/.test(captureJs),
  'capture-unicode.mjs: frame-level resume support missing');
const introJs = fs.readFileSync(path.join(ROOT, 'tools/capture-intro-outro.mjs'), 'utf8');
check(/FIXED_TOOL/.test(introJs), 'capture-intro-outro.mjs: fixed tool import missing');
check(/autoRuntime/.test(introJs), 'capture-intro-outro.mjs: runtime must be derived');
check(/\['REPO', repo\]/.test(introJs), 'capture-intro-outro.mjs: original REPO copy missing');
const supervisorJs = fs.readFileSync(path.join(ROOT, 'tools/supervise-render.mjs'), 'utf8');
check(/DEFAULT_NEED_MB/.test(supervisorJs) && /need-mb/.test(supervisorJs), 'supervise-render.mjs: adaptive memory threshold missing');
check(/arg\(argv, 'capturers'/.test(supervisorJs) && /buildRenderPlan/.test(supervisorJs) &&
  /compositors: 1/.test(supervisorJs), 'supervise-render.mjs: auto capturer/serial compositor support missing');
const splitJs = fs.readFileSync(path.join(ROOT, 'tools/split-video.mjs'), 'utf8');
check(/video_track_timescale=1000/.test(splitJs), 'split-video.mjs: BILIBILI_SAFE timescale missing');
check(/'-c:a', 'aac'/.test(splitJs) && /'-b:a', '128k'/.test(splitJs), 'split-video.mjs: BILIBILI_SAFE audio settings missing');
check(/SPLIT_FRAME_MISMATCH/.test(splitJs), 'split-video.mjs: frame count verification missing');
const exportPy = fs.readFileSync(path.join(ROOT, 'tools/export-codecharts.py'), 'utf8');
check(/'--start'/.test(exportPy) && /'--end'/.test(exportPy) && /'--skip-fonts'/.test(exportPy),
  'export-codecharts.py: range-only export options missing');
check(/key=lambda kv: int\(kv\[0\]\)/.test(exportPy), 'export-codecharts.py: numeric shard ordering missing');
check(/PATH_CACHE_LIMIT/.test(exportPy), 'export-codecharts.py: path cache limit missing');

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
