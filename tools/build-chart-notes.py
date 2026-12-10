# -*- coding: utf-8 -*-
"""Extract code point notes from CodeCharts.pdf into a compact JS data file."""
import argparse
import hashlib
import io
import json
import logging
import os
import re
import sys
import unicodedata
from concurrent.futures import ProcessPoolExecutor

import pymupdf


class _HarmlessFontToolsFilter(logging.Filter):
    """Hide known PDF font quirks; keep real exceptions and other warnings."""
    PATTERNS = (
        'timestamp seems very low',
        'timestamp out of range',
        'has a huge advance',
        'too much glyph data',
    )

    def filter(self, record):
        message = record.getMessage()
        return not any(pattern in message for pattern in self.PATTERNS)


_fonttools_filter = _HarmlessFontToolsFilter()
for _logger_name in (
    'fontTools',
    'fontTools.ttLib.tables._h_e_a_d',
    'fontTools.ttLib.tables._h_m_t_x',
    'fontTools.ttLib.tables._g_l_y_f',
):
    logging.getLogger(_logger_name).addFilter(_fonttools_filter)

HERE = os.path.dirname(os.path.abspath(__file__))
DEFAULT_ROOT = os.path.dirname(HERE)
PARENT_ROOT = os.path.dirname(DEFAULT_ROOT)


def _data_path(*parts):
    """Resolve UCD inputs from the app root or its parent workspace."""
    for base in (DEFAULT_ROOT, PARENT_ROOT):
        candidate = os.path.join(base, *parts)
        if os.path.exists(candidate):
            return candidate
    return os.path.join(DEFAULT_ROOT, *parts)


DEFAULT_PDF = _data_path('18.0.0', 'charts', 'CodeCharts.pdf')
DEFAULT_NAMESLIST = _data_path('18.0.0', 'ucd', 'NamesList.txt')
PDF_NOTE_FONT = os.path.join(DEFAULT_ROOT, 'pdf-chart-notes.woff2')
CP_LINE = re.compile(r'^[0-9A-F]{4,6}$')
# Some chart pages put the glyph/name on the same line as the code point,
# and others put only a glyph symbol after it. Both were being skipped.
INLINE_CP_NAMED = re.compile(r'^([0-9A-F]{4,6})\b.*-\1\b')
CP_GLYPH_ONLY = re.compile(r'^([0-9A-F]{4,6})\s*[^\s0-9A-Za-z]+$')
NOTE_MARKERS = ('•', '→', '⁓', '=', '≈', '≡', '~')
REF_SPLIT = re.compile(r'^([0-9A-F]{4,6})\s+(.+)$')
REF_LINE = re.compile(r'^[0-9A-F]{4,6}\s+\S\s+[A-Z]')
PIXEL_NOTE_CPS = {0x00A0, 0x2022, 0x2192}
PUA_BASE = 0xF0000
PROSE_FONT = re.compile(r'^(MyriadPro-|UCSMyriadPro|ArialNarrow$|Arial$)', re.I)


def is_prose_font(family):
    return bool(PROSE_FONT.match(str(family)))


def clean(text):
    return re.sub(r'\s+', ' ', str(text).replace('\xa0', ' ')).strip()


def is_continuation(text):
    return bool(text) and (text[0].islower() or text[0].isdigit() or text[0] in '“"([“‘')


def parse_ref(text):
    match = REF_SPLIT.match(text)
    if not match:
        return ['n', text]
    cp = match.group(1)
    rest = match.group(2).strip()
    if not rest:
        return ['r', cp, '', '']
    glyph = rest[0]
    name = clean(rest[1:])
    return ['r', cp, glyph, name]


def fam(name):
    return str(name).split('+')[-1]


def fam_norm(name):
    """Normalize font family name to absorb trailing 's'/'es'/'ics' differences."""
    n = fam(name).lower()
    for suffix in ('ication', 'ications'):
        if n.endswith(suffix) and len(n) > len(suffix) + 3:
            return n[:-len(suffix)]
    for suffix in ('ics', 'es'):
        if n.endswith(suffix) and len(n) > len(suffix) + 3:
            return n[:-len(suffix)]
    if n.endswith('s') and len(n) > 5 and not n.endswith('ss'):
        return n[:-1]
    return n


def lookup_xref(xrefs, family):
    if family in xrefs:
        return xrefs[family]
    for key, xref in xrefs.items():
        if key.startswith(family) or family.startswith(key):
            return xref
    return None


def lookup_xrefs(xrefs, family):
    if family in xrefs:
        return xrefs[family]
    for key, values in xrefs.items():
        if key.startswith(family) or family.startswith(key):
            return values
    return []


def note_font_base(doc, root):
    from fontTools.ttLib import TTFont

    candidate = os.path.join(root, 'pdf-unihaninfo.woff2')
    if os.path.exists(candidate):
        return TTFont(candidate)
    for page in doc:
        for item in page.get_fonts(full=True):
            try:
                font = TTFont(io.BytesIO(doc.extract_font(item[0])[3]))
            except Exception:
                continue
            if 'glyf' in font:
                return font
    raise RuntimeError('no TrueType font available for note font assembly')


