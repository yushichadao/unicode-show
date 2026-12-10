# -*- coding: utf-8 -*-
"""Export glyph variants from the consolidated Unicode 18.0 CodeCharts.pdf."""
import os, io, json, argparse, bisect, re
import logging
import pymupdf
from fontTools.ttLib import TTFont
from fontTools.cffLib import CFFFontSet
from fontTools.pens.svgPathPen import SVGPathPen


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

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PDF_PATH = os.environ.get(
    'CODECHARTS_PDF',
    os.path.join(ROOT, '18.0.0', 'charts', 'CodeCharts.pdf')
)
OUT = os.path.join(ROOT, 'chart-glyphs.js')
INDEX = os.path.join(ROOT, 'chart-index.js')
LOADER = os.path.join(ROOT, 'chart-glyphs-loader.js')
RADICAL_PATH = os.path.join(ROOT, 'radical-data.js')
PDF_UNIHANINFO_FONT = os.path.join(ROOT, 'pdf-unihaninfo.woff2')
PDF_CJKRADICALS_FONT = os.path.join(ROOT, 'pdf-cjkradicals.woff2')
PDF_SEAL_FONT = os.path.join(ROOT, 'pdf-sealradicals.woff2')
CHUNK_LIMIT = 110 * 1024 * 1024
CHUNK_VERSION = '182'
UCD_PATH = os.path.join(ROOT, 'unicode-data.js')
with open(UCD_PATH, encoding='utf-8') as fh:
    UCD = json.loads(fh.read().strip().replace('window.UCDATA=', '').rstrip(';'))

CP_BLOCK = {r[0]: r[3] for r in UCD['D']}
BLOCK_NAME = UCD['S']
BLOCK_RANGE = {}
for row in UCD['D']:
    block, cp = row[3], row[0]
    span = BLOCK_RANGE.get(block)
    if not span: BLOCK_RANGE[block] = [cp, cp]
    else:
        if cp < span[0]: span[0] = cp
        if cp > span[1]: span[1] = cp
ALL_RANGES = sorted(BLOCK_RANGE.values())
ALL_STARTS = [r[0] for r in ALL_RANGES]

RANGE_START = 0
RANGE_END = 0x10FFFF
RANGE_ONLY = False
PATH_CACHE_LIMIT = 50000

def parse_cp_arg(value, fallback):
    if value is None or str(value).strip() == '': return fallback
    raw = str(value).strip()
    upper = raw.upper()
    if upper.startswith('U+'): raw = raw[2:]
    if raw.lower().startswith('0x'): return int(raw, 16)
    if re.fullmatch(r'[0-9A-Fa-f]+', raw) and any(c in upper for c in 'ABCDEF'):
        return int(raw, 16)
    return int(raw, 10)

def in_range(cp):
    cp = int(cp)
    return RANGE_START <= cp <= RANGE_END

INTERNAL = {
    'MyriadPro-Bold', 'MyriadPro-It', 'MyriadPro-Regular', 'MyriadPro-Light',
    'Arial', 'Arial,Bold', 'ArialNarrow', 'UnihanInfo'
}
LABEL_FONTS = {'Arial', 'ArialNarrow'}
CJK_REGION = {
    'ZDS':'G','CMEXPatch':'G','Han01G':'G','Ming_MSCS':'G','FZSongYi_EXB-Z13':'G','GHe4IRG65':'G',
    'DFPHKNewStdSong-B5':'H','TW-Sung':'T','TW-Sung-Ext-B':'T',
    'RgHeiseiM-W3':'J','IPAmjMincho':'J','JapanBMPS':'J','JapanB':'J',
    'Hg_CJK_EUC_KR_v51':'K','KP1_UnihanMapped':'KP','NomNaTong':'V',
    'CJKRadicals':'R','HeiseiMinchoStdNW3':'J','K6_v22':'K','N2729R3-2145_GSrcRef':'N',
    'UCS_G_ExtHv1':'G','UCS_K_ExtHv1':'K','UCS_T_ExtHv1':'T','UCS_USAT_ExtHv1':'U',
    'UCS_GHan_ExtJv1':'G','UCS_GZhuang_ExtJv1':'Z','UCS_K_ExtJv1':'K','UCS_T_ExtJv1':'T',
    'UCS_USAT_ExtJv1':'U','UKSources':'K','UTCHanMedium':'M'
}
SEAL_SOURCE_TAG = {'TH': 'THX', 'C': 'CCZ', 'K': 'QJZ', 'D': 'DYC'}

