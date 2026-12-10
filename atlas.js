/* UNICODE 18.0 / FULL CHARACTER ATLAS · CLEAN IMPLEMENTATION */
(function(){
  'use strict';

  const unicode = window.UCDATA || { S: [], D: [] };
  const strings = unicode.S;
  const records = unicode.D;
  const chart = window.CHART_GLYPHS || {};
  const chartIndex = window.CHART_INDEX || {};
  const chartNotes = window.CHART_NOTES || {};
  const hasChartEntry = (cp) => Object.prototype.hasOwnProperty.call(chartIndex, String(cp));
  const hasChartLayer = () => Object.keys(chart).length > 0;
  const radicalData = window.RADICAL_DATA || {};
  const radicalPaths = window.RADICAL_PATHS || {};
  const el = (id) => document.getElementById(id);
  const canvas = el('canvas');
  const root = document.documentElement;

  const state = {
    collection: 'all',
    category: '',
    order: [],
    cursor: 0,
    playing: false,
    fps: 1,
    timer: null,
    guides: false,
    manual: null,
    cps: new Set()
  };

  let jumpPositionMode = false;

  function ageKey(value) {
    const text = String(value == null ? '' : value);
    return /\.0$/.test(text) ? text.slice(0, -2) : text;
  }

  const paletteHue = { L: 188, M: 274, N: 158, P: 38, S: 104, Z: 0, C: 350 };
  const fixedPrefixes = ['G', 'H', 'T', 'J', 'K', 'KP', 'V', 'M', 'UTC', 'SAT', 'UK'];
  const maxFixedTags = 18;
  const INVALID_FONTS = new Set(['UnihanInfo', 'Arial', 'Arial,Bold', 'ArialNarrow', 'MyriadPro-Bold', 'MyriadPro-It', 'MyriadPro-Regular', 'MyriadPro-Light', 'SegoeUILightForUTC']);
  const RADICAL_FONTS = new Set(['CJKRadicals', 'CMEXShuowenSeal']);
  const REQUIRED_FONTS = ['PressStart2P', 'PDFUnihanInfo', 'PDFCJKRadicals', 'PDFSealRadicals'];
  const PDF_PLACEHOLDER = {
    reserved: { p: 'M945 727Q1003 670 1003 335Q1003 210 992 84Q975 -111 938 -147Q879 -205 527 -205Q428 -205 318 -197Q171 -187 115 -168Q59 -149 38 -98Q-2 0 -2 297Q-2 669 60 733Q96 770 264 787Q364 797 486 797Q606 797 725 785Q905 767 945 727ZM280 -117L83 81Q96 -43 128 -75Q156 -103 280 -117ZM584 -129L75 381Q74 342 74 299Q74 224 77 164L365 -125Q443 -130 523 -130Q555 -130 584 -129ZM843 -99L106 637Q95 609 86 532Q82 495 79 453L661 -127Q790 -120 843 -99ZM917 117L321 714L300 712Q187 702 143 679L884 -61Q905 -12 917 117ZM691 711L922 480Q915 584 900 624Q882 669 835 686Q797 700 691 711ZM926 399L607 718Q548 721 489 721Q441 721 393 719L923 189Q927 261 927 330Q927 366 926 399Z', u: 1000 },
    noncharacter: { p: 'M945 727Q1003 670 1003 335Q1003 210 992 84Q975 -111 938 -147Q879 -205 527 -205Q428 -205 318 -197Q171 -187 115 -168Q59 -149 38 -98Q-2 0 -2 297Q-2 669 60 733Q96 770 264 787Q364 797 486 797Q606 797 725 785Q905 767 945 727Z', u: 1000 }
  };
  const zoneMap = [
    ['A', 'PROGRESS', '#progress'],
    ['B', 'METADATA', '#meta'],
    ['C', 'TOTALS', '#pct'],
    ['D', 'PLANE', '#plane'],
    ['E', 'GLYPH', '#glyph'],
    ['F', 'BLOCK', '#block'],
    ['G', 'ENCODING', '#encoding'],
    ['H', 'PROPERTIES', '#props'],
    ['I', 'SOURCES', '#regions'],
    ['J', 'NOTES', '#jmap']
  ];

  const blockSize = {};
  const blockSpan = {};
  records.forEach((row) => {
    const block = row[3];
    const cp = row[0];
    const span = blockSpan[block];
    blockSize[block] = (blockSize[block] || 0) + 1;
    if (!span) blockSpan[block] = { first: cp, last: cp };
    else {
      if (cp < span.first) span.first = cp;
      if (cp > span.last) span.last = cp;
    }
  });

  const blockRanges = Object.keys(blockSpan).map((index) => ({
    index: index,
    first: blockSpan[index].first,
    last: blockSpan[index].last
  })).sort((a, b) => a.first - b.first);

  function findBlockRange(cp) {
    return blockRanges.find((range) => cp >= range.first && cp <= range.last) || null;
  }

  function stringIndex(value) {
    const found = strings.indexOf(value);
    return found >= 0 ? found : strings.push(value) - 1;
  }

  const reservedNameIndex = stringIndex('<reserved>');
  const noncharacterNameIndex = stringIndex('<not a character>');
  const categoryCnIndex = stringIndex('Cn');
  const virtualBlockIndex = {};
  function virtualBlock(name) {
    if (virtualBlockIndex[name] == null) virtualBlockIndex[name] = stringIndex(name);
    return virtualBlockIndex[name];
  }

  const blockDefs = (unicode.B || []).map((item) => ({ first: item[0], last: item[1], index: item[2] }));
  const assignedCps = new Set();
  records.forEach((row) => assignedCps.add(row[0]));
  const syntheticCps = new Set();
  let blockPointer = 0;
  for (let cp = 0; cp <= 0x10FFFF; cp++) {
    if (assignedCps.has(cp)) continue;
    const noncharacter = isNoncharacter(cp);
    while (blockPointer < blockDefs.length && cp > blockDefs[blockPointer].last) blockPointer++;
    const def = blockDefs[blockPointer];
    let blockIndex;
    if (def && cp >= def.first && cp <= def.last) {
      blockIndex = def.index;
    } else if (noncharacter) {
      blockIndex = virtualBlock('NONCHARACTER / PLANE ' + (cp >> 16));
    } else {
      blockIndex = virtualBlock('UNASSIGNED / PLANE ' + (cp >> 16));
    }
    records.push([cp, noncharacter ? noncharacterNameIndex : reservedNameIndex, categoryCnIndex, blockIndex]);
    syntheticCps.add(cp);
    const span = blockSpan[blockIndex];
    blockSize[blockIndex] = (blockSize[blockIndex] || 0) + 1;
    if (!span) blockSpan[blockIndex] = { first: cp, last: cp };
    else {
      if (cp < span.first) span.first = cp;
      if (cp > span.last) span.last = cp;
    }
  }
  records.sort((a, b) => a[0] - b[0]);
  const recordByCp = new Map();
  records.forEach((row) => recordByCp.set(row[0], row));
  blockRanges.length = 0;
  Object.keys(blockSpan).forEach((index) => {
    blockRanges.push({ index: index, first: blockSpan[index].first, last: blockSpan[index].last });
  });
  blockRanges.sort((a, b) => a.first - b.first);

  const blockTags = {};
  records.forEach((row) => {
    const block = row[3];
    const counts = blockTags[block] || (blockTags[block] = {});
    (chartIndex[String(row[0])] || []).forEach((tag) => { if (tag) counts[tag] = (counts[tag] || 0) + 1; });
  });
  Object.keys(blockTags).forEach((block) => {
    const counts = blockTags[block];
    const threshold = Math.max(1, (blockSize[block] || 0) * 0.005);
    blockTags[block] = Object.keys(counts)
      .filter((tag) => counts[tag] >= threshold)
      .sort((a, b) => counts[b] - counts[a])
      .slice(0, maxFixedTags);
  });

  function prefixOf(tag) {
    const text = String(tag || '').toUpperCase();
    if (!text) return '';
    for (const prefix of ['KP', 'UTC', 'SAT', 'UK']) {
      if (text.indexOf(prefix) === 0) return prefix;
    }
    return fixedPrefixes.indexOf(text.charAt(0)) >= 0 ? text.charAt(0) : '';
  }

  const isFixedPrefixBlock = (name) => /CJK (UNIFIED IDEOGRAPHS|COMPATIBILITY IDEOGRAPHS)/i.test(String(name || ''));
  const isFixedTagBlock = (name) => /^(Tangut(?: Supplement)?|Seal)$/i.test(String(name || ''));
  const blockPrefixes = {};
  const blockFixedTags = {};
  strings.forEach((name, index) => {
    if (isFixedPrefixBlock(name)) blockPrefixes[index] = fixedPrefixes.slice();
    else if (isFixedTagBlock(name) && blockTags[index] && blockTags[index].length > 1) {
      blockFixedTags[index] = blockTags[index].slice();
    }
  });

  const generalCategories = [
    ['L', 'LETTER'], ['M', 'MARK'], ['N', 'NUMBER'], ['P', 'PUNCT'],
    ['S', 'SYMBOL'], ['Z', 'SEPARATOR'], ['C', 'OTHER']
  ];

  const versionList = [1.1, 2, 2.1, 3, 3.1, 3.2, 4, 4.1, 5, 5.1, 5.2, 6, 6.1, 6.2, 6.3, 7, 8, 9, 10, 11, 12, 12.1, 13, 14, 15, 15.1, 16, 17, 18];
  const versionKeys = versionList.map(ageKey);
  const versionRank = new Map(versionKeys.map((key, index) => [key, index]));

  const collections = [
    { id: 'all', group: 'GLYPH LIBRARY', label: 'ALL CHARACTERS', match: null },
    { id: 'pdf', group: 'GLYPH LIBRARY', label: 'PDF GLYPH LIBRARY', match: (r) => hasChartEntry(r[0]) }
  ];

  [
    ['bmp', 'BASIC MULTILINGUAL PLANE', (r) => r[0] <= 0xFFFF],
    ['smp', 'SUPPLEMENTARY MULTILINGUAL PLANE', (r) => r[0] >= 0x10000 && r[0] <= 0x1FFFF],
    ['sip', 'SUPPLEMENTARY IDEOGRAPHIC PLANE', (r) => r[0] >= 0x20000 && r[0] <= 0x2FFFF],
    ['ssp', 'SUPPLEMENTARY SPECIAL-PURPOSE PLANE', (r) => r[0] >= 0xE0000 && r[0] <= 0xEFFFF],
    ['p15', 'PRIVATE USE PLANE 15', (r) => r[0] >= 0xF0000 && r[0] <= 0xFFFFD],
    ['p16', 'PRIVATE USE PLANE 16', (r) => r[0] >= 0x100000 && r[0] <= 0x10FFFD]
  ].forEach((item) => collections.push({ id: item[0], group: 'PLANES', label: item[1], match: item[2] }));

  generalCategories.forEach((item) => collections.push({
    id: 'cat' + item[0],
    group: 'GENERAL CATEGORY',
    label: item[0] + ' / ' + item[1],
    match: (r) => (strings[r[2]] || '').charAt(0) === item[0]
  }));

  const scriptNames = [];
  const scriptSeen = {};
  records.forEach((r) => {
    const script = strings[r[4]] || '';
    if (script && !scriptSeen[script]) { scriptSeen[script] = true; scriptNames.push(script); }
  });
  const scriptIndex = {};
  scriptNames.sort().forEach((script, index) => {
    scriptIndex[script] = index;
    collections.push({
      id: 'script' + index,
      group: 'SCRIPTS',
      key: script,
      label: script.toUpperCase(),
      match: (r) => strings[r[4]] === script
    });
  });

  versionList.forEach((version, versionIndex) => {
    const key = ageKey(version);
    collections.push({
      id: 'cs' + key,
      group: 'CHARACTER SETS',
      label: 'UNICODE ' + version,
      match: (r) => {
        const rank = versionRank.get(ageKey(strings[r[5]] || ''));
        return rank != null && rank <= versionIndex;
      }
    });
  });

  versionList.forEach((version) => {
    const key = ageKey(version);
    collections.push({
      id: 'v' + key,
      group: 'AGE',
      label: 'ADDED IN ' + version,
      match: (r) => ageKey(strings[r[5]]) === key
    });
  });

  Object.keys(blockSize).sort((a, b) => Number(a) - Number(b)).forEach((block) => {
    collections.push({
      id: 'b' + block,
      group: 'BLOCKS',
      key: String(block),
      label: strings[block] || 'BLOCK ' + block,
      match: (r) => String(r[3]) === String(block)
    });
  });

  const scriptMeta = {};
  const blockMeta = {};
  function chronoMeta(map, key, row) {
    const meta = map[key] || (map[key] = { rank: versionKeys.length, cp: Infinity, glyphs: 0 });
    const rank = versionRank.get(ageKey(strings[row[5]] || ''));
    if (rank != null) meta.rank = Math.min(meta.rank, rank);
    meta.cp = Math.min(meta.cp, row[0]);
    if (hasChartEntry(row[0])) meta.glyphs++;
  }
  records.forEach((row) => {
    const script = strings[row[4]] || '';
    if (script) chronoMeta(scriptMeta, script, row);
    chronoMeta(blockMeta, String(row[3]), row);
  });
  const groupRank = ['GLYPH LIBRARY', 'CHARACTER SETS', 'AGE', 'SCRIPTS', 'PLANES', 'GENERAL CATEGORY', 'BLOCKS'];
  collections.forEach((item, index) => { item.orderIndex = index; });
  collections.sort((a, b) => {
    const groupA = groupRank.indexOf(a.group);
    const groupB = groupRank.indexOf(b.group);
    if (groupA !== groupB) return groupA - groupB;
    if (a.group === 'SCRIPTS' || a.group === 'BLOCKS') {
      const meta = a.group === 'SCRIPTS' ? scriptMeta : blockMeta;
      const ma = meta[a.key] || { rank: versionKeys.length, cp: Infinity, glyphs: 0 };
      const mb = meta[b.key] || { rank: versionKeys.length, cp: Infinity, glyphs: 0 };
      return ma.rank - mb.rank || ma.cp - mb.cp || mb.glyphs - ma.glyphs || a.label.localeCompare(b.label);
    }
    return a.orderIndex - b.orderIndex;
  });
  collections.forEach((item) => { delete item.orderIndex; });

  const collectionCounts = {};
  collections.forEach((item) => { collectionCounts[item.id] = { total: 0, byCat: {} }; });
  function countCollection(id, category) {
    const stats = collectionCounts[id];
    if (!stats) return 0;
    return category ? (stats.byCat[category] || 0) : stats.total;
  }
  function bumpCollection(id, category) {
    const stats = collectionCounts[id];
    if (!stats) return;
    stats.total++;
    stats.byCat[category] = (stats.byCat[category] || 0) + 1;
  }
  records.forEach((row) => {
    const category = (strings[row[2]] || '').charAt(0);
    const cp = row[0];
    bumpCollection('all', category);
    if (hasChartEntry(cp)) bumpCollection('pdf', category);
    if (cp <= 0xFFFF) bumpCollection('bmp', category);
    else if (cp <= 0x1FFFF) bumpCollection('smp', category);
    else if (cp <= 0x2FFFF) bumpCollection('sip', category);
    else if (cp >= 0xE0000 && cp <= 0xEFFFF) bumpCollection('ssp', category);
    else if (cp >= 0xF0000 && cp <= 0xFFFFD) bumpCollection('p15', category);
    else if (cp >= 0x100000 && cp <= 0x10FFFD) bumpCollection('p16', category);
    bumpCollection('cat' + category, category);
    const script = strings[row[4]] || '';
    if (scriptIndex[script] != null) bumpCollection('script' + scriptIndex[script], category);
    const version = strings[row[5]] || '';
    if (version) {
      const key = ageKey(version);
      bumpCollection('v' + key, category);
      const rank = versionRank.get(key);
      if (rank != null) {
        for (let i = rank; i < versionKeys.length; i++) bumpCollection('cs' + versionKeys[i], category);
      }
    }
    bumpCollection('b' + row[3], category);
  });

  function escapeHtml(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }

  function isNoncharacter(cp) {
    return (cp >= 0xFDD0 && cp <= 0xFDEF) || ((cp & 0xFFFF) >= 0xFFFE);
  }

  function readable(value) {
    const text = String(value == null ? '' : value);
    if (/(<reserve|not a character|noncharacter)/i.test(text)) return 'PDF CHART / UNDEFINED GLYPH';
    return text.replace(/[<>]/g, ' ').replace(/\s+/g, ' ').trim().toUpperCase() || '-';
  }

  function dash(value) {
    return readable(value) || '-';
  }

  function isPlaceholderCp(cp, row) {
    const name = row ? (strings[row[1]] || '') : '';
    const category = row ? (strings[row[2]] || '') : '';
    return syntheticCps.has(cp) || category === 'Cs' || category === 'Co' || /reserve|not a character|private use/i.test(name);
  }

  function statusText(cp, row) {
    if (syntheticCps.has(cp)) return isNoncharacter(cp) ? '<NOT A CHARACTER>' : '<RESERVED>';
    const name = row ? (strings[row[1]] || '') : '';
    const category = row ? (strings[row[2]] || '') : '';
    if (isNoncharacter(cp) || /not a character/i.test(name)) return '<NOT A CHARACTER>';
    if (category === 'Co' || category === 'Cs' || category === 'Cn' || /reserve|private use/i.test(name)) return '<RESERVED>';
    return readable(name);
  }

  function codePointLabel(cp) {
    const width = cp > 0xFFFF ? 5 : 4;
    return 'U+' + cp.toString(16).toUpperCase().padStart(width, '0');
  }

  function encodeUtf8(cp) {
    if (cp > 0x10FFFF) return 'INVALID CODE POINT';
    const bytes = [];
    if (cp < 0x80) bytes.push(cp);
    else if (cp < 0x800) bytes.push(0xC0 | (cp >> 6), 0x80 | (cp & 63));
    else if (cp < 0x10000) bytes.push(0xE0 | (cp >> 12), 0x80 | ((cp >> 6) & 63), 0x80 | (cp & 63));
    else bytes.push(0xF0 | (cp >> 18), 0x80 | ((cp >> 12) & 63), 0x80 | ((cp >> 6) & 63), 0x80 | (cp & 63));
    return bytes.map((byte) => byte.toString(16).toUpperCase().padStart(2, '0')).join(' ');
  }

  function encodeUtf16(cp) {
    if (cp > 0x10FFFF) return { le: 'INVALID CODE POINT', be: 'INVALID CODE POINT' };
    const units = cp <= 0xFFFF
      ? [cp]
      : [0xD800 | ((cp - 0x10000) >> 10), 0xDC00 | ((cp - 0x10000) & 511)];
    const byte = (value) => value.toString(16).toUpperCase().padStart(2, '0');
    return {
      le: units.map((unit) => byte(unit & 255) + ' ' + byte(unit >> 8)).join(' '),
      be: units.map((unit) => byte(unit >> 8) + ' ' + byte(unit & 255)).join(' ')
    };
  }

  function encodeUtf32(cp) {
    const hex = cp.toString(16).toUpperCase().padStart(8, '0');
    const bytes = hex.match(/../g);
    return {
      be: bytes.join(' '),
      le: bytes.slice().reverse().join(' ')
    };
  }

  function encodingMarkup(cp, utf16) {
    const utf32 = encodeUtf32(cp);
    const htmlEntity = cp <= 0xFFFF ? '&#x' + cp.toString(16).toUpperCase() + ';' : '&#x' + cp.toString(16).toUpperCase() + ';';
    const cssEscape = '\\' + cp.toString(16).toUpperCase() + ' ';
    return '<div class="line"><span class="label">UTF-8:</span><span>' + encodeUtf8(cp) + '</span></div>' +
      '<div class="line"><span class="label">UTF-16LE:</span><span>' + utf16.le + '</span></div>' +
      '<div class="line"><span class="label">UTF-16BE:</span><span>' + utf16.be + '</span></div>' +
      '<div class="line"><span class="label">UTF-32LE:</span><span>' + utf32.le + '</span></div>' +
      '<div class="line"><span class="label">UTF-32BE:</span><span>' + utf32.be + '</span></div>' +
      '<div class="line"><span class="label">DECIMAL:</span><span>' + cp + '</span></div>' +
      '<div class="line"><span class="label">HTML ENTITY:</span><span>' + escapeHtml(htmlEntity) + '</span></div>' +
      '<div class="line"><span class="label">CSS ESCAPE:</span><span>' + escapeHtml(cssEscape) + '</span></div>';
  }

  function isCjkBlock(block) {
    return /CJK|Ideograph|Han/i.test(String(block || ''));
  }

  function isVariantBlock(block) {
    return /Seal/i.test(String(block || ''));
  }

  function usableGlyphs(cp, block) {
    const radicalCp = cp >= 0x2E80 && cp <= 0x2FD5;
    return (chart[String(cp)] || []).filter((item) => item.p && item.p.length && !INVALID_FONTS.has(item.f) && (radicalCp || !RADICAL_FONTS.has(item.f) || item.t));
  }

  function chartGlyph(cp, block) {
    return usableGlyphs(cp, block)[0] || null;
  }

  // Radical/component marks must come from the PDF chart. The main glyph path filters
  // radical fonts out for ordinary code points, so this selector keeps them and prefers them.
  function radicalChartGlyph(cp) {
    const items = (chart[String(cp)] || []).filter((item) => item.p && item.p.length && !INVALID_FONTS.has(item.f));
    return items.find((item) => RADICAL_FONTS.has(item.f)) || items[0] || null;
  }

  function variantSlots(cp, block) {
    const byTag = {};
    usableGlyphs(cp, block).forEach((item) => { if (item.t) byTag[item.t] = item; });
    const prefixes = blockPrefixes[block];
    const fixedTags = blockFixedTags[block];
    if (prefixes) {
      const byPrefix = {};
      Object.keys(byTag).forEach((tag) => {
        const prefix = prefixOf(tag);
        if (prefix && !byPrefix[prefix]) byPrefix[prefix] = byTag[tag];
      });
      return prefixes.map((prefix) => ({ tag: prefix, glyph: byPrefix[prefix] || null, source: byPrefix[prefix] || null, fixed: true }));
    }
    if (fixedTags) {
      const tags = fixedTags.slice();
      Object.keys(byTag).forEach((tag) => { if (!tags.includes(tag)) tags.push(tag); });
      return tags.map((tag) => {
        const item = byTag[tag] || null;
        return { tag: tag, glyph: item, source: item, fixed: true };
      });
    }
    const priority = blockTags[block] || [];
    const sortByPdf = (a, b) => {
      const ia = priority.indexOf(a), ib = priority.indexOf(b);
      return (ia < 0 ? 999 : ia) - (ib < 0 ? 999 : ib) || a.localeCompare(b);
    };
    return Object.keys(byTag).sort(sortByPdf).map((tag) => ({ tag: tag, glyph: byTag[tag], source: byTag[tag], fixed: false }));
  }

  function chartSvg(glyph, size) {
    const units = glyph.u || 1000;
    return '<svg viewBox="-80 ' + (-units) + ' ' + (units + 160) + ' ' + (units + 160) + '" preserveAspectRatio="xMidYMid meet" style="width:' + size + 'px;height:' + size + 'px"><g transform="scale(1,-1)"><path d="' + glyph.p + '" fill="currentColor"/></g></svg>';
  }

  function fitSvgGlyph(svg) {
    if (!svg) return;
    const path = svg.querySelector('path');
    if (!path || !path.getBBox) return;
    const box = path.getBBox();
    if (!box.width || !box.height) return;
    const pad = Math.max(box.width, box.height) * 0.08;
    svg.setAttribute('viewBox', (box.x - pad) + ' ' + (-box.y - box.height - pad) + ' ' + (box.width + 2 * pad) + ' ' + (box.height + 2 * pad));
  }

  function fitGlyph() {
    const svg = document.querySelector('#glyph svg');
    if (svg && !svg.classList.contains('placeholder-svg')) fitSvgGlyph(svg);
  }

  function fitRegionGlyphs() {
    document.querySelectorAll('#regions svg').forEach(fitSvgGlyph);
  }

  function fitRadicalGlyphs() {
    document.querySelectorAll('.glyph-radicals svg').forEach(fitSvgGlyph);
  }

  function placeholderGlyph(cp) {
    if (cp > 0x10FFFF) {
      const low = cp & 0xFFFF;
      const mirror = low === 0xFFFF ? 0x10FFFF : low === 0xFFFE ? 0x10FFFE : 0xFFFF;
      return chartGlyph(mirror, '') || chartGlyph(0xFFFF, '') || chartGlyph(0xFFFE, '');
    }
    return chartGlyph(0xFFFF, '') || chartGlyph(0xFFFE, '');
  }

  function undefinedMarkup(kind) {
    const glyph = kind === 'noncharacter' ? PDF_PLACEHOLDER.noncharacter : PDF_PLACEHOLDER.reserved;
    const label = kind === 'noncharacter' ? 'not a character' : 'reserved';
    return '<div class="undefined-stack"><div class="undefined-mark">' + chartSvg(glyph, 280) + '</div><span class="undefined-token">&lt;' + label + '&gt;</span></div>';
  }

  function radicalMarkup(cp) {
    const items = radicalData[String(cp)];
    if (!items || !items.length) return '';
    const size = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--radical-size')) || 38;
    return '<div class="glyph-radicals">' + items.map((item) => {
      const code = /^[0-9A-F]{4,6}$/.test(item[1]) ? parseInt(item[1], 16) : NaN;
      const matched = Number.isFinite(code) && String.fromCodePoint(code) === item[0];
      const glyph = matched ? chartGlyph(code, '') : null;
      const pathKey = typeof item[2] === 'string' ? item[2] : '';
      const pathGlyph = pathKey ? radicalPaths[pathKey] : null;
      const charCp = Array.from(String(item[0] || ''))[0]?.codePointAt(0);
      const tokenGlyph = !matched && Number.isFinite(code) ? radicalChartGlyph(code) : null;
      const charGlyph = Number.isFinite(charCp) ? radicalChartGlyph(charCp) : null;
      const fallbackGlyph = tokenGlyph || charGlyph;
      const mark = glyph || pathGlyph || fallbackGlyph
        ? '<span class="radical-svg">' + chartSvg(glyph || pathGlyph || fallbackGlyph, size) + '</span>'
        : '<b>' + escapeHtml(item[0]) + '</b>';
      return '<span class="radical-item">' + mark + '<span class="radical-number">' + escapeHtml(item[1]) + '</span></span>';
    }).join('') + '</div>';
  }

  function glyphMarkup(cp, name, category, glyph) {
    const noncharacter = isNoncharacter(cp) || /not a character/i.test(name);
    const reserved = category === 'Cn' || category === 'Co' || category === 'Cs' || /reserve|private use/i.test(name);
    if (noncharacter) return undefinedMarkup('noncharacter');
    if (/reserve|private use/i.test(name)) return undefinedMarkup('reserved');
    if (!glyph && reserved) return undefinedMarkup('reserved');
    if (glyph) return chartSvg(glyph, 420);
    // No system-font glyph fallback: without PDF data the frame uses the PDF placeholder path.
    return undefinedMarkup('reserved');
  }

  function rangeHue(block) {
    return (Number(block || 0) * 137) % 360;
  }

  function planeLabel(cp) {
    if (cp > 0x10FFFF) return isNoncharacter(cp) ? 'OUT OF RANGE / NONCHARACTER PATTERN' : 'OUT OF UNICODE RANGE';
    if (cp >= 0xFDD0 && cp <= 0xFDEF) return 'PLANE 0 / NONCHARACTER';
    if (cp >= 0xFFFE && cp <= 0xFFFF) return 'PLANE 0 / NONCHARACTER';
    if (cp <= 0xFFFF) return 'PLANE 0 / BASIC MULTILINGUAL PLANE';
    if (cp <= 0x1FFFF) return 'PLANE 1 / SUPPLEMENTARY MULTILINGUAL PLANE';
    if (cp <= 0x2FFFF) return 'PLANE 2 / SUPPLEMENTARY IDEOGRAPHIC PLANE';
    if (cp <= 0x3FFFF) return 'PLANE 3 / TERTIARY IDEOGRAPHIC PLANE';
    if (cp >= 0xE0000 && cp <= 0xEFFFF) return 'PLANE 14 / SUPPLEMENTARY SPECIAL-PURPOSE PLANE';
    if (cp <= 0xFFFFD) return 'PLANE 15 / SUPPLEMENTARY PRIVATE USE AREA';
    if (cp <= 0xFFFFF) return 'PLANE 15 / NONCHARACTER';
    if (cp <= 0x10FFFD) return 'PLANE 16 / SUPPLEMENTARY PRIVATE USE AREA';
    if (cp <= 0x10FFFF) return 'PLANE 16 / NONCHARACTER';
    return 'PLANE 4-13 / UNASSIGNED PLANES';
  }

  function line(label, value) {
    const text = /[：:]$/.test(label) ? label : label + ':';
    const data = value == null || String(value).trim() === '' ? '-' : value;
    return '<div class="row"><span class="label">' + escapeHtml(text) + '</span><span class="value">' + data + '</span></div>';
  }

  function openLine(value) {
    return line('RANGE:', value);
  }

  function percent(value) {
    return value.toFixed(4) + '%';
  }

  function fitCanvas() {
    const ctl = el('ctl');
    const reserved = Math.max(120, Math.ceil(ctl.getBoundingClientRect().height + 28));
    document.documentElement.style.setProperty('--ctl-h', reserved + 'px');
    const scale = Math.max(0.1, Math.min(innerWidth / 1920, (innerHeight - reserved) / 1080));
    canvas.style.setProperty('--scale', scale);
  }

  function buildOrder() {
    let selected = collections.find((item) => item.id === state.collection) || collections[0];
    if (!countCollection(selected.id, state.category)) {
      const fallback = collections.find((item) => item.id === 'all' && countCollection(item.id, state.category)) ||
        collections.find((item) => countCollection(item.id, state.category));
      if (fallback) { state.collection = fallback.id; selected = fallback; }
    }
    state.order = [];
    records.forEach((row, index) => {
      if (state.category && (strings[row[2]] || '').charAt(0) !== state.category) return;
      if (!selected.match || selected.match(row)) state.order.push(index);
    });
    if (!state.order.length) state.order.push(0);
    if (state.cursor >= state.order.length) state.cursor = 0;
    state.cps = new Set(state.order.map((index) => records[index][0]));
  }

  function libraryStats() {
    const blocks = new Set();
    const blockCounts = new Map();
    const planeBlocks = new Map();
    state.order.forEach((index) => {
      const row = records[index];
      if (!row) return;
      const block = String(row[3]);
      const plane = row[0] >> 16;
      blocks.add(block);
      blockCounts.set(block, (blockCounts.get(block) || 0) + 1);
      if (!planeBlocks.has(plane)) planeBlocks.set(plane, new Set());
      planeBlocks.get(plane).add(block);
    });
    return {
      total: state.order.length,
      blocks: blocks.size,
      planes: planeBlocks.size,
      blockCounts: blockCounts,
      planeBlocks: planeBlocks
    };
  }

  function planeName(cp) {
    const label = planeLabel(cp);
    const parts = label.split(' / ');
    return parts.length > 1 ? parts.slice(1).join(' / ') : label;
  }

  function drawGuides() {
    const canvasRect = canvas.getBoundingClientRect();
    const scale = parseFloat(getComputedStyle(canvas).getPropertyValue('--scale')) || 1;
    el('guides').innerHTML = zoneMap.map((zone) => {
      const node = document.querySelector(zone[2]);
      if (!node || getComputedStyle(node).display === 'none') return '';
      const rect = node.getBoundingClientRect();
      if (!rect.width) return '';
      const x = Math.round((rect.left - canvasRect.left) / scale);
      const y = Math.round((rect.top - canvasRect.top) / scale);
      const width = Math.round(rect.width / scale);
      const height = Math.round(rect.height / scale);
      const topPanel = y < 100;
      const padY = topPanel ? 0 : 6;
      const boxX = Math.max(0, x - 14);
      const boxY = Math.max(0, y - padY);
      const rightAligned = zone[0] === 'C' || zone[0] === 'D' || zone[0] === 'I';
      const boxW = Math.min(1920 - boxX, width + (rightAligned ? 14 : 28));
      const boxH = Math.min(1080 - boxY, height + padY * 2);
      const zoneLeft = zone[0] === 'B' || zone[0] === 'F' ? 26 : null;
      const tagText = zone[0] + ' ' + zone[1];
      const tagWidth = tagText.length * 12 + 20;
      const tagLeft = zoneLeft != null
        ? zoneLeft
        : topPanel && zone[0] !== 'C' ? Math.max(4, Math.min(1920 - tagWidth - 12, boxX + boxW - tagWidth - 12)) : boxX;
      const labelTop = topPanel ? boxY + boxH + 2 : zone[0] === 'G' ? boxY - 27 : boxY - 38;
      return '<div class="box" style="left:' + boxX + 'px;top:' + boxY + 'px;width:' + boxW + 'px;height:' + boxH + 'px"></div>' +
        '<div class="tag" style="left:' + tagLeft + 'px;top:' + labelTop + 'px">' + tagText + '</div>';
    }).join('');
  }

  const NOTE_PIXEL_UNICODE = new Set([0x00A0, 0x2022, 0x2192]);
  // The Egyptological ain glyph is much wider than its ink height in the PDF
  // font. Render it at the PDF's relative size instead of stretching its bbox
  // to the pixel-font cap height.
  const NOTE_PDF_COMPACT_SCALE = new Map([[0xA725, 0.78]]);
  const NOTE_BASE_GLYPH = 983074;
  const NOTE_REPLACEMENT_UCS = 0xFFFD;
  const combiningNoteCps = new Set();
  records.forEach((row) => {
    if ((strings[row[2]] || '').charAt(0) === 'M') combiningNoteCps.add(row[0]);
  });

  const NOTE_CODE_RE = /[0-9A-F]{4,6}/g;
  const NAMESLIST_HEX_RE = /(^|[^0-9A-F])([0-9A-F]{4,6})(?=$|[^0-9A-F])/g;

  function namesListHexTokens(text) {
    const value = String(text || '').replace(/\u00a0/g, ' ');
    const re = new RegExp(NAMESLIST_HEX_RE.source, 'g');
    const out = [];
    let match;
    while ((match = re.exec(value))) {
      const start = match.index + match[1].length;
      const token = match[2];
      const before = value.charAt(start - 1);
      const after = value.charAt(start + token.length);
      // "ISO 1004:1995" is a standard number, not a pair of code points.
      if (before === ':' || after === ':') continue;
      const cp = parseInt(token, 16);
      if (Number.isFinite(cp) && cp <= 0x10FFFF) out.push({ start, token, cp });
    }
    return out;
  }

  function namesListHexCodePoints(text) {
    return namesListHexTokens(text).map((item) => item.cp);
  }

  function noteEmbeddedUcs(seg) {
    return Number.isFinite(seg[4]) && seg[4] > 0 && seg[4] !== NOTE_REPLACEMENT_UCS
      ? seg[4]
      : 0;
  }

  function noteCodePoints(segments) {
    const list = typeof segments === 'string' ? [['t', segments]] : (segments || []);
    const out = [];
    for (const seg of list) {
      if (!seg || seg[0] !== 't') continue;
      const text = String(seg[1] || '').replace(/\u00a0/g, ' ');
      NOTE_CODE_RE.lastIndex = 0;
      let match;
      while ((match = NOTE_CODE_RE.exec(text))) out.push(parseInt(match[0], 16));
    }
    return out;
  }

  function noteEntryCodePoints(entry) {
    if (!entry) return [];
    const cps = [];
    if (entry[0] === 'r' && /^[0-9A-F]{4,6}$/.test(entry[1])) cps.push(parseInt(entry[1], 16));
    cps.push(...noteCodePoints(entry[0] === 'r' ? entry[2] : entry[1]));
    return cps;
  }

  function noteGlyphCodePoints(entry) {
    if (!entry || entry[0] === 'nl') return [];
    const list = entry[0] === 'r' ? entry[2] : entry[1];
    const out = [];
    for (const seg of Array.isArray(list) ? list : []) {
      if (!seg || seg[0] !== 'g') continue;
      const cp = noteEmbeddedUcs(seg) || notePuaCp().get(seg[1]);
      if (Number.isFinite(cp) && cp !== NOTE_REPLACEMENT_UCS && out.indexOf(cp) === -1) out.push(cp);
    }
    return out;
  }

  function normalizedNoteText(value) {
    return String(value || '').replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
  }

  function noteEntryText(entry) {
    if (!entry) return '';
    if (entry[0] === 'nl') return normalizedNoteText(entry[2]);
    if (entry[0] === 'r') return normalizedNoteText(entry[1]);
    if (entry[0] !== 'n') return '';
    const list = Array.isArray(entry[1]) ? entry[1] : [];
    let out = '';
    for (const seg of list) {
      if (!seg) continue;
      if (seg[0] === 't') {
        out += String(seg[1] || '');
      } else if (seg[0] === 'g') {
        const cp = noteEmbeddedUcs(seg) || notePuaCp().get(seg[1]);
        if (Number.isFinite(cp) && cp !== NOTE_REPLACEMENT_UCS) out += String.fromCodePoint(cp);
      }
    }
    return normalizedNoteText(out);
  }

  let notePuaCpMap = null;
  function notePuaCp() {
    if (notePuaCpMap) return notePuaCpMap;
    notePuaCpMap = new Map();
    Object.keys(chartNotes).forEach((key) => {
      (chartNotes[key] || []).forEach((entry) => {
        if (entry[0] === 'nl') return;
        const cps = noteEntryCodePoints(entry);
        const segs = entry[0] === 'r' ? entry[2] : entry[1];
        let index = 0;
        (segs || []).forEach((seg) => {
          if (!seg || seg[0] !== 'g') return;
          const cp = cps[index++];
          if (Number.isFinite(cp) && !notePuaCpMap.has(seg[1])) notePuaCpMap.set(seg[1], cp);
        });
      });
    });
    return notePuaCpMap;
  }

  function noteGlyphFromSegment(seg, cp) {
    const embedded = noteEmbeddedUcs(seg);
    const resolved = embedded || (Number.isFinite(cp) ? cp : notePuaCp().get(seg[1]));
    const glyph = Number.isFinite(resolved) ? chartGlyph(resolved, '') : null;
    return noteChartGlyph(glyph || PDF_PLACEHOLDER.reserved, '', resolved);
  }

  function noteSegmentsMarkup(segments) {
    if (typeof segments === 'string') return noteTextMarkup(segments);
    const list = segments || [];
    const pending = noteCodePoints(list);
    let out = '';
    let afterGlyph = false;
    for (let i = 0; i < list.length; i++) {
      const seg = list[i];
      if (seg[0] === 't') {
        const text = seg[1].replace(/\u00a0/g, ' ');
        // Code Charts separate the sample glyph from its name by one space.
        // The PDF text layer drops it, so restore it here.
        if (afterGlyph && text && !/^\s/.test(text)) out += ' ';
        out += escapeHtml(text);
        afterGlyph = false;
      } else if (seg[0] === 'g' && i + 1 < list.length && list[i + 1][0] === 'g' &&
                 (seg[1] === NOTE_BASE_GLYPH || noteEmbeddedUcs(seg) === 0x24) &&
                 combiningNoteCps.has(noteEmbeddedUcs(list[i + 1]))) {
        // Code Charts emit the dotted-circle placeholder as a separate glyph
        // run, but the chart glyph for the following mark already contains
        // that dotted circle. Its PDF text layer often maps it to '$', so
        // recognise it by the following combining mark rather than a fixed PUA.
        continue;
      } else {
        out += noteGlyphFromSegment(seg, noteEmbeddedUcs(seg) ? undefined : pending.shift());
        afterGlyph = true;
      }
    }
    return out;
  }

  function plainNoteTextMarkup(text) {
    let out = '';
    for (const ch of String(text || '')) {
      const cp = ch.codePointAt(0);
      if (cp === 0x00A0) { out += ' '; continue; }
      if (cp < 128 || NOTE_PIXEL_UNICODE.has(cp)) { out += escapeHtml(ch); continue; }
      out += noteChartGlyph(chartGlyph(cp, '') || PDF_PLACEHOLDER.reserved, 'nlchartglyph', cp);
    }
    return out;
  }

  function noteTextMarkup(text, hexGlyphs) {
    const value = String(text || '');
    let out = '';
    let cursor = 0;
    if (hexGlyphs) {
      for (const item of namesListHexTokens(value)) {
        out += plainNoteTextMarkup(value.slice(cursor, item.start));
        const glyph = chartGlyph(item.cp, '') || PDF_PLACEHOLDER.reserved;
        out += '<span class="jcode">' + escapeHtml(item.token) + '</span>' +
          noteChartGlyph(glyph, 'nlchartglyph jhexglyph', item.cp) + ' ';
        cursor = item.start + item.token.length;
      }
    }
    return out + plainNoteTextMarkup(value.slice(cursor));
  }

  function noteChartGlyph(glyph, extraClass, cp) {
    const units = glyph.u || 1000;
    const cpAttr = Number.isFinite(cp) ? ' data-note-cp="' + cp.toString(16).toUpperCase().padStart(4, '0') + '"' : '';
    return '<svg class="jchartglyph' + (extraClass ? ' ' + extraClass : '') + '" data-units="' + units + '"' + cpAttr + ' viewBox="-80 ' + (-units) + ' ' + (units + 160) + ' ' + (units + 160) + '" preserveAspectRatio="xMidYMid meet"><g transform="scale(1,-1)"><path d="' + glyph.p + '" fill="currentColor"/></g></svg>';
  }

  function fitNoteLayout() {
    const host = el('jmap');
    if (!host || !host.childElementCount) return;
    host.style.fontSize = '';
    host.style.lineHeight = '';
    host.style.rowGap = '';
    const rows = host.querySelectorAll('.jrow').length;
    const gap = rows > 18 ? 2 : 6;
    let size = parseFloat(getComputedStyle(host).fontSize) || 17;
    for (; size > 10; size -= 0.5) {
      host.style.fontSize = size.toFixed(1) + 'px';
      host.style.lineHeight = size <= 12 ? '1.25' : '1.35';
      host.style.rowGap = gap + 'px';
      if (host.scrollHeight <= host.clientHeight) return;
    }
    host.style.fontSize = '10px';
    host.style.lineHeight = '1.2';
    host.style.rowGap = '0px';
  }

  function fitNoteChartGlyphs() {
    const host = el('jmap');
    if (!host) return;
    const base = parseFloat(getComputedStyle(host).fontSize) || 17;
    [...host.querySelectorAll('.jchartglyph')].forEach((svg) => {
      const path = svg.querySelector('path');
      if (!path || !path.getBBox) return;
      try {
        const b = path.getBBox();
        const units = parseFloat(svg.getAttribute('data-units')) || 1000;
        const nl = svg.classList.contains('nlchartglyph');
        const noteCp = parseInt(svg.getAttribute('data-note-cp') || '', 16);
        const compactScale = Number.isFinite(noteCp) ? NOTE_PDF_COMPACT_SCALE.get(noteCp) : undefined;
        svg.setAttribute('viewBox', [b.x, -(b.y + b.height), b.width, b.height].join(' '));
        if (nl || compactScale) {
          const target = base * (compactScale || 1.15);
          svg.style.width = (target * b.width / b.height).toFixed(2) + 'px';
          svg.style.height = target.toFixed(2) + 'px';
          const rendered = svg.getBoundingClientRect().height || target;
          svg.style.verticalAlign = (b.y / b.height * rendered).toFixed(2) + 'px';
        } else {
          const scale = base * 1.5 / units;
          svg.style.width = (b.width * scale).toFixed(2) + 'px';
          svg.style.height = (b.height * scale).toFixed(2) + 'px';
          const rendered = svg.getBoundingClientRect().height || b.height * scale;
          svg.style.verticalAlign = (b.y / b.height * rendered).toFixed(2) + 'px';
        }
        svg.style.lineHeight = '0';
      } catch (_) {}
    });
  }

  const NAMESLIST_MARKERS = { '*': '•', 'x': '→', '#': '≈', '=': '=', ':': '≡', '~': '~', '%': '※', '@+': '•' };
  function namesListNoteCodePoints(entry) {
    const out = [];
    const text = String(entry[2] || '');
    namesListHexCodePoints(text).forEach((cp) => {
      if (!out.includes(cp)) out.push(cp);
    });
    for (const ch of text) {
      const cp = ch.codePointAt(0);
      if (cp > 127 && !NOTE_PIXEL_UNICODE.has(cp) && !out.includes(cp)) out.push(cp);
    }
    return out;
  }
  function namesListBlockMarkup(cp, entries) {
    return entries.filter((entry) => entry[1] !== 's').map((entry) => {
      const mark = NAMESLIST_MARKERS[entry[1]] || '•';
      return '<div class="jrow jnote"><span class="jmark">' + escapeHtml(mark) + '</span><span class="jvalue">' + noteTextMarkup(entry[2], true) + '</span></div>';
    }).join('');
  }

  let noteRenderToken = 0;
  function renderNotes(cp) {
    const token = ++noteRenderToken;
    window.__NOTE_CP = cp;
    window.__NOTE_READY = false;
    const key = cp.toString(16).toUpperCase().padStart(4, '0');
    const entries = chartNotes[key] || [];
    const paint = () => {
      if (token !== noteRenderToken) return;
      if (!entries.length) { el('jmap').innerHTML = ''; window.__NOTE_READY = true; return; }
      const rawPdfEntries = entries.filter((entry) => entry[0] !== 'nl');
      const rawNlEntries = entries.filter((entry) => entry[0] === 'nl');
      const nlTexts = new Set(rawNlEntries.map(noteEntryText).filter(Boolean));
      const seenPdf = new Set();
      const pdfEntries = rawPdfEntries.filter((entry) => {
        if (entry[0] === 'r') return true;
        const text = noteEntryText(entry);
        if (!text || seenPdf.has(text) || nlTexts.has(text)) return false;
        seenPdf.add(text);
        return true;
      });
      const seenNl = new Set();
      const nlEntries = rawNlEntries.filter((entry) => {
        const text = noteEntryText(entry);
        if (!text || seenNl.has(text)) return false;
        seenNl.add(text);
        return true;
      });
      const rows = pdfEntries.map((entry) => {
        if (entry[0] === 'r') {
          const refCp = /^[0-9A-F]{4,6}$/.test(entry[1]) ? parseInt(entry[1], 16) : NaN;
          const eGlyph = Number.isFinite(refCp) ? chartGlyph(refCp, '') : null;
          let body = noteSegmentsMarkup(entry[2]);
          if (eGlyph) {
            const segs = entry[2] || [];
            let i = 0;
            while (i < segs.length && segs[i][0] === 'g') i++;
            const rest = noteSegmentsMarkup(segs.slice(i));
            body = noteChartGlyph(eGlyph, '', refCp) + (rest ? ' ' + rest : '');
          }
          return '<div class="jrow jref"><span class="jmark">→</span><span class="jvalue"><span class="jcode">' + escapeHtml(entry[1]) + '</span>' +
            '<span class="jname"> ' + body + '</span></span></div>';
        }
        const split = splitNoteMarker(entry[1]);
        return '<div class="jrow jnote"><span class="jmark">' + escapeHtml(split[0]) + '</span><span class="jvalue">' + noteSegmentsMarkup(split[1]) + '</span></div>';
      }).join('');
      const noteRows = rows + namesListBlockMarkup(cp, nlEntries);
      el('jmap').innerHTML = noteRows ? '<div class="jhead">CHART NOTES:</div>' + noteRows : '';
      fitNoteChartGlyphs();
      fitNoteLayout();
      fitNoteChartGlyphs();
      window.__NOTE_READY = true;
    };
    const noteCps = [];
    entries.forEach((entry) => {
      const cps = entry[0] === 'nl' ? namesListNoteCodePoints(entry) : noteEntryCodePoints(entry).concat(noteGlyphCodePoints(entry));
      cps.forEach((cp) => {
        if (noteCps.indexOf(cp) === -1) noteCps.push(cp);
      });
    });
    if (noteCps.length && typeof window.prefetchChartShards === 'function') {
      window.prefetchChartShards(noteCps).then(paint);
      return;
    }
    paint();
  }

  const NOTE_MARK_RE = /^[=≡≈~⁓≠]/;
  function splitNoteMarker(segments) {
    if (typeof segments === 'string') {
      const match = segments.match(NOTE_MARK_RE);
      return match ? [match[0], segments.slice(match[0].length).replace(/^\s+/, '')] : ['•', segments];
    }
    const list = (segments || []).slice();
    if (list.length && list[0][0] === 't') {
      const match = list[0][1].match(NOTE_MARK_RE);
      if (match) {
        const rest = list[0][1].slice(match[0].length).replace(/^\s+/, '');
        const head = rest ? [['t', rest]] : [];
        return [match[0], head.concat(list.slice(1))];
      }
    }
    return ['•', list];
  }

  function renderUndefined(cp) {
    const outOfRange = cp > 0x10FFFF;
    const utf16 = encodeUtf16(cp);
    const glyph = chartGlyph(cp, '');
    const range = outOfRange ? null : findBlockRange(cp);
    const noncharacter = isNoncharacter(cp);
    const row = recordByCp.get(cp);
    const name = row ? (strings[row[1]] || '') : (noncharacter ? '<not a character>' : '<reserved>');
    const category = row ? (strings[row[2]] || 'Cn') : 'Cn';
    let rangeText;
    let blockName;
    let note;
    if (outOfRange) {
      rangeText = noncharacter ? 'OUT OF RANGE / NONCHARACTER PATTERN' : 'OUT OF UNICODE RANGE';
      blockName = 'NOT A CODE POINT';
      note = 'OUT OF RANGE';
    } else if (cp === 0x10FFFE || cp === 0x10FFFF) {
      rangeText = 'U+100000 ~ U+10FFFF';
      blockName = 'Supplementary Private Use Area-B';
      note = 'FINAL TWO CODE POINTS OF PLANE 16';
    } else if (noncharacter) {
      rangeText = range ? codePointLabel(range.first) + ' ~ ' + codePointLabel(range.last) : codePointLabel(cp) + ' ~ ' + codePointLabel(cp);
      blockName = range ? (strings[range.index] || 'NO BLOCK') : 'NO BLOCK';
      note = 'NONCHARACTER / PROCESS-INTERNAL USE';
    } else {
      rangeText = range ? codePointLabel(range.first) + ' ~ ' + codePointLabel(range.last) : codePointLabel(cp) + ' ~ ' + codePointLabel(cp);
      blockName = range ? (strings[range.index] || 'NO BLOCK') : 'NO BLOCK';
      note = glyph ? 'PDF CHART GLYPH AVAILABLE' : 'PDF CHART / UNDEFINED GLYPH';
    }
    root.style.setProperty('--range-h', rangeHue(range ? range.index : (cp >> 16)));
    el('progFill').style.width = '0%';
    el('progRight').textContent = '0.0000%';
    el('progLeft').textContent = 'MANUAL / ' + codePointLabel(cp);
    el('stamp').textContent = outOfRange ? 'PDF CHART REFERENCE / OUT OF RANGE' : noncharacter ? 'PDF CHART REFERENCE / NONCHARACTER' : glyph ? 'PDF CHART REFERENCE / MANUAL CODE POINT' : 'PDF CHART REFERENCE / UNDEFINED GLYPH';
    el('meta').innerHTML =
      line('VERSION:', '-') +
      line('ALIAS:', '-') +
      line('DECOMPOSITION:', '-') +
      line('FONT:', outOfRange ? '-' : isPlaceholderCp(cp, row) ? 'SpecialsUC6' : glyph ? glyph.f : hasChartLayer() ? 'PDF CHART REFERENCE' : 'PDF DATA UNAVAILABLE');
    const stats = libraryStats();
    const plane = cp >> 16;
    const planeBlocks = stats.planeBlocks.get(plane);
    const blockIndex = range ? String(range.index) : '';
    el('pct').innerHTML =
      line('LIBRARY TOTAL:', stats.total.toLocaleString('en-US')) +
      line('LIBRARY BLOCKS:', stats.blocks.toLocaleString('en-US')) +
      line('LIBRARY PLANES:', stats.planes.toLocaleString('en-US'));
    el('plane').innerHTML =
      line('PLANE:', String(plane)) +
      line('PLANE NAME:', planeName(cp)) +
      line('PLANE BLOCKS:', String(planeBlocks ? planeBlocks.size : 0));
    el('glyph').innerHTML = glyphMarkup(cp, name, category, glyph);
    fitGlyph();
    el('block').innerHTML =
      line('NAME:', escapeHtml(statusText(cp, row))) +
      line('BLOCK RANGE:', rangeText) +
      line('BLOCK:', escapeHtml(blockName).toUpperCase()) +
      line('BLOCK COUNT:', (blockIndex ? (stats.blockCounts.get(blockIndex) || 0) : 0).toLocaleString('en-US'));
    el('encoding').innerHTML = encodingMarkup(cp, utf16);
    el('props').innerHTML =
      line('CODE POINT:', codePointLabel(cp)) +
      line('CATEGORY:', outOfRange ? '-' : (category || 'Cn')) +
      line('SCRIPT:', '-') +
      line('ADDED IN:', '-') +
      line('DIRECTION:', '-') +
      line('EAW:', '-') +
      line('CCC:', '-');
    el('regions').innerHTML = '';
    renderNotes(cp);
    syncJumpPlaceholder(cp);
    drawGuides();
  }

  function renderFrame() {
    if (state.manual != null) {
      renderUndefined(state.manual);
      return;
    }
    const row = records[state.order[state.cursor]];
    if (!row) return;
    const cp = row[0];
    const name = strings[row[1]] || '';
    const placeholder = isPlaceholderCp(cp, row);
    const category = strings[row[2]] || '';
    const block = strings[row[3]] || '';
    const script = strings[row[4]] || '';
    const age = strings[row[5]] || '';
    const direction = strings[row[6]] || '';
    const eastAsian = strings[row[7]] || '';
    const combining = strings[row[8]] || '';
    const variants = variantSlots(cp, row[3]);
    const variantCount = variants.filter((slot) => slot.glyph).length;
    const primarySource = (variants.find((slot) => slot.fixed && slot.source) || variants.find((slot) => slot.source))?.source || null;
    const glyph = primarySource || chartGlyph(cp, block);
    const utf16 = encodeUtf16(cp);
    const position = (state.cursor + 1) / state.order.length * 100;

    root.style.setProperty('--h', paletteHue[category.charAt(0)] || 188);
    root.style.setProperty('--range-h', rangeHue(row[3]));
    el('progFill').style.width = position + '%';
    el('progRight').textContent = percent(position);
    el('progLeft').textContent = String(state.cursor + 1).padStart(6, '0') + ' / ' + String(state.order.length).padStart(6, '0');
    el('stamp').textContent = 'CANVAS 1920X1080 / ' + state.fps + ' FPS / SCALED';

    el('meta').innerHTML =
      line('VERSION:', age ? readable('UNICODE ' + age) : '-') +
      line('ALIAS:', dash(strings[row[12]] || strings[row[11]] || '')) +
      line('DECOMPOSITION:', dash(strings[row[9]] || '')) +
      line('FONT:', placeholder ? 'SpecialsUC6' : glyph ? glyph.f : hasChartLayer() ? 'PDF CHART REFERENCE' : 'PDF DATA UNAVAILABLE');

    const span = blockSpan[row[3]] || { first: cp, last: cp };
    const stats = libraryStats();
    const plane = cp >> 16;
    const planeBlocks = stats.planeBlocks.get(plane);
    el('pct').innerHTML =
      line('LIBRARY TOTAL:', stats.total.toLocaleString('en-US')) +
      line('LIBRARY BLOCKS:', stats.blocks.toLocaleString('en-US')) +
      line('LIBRARY PLANES:', stats.planes.toLocaleString('en-US'));

    el('plane').innerHTML =
      line('PLANE:', String(plane)) +
      line('PLANE NAME:', planeName(cp)) +
      line('PLANE BLOCKS:', String(planeBlocks ? planeBlocks.size : 0));

    const sourceMarkup = primarySource && !placeholder
      ? '<div class="glyph-source"><span>' + escapeHtml(primarySource.t || '-') + '</span><span>' + escapeHtml(primarySource.c || '-') + '</span></div>'
      : '';
    el('glyph').innerHTML = glyphMarkup(cp, name, category, glyph) + sourceMarkup + radicalMarkup(cp);
    fitGlyph();
    fitRadicalGlyphs();

    el('block').innerHTML =
      line('NAME:', escapeHtml(statusText(cp, row))) +
      line('BLOCK RANGE:', codePointLabel(span.first) + ' ~ ' + codePointLabel(span.last)) +
      line('BLOCK:', dash(block)) +
      line('BLOCK COUNT:', (stats.blockCounts.get(String(row[3])) || 0).toLocaleString('en-US')) +
      (placeholder ? line('NOTE:', isNoncharacter(cp) ? 'NONCHARACTER / INTERNAL' : 'RESERVED / UNASSIGNED') : '');

    el('encoding').innerHTML = encodingMarkup(cp, utf16);

    el('props').innerHTML =
      line('CODE POINT:', codePointLabel(cp)) +
      line('CATEGORY:', dash(category)) +
      line('SCRIPT:', dash(script)) +
      line('ADDED IN:', dash(age)) +
      line('DIRECTION:', dash(direction)) +
      line('EAW:', dash(eastAsian)) +
      line('CCC:', dash(combining)) +
      (variantCount || variants.length ? line('VARIANTS:', variantCount + ' / ' + variants.length + ' SOURCES') : '');
    renderNotes(cp);

    const fixedSlots = variants.length > 1 ? variants : [];
    const slotMarkup = (slot) => {
      const source = slot.source;
      const srcText = source ? (source.t || slot.tag) : slot.tag;
      const codeText = source ? (source.c || '-') : '-';
      return '<div class="slot' + (slot.glyph ? ' actual' : '') + '" title="CHARACTER SET / ' + escapeHtml(slot.tag) + '"><div class="cell">' + (slot.glyph ? chartSvg(slot.glyph, 60) : '') + '</div><div class="src">' + escapeHtml(srcText) + '</div><div class="code">' + escapeHtml(codeText) + '</div></div>';
    };
    el('regions').innerHTML = fixedSlots.length ? '<div class="row">' + fixedSlots.map(slotMarkup).join('') + '</div>' : '';
    fitRegionGlyphs();

    el('counter').textContent = String(state.cursor + 1).padStart(6, '0') + ' / ' + String(state.order.length).padStart(6, '0');
    syncJumpPlaceholder(cp);
    drawGuides();
  }

  let shardToken = 0;
  let prefetchTimer = 0;

  function ensureShard(cp, silent = false) {
    if (!window.loadChartShard) return Promise.resolve(false);
    if (window.chartShardReady && window.chartShardReady(cp)) return Promise.resolve(false);
    const token = ++shardToken;
    return window.loadChartShard(cp).then((loaded) => {
      if (loaded && !silent && token === shardToken && currentCodePoint() === cp) renderFrame();
      return loaded;
    });
  }

  function prefetchAhead(count) {
    if (!window.prefetchChartShards || !state.order.length) return Promise.resolve();
    const cps = [];
    for (let i = 1; i <= count; i++) {
      const row = records[state.order[(state.cursor + i) % state.order.length]];
      if (row) cps.push(row[0]);
    }
    try { return window.prefetchChartShards(cps); } catch (_) { return Promise.resolve(); }
  }

  function schedulePrefetch() {
    if (prefetchTimer) return;
    prefetchTimer = setTimeout(() => {
      prefetchTimer = 0;
      prefetchAhead(1000);
    }, 120);
  }

  function showAt(position) {
    state.manual = null;
    if (!state.order.length) return;
    state.cursor = (position + state.order.length) % state.order.length;
    renderFrame();
    ensureShard(currentCodePoint());
    schedulePrefetch();
  }

  function step(delta) {
    showAt(state.cursor + delta);
  }

  function setPlaying(playing) {
    state.playing = playing;
    const button = el('play');
    button.textContent = playing ? 'PAUSE' : 'PLAY';
    button.classList.toggle('active', playing);
    if (state.timer) clearInterval(state.timer);
    state.timer = playing ? setInterval(() => step(1), Math.round(1000 / state.fps)) : null;
  }

  function syncSpeedSlider() {
    const ratio = (state.fps - 1) / 59;
    el('fpsThumb').style.left = (ratio * 100) + '%';
    el('fpsFill').style.width = (ratio * 100) + '%';
    el('fpsSlider').setAttribute('aria-valuenow', String(state.fps));
  }

  function speedFromPointer(event) {
    const rect = el('fpsSlider').getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
    return 1 + ratio * 59;
  }

  function bindSpeedSlider() {
    const slider = el('fpsSlider');
    let dragging = false;
    const stop = (event) => {
      if (!dragging) return;
      dragging = false;
      slider.classList.remove('dragging');
      if (slider.hasPointerCapture && slider.hasPointerCapture(event.pointerId)) slider.releasePointerCapture(event.pointerId);
    };
    slider.addEventListener('pointerdown', (event) => {
      dragging = true;
      slider.classList.add('dragging');
      slider.setPointerCapture(event.pointerId);
      setSpeed(speedFromPointer(event));
      event.preventDefault();
    });
    slider.addEventListener('pointermove', (event) => { if (dragging) setSpeed(speedFromPointer(event)); });
    slider.addEventListener('pointerup', stop);
    slider.addEventListener('pointercancel', stop);
    slider.addEventListener('keydown', (event) => {
      if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') { setSpeed(state.fps - 1); event.preventDefault(); }
      else if (event.key === 'ArrowRight' || event.key === 'ArrowUp') { setSpeed(state.fps + 1); event.preventDefault(); }
    });
  }

  function setSpeed(value) {
    state.fps = Math.max(1, Math.min(60, Math.round(Number(value) || 1)));
    syncSpeedSlider();
    el('fpsInput').value = state.fps;
    if (state.playing) setPlaying(true);
    else renderFrame();
  }

  function syncGuides() {
    document.body.classList.toggle('guides-off', !state.guides);
    el('guides').classList.toggle('off', !state.guides);
    const button = el('guidesBtn');
    button.textContent = 'GUIDES ' + (state.guides ? 'ON' : 'OFF');
    button.classList.toggle('active', state.guides);
  }

  function toggleGuides() {
    state.guides = !state.guides;
    syncGuides();
  }

  function markInvalid(input) {
    input.classList.remove('invalid');
    void input.offsetWidth;
    input.classList.add('invalid');
    clearTimeout(input._invalidTimer);
    input._invalidTimer = setTimeout(() => input.classList.remove('invalid'), 400);
  }

  function sanitizeJumpInput(input) {
    const raw = input.value;
    let clean = jumpPositionMode ? raw.replace(/[^0-9]/g, '').slice(0, 6) : raw.toUpperCase().replace(/[^0-9A-F]/g, '').slice(0, 6);
    if (!jumpPositionMode && clean && parseInt(clean, 16) > 0x10FFFF) { clean = '10FFFF'; markInvalid(input); }
    if (clean !== raw) { input.value = clean; markInvalid(input); }
  }

  function sanitizeQueryInput(input) {
    const raw = input.value;
    const match = raw.match(/^(U\+|0X)?([0-9A-F]+)$/i);
    if (!match) return;
    const prefix = match[1] || '';
    let digits = match[2].toUpperCase().slice(0, 6);
    if (parseInt(digits, 16) > 0x10FFFF) { digits = '10FFFF'; markInvalid(input); }
    const clean = prefix + digits;
    if (clean !== raw) { input.value = clean; markInvalid(input); }
  }

  function sanitizeFpsInput(input) {
    const raw = input.value;
    const clean = raw.replace(/[^0-9]/g, '').slice(0, 2);
    if (clean !== raw) { input.value = clean; markInvalid(input); }
  }

  function syncJumpPlaceholder(cp) {
    const value = jumpPositionMode ? String(state.cursor + 1) : cp.toString(16).toUpperCase().padStart(4, '0');
    el('jumpInput').placeholder = value;
  }

  function currentCodePoint() {
    if (state.manual != null) return state.manual;
    const row = records[state.order[state.cursor]];
    return row ? row[0] : 0;
  }

  function closePanels(except) {
    if (except !== 'search') closeSearch();
    if (except !== 'about') closeAbout();
    if (except !== 'dataset') toggleDatasetMenu(false);
  }

  function openSearch() {
    setPlaying(false);
    closePanels('search');
    const cp = currentCodePoint();
    el('query').value = codePointLabel(cp);
    renderSearch(el('query').value);
    el('searchPanel').classList.add('open');
    el('query').focus();
    el('query').select();
  }

  function closeSearch() {
    el('searchPanel').classList.remove('open');
  }

  function toggleSearch() {
    if (el('searchPanel').classList.contains('open')) closeSearch();
    else openSearch();
  }

  function openAbout() {
    setPlaying(false);
    closePanels('about');
    el('aboutPanel').hidden = false;
    el('aboutBtn').classList.add('active');
  }

  function closeAbout() {
    el('aboutPanel').hidden = true;
    el('aboutBtn').classList.remove('active');
  }

  function toggleAbout() {
    if (el('aboutPanel').hidden) openAbout();
    else closeAbout();
  }

  function toggleDataset() {
    setPlaying(false);
    if (el('datasetMenu').classList.contains('open')) toggleDatasetMenu(false);
    else {
      closePanels('dataset');
      toggleDatasetMenu(true);
    }
  }

  function toggleJumpMode() {
    const input = el('jumpInput');
    const raw = input.value.trim();
    if (raw) {
      if (!jumpPositionMode) {
        const cps = findCodePoints(raw, true);
        const cp = cps.length ? cps[0] : currentCodePoint();
        const exact = state.order.findIndex((recordIndex) => records[recordIndex][0] === cp);
        const index = exact >= 0 ? exact : nearestOrderIndex(cp);
        input.value = String(index >= 0 ? index + 1 : state.cursor + 1);
      } else {
        const position = parseInt(raw, 10);
        const index = position >= 1 && position <= state.order.length ? position - 1 : state.cursor;
        const row = records[state.order[index]];
        input.value = row ? codePointLabel(row[0]) : codePointLabel(currentCodePoint());
      }
    }
    jumpPositionMode = !jumpPositionMode;
    el('jumpPrefix').textContent = jumpPositionMode ? '#' : 'U+';
    el('jumpMode').textContent = jumpPositionMode ? 'CP' : 'POS';
    el('jumpInput').placeholder = jumpPositionMode ? String(state.cursor + 1) : currentCodePoint().toString(16).toUpperCase().padStart(4, '0');
  }

  function jumpFromInput() {
    setPlaying(false);
    const input = el('jumpInput');
    const raw = input.value.trim();
    if (!raw) return;
    if (jumpPositionMode) {
      const position = parseInt(raw, 10);
      if (position >= 1 && position <= state.order.length) {
        state.manual = null;
        showAt(position - 1);
      }
    } else {
      const found = findCodePoints(raw, true);
      if (found.length) jumpTo(found[0], true);
    }
    input.value = '';
    syncJumpPlaceholder(currentCodePoint());
  }

  function validCodePoint(cp) {
    return Number.isInteger(cp) && cp >= 0 && cp <= 0x10FFFF;
  }

  function nearestOrderIndex(cp) {
    if (!state.order.length) return -1;
    let lo = 0;
    let hi = state.order.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (records[state.order[mid]][0] < cp) lo = mid + 1;
      else hi = mid;
    }
    let left = Math.max(0, lo - 1);
    let right = Math.min(state.order.length - 1, lo);
    while (left >= 0 || right < state.order.length) {
      const leftCp = left >= 0 ? records[state.order[left]][0] : -Infinity;
      const rightCp = right < state.order.length ? records[state.order[right]][0] : Infinity;
      const useLeft = (cp - leftCp) <= (rightCp - cp);
      const index = useLeft ? left : right;
      const row = records[state.order[index]];
      if (!isPlaceholderCp(row[0], row)) return index;
      if (useLeft) left--;
      else right++;
    }
    return -1;
  }

  function findCodePoints(query, unrestricted = false) {
    const found = [];
    const inScope = (cp) => validCodePoint(cp) && (unrestricted || state.cps.has(cp)) && !found.includes(cp);
    const hexMatch = query.match(/^(?:U\+|0X)?([0-9A-F]{1,8})$/i);
    if (hexMatch) {
      const cp = parseInt(hexMatch[1], 16);
      if (inScope(cp)) found.push(cp);
    }
    const chars = Array.from(query);
    if (chars.length === 1) {
      const cp = chars[0].codePointAt(0);
      if (inScope(cp)) found.push(cp);
    }
    const upper = query.toUpperCase();
    const total = unrestricted ? records.length : state.order.length;
    for (let i = 0; i < total && found.length < 20; i++) {
      const row = unrestricted ? records[i] : records[state.order[i]];
      const name = strings[row[1]] || '';
      if (name.toUpperCase().includes(upper) && !found.includes(row[0])) found.push(row[0]);
    }
    return found.slice(0, 20);
  }

  function renderSearch(query) {
    const box = el('results');
    if (!query.trim()) {
      box.innerHTML = '';
      return;
    }
    const found = findCodePoints(query.trim());
    box.innerHTML = found.map((cp) => {
      const row = recordByCp.get(cp);
      const name = cp > 0x10FFFF ? (isNoncharacter(cp) ? '<NOT A CHARACTER> / OUT OF RANGE' : 'OUT OF RANGE') : statusText(cp, row);
      let symbol = '?';
      try { symbol = String.fromCodePoint(cp); } catch (error) { symbol = '?'; }
      return '<div class="item" data-cp="' + cp + '"><span class="glyph-cell">' + escapeHtml(symbol) + '</span><span class="name">' + escapeHtml(name) + '</span><span class="point">' + codePointLabel(cp) + '</span></div>';
    }).join('') || '<div class="item" style="color:var(--muted)">NO RESULT</div>';
  }

  function jumpTo(cp, allowManual = false) {
    setPlaying(false);
    if (!validCodePoint(cp)) return;
    const index = state.order.findIndex((recordIndex) => records[recordIndex][0] === cp);
    if (index >= 0) {
      state.manual = null;
      showAt(index);
    } else if (allowManual) {
      const nearest = nearestOrderIndex(cp);
      if (nearest >= 0) {
        state.manual = null;
        showAt(nearest);
      } else {
        state.manual = cp;
        renderUndefined(cp);
        ensureShard(cp);
      }
    }
    closeSearch();
  }

  function renderDatasetList() {
    const groups = {};
    collections.forEach((item) => {
      if (!groups[item.group]) groups[item.group] = [];
      groups[item.group].push(item);
    });
    el('datasetList').innerHTML = Object.keys(groups).map((group) =>
      '<div class="dataset-group">' + group + '</div>' +
      groups[group].map((item) => {
        const count = countCollection(item.id, state.category);
        const title = count ? '' : ' title="NO RECORDS UNDER CURRENT FILTER"';
        return '<div class="dataset-item' + (count ? '' : ' unavailable') + '" data-id="' + item.id + '"' + title + '>' +
          '<span>' + escapeHtml(item.label) + '</span><span class="dataset-count">' + (count ? count.toLocaleString('en-US') : '0 / FILTER') + '</span></div>';
      }).join('')
    ).join('');
  }

  function syncCategoryButtons() {
    [...el('categories').querySelectorAll('button')].forEach((button) => {
      button.classList.toggle('active', button.dataset.kind === state.category);
    });
  }

  function updateSetButton() {
    const selected = collections.find((item) => item.id === state.collection) || collections[0];
    el('setBtn').textContent = selected.label;
    el('setBtn').title = selected.label;
    [...el('datasetList').children].forEach((node) => node.classList.toggle('current', node.dataset.id === state.collection));
  }

  function updateDatasetThumb() {
    const list = el('datasetList');
    const rail = el('datasetRail');
    const thumb = el('datasetThumb');
    const visible = rail.clientHeight;
    const total = list.scrollHeight;
    const maxScroll = Math.max(0, total - visible);
    const height = Math.max(24, visible * visible / Math.max(total, 1));
    const maxTop = Math.max(0, visible - height);
    thumb.style.height = height + 'px';
    thumb.style.top = (maxScroll ? list.scrollTop / maxScroll * maxTop : 0) + 'px';
    thumb.style.display = maxScroll ? '' : 'none';
  }

  function bindDatasetRail() {
    const list = el('datasetList');
    const rail = el('datasetRail');
    const thumb = el('datasetThumb');
    let dragging = false;
    let grabOffset = 0;
    const maxScroll = () => Math.max(0, list.scrollHeight - list.clientHeight);
    const maxTop = () => Math.max(0, rail.clientHeight - thumb.offsetHeight);
    const scrollToPointer = (clientY) => {
      const rect = rail.getBoundingClientRect();
      const span = maxTop();
      const top = Math.max(0, Math.min(span, clientY - rect.top - grabOffset));
      list.scrollTop = span ? top / span * maxScroll() : 0;
    };
    const start = (event, offset) => {
      dragging = true;
      grabOffset = offset;
      rail.classList.add('dragging');
      scrollToPointer(event.clientY);
      try { rail.setPointerCapture(event.pointerId); } catch (error) { /* synthetic pointer events have no active pointer */ }
      event.preventDefault();
    };
    const stop = (event) => {
      if (!dragging) return;
      dragging = false;
      rail.classList.remove('dragging');
      if (rail.hasPointerCapture && rail.hasPointerCapture(event.pointerId)) rail.releasePointerCapture(event.pointerId);
    };
    thumb.addEventListener('pointerdown', (event) => {
      start(event, event.clientY - thumb.getBoundingClientRect().top);
    });
    rail.addEventListener('pointerdown', (event) => {
      if (event.target === thumb) return;
      start(event, thumb.offsetHeight / 2);
    });
    rail.addEventListener('pointermove', (event) => { if (dragging) scrollToPointer(event.clientY); });
    rail.addEventListener('pointerup', stop);
    rail.addEventListener('pointercancel', stop);
  }

  function toggleDatasetMenu(open) {
    const menu = el('datasetMenu');
    const shouldOpen = open == null ? !menu.classList.contains('open') : open;
    menu.classList.toggle('open', shouldOpen);
    if (shouldOpen) {
      renderDatasetList();
      updateSetButton();
      updateDatasetThumb();
    }
  }

  function bindControls() {
    renderDatasetList();
    updateSetButton();
    el('setBtn').onclick = toggleDataset;
    el('datasetList').onscroll = updateDatasetThumb;
    bindDatasetRail();
    document.addEventListener('click', (event) => {
      if (event.target.closest('#searchBtn,#aboutBtn,#setBtn')) return;
      if (event.target.closest('.search-panel,.about-panel,.dataset-menu')) return;
      closePanels();
    });
    el('datasetList').onclick = (event) => {
      const item = event.target.closest('.dataset-item');
      if (!item || item.classList.contains('unavailable')) return;
      setPlaying(false);
      state.collection = item.dataset.id;
      state.cursor = 0;
      updateSetButton();
      toggleDatasetMenu(false);
      buildOrder();
      renderFrame();
    };
    el('categories').innerHTML = generalCategories
      .map((item) => '<button data-kind="' + item[0] + '" title="FILTER: ' + item[1] + '">' + item[1] + '</button>').join('');
    syncCategoryButtons();

    el('first').onclick = () => { setPlaying(false); showAt(0); };
    el('prev').onclick = () => { setPlaying(false); step(-1); };
    el('play').onclick = () => setPlaying(!state.playing);
    el('next').onclick = () => { setPlaying(false); step(1); };
    el('last').onclick = () => { setPlaying(false); showAt(state.order.length - 1); };
    el('guidesBtn').onclick = toggleGuides;
    el('searchBtn').onclick = toggleSearch;
    el('searchClose').onclick = closeSearch;
    el('aboutBtn').onclick = toggleAbout;
    el('aboutClose').onclick = closeAbout;
    el('query').onkeydown = (event) => { if (event.key === 'Escape') { closeSearch(); event.preventDefault(); } };
    el('jumpMode').onclick = toggleJumpMode;
    el('jumpBtn').onclick = jumpFromInput;
    el('jumpInput').oninput = (event) => sanitizeJumpInput(event.target);
    el('jumpInput').onblur = () => {
      const input = el('jumpInput');
      setTimeout(() => {
        if (document.activeElement !== el('jumpBtn')) {
          input.value = '';
          syncJumpPlaceholder(currentCodePoint());
        }
      }, 0);
    };
    el('jumpInput').onkeydown = (event) => {
      if (event.key === 'Enter') { jumpFromInput(); event.preventDefault(); }
    };
    el('categories').onclick = (event) => {
      const button = event.target.closest('button');
      if (!button) return;
      setPlaying(false);
      state.category = state.category === button.dataset.kind ? '' : button.dataset.kind;
      state.cursor = 0;
      syncCategoryButtons();
      renderDatasetList();
      updateSetButton();
      updateDatasetThumb();
      buildOrder();
      renderFrame();
    };
    syncSpeedSlider();
    bindSpeedSlider();
    el('fpsInput').oninput = (event) => sanitizeFpsInput(event.target);
    el('fpsInput').onchange = (event) => setSpeed(Number(event.target.value));
    el('fpsInput').onkeydown = (event) => { if (event.key === 'Enter') { setSpeed(Number(event.target.value)); event.preventDefault(); } };
    el('slower').onclick = () => setSpeed(state.fps - 1);
    el('faster').onclick = () => setSpeed(state.fps + 1);
    el('query').oninput = (event) => { sanitizeQueryInput(event.target); renderSearch(event.target.value); };
    el('results').onclick = (event) => {
      const item = event.target.closest('.item');
      if (item) jumpTo(Number(item.dataset.cp));
    };
    document.addEventListener('keydown', (event) => {
      if (event.target.tagName === 'INPUT' || event.target.tagName === 'SELECT') return;
      if (event.key === 'ArrowRight') step(1);
      else if (event.key === 'ArrowLeft') step(-1);
      else if (event.key === ' ') setPlaying(!state.playing);
      else if (event.key === 'Home') showAt(0);
      else if (event.key === 'End') showAt(state.order.length - 1);
      else if (event.key === '/') openSearch();
      else if (event.key === '?') toggleAbout();
      else if (event.key === 'Escape') { closePanels(); }
      else if (event.key === 'g' || event.key === 'G') toggleGuides();
      else return;
      event.preventDefault();
    });
  }

  let loadingRaf = 0;
  let loadingValue = 0.08;
  let loadingTarget = 0.08;

  function paintLoading() {
    const fill = el('loadingFill');
    loadingValue += (loadingTarget - loadingValue) * 0.18;
    if (Math.abs(loadingTarget - loadingValue) < 0.002) loadingValue = loadingTarget;
    if (fill) fill.style.width = (loadingValue * 100).toFixed(2) + '%';
    loadingRaf = loadingValue === loadingTarget ? 0 : requestAnimationFrame(paintLoading);
  }

  function setLoading(text, ratio) {
    const status = el('loadingStatus');
    if (status && status.textContent !== text) status.textContent = text;
    loadingTarget = Math.max(0, Math.min(1, ratio));
    if (!loadingRaf) loadingRaf = requestAnimationFrame(paintLoading);
  }

  function finishLoading(text) {
    setLoading(text, 1);
    const box = el('loading');
    if (!box) return Promise.resolve();
    return new Promise((resolve) => {
      const settle = () => {
        if (loadingRaf) { requestAnimationFrame(settle); return; }
        setTimeout(() => {
          box.classList.add('done');
          setTimeout(() => { box.hidden = true; resolve(); }, 260);
        }, 80);
      };
      settle();
    });
  }

  async function loadRequiredFonts() {
    window.__FONT_READY = false;
    window.__FONT_ERROR = '';
    window.__REQUIRED_FONTS = REQUIRED_FONTS.slice();
    if (!document.fonts || !document.fonts.load || !document.fonts.check) {
      window.__FONT_ERROR = 'FONT API MISSING / SYSTEM FONT USAGE BLOCKED';
      return false;
    }
    const missing = [];
    for (const family of REQUIRED_FONTS) {
      const spec = '16px "' + family + '"';
      try {
        const faces = await document.fonts.load(spec);
        if (!faces.length || !document.fonts.check(spec)) missing.push(family);
      } catch (_) {
        missing.push(family);
      }
    }
    if (missing.length) {
      window.__FONT_ERROR = 'MISSING FONTS: ' + missing.join(', ') + ' / RUN npm run fonts';
      return false;
    }
    window.__FONT_READY = true;
    return true;
  }

  async function start() {
    // Parse URL query params for initial code point
    let initialCp = null;
    try {
      // Parse location.search manually because URLSearchParams treats '+' as space
      const m = location.search.match(/[?&]cp=([^&]+)/i);
      const rawCp = m ? decodeURIComponent(m[1]).replace(/ /g, '+') : null;
      if (rawCp) {
        const found = findCodePoints(rawCp, true);
        if (found.length && validCodePoint(found[0])) {
          initialCp = found[0];
        }
      }
    } catch (_) {}

    setLoading('PREPARING VIEWER...', 0.1);
    fitCanvas();
    buildOrder();
    if (initialCp != null) {
      // Try to find in current collection order first
      const orderIndex = state.order.findIndex((recIdx) => records[recIdx] && records[recIdx][0] === initialCp);
      if (orderIndex >= 0) {
        state.cursor = orderIndex;
      } else {
        // Use manual mode - renderUndefined also calls renderNotes(cp)
        state.manual = initialCp;
      }
    }
    bindControls();
    syncGuides();
    renderFrame();
    fitCanvas();
    drawGuides();
    setPlaying(false);
    setLoading('LOADING CURRENT GLYPH...', 0.46);
    const cp = currentCodePoint();
    let loaded = !!(window.chartShardReady && window.chartShardReady(cp));
    if (!loaded) {
      try { loaded = await ensureShard(cp, true); } catch (_) {}
    }
    renderFrame();
    fitCanvas();
    drawGuides();
    setLoading('LOADING NEXT 1000 GLYPHS...', 0.82);
    try { await prefetchAhead(1000); } catch (_) {}
    if (document.fonts && document.fonts.ready) {
      try { await document.fonts.ready; } catch (_) {}
    }
    if (!(await loadRequiredFonts())) {
      setLoading('FONT ERROR / SYSTEM FONT USAGE BLOCKED', 1);
      return;
    }
    drawGuides();
    await finishLoading(loaded ? 'READY' : 'READY / PDF CHART REFERENCE');
    addEventListener('resize', () => { fitCanvas(); drawGuides(); });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();