class CffGlyph:
    def __init__(self, charstring):
        self.charstring = charstring

    def draw(self, pen, glyfTable=None):
        self.charstring.draw(pen)


class CffFont:
    """Minimal fontTools-compatible view of a bare CFF font extracted from PDF."""

    def __init__(self, data):
        from fontTools.cffLib import CFFFontSet

        cff = CFFFontSet()
        cff.decompile(io.BytesIO(data), None)
        top = cff.topDictIndex[0]
        top.decompileAllCharStrings()
        self.order = top.getGlyphOrder()
        self.glyphs = {name: CffGlyph(top.CharStrings[name]) for name in self.order}
        matrix = top.rawDict.get('FontMatrix') or [0.001, 0, 0, 0.001, 0, 0]
        factor = float(matrix[0]) if matrix and matrix[0] else 0.001
        self.units_per_em = max(1, round(1 / factor)) if factor > 0 else 1000

    def __contains__(self, tag):
        return False

    def getBestCmap(self):
        return {}

    def getGlyphOrder(self):
        return self.order

    def getGlyphID(self, name):
        return self.order.index(name)

    def getGlyphSet(self):
        return self.glyphs


def fontToolsFont(doc, xref):
    from fontTools.ttLib import TTFont

    info = doc.extract_font(xref)
    data = info[3]
    if data[:1] == b'\x01' or str(info[2]).lower().startswith('type1'):
        return CffFont(data)
    return TTFont(io.BytesIO(data))


def font_units(font):
    if hasattr(font, 'units_per_em'):
        return font.units_per_em
    return font['head'].unitsPerEm


def _page_xrefs(page):
    """Map a page's embedded font names to the exact PDF xref they were drawn from."""
    mapping = {}
    for item in page.get_fonts(full=True):
        base = str(item[3])
        mapping[base] = item[0]
        mapping.setdefault(fam(base), item[0])
    return mapping


def _scan_pages_for_pairs(job):
    """Find the first page where each needed (family, gid) is drawn; worker side."""
    pdf_path, pages, needed = job
    needed_set = {tuple(key) for key in needed}
    found = {}
    doc = pymupdf.open(pdf_path)
    try:
        for page_no in pages:
            page = doc[page_no]
            for trace in page.get_texttrace():
                family = fam(trace['font'])
                if is_prose_font(family):
                    continue
                for char in trace['chars']:
                    if char[1] < 0:
                        continue
                    key = (family, char[1])
                    if key in needed_set:
                        found.setdefault(key, []).append(page_no)
        return found
    finally:
        doc.close()


def _page_pairs_bounds(job):
    """Compute bounds for a restricted pair set using the original page logic."""
    pdf_path, page_no, pairs = job
    from fontTools.pens.boundsPen import BoundsPen

    doc = pymupdf.open(pdf_path)
    try:
        page = doc[page_no]
        page_fonts = {}
        for item in page.get_fonts(full=True):
            fam_name = fam(item[3])
            try:
                ft = fontToolsFont(doc, item[0])
                if ft:
                    page_fonts[item[0]] = (ft, fam_name)
            except Exception:
                pass
        result = {}
        for trace_fam, gid in pairs:
            for ft, fam_name in page_fonts.values():
                if fam_norm(fam_name) != fam_norm(trace_fam) and fam_name != trace_fam:
                    continue
                try:
                    order = ft.getGlyphOrder()
                    if gid >= len(order):
                        continue
                    glyph_set = ft.getGlyphSet()
                    pen = BoundsPen(glyph_set)
                    try:
                        glyph_set[order[gid]].draw(pen)
                    except Exception:
                        continue
                    units = font_units(ft) or 2048
                    if pen.bounds:
                        result[(trace_fam, gid)] = (
                            pen.bounds[0], pen.bounds[1], pen.bounds[2], pen.bounds[3], units)
                    break
                except Exception:
                    continue
        return result
    finally:
        doc.close()