def fam(n):
    return n.split('+')[-1] if '+' in n else n

def font_xrefs(xrefs, name):
    if name in xrefs: return xrefs[name]
    for key in xrefs:
        if key.startswith(name) or name.startswith(key): return xrefs[key]
    return []

def is_noncharacter(cp):
    return (0xFDD0 <= cp <= 0xFDEF) or ((cp & 0xFFFF) in (0xFFFE, 0xFFFF))

def in_any_block(cp):
    if cp < 0 or cp > 0x10FFFF: return False
    if CP_BLOCK.get(cp) is not None: return True
    pos = bisect.bisect_right(ALL_STARTS, cp)
    return bool(pos and cp <= ALL_RANGES[pos - 1][1])

def valid_cp(cp):
    return in_any_block(cp) or is_noncharacter(cp)

def labels_of(page):
    d = {}
    for t in page.get_texttrace():
        if fam(t['font']) not in LABEL_FONTS: continue
        for c in t['chars']:
            ch = chr(c[0])
            if ch in '0123456789ABCDEF':
                d[(round(c[2][0]), round(c[2][1]))] = ch
    return d

def source_labels_of(page):
    rows = {}
    for t in page.get_texttrace():
        if fam(t['font']) != 'UnihanInfo': continue
        for c in t['chars']:
            ch = chr(c[0])
            if not (ch.isalnum() or ch in '-.'): continue
            rows.setdefault(round(c[2][1]), []).append((c[2][0], ch))
    out = []
    for y, items in rows.items():
        items.sort(); groups = []; cur = []
        for x, ch in items:
            if cur and x - cur[-1][0] > 8: groups.append(cur); cur = []
            cur.append((x, ch))
        if cur: groups.append(cur)
        for group in groups:
            text = ''.join(ch for _, ch in group).strip()
            match = re.match(r'^([0-9A-Z]{1,8})-([0-9A-F]+)', text)
            if not match: continue
            out.append((min(x for x, _ in group), sum(x for x, _ in group) / len(group), y, match.group(1), match.group(2), text))
    return out

def source_tag_of(x, y, sources):
    best = None
    for sx, cx, sy, tag, code, text in sources:
        dy = sy - y
        dx = sx - x
        if not (5 <= dy <= 18) or dx < -8 or dx > 15: continue
        score = abs(dx) + abs(dy - 10) * 2
        if best is None or score < best[0]: best = (score, tag, code)
    return (best[1], best[2]) if best else ('', '')

def glyph_path_of(font, gid):
    if not font or gid < 0 or gid >= len(font['order']): return ''
    gname = font['order'][gid]
    try:
        if 'gs' in font:
            pen = SVGPathPen(font['gs']); font['gs'][gname].draw(pen)
        else:
            pen = SVGPathPen(None); font['cff'][gname].draw(pen)
        return pen.getCommands()
    except Exception:
        return ''

def font_xref_map(doc):
    out = {}
    for page in doc:
        for f in page.get_fonts(full=True):
            out.setdefault(fam(f[3]), []).append(f[0])
    return out

def font_instance(doc, xref, cache):
    if xref in cache: return cache[xref]
    font = None
    try:
        raw = doc.extract_font(xref)[3]
        try:
            tt = TTFont(io.BytesIO(raw))
            font = {'gs': tt.getGlyphSet(), 'order': tt.getGlyphOrder(), 'upm': tt['head'].unitsPerEm}
        except Exception:
            cff = CFFFontSet(); cff.decompile(io.BytesIO(raw), None)
            td = cff.topDictIndex[0]
            matrix = getattr(td, 'FontMatrix', None)
            font = {'cff': td.CharStrings, 'order': td.getGlyphOrder(), 'upm': round(1 / matrix[0]) if matrix and matrix[0] else 1000}
    except Exception:
        font = None
    cache[xref] = font
    return font

