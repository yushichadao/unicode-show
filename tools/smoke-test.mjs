import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  FIXED_TOOL,
  FIXED_TOOL_AUTHOR,
  FIXED_TOOL_REPO,
  autoRuntime,
  loadConfig,
  linkCollectorOutput,
  resolveRanges,
  rangeCount,
  parseRangeSpec,
  mergeRanges,
  RESUME_POLICIES,
  normalizeResumePolicy
} from './video-config.mjs';
import {
  estimateStorage,
  estimateEta,
  taskId,
  autoTune,
  COMPUTE_MODE_INFO,
  buildRenderPlan,
  invalidateSegment,
  isSegmentStale,
  scanSegments,
  resumeDecision,
  outputCollisions,
  removeOutputCollisions,
  readRenderControl,
  writeRenderControl
} from './render-runtime.mjs';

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
  'tools/capture-intro-outro.mjs',
  'tools/supervise-render.mjs',
  'tools/mux-video.mjs',
  'tools/quality-audit.mjs'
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

new Function(fs.readFileSync(path.join(ROOT, 'chart-notes.js'), 'utf8'))();
const chartNotes = globalThis.window.CHART_NOTES || {};
const hasNote = (key, kind, text) => (chartNotes[key] || []).some((entry) => entry[0] === 'nl' && entry[1] === kind && entry[2] === text);
const hasNoteTextAny = (key, text) => (chartNotes[key] || []).some((entry) => {
  if (entry[0] === 'nl') return entry[2] === text;
  const segs = entry[0] === 'r' ? entry[2] : entry[1];
  return Array.isArray(segs) && segs.some((seg) => seg[0] === 't' && seg[1] === text);
});
check(hasNoteTextAny('13E65', '4000'), 'chart-notes.js: note for U+13E65 missing');
check(hasNote('13E66', '*', 'phonemogram : wꜣḏ'), 'chart-notes.js: NamesList phonogram note for U+13E66 missing');
check(hasNote('13E84', '*', 'phonemogram : ꞽ'), 'chart-notes.js: NamesList phonogram note missing');
check(hasNote('13070', '*', 'classifier Ptah : ptḥ'), 'chart-notes.js: Egyptian transliteration note lost to ASCII-only dedup');
check(hasNote('132A4', '*', 'phonemogram : ḫrw'), 'chart-notes.js: Egyptian h- transliteration note lost to ASCII-only dedup');
const hasPdfNote = (key, text) => (chartNotes[key] || []).some((entry) =>
  entry[0] === 'n' && (entry[1] || []).some((seg) => seg[0] === 't' && seg[1].includes(text)));
check(hasPdfNote('13700', 'logogram (to be noble) : šps'),
  'chart-notes.js: inline code-point/name lines must not drop PDF notes');
check(Object.values(chartNotes).filter((rows) => rows.some((row) => row[0] !== 'nl')).length > 9000,
  'chart-notes.js: PDF note extraction lost most chart annotations');
check(!Object.values(chartNotes).some((rows) => rows.some((row) => row[0] === 'nl' && row[1] === 's')),
  'chart-notes.js: NamesList section markers must not be emitted');
check(!(chartNotes['003A'] || []).some((row) => row[0] === 'nl'),
  'chart-notes.js: duplicate NamesList notes for U+003A must be removed');
check(Object.values(chartNotes).reduce((sum, rows) => sum + rows.filter((row) => row[0] === 'nl').length, 0) > 10000,
  'chart-notes.js: NamesList annotations missing');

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
check(atlasJs.includes('class="jhead">CHART NOTES:</div>'),
  'atlas.js: J region CHART NOTES header missing');