def compute_font_bounds(pdf_path, needed_keys, workers=6):
    """Compute bounds only for glyphs retained in notes, in original page order."""
    keys = sorted({tuple(key) for key in needed_keys})
    if not keys:
        return {}
    workers = max(1, min(int(workers), os.cpu_count() or 2))
    doc = pymupdf.open(pdf_path)
    page_count = len(doc)
    doc.close()

    scan_jobs = [
        (pdf_path, list(range(start, min(start + 200, page_count))), keys)
        for start in range(0, page_count, 200)
    ]
    print(f'  Locating {len(keys)} note glyphs with {workers} workers...', flush=True)
    key_pages = {}
    step = max(1, len(scan_jobs) // 10)
    with ProcessPoolExecutor(max_workers=workers) as pool:
        for index, found in enumerate(pool.map(_scan_pages_for_pairs, scan_jobs), 1):
            for key, pages in found.items():
                key_pages.setdefault(key, []).extend(pages)
            if index % step == 0 or index == len(scan_jobs):
                print(f'    scanned {min(index * 200, page_count)}/{page_count} pages', flush=True)

    groups = {}
    for key, pages in key_pages.items():
        for page_no in pages:
            groups.setdefault(page_no, []).append(key)
    jobs = [(pdf_path, page_no, groups[page_no]) for page_no in sorted(groups)]
    print(f'  Building fontTools bounds for {len(keys)} note glyphs '
          f'on {len(jobs)} pages with {workers} workers...', flush=True)
    result = {}
    pending = set(keys)
    step = max(1, len(jobs) // 10)
    with ProcessPoolExecutor(max_workers=workers) as pool:
        for index, part in enumerate(pool.map(_page_pairs_bounds, jobs), 1):
            for key, value in part.items():
                if key in pending:
                    result[key] = value
                    pending.remove(key)
            if index % step == 0 or index == len(jobs):
                print(f'    bounds pages {index}/{len(jobs)} '
                      f'({len(result)}/{len(keys)} found)', flush=True)
    return result


def apply_font_bounds_to_notes(notes, glyph_uses, font_bounds_cache):
    """Refresh note glyph vertical offsets from fontTools bounds."""
    pua_to_key = {value[0]: key for key, value in glyph_uses.items()}
    changed = 0
    for entries in notes.values():
        for entry in entries:
            segments = entry[2] if entry[0] == 'r' else entry[1]
            for seg in segments or []:
                if seg[0] != 'g':
                    continue
                key = pua_to_key.get(seg[1])
                bounds = font_bounds_cache.get(key) if key else None
                if not bounds:
                    continue
                dy = round(bounds[1] / bounds[4], 4)
                if abs(dy) < 0.25:
                    dy = 0.0
                if seg[3] != dy:
                    seg[3] = dy
                    changed += 1
    return changed


BOUNDS_CACHE_VERSION = 4


def _bounds_cache_signature(pdf_path):
    """Fingerprint the inputs that can change cached glyph bounds."""
    st = os.stat(pdf_path)
    try:
        import fontTools
        fonttools_version = getattr(fontTools, '__version__', 'unknown')
    except Exception:
        fonttools_version = 'unknown'
    return {
        'version': BOUNDS_CACHE_VERSION,
        'pdf_size': st.st_size,
        'pdf_mtime_ns': st.st_mtime_ns,
        'fonttools': str(fonttools_version),
        'pymupdf': str(getattr(pymupdf, 'VersionBind', 'unknown')),
    }


def _load_bounds_cache(pdf_path, cache_path):
    if not cache_path or not os.path.exists(cache_path):
        return None
    try:
        with open(cache_path, encoding='utf-8') as fh:
            data = json.load(fh)
        if data.get('meta') != _bounds_cache_signature(pdf_path):
            return None
        entries = data.get('entries')
        if not isinstance(entries, list):
            return None
        result = {}
        for family, gid, bounds in entries:
            if not isinstance(bounds, (list, tuple)) or len(bounds) != 5:
                return None
            result[(str(family), int(gid))] = (
                bounds[0], bounds[1], bounds[2], bounds[3], int(bounds[4]))
        return result
    except Exception:
        return None


def _save_bounds_cache(pdf_path, cache_path, font_bounds_cache):
    if not cache_path:
        return
    try:
        directory = os.path.dirname(os.path.abspath(cache_path))
        if directory:
            os.makedirs(directory, exist_ok=True)
        entries = [
            [family, gid, list(bounds)]
            for (family, gid), bounds in font_bounds_cache.items()
        ]
        payload = {'meta': _bounds_cache_signature(pdf_path), 'entries': entries}
        temporary = cache_path + '.tmp'
        with open(temporary, 'w', encoding='utf-8') as fh:
            json.dump(payload, fh, ensure_ascii=False, separators=(',', ':'))
        os.replace(temporary, cache_path)
    except Exception as exc:
        print(f'  Warning: could not save fontTools bounds cache: {exc}', flush=True)


def _layout_lines(page):
    """Rebuild a page's lines from rawdict prose runs plus the PDF glyph draws."""
    raw = page.get_text('rawdict')
    pxrefs = _page_xrefs(page)
    lines = []
    for block in raw.get('blocks', []):
        for line in block.get('lines', []):
            runs = []
            sizes = []
            full = ''
            raw_chars = []
            for span in line.get('spans', []):
                family = fam(span.get('font', ''))
                size = float(span.get('size') or 0)
                prose = is_prose_font(family)
                for char in span.get('chars', []):
                    ch = ' ' if char['c'] == '\xa0' else char['c']
                    full += ch
                    raw_chars.append((char['bbox'], ord(char['c']) if len(char['c']) == 1 else 0))
                    if not prose:
                        continue
                    runs.append({'kind': 't', 'text': ch, 'x': char['bbox'][0],
                                 'bbox': char['bbox'], 'family': family, 'size': size,
                                 'xref': pxrefs.get(span.get('font', ''), pxrefs.get(family)),
                                 'origin': char.get('origin', (char['bbox'][0], char['bbox'][3]))[1]})
                    sizes.append(size)
            lines.append({'bbox': line['bbox'], 'runs': runs, 'sizes': sizes,
                          'raw': full, 'raw_chars': raw_chars})

    buckets = {}
    for line in lines:
        key = int(line['bbox'][1] // 8)
        buckets.setdefault(key, []).append(line)

    def line_for(bbox):
        key = int(bbox[1] // 8)
        best = None
        best_score = 1e9
        for offset in (0, 1, -1, 2, -2):
            for line in buckets.get(key + offset, []):
                lb = line['bbox']
                if lb[3] < bbox[1] - 3 or lb[1] > bbox[3] + 3:
                    continue
                gap = max(0.0, lb[0] - bbox[2], bbox[0] - lb[2])
                if gap > 30:
                    continue
                score = abs(lb[1] - bbox[1]) + gap * 0.5
                if score < best_score:
                    best_score = score
                    best = line
        return best

    trace_chars = {}
    for trace in page.get_texttrace():
        family = fam(trace['font'])
        for char in trace['chars']:
            key = (family, round(char[3][0], 1))
            trace_chars.setdefault(key, []).append((char[3][1], char[1]))

    for run in (r for line in lines for r in line['runs']):
        if run['kind'] != 't':
            continue
        key = (run['family'], round(run['bbox'][0], 1))
        candidates = trace_chars.get(key)
        if not candidates:
            continue
        best = None
        best_gap = 1e9
        for index, (y0, gid) in enumerate(candidates):
            if run['bbox'][1] - 3 <= y0 <= run['bbox'][3] + 3:
                gap = abs(y0 - run['bbox'][1])
                if gap < best_gap:
                    best_gap = gap
                    best = index
        if best is not None:
            run['gid'] = candidates.pop(best)[1]

    for trace in page.get_texttrace():
        family = fam(trace['font'])
        if is_prose_font(family):
            continue
        size = float(trace.get('size') or 0)
        xref = pxrefs.get(trace['font'], pxrefs.get(family))
        for char in trace['chars']:
            # PDF text traces also carry invalid glyph IDs and plain space
            # runs. Neither is a visible Code Charts sample glyph.
            if char[1] < 0 or char[0] == 32:
                continue
            bbox = char[3]
            line = line_for(bbox)
            if line is None:
                continue
            ucs = char[0]
            if not ucs:
                best_cp = 0
                best_score = 1e9
                for char_bbox, char_cp in line.get('raw_chars', []):
                    score = (abs(char_bbox[0] - bbox[0]) + abs(char_bbox[1] - bbox[1]) +
                             abs((char_bbox[2] - char_bbox[0]) - (bbox[2] - bbox[0])) +
                             abs((char_bbox[3] - char_bbox[1]) - (bbox[3] - bbox[1])))
                    if score < best_score:
                        best_score = score
                        best_cp = char_cp
                if best_score <= 6.0:
                    ucs = best_cp
            line['runs'].append({'kind': 'g', 'family': family, 'size': size, 'xref': xref,
                                 'gid': char[1], 'x': bbox[0], 'bbox': bbox, 'ucs': ucs,
                                 'origin': char[2][1]})

    for line in lines:
        line['runs'].sort(key=lambda run: (round(run['x'], 1), run['kind']))
        sizes = [round(size, 1) for size in line['sizes'] if size]
        line['base'] = max(set(sizes), key=sizes.count) if sizes else 9.0
        origins = sorted(run.get('origin') for run in line['runs']
                         if run['kind'] == 't' and run.get('origin') is not None)
        line['baseline'] = origins[len(origins) // 2] if origins else None
        bottoms = sorted(run['bbox'][3] for run in line['runs'] if run['kind'] == 't')
        line['bottom'] = bottoms[len(bottoms) // 2] if bottoms else None
    return [line for line in lines if line['raw']]


def _line_segments(line, page_no, glyph_uses, font_bounds_cache=None):
    base = line['base']
    baseline = line.get('baseline')
    segments = []
    cluster = []
    recent = ''

    def glyph_segment(run):
        key = (run['family'], run['gid'])
        if key not in glyph_uses:
            glyph_uses[key] = [PUA_BASE + len(glyph_uses), run.get('xref')]
        ratio = round((run['size'] or base) / base, 4)
        dy = 0.0
        # Prefer fontTools original bounds (pymupdf bbox on Type0 is unreliable)
        ft_bounds = None
        if font_bounds_cache is not None:
            ft_bounds = font_bounds_cache.get(key)
        if ft_bounds is not None:
            # ft_bounds = (x_min, y_min, x_max, y_max) in font units
            # font units: y_up = +, baseline = 0
            # bbox[1] = y_min (top of glyph, largest value in font coords)
            # For PDF layout, glyph's origin is baseline (y=0)
            # but glyph's bbox top = bbox[1] which for combining marks is > 0
            # We want dy in CSS units (em): if glyph_top_in_font > 0 means glyph is ABOVE baseline
            # CSS vertical-align: positive value moves UP
            units = ft_bounds[4]  # stored as 5-tuple
            # Glyph top in normalized em (positive = above baseline)
            glyph_top_em = ft_bounds[1] / units
            dy = round(glyph_top_em, 4)
            # If glyph is significantly above baseline (> 0.25 em), leave it;
            # for normal glyphs whose top is near baseline, set dy=0
            if abs(dy) < 0.25:
                dy = 0.0
        elif baseline is not None and run.get('bbox') is not None:
            # Fallback to pymupdf bbox
            # bbox[1] = top, bbox[3] = bottom
            # ascent = baseline - top (PDF user space)
            ascent = baseline - run['bbox'][1]
            dy = round((ascent / base) - 1.0, 4)
            if abs(dy) < 0.05:
                dy = 0.0
        ucs = run.get('ucs') or 0
        if ucs == 32 or ucs < 0 or ucs > 0x10FFFF:
            ucs = 0
        return ['g', glyph_uses[key][0], ratio, dy, ucs]

    def flush():
        nonlocal cluster
        if not cluster:
            return
        for run in cluster:
            segments.append(glyph_segment(run))
        cluster = []

    for run in line['runs']:
        if run['kind'] == 't':
            ch = run['text']
            if (ord(ch) > 127 and run.get('gid') is not None and
                    re.search(r'(?:^|[^0-9A-Fa-f])[0-9A-Fa-f]{4,6}\s+$', recent)):
                flush()
                segments.append(glyph_segment(run))
                recent = ''
                continue
            flush()
            segments.append(['t', ch])
            recent = (recent + ch)[-48:]
            continue
        if cluster and run['x'] - cluster[-1]['bbox'][2] > 1.5:
            flush()
        if cluster and abs(run['bbox'][1] - cluster[0]['bbox'][1]) > 3.0:
            flush()
        cluster.append(run)
    flush()
    merged = []
    for seg in segments:
        if seg[0] == 't' and merged and merged[-1][0] == 't':
            merged[-1][1] += seg[1]
        else:
            merged.append(seg)
    return merged


def _strip_marker(segments, marker, keep_marker):
    """Remove the leading note marker from a segment list."""
    out = []
    dropped = False
    for seg in segments:
        if seg[0] == 't' and not dropped and seg[1].startswith(marker):
            body = seg[1][len(marker):]
            dropped = True
            if keep_marker:
                out.append(['t', marker + body])
            elif body:
                out.append(['t', body])
            continue
        out.append(seg)
    return out


def _segments_join(segments):
    return ''.join(seg[1] if seg[0] == 't' else '\ufffc' for seg in segments)


def _parse_ref_segments(segments):
    """Split a reference line into its code point and the remaining segments."""
    text = ''.join(seg[1] for seg in segments if seg[0] == 't')
    match = re.match(r'\s*([0-9A-Fa-f]{4,6})\s*', text)
    if not match:
        return '', _trim_segments(segments)
    code = match.group(1).upper()
    remaining = []
    skip = match.end()
    for seg in segments:
        if seg[0] != 't':
            remaining.append(seg)
            continue
        body = seg[1]
        while skip and body:
            take = min(skip, len(body))
            body = body[take:]
            skip -= take
        if body:
            remaining.append(['t', body])
    return code, _trim_segments(remaining)


def _trim_segments(segments):
    out = []
    for seg in segments:
        if seg[0] == 't':
            if not seg[1]:
                continue
            out.append(['t', seg[1]])
        else:
            out.append(seg)
    if out and out[0][0] == 't':
        out[0][1] = out[0][1].lstrip()
        if not out[0][1]:
            out.pop(0)
    if out and out[-1][0] == 't':
        out[-1][1] = out[-1][1].rstrip()
        if not out[-1][1]:
            out.pop()
    return out


def _skeleton(text):
    """Normalise for duplicate detection without erasing transliteration letters."""
    value = unicodedata.normalize('NFKC', clean(text)).casefold()
    return ''.join(ch for ch in value if unicodedata.category(ch)[0] in ('L', 'N', 'M'))


def _note_text(entry):
    if entry[0] == 'nl':
        return str(entry[2] or '')
    segments = entry[2] if entry[0] == 'r' else entry[1]
    return ''.join(seg[1] for seg in (segments or []) if seg[0] == 't')


def _pdf_note_keys(entries):
    skeletons = set()
    refs = set()
    for entry in entries or []:
        if entry[0] == 'r':
            refs.add(str(entry[1]).upper())
        if entry[0] in ('n', 'r'):
            skeleton = _skeleton(_note_text(entry))
            if skeleton:
                skeletons.add(skeleton)
    return skeletons, refs


def merge_nameslist_notes(notes, nameslist):
    added = 0
    skipped = 0
    for key, entries in nameslist.items():
        skeletons, refs = _pdf_note_keys(notes.get(key, []))
        kept = []
        for entry in entries:
            if entry[1] == 's':
                skipped += 1
                continue
            text = str(entry[2] or '')
            if entry[1] == 'x':
                ref = re.search(r'\b([0-9A-F]{4,6})\b', text.upper())
                if ref and ref.group(1) in refs:
                    skipped += 1
                    continue
            skeleton = _skeleton(text)
            if skeleton and skeleton in skeletons:
                skipped += 1
                continue
            if skeleton:
                skeletons.add(skeleton)
            kept.append(entry)
            added += 1
        if kept:
            notes.setdefault(key, []).extend(kept)
    print('merged NamesList annotations for', len(nameslist),
          'code points; added', added, 'skipped duplicate/section', skipped)


NAMESLIST_CODE = re.compile(r'^([0-9A-F]{4,6})\t')
NAMESLIST_MARK = re.compile(r'^([*x#=:~%])\s*(.*)$')


def nameslist_notes(path):
    """Parse NamesList.txt annotations, including @ subheaders and all note kinds."""
    notes = {}
    section = ''
    current = None
    with open(path, encoding='utf-8-sig') as fh:
        for raw in fh:
            line = raw.rstrip('\r\n')
            if not line:
                continue
            if line.startswith('@@'):
                # Block/title headers reset the running column subheader.
                section = ''
                continue
            if line.startswith('@+'):
                text = clean(line.split('\t', 1)[-1])
                if text and current:
                    notes.setdefault(current, []).append(['nl', '@+', text])
                continue
            if line.startswith('@'):
                text = clean(line.split('\t', 1)[-1]) if '\t' in line else ''
                if text and text != '!':
                    section = text
                continue
            match = NAMESLIST_CODE.match(line)
            if match:
                current = match.group(1)
                if section:
                    notes.setdefault(current, []).insert(0, ['nl', 's', section])
                continue
            if not line.startswith('\t') or current is None:
                continue
            content = line[1:].rstrip()
            if not content or content.startswith(';'):
                continue
            marked = NAMESLIST_MARK.match(content)
            if marked:
                marker, text = marked.group(1), clean(marked.group(2))
                if text.startswith('\\'):
                    text = text[1:]
                if text:
                    notes.setdefault(current, []).append(['nl', marker, text])
                continue
            text = clean(content)
            if not text:
                continue
            rows = notes.setdefault(current, [])
            if rows and rows[-1][0] == 'nl':
                rows[-1][2] = (rows[-1][2] + ' ' + text).strip()
            else:
                rows.append(['nl', '*', text])
    return notes


def extract(pdf_path, font_bounds_cache=None):
    doc = pymupdf.open(pdf_path)
    notes = {}
    note_page_of = {}
    glyph_uses = {}

    # Bounds are computed later, only for glyphs that survive note pruning.
    # Scanning every drawn glyph on every PDF page made the old build spend
    # several minutes here even though over 95% of those glyphs were discarded.
    if font_bounds_cache is None:
        font_bounds_cache = {}
    print(f"  FontTools bounds cache: {len(font_bounds_cache)} entries", flush=True)

    for page_no, page in enumerate(doc):
        text_lines = [clean(line) for line in page.get_text().split('\n')]
        layout_index = None

        def take(text):
            nonlocal layout_index
            if layout_index is None:
                layout_index = {}
                for item in _layout_lines(page):
                    layout_index.setdefault(_skeleton(item['raw']), []).append(item)
            bucket = layout_index.get(_skeleton(text))
            return bucket.pop(0) if bucket else None

        def code_point_start(line):
            """Return (code point, trailing lines to skip) for a chart entry start."""
            if CP_LINE.match(line):
                return line, 2
            match = INLINE_CP_NAMED.match(line)
            if match:
                return match.group(1), 0
            match = CP_GLYPH_ONLY.match(line)
            if match:
                return match.group(1), 2
            return None, 0

        index = 0
        while index < len(text_lines):
            cp, skip = code_point_start(text_lines[index])
            if not cp:
                index += 1
                continue
            take(text_lines[index])
            for offset in range(1, skip + 1):
                if index + offset < len(text_lines):
                    take(text_lines[index + offset])
            index += 1 + skip
            entries = []
            while index < len(text_lines):
                body = text_lines[index]
                if code_point_start(body)[0]:
                    break
                index += 1
                if not body:
                    continue
                layout_line = take(body)
                segments = (_line_segments(layout_line, page_no, glyph_uses, font_bounds_cache)
                            if layout_line else [['t', body]])
                if body[0] in NOTE_MARKERS:
                    marker = body[0]
                    segments = _strip_marker(segments, marker, marker not in ('•', '→'))
                    if segments and segments[0][0] == 'g' and body.startswith(marker):
                        segments.pop(0)
                    if marker == '→':
                        code, rest = _parse_ref_segments(segments)
                        if code:
                            entries.append(['r', code, rest])
                        else:
                            entries.append(['n', _trim_segments(segments)])
                    else:
                        entries.append(['n', _trim_segments(segments)])
                    continue
                if REF_LINE.match(body):
                    code, rest = _parse_ref_segments(segments)
                    if code:
                        entries.append(['r', code, rest])
                    else:
                        entries.append(['n', _trim_segments(segments)])
                    continue
                if entries and is_continuation(body):
                    last = entries[-1]
                    if last[0] == 'r':
                        last[2] = _trim_segments(last[2] + [['t', ' ']] + segments)
                    else:
                        last[1] = _trim_segments(last[1] + [['t', ' ']] + segments)
                    continue
                break
            if entries:
                notes[cp] = entries
                note_page_of[cp] = page_no
    doc.close()
    return notes, note_page_of, glyph_uses


def build_note_font(doc, glyph_uses, out_path, root):
    from fontTools.misc.transform import Transform
    from fontTools.pens.boundsPen import BoundsPen
    from fontTools.pens.cu2quPen import Cu2QuPen
    from fontTools.pens.recordingPen import DecomposingRecordingPen
    from fontTools.pens.ttGlyphPen import TTGlyphPen
    from fontTools.pens.transformPen import TransformPen
    from fontTools.ttLib import newTable
    from fontTools.ttLib.tables._c_m_a_p import CmapSubtable

    if not glyph_uses:
        print('wrote no note font: no PDF glyph instances found')
        return

    font = note_font_base(doc, root)
    font['loca'] = newTable('loca')
    if 'post' in font:
        font['post'].formatType = 3.0
        font['post'].extraNames = []
        font['post'].mapping = {}
        font['post'].glyphOrder = None
    units = font['head'].unitsPerEm

    ordered = sorted(glyph_uses.items(), key=lambda item: item[1][0])
    names = {value[0]: 'g%05X' % value[0] for _, value in ordered}
    glyph_order = ['.notdef'] + [names[value[0]] for _, value in ordered]
    font.setGlyphOrder(glyph_order)
    glyf = newTable('glyf')
    glyf.glyphOrder = glyph_order
    glyf.glyphs = {'.notdef': TTGlyphPen(None).glyph()}
    font['glyf'] = glyf
    font['hmtx'].metrics = {'.notdef': (0, 0)}

    family_xrefs = {}
    family_xrefs_norm = {}
    for page_no in range(doc.page_count):
        for item in doc[page_no].get_fonts(full=True):
            f = fam(item[3])
            n = fam_norm(item[3])
            bucket = family_xrefs.setdefault(f, [])
            if item[0] not in bucket:
                bucket.append(item[0])
            nbucket = family_xrefs_norm.setdefault(n, [])
            if item[0] not in nbucket:
                nbucket.append(item[0])
    source_fonts = {}

    def load(xref):
        if xref not in source_fonts:
            try:
                source_fonts[xref] = fontToolsFont(doc, xref)
            except Exception:
                source_fonts[xref] = None
        return source_fonts[xref]

    def plain_glyph(family, gid, preferred=None):
        xrefs = list(family_xrefs.get(family, []))
        for xref in family_xrefs_norm.get(fam_norm(family), []):
            if xref not in xrefs:
                xrefs.append(xref)
        # A Type0 wrapper often has an empty outline while a sibling TrueType
        # instance of the same family carries the real glyph.  Try real fonts
        # first so the wrapper cannot shadow a usable outline.
        def has_glyf(xref):
            source = load(xref)
            return bool(source and 'glyf' in source)
        xrefs.sort(key=lambda x: not has_glyf(x))
        if preferred is not None:
            xrefs = [preferred] + [x for x in xrefs if x != preferred]
        for xref in xrefs:
            source = load(xref)
            if not source:
                continue
            try:
                order = source.getGlyphOrder()
            except Exception:
                continue
            if gid < 0 or gid >= len(order):
                continue
            name = order[gid]
            scale = units / float(font_units(source) or units)
            # Check that the source font actually has outline data for this glyph
            try:
                glyph_set = source.getGlyphSet()
                raw = DecomposingRecordingPen(glyph_set)
                try:
                    glyph_set[name].draw(raw)
                except Exception:
                    continue
                if not raw.value:
                    # Type0 wrapper with no real outline in this sub-font
                    continue
            except Exception:
                continue
            try:
                target = TTGlyphPen(None)
                pen = Cu2QuPen(
                    TransformPen(target, Transform(scale, 0, 0, scale, 0, 0)), 1.0)
                raw.replay(pen)
                glyph = target.glyph()
            except Exception:
                continue
            if not glyph.numberOfContours:
                continue
            advance = None
            if 'hmtx' in source:
                try:
                    advance = source['hmtx'][name][0]
                except Exception:
                    advance = None
            if not advance:
                bounds = BoundsPen(glyf)
                glyph.draw(bounds, glyf)
                advance = (bounds.bounds[2] - bounds.bounds[0]) if bounds.bounds else 0
            advance = int(round(advance * scale))
            return glyph, advance
        return None

    used = 0
    for (family, gid), value in ordered:
        pua, hint = value
        result = plain_glyph(family, gid, hint)
        if not result:
            continue
        glyph, advance = result
        name = names[pua]
        glyf.glyphs[name] = glyph
        font['hmtx'].metrics[name] = (max(0, min(4096, advance)), 0)
        used += 1

    mapped = [(value[0], names[value[0]]) for _, value in ordered if names[value[0]] in glyf.glyphs]
    if not mapped:
        print('wrote no note font: no usable glyph outlines')
        return
    glyph_order = ['.notdef'] + [name for _, name in mapped]
    font.setGlyphOrder(glyph_order)
    glyf.glyphOrder = glyph_order
    font['maxp'].numGlyphs = len(glyph_order)
    font['hhea'].numberOfHMetrics = len(glyph_order)

    cmap = newTable('cmap')
    cmap.tableVersion = 0
    sub = CmapSubtable.newSubtable(12)
    sub.platformID = 3
    sub.platEncID = 10
    sub.language = 0
    sub.cmap = {pua: name for pua, name in mapped}
    cmap.tables = [sub]
    font['cmap'] = cmap
    font['OS/2'].usFirstCharIndex = min(0xFFFF, min(pua for pua, _ in mapped))
    font['OS/2'].usLastCharIndex = min(0xFFFF, max(pua for pua, _ in mapped))

    font.flavor = 'woff2'
    font.save(out_path)
    print('wrote note font', used, '/', len(ordered), 'glyphs ->', out_path)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--pdf', default=DEFAULT_PDF)
    parser.add_argument('--nameslist', default=DEFAULT_NAMESLIST)
    parser.add_argument('--root', default=DEFAULT_ROOT)
    parser.add_argument('--font', default=None, help='woff2 output for CodeCharts note glyphs')
    parser.add_argument('--no-font', action='store_true', help='Skip the note glyph font')
    parser.add_argument('--bounds-workers', type=int,
                        default=int(os.environ.get('CHART_NOTES_BOUNDS_WORKERS', '6')),
                        help='Worker processes for the fontTools bounds cache')
    args = parser.parse_args()
    if not os.path.exists(args.pdf):
        raise SystemExit('CodeCharts.pdf not found: ' + args.pdf)
    os.environ['CHART_NOTES_BOUNDS_WORKERS'] = str(max(1, args.bounds_workers))
    skip_bounds = bool(os.environ.get('CHART_NOTES_SKIP_BOUNDS'))
    bounds_cache_path = os.path.join(args.root, 'chart-notes-bounds.json')
    font_bounds_cache = {}
    if not skip_bounds:
        cached = _load_bounds_cache(args.pdf, bounds_cache_path)
        if cached:
            font_bounds_cache = cached
            print(f'  Loaded fontTools bounds cache: {len(font_bounds_cache)} entries')
    notes, note_page_of, glyph_uses = extract(args.pdf, font_bounds_cache)
    if not os.path.exists(args.nameslist):
        raise SystemExit('NamesList.txt not found: ' + args.nameslist)
    nameslist = nameslist_notes(args.nameslist)
    merge_nameslist_notes(notes, nameslist)
    # extract() sees glyphs in headers/names too; keep only glyphs actually
    # referenced by retained notes, otherwise the font exceeds 16-bit numGlyphs.
    needed_pua = set()
    for entries in notes.values():
        for entry in entries:
            segments = entry[2] if entry[0] == 'r' else entry[1]
            for seg in segments or []:
                if seg[0] == 'g':
                    needed_pua.add(seg[1])
    pruned = {}
    seen_pua = set()
    for key, value in glyph_uses.items():
        if value[0] in needed_pua and value[0] not in seen_pua:
            pruned[key] = value
            seen_pua.add(value[0])
    print('pruned note glyph uses', len(glyph_uses), '->', len(pruned))
    glyph_uses = pruned
    if not skip_bounds:
        missing = {key: value for key, value in glyph_uses.items()
                   if key not in font_bounds_cache}
        if missing:
            font_bounds_cache.update(compute_font_bounds(
                args.pdf, missing.keys(), workers=args.bounds_workers))
        apply_font_bounds_to_notes(notes, glyph_uses, font_bounds_cache)
        if missing:
            _save_bounds_cache(args.pdf, bounds_cache_path, font_bounds_cache)
        print(f'  FontTools bounds cache: {len(font_bounds_cache)} entries', flush=True)
    if os.environ.get('CHART_NOTES_DUMP_USES'):
        dump = [{'family': f, 'gid': g, 'pua': v[0], 'xref': v[1]}
                for (f, g), v in glyph_uses.items()]
        with open(os.environ['CHART_NOTES_DUMP_USES'], 'w', encoding='utf-8') as fh:
            json.dump(dump, fh, ensure_ascii=False)
    body = 'window.CHART_NOTES=' + json.dumps(notes, ensure_ascii=False, separators=(',', ':')) + ';'
    out = os.path.join(args.root, 'chart-notes.js')
    with open(out, 'w', encoding='utf-8') as fh:
        fh.write(body)
    print('wrote', len(notes), 'code points with notes,', len(body) // 1024, 'KB ->', out)
    if not args.no_font:
        doc = pymupdf.open(args.pdf)
        try:
            build_note_font(doc, glyph_uses, args.font or PDF_NOTE_FONT, args.root)
        finally:
            doc.close()
    sample = notes.get('003A') or []
    for row in sample[:4]:
        print(' ', row)
    return 0


if __name__ == '__main__':
    sys.exit(main())