def radical_font_path(doc, font_name, gid, xrefs, font_cache, path_cache):
    key = font_name + ':' + str(gid)
    if key in path_cache: return path_cache[key]
    path_obj = None
    if gid >= 0:
        for xref in xrefs.get(font_name, []):
            font = font_instance(doc, xref, font_cache)
            if not font or gid >= len(font['order']): continue
            path = glyph_path_of(font, gid)
            if path:
                path_obj = {'p': path, 'u': font['upm']}
                break
    path_cache[key] = path_obj
    return path_obj

def radical_data_of(doc):
    result = {}
    paths = {}
    xrefs = font_xref_map(doc)
    font_cache = {}
    path_cache = {}
    for page in doc:
        labels = []
        infos = []
        rows = []
        for t in page.get_texttrace():
            f = fam(t['font'])
            text = ''.join(chr(c[0]) for c in t['chars']).strip()
            if not text: continue
            x0, y0, x1, y1 = t['bbox']
            if f in ('Arial', 'ArialNarrow') and re.fullmatch(r'[0-9A-F]{4,6}', text):
                labels.append((x0, y0, y1, int(text, 16)))
            elif f == 'UnihanInfo' and round(t['size'], 1) == 6.0:
                infos.append((x0, y0, text))
            elif round(t['size'], 1) == 6.0:
                chars = t['chars']
                rows.append((x0, y0, text, f, chars[0][1] if chars else -1))
        if not rows: continue
        for rx, ry, char, font_name, gid in sorted(rows, key=lambda r: (r[1], r[0])):
            candidates = [n for n in infos if abs(n[1] - ry) <= 2.5 and 0 <= n[0] - rx <= 18]
            if not candidates: continue
            text = min(candidates, key=lambda n: n[0])[2]
            choices = [l for l in labels if l[1] <= ry <= l[2] + 36 and l[0] - 6 <= rx <= l[0] + 30]
            if not choices: continue
            cp = max(choices, key=lambda l: l[1])[3]
            raw = char[0]
            if re.fullmatch(r'[0-9A-F]{4,6}', text) and char:
                code = ord(char[0])
                private = (0xE000 <= code <= 0xF8FF or 0xF0000 <= code <= 0xFFFFD or 0x100000 <= code <= 0x10FFFD)
                if code == 0xFFFD or private:
                    char = chr(int(text, 16))
            pair = [char, text]
            if not re.fullmatch(r'[0-9A-F]{4,6}', text) and gid >= 0:
                key = font_name + ':' + str(gid)
                path_obj = radical_font_path(doc, font_name, gid, xrefs, font_cache, path_cache)
                if path_obj:
                    paths[key] = path_obj
                    pair.append(key)
            arr = result.setdefault(str(cp), [])
            if pair not in arr: arr.append(pair)
    out = {}
    for key in sorted(result, key=int):
        seen = set(); items = []
        for item in result[key]:
            pair = tuple(item)
            if pair in seen: continue
            seen.add(pair); items.append(item)
        out[key] = items
    return out, paths

def write_radical_data(result, paths):
    body = 'window.RADICAL_PATHS=' + json.dumps(paths, ensure_ascii=False, separators=(',', ':')) + ';window.RADICAL_DATA=' + json.dumps(result, ensure_ascii=False, separators=(',', ':')) + ';'
    with open(RADICAL_PATH, 'w', encoding='utf-8') as fo: fo.write(body)