check(/function percent\(value\)\s*\{\s*return value\.toFixed\(4\) \+ '%';/.test(atlasJs),
  'atlas.js: progress percent must keep four decimals');
check(!/PDFChartNotes|pdf-chart-notes\.woff2/.test(atlasCss), 'atlas.css: note glyph font must not be referenced');
check(!/PDFChartNotes|pdf-chart-notes\.woff2/.test(atlasJs), 'atlas.js: note glyph font must not be loaded');
check(!/systemGlyphMarkup|SYSTEM FONT FALLBACK/.test(atlasJs), 'atlas.js: system font fallback must be disabled');
check(!/\.sysglyph|system-ui|font-family:serif/.test(atlasCss), 'atlas.css: system font fallback must be removed');
check(/__FONT_READY/.test(atlasJs), 'atlas.js: required font gate missing');
check(atlasJs.includes('window.__NOTE_READY') && atlasJs.includes('window.__NOTE_CP'),
  'atlas.js: note render readiness gate missing');
check(atlasJs.includes('noteGlyphCodePoints') && atlasJs.includes('noteEntryCodePoints(entry).concat(noteGlyphCodePoints(entry))'),
  'atlas.js: note glyph shards must be prefetched before paint');
check(atlasJs.includes('namesListHexCodePoints') && atlasJs.includes('noteTextMarkup(entry[2], true)') &&
  atlasJs.includes("'nlchartglyph jhexglyph'"),
  'atlas.js: NamesList hex decompositions must render PDF glyphs');
check(/REQUIRED FONTS NOT INSTALLED\/LOADED/.test(fs.readFileSync(path.join(ROOT, 'tools', 'capture-unicode.mjs'), 'utf8')),
  'capture-unicode.mjs: required font gate missing');
check(fs.readFileSync(path.join(ROOT, 'tools', 'capture-unicode.mjs'), 'utf8').includes('async function ensureNotesReady('),
  'capture-unicode.mjs: note readiness gate missing');
const buildNotesPy = fs.readFileSync(path.join(ROOT, 'tools', 'build-chart-notes.py'), 'utf8');
check(/--font/.test(buildNotesPy), 'build-chart-notes.py: note font generation missing');
check(buildNotesPy.includes('def nameslist_notes(') && buildNotesPy.includes("['nl', 's', section]"),
  'build-chart-notes.py: NamesList annotation merge missing');
check(buildNotesPy.includes('def merge_nameslist_notes(') && buildNotesPy.includes('skipped duplicate/section'),
  'build-chart-notes.py: NamesList duplicate annotation filtering missing');
check(buildNotesPy.includes('unicodedata.normalize') && buildNotesPy.includes("unicodedata.category(ch)[0] in ('L', 'N', 'M')"),
  'build-chart-notes.py: duplicate skeleton must preserve Unicode transliteration letters');
check(buildNotesPy.includes("'ucs': ucs") && buildNotesPy.includes("return ['g', glyph_uses[key][0], ratio, dy, ucs]"),
  'build-chart-notes.py: note glyph segments must carry the real PDF Unicode');
check(buildNotesPy.includes('def compute_font_bounds(') &&
  buildNotesPy.includes('def _page_pairs_bounds(') &&
  (buildNotesPy.match(/ProcessPoolExecutor\(max_workers=workers\)/g) || []).length >= 2,
  'build-chart-notes.py: font bounds cache must use worker processes');
check(buildNotesPy.includes("raw_chars.append(") && buildNotesPy.includes("line.get('raw_chars', [])"),
  'build-chart-notes.py: glyph Unicode must be matched from PDF rawdict chars');
check(atlasJs.includes('function noteEmbeddedUcs(seg)') &&
  atlasJs.includes('const embedded = noteEmbeddedUcs(seg);') &&
  atlasJs.includes('NOTE_REPLACEMENT_UCS'),
  'atlas.js: note glyph rendering must prefer valid embedded Unicode');
check(atlasJs.includes('Object.keys(byTag).forEach((tag) => { if (!tags.includes(tag)) tags.push(tag); });'),
  'atlas.js: rare PDF source tags must not be filtered out');
check(atlasJs.includes('function namesListBlockMarkup(') && atlasJs.includes('NAMESLIST_MARKERS') &&
  atlasJs.includes('class="jrow jnote"') && !atlasJs.includes('class="nlcode"') &&
  !atlasJs.includes('class="nlsection"'),
  'atlas.js: NamesList annotations must render as note rows only');
check(atlasJs.includes('function namesListNoteCodePoints(') &&
  atlasJs.includes("entry[0] === 'nl' ? namesListNoteCodePoints(entry) : noteEntryCodePoints(entry)"),
  'atlas.js: NamesList note glyph shards must be prefetched');
check(atlasJs.includes("'nlchartglyph'") &&
  atlasJs.includes('const target = base * (compactScale || 1.15);') &&
  atlasJs.includes('NOTE_PDF_COMPACT_SCALE') &&
  !atlasJs.includes('nlheadglyph'),
  'atlas.js: NamesList inline glyph sizing missing');
check(!atlasJs.includes('jcombining') && atlasJs.includes('dotted-circle placeholder as a separate glyph') &&
  atlasJs.includes("combiningNoteCps.has(noteEmbeddedUcs(list[i + 1]))"),
  'atlas.js: note combining marks must not duplicate the dotted-circle base');
check(atlasJs.includes("line('ALIAS:', dash(strings[row[12]] || strings[row[11]] || ''))") &&
  atlasJs.includes("line('DECOMPOSITION:', dash(strings[row[9]] || ''))"),
  'atlas.js: alias/decomposition must read UnicodeData case and decomposition fields');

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
check(rangeCount(defaultRanges) === D.length, 'video config: default selection must cover assigned code points only');
const reservedBlocks = resolveRanges({
  selection: { mode: 'blocks', blocks: ['CJK Radicals Supplement', 'CJK Strokes', 'Enclosed CJK Letters and Months'] }
});
for (const cp of [0x2EF4, 0x2EFF, 0x31E6, 0x31EE, 0x321F]) {
  check(!reservedBlocks.some((range) => range.start <= cp && cp <= range.end),
    `video config: unassigned U+${cp.toString(16).toUpperCase()} must be excluded from block selection`);
}
const customRanges = mergeRanges([
  parseRangeSpec('U+0000-U+007F'),
  parseRangeSpec('U+4E00-U+4E1F'),
  parseRangeSpec('U+1F600-U+1F60F')
]);
check(rangeCount(customRanges) === 176, 'video config: custom range parsing/count failed');
check(config.video.tool === FIXED_TOOL, 'video config: tool must be fixed');
check(config.video.runtime === '8:41:03.9', 'video config: runtime must be derived from frames, intro, outro and fps');
const runtimeTemp = fs.mkdtempSync(path.join(os.tmpdir(), 'unicode-runtime-'));
try {
  const runtimeConfigPath = path.join(runtimeTemp, 'manual-runtime.json');
  fs.writeFileSync(runtimeConfigPath, JSON.stringify({ video: { runtime: '99:99:99.9', repo: 'https://example.invalid/fake' } }));
  const runtimeConfig = loadConfig(runtimeConfigPath);
  check(runtimeConfig.video.runtime === '8:41:03.9', 'video config: manual runtime must be ignored');
  check(runtimeConfig.video.repo === FIXED_TOOL_REPO, 'video config: repo must stay fixed when importing config');
  const shortConfig = loadConfig(runtimeConfigPath);
  shortConfig.selection = { mode: 'ranges', ranges: ['U+0000-U+007F'] };
  check(autoRuntime(shortConfig, [parseRangeSpec('U+0000-U+007F')]) === '0:00:37.8',
    'video config: runtime must follow selected frames');
} finally {
  fs.rmSync(runtimeTemp, { recursive: true, force: true });
}
check(config.video.author === FIXED_TOOL_AUTHOR && config.video.repo === FIXED_TOOL_REPO, 'video config: original copy defaults missing');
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
check(config.environment.computeMode === 'smart' && config.runtime.resumePolicy === 'ask' &&
  RESUME_POLICIES.join(',') === 'ask,reuse,clean' && normalizeResumePolicy('CLEAN') === 'clean',
  'video config: compute mode and resume policy defaults missing');
check(COMPUTE_MODE_INFO.map((item) => item.id).join(',') === 'smart,single,multi,extreme,custom',
  'render runtime: compute mode metadata missing');
const planHardware = {
  cpus: 16,
  totalMB: 32768,
  freeMB: 12288,
  bgm: true,
  encoders: { qsv: true, nvenc: false },
  encoderProbes: {
    qsv: { codec: 'h264_qsv', ok: true, skipped: false, detail: 'PROBE OK' },
    nvenc: { codec: 'h264_nvenc', ok: false, skipped: true, detail: 'PROBE SKIPPED' }
  }
};
function planForMode(mode) {
  const planned = JSON.parse(JSON.stringify(config));
  planned.selection = { mode: 'ranges', ranges: ['U+0000-U+007F'] };
  planned.environment.computeMode = mode;
  planned.environment.encoderConcurrent = 0;
  delete planned.environment.videoEncoder;
  planned.collector.capturers = 0;
  planned.collector.parallel = 1;
  planned.collector.shards = 0;
  return buildRenderPlan(planned, planHardware);
}
const singlePlan = planForMode('single');
const multiPlan = planForMode('multi');
const extremePlan = planForMode('extreme');
check(singlePlan.compute.mode === 'single' && singlePlan.capturer.capturers === 1 &&
  singlePlan.capturer.shards === 1 && singlePlan.merger.concurrent === 1 && singlePlan.merger.threads === 1,
  'render runtime: SINGLE mode must force one worker, one encoder and one thread');
check(multiPlan.compute.mode === 'multi' && multiPlan.capturer.capturers >= 2 &&
  multiPlan.merger.concurrent >= 2 && multiPlan.capturer.auto === true,
  'render runtime: MULTI mode must allocate parallel workers and encoders');
check(extremePlan.compute.mode === 'extreme' && extremePlan.capturer.capturers >= multiPlan.capturer.capturers &&
  extremePlan.merger.mode === 'h264_qsv' && extremePlan.capturer.staggerSec === 0,
  'render runtime: EXTREME mode must raise the budget and prefer the available GPU encoder');
const tuned = autoTune(planHardware, { config: { environment: { computeMode: 'single' } } });
check(tuned.mode === 'single' && tuned.crf === 23 && tuned.reasons.some((text) => text.includes('MODE SINGLE')),
  'render runtime: auto tune must expose a mode-specific budget and reasons');
const resumeTemp = fs.mkdtempSync(path.join(os.tmpdir(), 'unicode-resume-'));
try {
  const resumeConfig = JSON.parse(JSON.stringify(config));
  resumeConfig.paths.outputRoot = resumeTemp;
  fs.mkdirSync(path.join(resumeTemp, 'segments'), { recursive: true });
  fs.writeFileSync(path.join(resumeTemp, 'segments', 'seg_0000000_0006000.mp4'), 'old');
  const resumeId = taskId(resumeConfig, ['--out-root', resumeTemp]);
  fs.writeFileSync(path.join(resumeTemp, '.render-state.json'), JSON.stringify({
    taskId: resumeId, status: 'interrupted', doneSegments: 1, framesDone: 6000
  }));
  const partialDecision = resumeDecision(resumeTemp, resumeConfig);
  check(partialDecision.needsChoice && partialDecision.recommendation === 'resume' &&
    partialDecision.taskMatches && partialDecision.segments === 1,
    'resume decision: matching interrupted task must recommend reuse');
  const changedConfig = JSON.parse(JSON.stringify(resumeConfig));
  changedConfig.collector.fps = 20;
  const changedDecision = resumeDecision(resumeTemp, changedConfig);
  check(changedDecision.recommendation === 'clean' && !changedDecision.taskMatches &&
    changedDecision.reason.includes('TASK ID DIFFERS'),
    'resume decision: changed config must report task identity mismatch');
  const finalOutput = path.join(resumeTemp, 'build', 'unicode-final.mp4');
  fs.mkdirSync(path.dirname(finalOutput), { recursive: true });
  fs.writeFileSync(finalOutput, 'old final');
  const collisionDecision = resumeDecision(resumeTemp, resumeConfig);
  check(collisionDecision.outputCollisionCount === 1 && collisionDecision.recommendation === 'clean' &&
    collisionDecision.reason.includes('OUTPUT FILE(S)'),
    'resume decision: existing final output must require explicit confirmation');
  check(outputCollisions(resumeTemp, resumeConfig).length === 1,
    'output collisions: existing final output must be reported');
  const removedOutputs = removeOutputCollisions(resumeTemp, resumeConfig);
  check(removedOutputs.length === 1 && !fs.existsSync(finalOutput),
    'output collisions: confirmed clean must remove the existing final output');
  fs.writeFileSync(path.join(resumeTemp, '.stale-segments.json'), JSON.stringify(['seg_0000000_0006000.mp4']));
  check(resumeDecision(resumeTemp, resumeConfig).recommendation === 'clean',
    'resume decision: stale segments must recommend cleaning old parts');
  const control = writeRenderControl(resumeTemp, { capturers: 2, frozen: true, encoderConcurrent: 4 });
  const reread = readRenderControl(resumeTemp);
  check(control.capturers === 2 && reread.frozen === true && reread.encoderConcurrent === 4,
    'render control: mid-run allocation and freeze patch must be readable');
} finally {
  fs.rmSync(resumeTemp, { recursive: true, force: true });
}
for (const name of ['video-config.full-atlas.json', 'video-config.full-keepframes.json', 'video-config.unicode18-new.json']) {
  const clientConfig = JSON.parse(fs.readFileSync(path.join(ROOT, name), 'utf8'));
  check(clientConfig.collector.keepFrames === (name === 'video-config.full-atlas.json'),
    name + ': frame retention must follow the delivery config');
  check(path.basename(clientConfig.compositor.video) === path.basename(clientConfig.collector.output),
    name + ': mux input must follow collector output');
}
const fullAtlasConfig = JSON.parse(fs.readFileSync(path.join(ROOT, 'video-config.full-atlas.json'), 'utf8'));
check(fullAtlasConfig.collector.fps === 10 && fullAtlasConfig.collector.capturers === 16 &&
  fullAtlasConfig.collector.shards === 32 && fullAtlasConfig.environment.encoderConcurrent === 4 &&
  fullAtlasConfig.environment.videoEncoder === 'h264_qsv' &&
  fullAtlasConfig.environment.computeMode === 'custom' &&
  fullAtlasConfig.introOutro.introFrames === 150 && fullAtlasConfig.introOutro.outroFrames === 100 &&
  fullAtlasConfig.compositor.segmentMaxHours === 9.9,
  'video-config.full-atlas.json: high-parallel capture must keep 10fps delivery timing and QSV encoder');
const captureSource = fs.readFileSync(path.join(ROOT, 'tools', 'capture-unicode.mjs'), 'utf8');
check(captureSource.includes('--force_high_performance_gpu') &&
  fs.readFileSync(path.join(ROOT, 'tools', 'capture-intro-outro.mjs'), 'utf8').includes('--force_high_performance_gpu'),
  'capture scripts: Chromium must be pinned to the discrete GPU');
check(captureSource.includes('if (bad || loaded) {') &&
  captureSource.includes('for(const n of want){if(window.chartShardReady'),
  'capture-unicode.mjs: lazily loaded shards must be ready before screenshot');
check(fullAtlasConfig.environment.cdpPipeline === false,
  'video-config.full-atlas.json: CDP batch pipeline must stay off to keep frame order');
const staleTemp = fs.mkdtempSync(path.join(os.tmpdir(), 'unicode-stale-'));
try {
  const stem = 'seg_0000000_0006000';
  fs.mkdirSync(path.join(staleTemp, 'segments'), { recursive: true });
  fs.mkdirSync(path.join(staleTemp, 'frames', stem), { recursive: true });
  fs.writeFileSync(path.join(staleTemp, 'segments', stem + '.mp4'), 'old');
  fs.writeFileSync(path.join(staleTemp, 'frames', stem, 'frame_0000001.png'), 'old');
  fs.writeFileSync(path.join(staleTemp, '.render-state.json'), JSON.stringify({ status: 'running', doneSegments: 1 }));
  const invalidated = invalidateSegment(staleTemp, stem);
  check(isSegmentStale(staleTemp, stem + '.mp4'), 'stale segments: invalidated segment must be remembered');
  check(invalidated.removedVideo && invalidated.removedFrames, 'stale segments: old MP4 and frames must be removed');
  check(!fs.existsSync(path.join(staleTemp, 'segments', stem + '.mp4')), 'stale segments: MP4 still exists');
  check(!fs.existsSync(path.join(staleTemp, 'frames', stem)), 'stale segments: frame directory still exists');
  check(scanSegments(staleTemp) === 0, 'stale segments: invalidated segment must not count as done');
} finally {
  fs.rmSync(staleTemp, { recursive: true, force: true });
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
  /setOn\('renderMux'[\s\S]*?syncMainVideoName\(\);/.test(guiHtml),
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
check(guiHtml.includes('id="author"') && !guiHtml.includes('id="repo"') &&
  guiHtml.includes('AUTHOR / CREDIT') && guiHtml.includes('TOOL AUTHOR') &&
  guiHtml.includes('Yushichadao') && guiHtml.includes('GITHUB.COM/YUSHICHADAO/UNICODE-SHOW'),
  'video-config.html: fixed tool identity and video credit field missing');
check(guiHtml.includes('id="parallel"') && guiHtml.includes('CAPTURERS / 0=AUTO') &&
  guiHtml.includes('id="needMb"') && guiHtml.includes('id="noSplit"') &&
  guiHtml.includes('id="presetRecommended"'), 'video-config.html: capturer/split controls missing');
check(guiHtml.includes('id="concurrencyCapturers"') && guiHtml.includes('id="concurrencyCompositor"') &&
  guiHtml.includes('1 / SERIAL'), 'video-config.html: serial compositor summary missing');
check(guiHtml.includes('id="computeModeRow"') && guiHtml.includes('data-mode="extreme"') &&
  guiHtml.includes('id="allocationTable"') && guiHtml.includes('id="allocFrozen"'),
  'video-config.html: compute mode selector or smart allocation table missing');
check(guiHtml.includes('id="resumePolicyRow"') && guiHtml.includes('id="resumeModal"') &&
  guiHtml.includes('id="resumeKeepBtn"') && guiHtml.includes('id="resumeCleanBtn"') &&
  guiHtml.includes('/api/render/inspect'),
  'video-config.html: old-segment reuse/clean dialog missing');
check(guiHtml.includes('id="freezeBtn"') && guiHtml.includes('id="thawBtn"') &&
  guiHtml.includes('id="autoFreezeToggle"') && guiHtml.includes('/api/render/freeze'),
  'video-config.html: mid-run freeze controls missing');
check(guiHtml.includes('id="outRoot"') && guiHtml.includes('id="startBtn"') &&
  guiHtml.includes('id="discardBtn"') && guiHtml.includes('id="renderFill"'),
  'video-config.html: render control panel missing');
check(guiHtml.includes('id="invalidateSegment"') && guiHtml.includes('id="invalidateBtn"') &&
  guiHtml.includes('/api/render/invalidate-segment'),
  'video-config.html: targeted segment rebuild control missing');
check(guiHtml.includes('id="cliCommand"') && guiHtml.includes('id="cliPreviewBtn"') &&
  guiHtml.includes('id="cliRunBtn"') && guiHtml.includes('id="cliFields"'),
  'video-config.html: CLI parity panel missing');
check(guiHtml.includes('QUICK HELP') && guiHtml.includes('README.zh-CN.html / 中文说明'),
  'video-config.html: English help card / Chinese DOCS button missing');
check(guiHtml.includes('id="tierRow"') && guiHtml.includes('data-tier-only="advanced"') &&
  guiHtml.includes('UNSUPPORTED ENVIRONMENT'), 'video-config.html: basic/advanced tiers or hardware guard missing');
check(guiHtml.includes('id="spaceFree"') && guiHtml.includes('id="spaceNeeded"') &&
  guiHtml.includes('/api/storage/estimate'), 'video-config.html: free-space warning panel missing');
check(guiHtml.includes('id="renderElapsed"') && guiHtml.includes('id="renderEta"'),
  'video-config.html: remaining-time prediction panel missing');
check(/id="keepFrames"[^>]*data-tier-only="advanced"/.test(guiHtml) &&
  /keepFrames:document\.body\.getAttribute\('data-tier'\) === 'advanced'/.test(guiHtml),
  'video-config.html: frame retention must be advanced-only and off in basic');
check(guiHtml.includes('id="checklistCard"') && guiHtml.includes('id="validationPanel"') &&
  guiHtml.includes('BLOCKED / ') && guiHtml.includes('function blockIfInvalid'),
  'video-config.html: run checklist and missing-field guard missing');
const readme = fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8');
check(readme.includes('## Quick start (English)') && readme.includes('### GUI / CLI reference (English)'),
  'README.md: English onboarding docs missing');
const zhGuidePath = path.join(ROOT, 'README.zh-CN.html');
check(fs.existsSync(zhGuidePath) && guiHtml.includes('href="README.zh-CN.html"') &&
  fs.readFileSync(zhGuidePath, 'utf8').includes('03 / 视频制作工具'),
  'README.zh-CN.html: styled Chinese guide or GUI docs link missing');
const packageJson = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
check(packageJson.scripts.gui === 'node tools/render-gui.mjs' && packageJson.scripts['check:env'] &&
  packageJson.scripts['check:glyphs'] === 'node tools/quality-audit.mjs glyphs' &&
  packageJson.scripts['audit:video'] === 'node tools/quality-audit.mjs frames',
  'package.json: GUI and quality-audit entry points missing');
check(fs.readFileSync(path.join(ROOT, 'tools', 'render-video.mjs'), 'utf8').includes('quality-audit.mjs') &&
  fs.readFileSync(path.join(ROOT, 'tools', 'render-video.mjs'), 'utf8').includes('skip-glyph-check'),
  'render-video.mjs: glyph coverage preflight missing');
check(fs.readFileSync(path.join(ROOT, 'tools', 'mux-video.mjs'), 'utf8').includes('MUX_FRAME_MISMATCH'),
  'mux-video.mjs: output frame validation missing');
const bootstrapJs = fs.readFileSync(path.join(ROOT, 'tools/bootstrap.mjs'), 'utf8');
check(bootstrapJs.includes('WHAT THIS DOES') && bootstrapJs.includes('STEP 1/4') &&
  bootstrapJs.includes('STEP 4/4') && bootstrapJs.includes('Gyan.FFmpeg'),
  'bootstrap.mjs: setup must explain steps and repair ffmpeg/ffprobe');
check(bootstrapJs.includes('ERROR: build finished but these files are missing'),
  'bootstrap.mjs: full glyph build must fail when required files are missing');
const fetchDataPy = fs.readFileSync(path.join(ROOT, 'tools', 'fetch-data.py'), 'utf8');
check(fetchDataPy.includes('CHART_PDF_SHA256') && fetchDataPy.includes('CHART_PDF_SIZE'),
  'fetch-data.py: CodeCharts.pdf must be verified by size and SHA-256');
const guiServerJs = fs.readFileSync(path.join(ROOT, 'tools/render-gui.mjs'), 'utf8');
check(/\/api\/render\/state/.test(guiServerJs) && /\/api\/render\/discard/.test(guiServerJs) &&
  /\/api\/cli\/options/.test(guiServerJs) && /\/api\/cli\/run/.test(guiServerJs) &&
  /\/api\/storage\/estimate/.test(guiServerJs) && /estimateEta/.test(guiServerJs) &&
  /TASK_ALREADY_RUNNING/.test(guiServerJs) && /UNSUPPORTED_ENVIRONMENT/.test(guiServerJs) &&
  /MIN_TOTAL_MB/.test(guiServerJs) && /guardEnvironment/.test(guiServerJs) &&
  /\/api\/render\/invalidate-segment/.test(guiServerJs) && /quality-audit/.test(guiServerJs) &&
  /\/api\/render\/inspect/.test(guiServerJs) && /\/api\/render\/retune/.test(guiServerJs) &&
  /\/api\/render\/freeze/.test(guiServerJs) && /skip-glyph-check/.test(guiServerJs) &&
  /spawnDetached\('explorer\.exe'/.test(guiServerJs) && !/execFileAsync\('explorer\.exe'/.test(guiServerJs),
  'render-gui.mjs: single-task, resume, retune, freeze, hardware guard or video reveal APIs missing');
const runtimeJs = fs.readFileSync(path.join(ROOT, 'tools/render-runtime.mjs'), 'utf8');
check(/acquireTaskLock/.test(runtimeJs) && /buildRenderPlan/.test(runtimeJs) && /killProcessTree/.test(runtimeJs) &&
  /invalidateSegment/.test(runtimeJs) && /readStaleSegments/.test(runtimeJs) &&
  /readRenderControl/.test(runtimeJs) && /writeRenderControl/.test(runtimeJs) && /resumeDecision/.test(runtimeJs),
  'render-runtime.mjs: lock/plan/control/resume helpers missing');
const renderJs = fs.readFileSync(path.join(ROOT, 'tools/render-video.mjs'), 'utf8');
check(/'--capturers'/.test(renderJs) && /'--parallel'/.test(renderJs) && /'--need-mb'/.test(renderJs),
  'render-video.mjs: capturer options not forwarded');
check(/acquireTaskLock/.test(renderJs) && /buildRenderPlan/.test(renderJs) && /RENDER_INTERRUPTED/.test(renderJs) &&
  /no-resume/.test(renderJs), 'render-video.mjs: single-task lock/plan/interrupt support missing');
check(/!DRY_RUN\s*\n?\s*\?\s*writeRenderManifest/.test(renderJs),
  'render-video.mjs: manifest must not be written during --dry-run');
check(/RESUME_POLICY/.test(renderJs) && /clearRenderControl/.test(renderJs) &&
  /--no-resume/.test(renderJs),
  'render-video.mjs: resume policy and dynamic control reset missing');
const captureJs = fs.readFileSync(path.join(ROOT, 'tools/capture-unicode.mjs'), 'utf8');
check(/existingFrames/.test(captureJs) && /framePattern/.test(captureJs) && /no-resume/.test(captureJs),
  'capture-unicode.mjs: frame-level resume support missing');
check(/readRenderControl/.test(captureJs) && /encodeLockFiles/.test(captureJs) &&
  /control\.encoderConcurrent/.test(captureJs),
  'capture-unicode.mjs: encoder concurrency must follow the live control file');
const introJs = fs.readFileSync(path.join(ROOT, 'tools/capture-intro-outro.mjs'), 'utf8');
check(/FIXED_TOOL/.test(introJs), 'capture-intro-outro.mjs: fixed tool import missing');
check(/autoRuntime/.test(introJs), 'capture-intro-outro.mjs: runtime must be derived');
check(/\['REPO', repo\]/.test(introJs), 'capture-intro-outro.mjs: original REPO copy missing');
const supervisorJs = fs.readFileSync(path.join(ROOT, 'tools/supervise-render.mjs'), 'utf8');
check(/DEFAULT_NEED_MB/.test(supervisorJs) && /need-mb/.test(supervisorJs), 'supervise-render.mjs: adaptive memory threshold missing');
check(/arg\(argv, 'capturers'/.test(supervisorJs) && /buildRenderPlan/.test(supervisorJs) &&
  /compositors: 1/.test(supervisorJs), 'supervise-render.mjs: auto capturer/serial compositor support missing');
check(/liveControl/.test(supervisorJs) && /applyFreeze/.test(supervisorJs) &&
  /suspendProcess/.test(supervisorJs) && /dynamic capturers/.test(supervisorJs) &&
  /frozen: \[\.\.\.frozenShards\]/.test(supervisorJs),
  'supervise-render.mjs: mid-run retune and process freeze support missing');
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