def write_pdf_fonts(doc):
    from fontTools.ttLib import newTable
    from fontTools.ttLib.tables._c_m_a_p import CmapSubtable
    unihan_xref = None
    seen = set()
    for page in doc:
        for f in page.get_fonts(full=True):
            xref = f[0]
            if xref in seen or fam(f[3]) != 'UnihanInfo': continue
            seen.add(xref)
            try:
                font = TTFont(io.BytesIO(doc.extract_font(xref)[3]))
                cmap = font.getBestCmap() or {}
                if all(ord(ch) in cmap for ch in '0123456789.'):
                    font.flavor = 'woff2'
                    font.save(PDF_UNIHANINFO_FONT)
                    unihan_xref = xref
                    break
            except Exception:
                pass
        if unihan_xref: break
    radical_xref = None
    for page in doc:
        for f in page.get_fonts(full=True):
            if fam(f[3]) == 'CJKRadicals' and f[2] == 'Type0':
                radical_xref = f[0]
                break
        if radical_xref: break
    if radical_xref:
        gids = {}
        for page in doc:
            for t in page.get_texttrace():
                if fam(t['font']) != 'CJKRadicals': continue
                for c in t['chars']:
                    if c[0] >= 0x2E80 and c[0] not in gids:
                        gids[c[0]] = c[1]
        font = TTFont(io.BytesIO(doc.extract_font(radical_xref)[3]))
        order = font.getGlyphOrder()
        cmap = newTable('cmap')
        cmap.tableVersion = 0
        sub = CmapSubtable.newSubtable(12)
        sub.platformID = 3
        sub.platEncID = 10
        sub.language = 0
        sub.cmap = {cp: order[gid] for cp, gid in gids.items() if gid < len(order)}
        cmap.tables = [sub]
        font['cmap'] = cmap
        font['OS/2'].usFirstCharIndex = min(gids) if gids else 0
        font['OS/2'].usLastCharIndex = max(gids) if gids else 0
        if 'post' not in font:
            post = newTable('post')
            post.formatType = 3.0
            post.italicAngle = 0
            post.underlinePosition = 0
            post.underlineThickness = 0
            post.isFixedPitch = 0
            post.minMemType42 = 0
            post.maxMemType42 = 0
            post.minMemType1 = 0
            post.maxMemType1 = 0
            font['post'] = post
        font.flavor = 'woff2'
        font.save(PDF_CJKRADICALS_FONT)
    seal_xref = None
    for page in doc:
        for f in page.get_fonts(full=True):
            if fam(f[3]) == 'CMEXShuowenSeal' and f[2] == 'Type0':
                seal_xref = f[0]
                break
        if seal_xref: break
    if seal_xref:
        gids = {}
        radical_cps = set()
        for page in doc:
            for t in page.get_texttrace():
                if fam(t['font']) != 'CMEXShuowenSeal': continue
                small = round(t['size'], 1) == 6.0
                for c in t['chars']:
                    if c[0] not in gids: gids[c[0]] = c[1]
                    if small and c[0] >= 0x2E80: radical_cps.add(c[0])
        font = TTFont(io.BytesIO(doc.extract_font(seal_xref)[3]))
        order = font.getGlyphOrder()
        cmap = newTable('cmap')
        cmap.tableVersion = 0
        sub = CmapSubtable.newSubtable(12)
        sub.platformID = 3
        sub.platEncID = 10
        sub.language = 0
        sub.cmap = {cp: order[gid] for cp, gid in gids.items() if gid < len(order)}
        cmap.tables = [sub]
        font['cmap'] = cmap
        font['OS/2'].usFirstCharIndex = min(radical_cps) if radical_cps else 0
        font['OS/2'].usLastCharIndex = max(radical_cps) if radical_cps else 0
        if 'post' not in font:
            post = newTable('post')
            post.formatType = 3.0
            post.italicAngle = 0
            post.underlinePosition = 0
            post.underlineThickness = 0
            post.isFixedPitch = 0
            post.minMemType42 = 0
            post.maxMemType42 = 0
            post.minMemType1 = 0
            post.maxMemType1 = 0
            font['post'] = post
        from fontTools.subset import Subsetter, Options
        options = Options()
        options.name_IDs = ['*']
        options.notdef_outline = True
        subsetter = Subsetter(options=options)
        subsetter.populate(unicodes=radical_cps)
        subsetter.subset(font)
        font.flavor = 'woff2'
        font.save(PDF_SEAL_FONT)
    print('wrote PDF fonts', PDF_UNIHANINFO_FONT, PDF_CJKRADICALS_FONT, PDF_SEAL_FONT)

def is_seal_cp(cp):
    index = CP_BLOCK.get(cp)
    return index is not None and 'Seal' in str(BLOCK_NAME[index])

def label_rows(labels):
    rows = {}
    for (x, y), ch in labels.items(): rows.setdefault(y, []).append((x, ch))
    for y in rows: rows[y].sort()
    return rows

def row_choices(row):
    groups = []; cur = []
    for cx, ch in row:
        if cur and cx - cur[-1][0] > 8: groups.append(cur); cur = []
        cur.append((cx, ch))
    if cur: groups.append(cur)
    choices = []
    for group in groups:
        text = ''.join(ch for _, ch in group)
        if len(text) < 4 or any(ch not in '0123456789ABCDEF' for ch in text): continue
        center = sum(cx for cx, _ in group) / len(group)
        choices.append((center, text))
    return sorted(choices)

def cp_of(x, y, rows, choices_by_row=None, same_row_first=False, forward=True):
    def collect(low, high, tolerance, mode='plain'):
        found = []
        for ly in rows:
            delta = y - ly
            if not (low <= delta <= high): continue
            choices = (choices_by_row or {}).get(ly) or row_choices(rows[ly])
            if not choices: continue
            for cx, text in choices:
                if x < cx - tolerance or x > cx + 240: continue
                if mode == 'horizontal':
                    score = abs(x - cx) + abs(delta) * 0.5
                elif mode == 'vertical':
                    score = abs(delta - 10) + abs(x - (cx + 26)) * 0.001
                else:
                    score = abs(delta)
                found.append((score, text))
        return found
    if same_row_first:
        candidates = collect(-4, 4, 14)
        if not candidates: candidates = collect(4, 22, 8, 'vertical')
        if not candidates: candidates = collect(-14, -4, 14)
    else:
        candidates = collect(4, 55, 16, 'horizontal') if forward else collect(-30, -4, 16, 'horizontal')
    if not candidates: return None
    candidates.sort(key=lambda item: item[0])
    try: return int(candidates[0][1], 16)
    except ValueError: return None

def infer_forward_layout(page, rows, choices_by_row, page_cps):
    votes = [0, 0]
    for t in page.get_texttrace():
        if fam(t['font']) in INTERNAL: continue
        for c in t['chars']:
            uni = c[0]
            if uni not in page_cps: continue
            x, y = c[2][0], c[2][1]
            cp_x = (c[3][0] + c[3][2]) / 2 if len(c) > 3 and c[3] else x
            fwd = cp_of(cp_x, y, rows, choices_by_row, False, True)
            bwd = cp_of(cp_x, y, rows, choices_by_row, False, False)
            if fwd == uni and bwd != uni: votes[0] += 1
            elif bwd == uni and fwd != uni: votes[1] += 1
    if votes[0] or votes[1]: return votes[0] > votes[1]
    return bool(re.search(r'CJK|Ideographic|Seal|Tangut', page.get_text()))

def main():
    global RANGE_START, RANGE_END, RANGE_ONLY, PATH_CACHE_LIMIT
    ap = argparse.ArgumentParser()
    ap.add_argument('--limit', type=int, default=0)
    ap.add_argument('--sample', type=str, default='')
    ap.add_argument('--radicals-only', action='store_true')
    ap.add_argument('--start', type=str, default='', help='First code point, e.g. 0x4E00 or 19968')
    ap.add_argument('--end', type=str, default='', help='Last code point, e.g. 0x4E1F or 19999')
    ap.add_argument('--skip-fonts', action='store_true', help='Do not rewrite PDF font subsets')
    ap.add_argument('--path-cache-limit', type=int, default=PATH_CACHE_LIMIT)
    a = ap.parse_args()
    if a.start or a.end:
        RANGE_START = parse_cp_arg(a.start, 0)
        RANGE_END = parse_cp_arg(a.end, 0x10FFFF)
        if RANGE_START > RANGE_END: ap.error('--start is after --end')
        RANGE_ONLY = True
    PATH_CACHE_LIMIT = max(100, a.path_cache_limit)
    print('source', PDF_PATH)
    if RANGE_ONLY:
        print('range', 'U+%04X-U+%04X' % (RANGE_START, RANGE_END), '(partial export)')
    doc = pymupdf.open(PDF_PATH)
    if a.radicals_only:
        result, paths = radical_data_of(doc)
        if not a.skip_fonts: write_pdf_fonts(doc)
        doc.close()
        write_radical_data(result, paths)
        print('wrote', len(result), 'radical entries')
        return
    if RANGE_ONLY:
        print('skipping radical and font subsets in partial export')
    gmap = {}; font_cache = {}; unresolved = 0
    for pno in range(len(doc)):
        page = doc[pno]
        labels = labels_of(page)
        if not labels: continue
        page_text = page.get_text()
        same_row_first = page_text.strip().startswith('Ideographic description characters')
        rows = label_rows(labels)
        row_choices_cache = {ly: row_choices(row) for ly, row in rows.items()}
        page_cps = set()
        for choices in row_choices_cache.values():
            for _, text in choices:
                try: page_cps.add(int(text, 16))
                except ValueError: pass
        if RANGE_ONLY and page_cps and not any(in_range(cp) for cp in page_cps):
            continue
        forward_layout = infer_forward_layout(page, rows, row_choices_cache, page_cps)
        sources = source_labels_of(page)
        xrefs = {}
        for f in page.get_fonts(full=True):
            xrefs.setdefault(fam(f[3]), []).append(f[0])
        for t in page.get_texttrace():
            f = fam(t['font'])
            if f in INTERNAL: continue
            sz = round(t['size'], 1)
            for c in t['chars']:
                uni, gid, x, y = c[0], c[1], c[2][0], c[2][1]
                cp_x = (c[3][0] + c[3][2]) / 2 if len(c) > 3 and c[3] else x
                cp = cp_of(cp_x, y, rows, row_choices_cache, same_row_first, forward_layout)
                if f == 'ArchaicCuneiformNumerals' and uni in page_cps and valid_cp(uni):
                    cp = uni
                if cp is None and uni and uni < 0x110000 and uni != 0xFFFD and valid_cp(uni):
                    cp = uni
                if cp is None or not valid_cp(cp):
                    unresolved += 1; continue
                if RANGE_ONLY and not in_range(cp): continue
                tag, code = source_tag_of(x, y, sources)
                if tag and is_seal_cp(cp): tag = SEAL_SOURCE_TAG.get(tag, tag)
                xlist = font_xrefs(xrefs, f)
                if not xlist: continue
                for xref in xlist:
                    ck = xref
                    if ck in font_cache: continue
                    try:
                        raw = doc.extract_font(xref)[3]
                        try:
                            tt = TTFont(io.BytesIO(raw))
                            font_cache[ck] = {
                                'gs': tt.getGlyphSet(), 'order': tt.getGlyphOrder(),
                                'upm': tt['head'].unitsPerEm
                            }
                        except Exception:
                            cff = CFFFontSet(); cff.decompile(io.BytesIO(raw), None)
                            td = cff.topDictIndex[0]
                            matrix = getattr(td, 'FontMatrix', None)
                            font_cache[ck] = {
                                'cff': td.CharStrings, 'order': td.getGlyphOrder(),
                                'upm': round(1 / matrix[0]) if matrix and matrix[0] else 1000
                            }
                    except Exception:
                        font_cache[ck] = None
                gmap.setdefault(cp, []).append((pno, f, gid, tag, code, sz, xlist, x, y))
        if (pno + 1) % 250 == 0:
            print(' ', pno + 1, '/', len(doc), 'pages,', len(gmap), 'cps')
    if not a.skip_fonts and not RANGE_ONLY: write_pdf_fonts(doc)
    doc.close()
    print('collected', len(gmap), 'code points,', len(font_cache), 'font instances,', unresolved, 'unresolved')
    result = {}; chart_index = {}; path_cache = {}; seen = set()
    sample_cps = {int(x, 16) for x in a.sample.split(',') if x} if a.sample else set()
    for cp, entries in sorted(gmap.items()):
        if not entries: continue
        if not any(z[3] for z in entries):
            mx = max(z[5] for z in entries)
            entries = [z for z in entries if z[5] >= mx - 4]
        arr = []
        def glyph_path(font, gname, scale=1.0, dx=0.0):
            from fontTools.misc.transform import Transform
            from fontTools.pens.transformPen import TransformPen
            try:
                glyphset = font['gs'] if 'gs' in font else font['cff']
                pen = SVGPathPen(font['gs'] if 'gs' in font else None)
                glyphset[gname].draw(TransformPen(pen, Transform(scale, 0, 0, scale, dx, 0)))
                return pen.getCommands()
            except Exception:
                return ''
        recs = []
        for pno, f, gid, tag, code, sz, xlist, gx, gy in entries:
            if len(recs) >= 32: break
            for xref in xlist:
                font = font_cache.get(xref)
                if not font or gid >= len(font['order']): continue
                gname = font['order'][gid]
                ck = (xref, gid)
                if ck in path_cache:
                    path = path_cache[ck]
                else:
                    path = glyph_path(font, gname)
                    path_cache[ck] = path
                    if len(path_cache) > PATH_CACHE_LIMIT: path_cache.clear()
                if not path or len(path) > 200000: continue
                recs.append({'p': path, 'u': font['upm'], 'f': f, 'gid': gid, 't': tag, 'c': code,
                             'pno': pno, 'y': round(gy, 1), 'sz': round(sz, 1), 'x': gx,
                             'font': font, 'gname': gname})
                break
        groups = {}; gorder = []
        for rec in recs:
            gk = (rec['pno'], rec['y'], rec['sz'], rec['t'])
            if gk not in groups:
                groups[gk] = []
                gorder.append(gk)
            groups[gk].append(rec)
        for gk in gorder:
            group = groups[gk]
            if len(group) == 1:
                rec = group[0]
                dedupe = (cp, rec['f'], rec['gid'], rec['t'], rec['c'], rec['p'])
                if dedupe in seen: continue
                seen.add(dedupe)
                arr.append({'p': rec['p'], 't': rec['t'], 'c': rec['c'], 'f': rec['f'], 'u': rec['u']})
            else:
                # Several glyph draws share one cell (e.g. dotted circle + combining mark):
                # compose them into a single path on a common 1000-unit em.
                x0 = min(rec['x'] for rec in group)
                parts = []
                for rec in group:
                    size = rec['sz'] or 10.0
                    dx = (rec['x'] - x0) * 1000.0 / size
                    scale = 1000.0 / float(rec['u'] or 1000)
                    part = glyph_path(rec['font'], rec['gname'], scale, dx)
                    if part: parts.append(part)
                if not parts: continue
                comp = ''.join(parts)
                if len(comp) > 200000: continue
                dedupe = (cp, group[0]['f'], tuple(rec['gid'] for rec in group), group[0]['t'], group[0]['c'], comp)
                if dedupe in seen: continue
                seen.add(dedupe)
                arr.append({'p': comp, 't': group[0]['t'], 'c': group[0]['c'], 'f': group[0]['f'], 'u': 1000})
            if len(arr) >= 16: break
        if arr:
            result[str(cp)] = arr
            tags = []
            for item in arr:
                tag = item.get('t') or ''
                if tag and tag not in tags: tags.append(tag)
            chart_index[str(cp)] = tags
        if a.limit and len(result) >= a.limit: break
    chunks = []; buf = []; buf_size = 0; chunk_cps = []
    suffix = '-range-%X-%X' % (RANGE_START, RANGE_END) if RANGE_ONLY else ''
    chunk_stem = 'chart-glyphs' + suffix
    out_js = os.path.join(ROOT, 'chart-glyphs' + suffix + '.js')
    index_js = os.path.join(ROOT, 'chart-index' + suffix + '.js')
    loader_js = os.path.join(ROOT, 'chart-glyphs-loader' + suffix + '.js')
    def flush_chunk():
        nonlocal buf, buf_size, chunk_cps
        if not buf: return
        body = 'window.CHART_GLYPHS=window.CHART_GLYPHS||{};Object.assign(window.CHART_GLYPHS,{' + ','.join(buf) + '});'
        name = '%s-%d.js' % (chunk_stem, len(chunks))
        path = os.path.join(ROOT, name)
        with open(path, 'w', encoding='utf-8') as fo: fo.write(body)
        chunks.append((name, os.path.getsize(path), int(chunk_cps[0]), int(chunk_cps[-1])))
        buf = []; buf_size = 0; chunk_cps = []
    for cp, arr in sorted(result.items(), key=lambda kv: int(kv[0])):
        piece = json.dumps(str(cp), ensure_ascii=False, separators=(',', ':')) + ':' + json.dumps(arr, ensure_ascii=False, separators=(',', ':'))
        size = len(piece.encode('utf-8'))
        if buf and buf_size + size > CHUNK_LIMIT: flush_chunk()
        buf.append(piece); buf_size += size; chunk_cps.append(str(cp))
    flush_chunk()
    with open(out_js, 'w', encoding='utf-8') as fo:
        fo.write('window.CHART_GLYPHS=window.CHART_GLYPHS||{};')
    with open(index_js, 'w', encoding='utf-8') as fo:
        fo.write('window.CHART_INDEX=' + json.dumps(chart_index, ensure_ascii=False, separators=(',', ':')) + ';')
    files = [[first, last, name + '?v=' + CHUNK_VERSION] for name, _, first, last in chunks]
    loader = '''(function () {
  'use strict';
  // Numeric shard bounds: chunks are sorted by code point, not by string text.
  window.CHART_SHARDS = __SHARDS__;
  var pending = Object.create(null);
  var ready = Object.create(null);
  var lowMemory = false;
  try {
    lowMemory = new URLSearchParams(location.search).get('lowmem') === '1' ||
      localStorage.getItem('unicode.lowmem') === '1';
  } catch (_) { /* storage may be unavailable for file:// */ }
  window.unicodeLowMemory = lowMemory;

  function inRange(cp, shard) {
    var value = Number(cp);
    return Number.isFinite(value) && value >= shard[0] && value <= shard[1];
  }
  function rangeOf(file) {
    for (var i = 0; i < window.CHART_SHARDS.length; i++) {
      if (window.CHART_SHARDS[i][2] === file) return window.CHART_SHARDS[i];
    }
    return null;
  }
  function findShard(cp) {
    for (var i = 0; i < window.CHART_SHARDS.length; i++) {
      if (inRange(cp, window.CHART_SHARDS[i])) return window.CHART_SHARDS[i][2];
    }
    return null;
  }
  function evictOtherShards(activeFile) {
    if (!lowMemory || !window.CHART_GLYPHS) return;
    var active = rangeOf(activeFile);
    if (!active) return;
    for (var i = 0; i < window.CHART_SHARDS.length; i++) {
      if (window.CHART_SHARDS[i][2] !== activeFile) delete ready[window.CHART_SHARDS[i][2]];
    }
    for (var key in window.CHART_GLYPHS) {
      if (!inRange(key, active)) delete window.CHART_GLYPHS[key];
    }
  }
  function loadShardFile(file) {
    if (!file) return Promise.resolve(false);
    if (ready[file]) return Promise.resolve(true);
    if (pending[file]) return pending[file];
    pending[file] = new Promise(function (resolve) {
      var script = document.createElement('script');
      script.src = file;
      script.onload = function () {
        ready[file] = true;
        evictOtherShards(file);
        delete pending[file];
        resolve(true);
      };
      script.onerror = function () { delete pending[file]; resolve(false); };
      document.head.appendChild(script);
    });
    return pending[file];
  }
  window.chartShardFile = findShard;
  window.chartShardReady = function (cp) {
    var file = findShard(cp);
    return !file || !!ready[file];
  };
  window.loadChartShard = function (cp) { return loadShardFile(findShard(cp)); };
  window.prefetchChartShards = function (cps) {
    if (lowMemory) return Promise.resolve(false);
    var files = [];
    var seen = Object.create(null);
    for (var i = 0; i < cps.length; i++) {
      var file = findShard(cps[i]);
      if (file && !seen[file]) { seen[file] = true; files.push(file); }
    }
    var index = 0;
    function step() {
      if (index >= files.length) return Promise.resolve(files.length > 0);
      return loadShardFile(files[index++]).then(step);
    }
    return step();
  };
})();
'''.replace('__SHARDS__', json.dumps(files, ensure_ascii=False, separators=(',', ':')))
    with open(loader_js, 'w', encoding='utf-8') as fo: fo.write(loader)
    print('wrote', len(result), 'glyph entries in', len(chunks), 'chunks,', sum(s for _, s, _, _ in chunks)//1024, 'KB')
    print('base', out_js)
    print('index', index_js)
    print('loader', loader_js)
    for name, size, first, last in chunks: print(' ', name, size//1024, 'KB', first, '-', last)
    for cp in [0x0000, 0x0041, 0x0300, 0x11700, 0x2471, 0x4E00, 0x3FB19, 0x10FFFF]:
        e = result.get(str(cp))
        print('  U+%04X:' % cp, [(x['f'], x['t'], x.get('c', ''), len(x['p'])) for x in e[:8]] if e else None)

if __name__ == '__main__': main()