# -*- coding: utf-8 -*-
"""Export Unicode 18.0 PDF chart glyphs as SVG paths for exact visual reuse."""
import os, io, json, glob, argparse, bisect
import pymupdf
from fontTools.ttLib import TTFont
from fontTools.pens.svgPathPen import SVGPathPen

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PDF_DIR = os.path.join(ROOT, '18.0.0', 'charts', 'PDF')
OUT = os.path.join(ROOT, 'chart-glyphs.js')
UCD_PATH = os.path.join(ROOT, 'unicode-data.js')
with open(UCD_PATH, encoding='utf-8') as fh:
    UCD = json.loads(fh.read().strip().replace('window.UCDATA=', '').rstrip(';'))
CP_BLOCK = {r[0]: r[3] for r in UCD['D']}
BLOCK_NAME = UCD['S']
BLOCK_START = {}
BLOCK_RANGE = {}
for r in UCD['D']:
    block, cp = r[3], r[0]
    if block not in BLOCK_START: BLOCK_START[block] = cp
    span = BLOCK_RANGE.get(block)
    if not span: BLOCK_RANGE[block] = [cp, cp]
    else:
        if cp < span[0]: span[0] = cp
        if cp > span[1]: span[1] = cp
BLOCK_START_BY_CP = {v: k for k, v in BLOCK_START.items()}
BLOCK_STARTS = sorted(BLOCK_START.values())
INTERNAL = {'MyriadPro-Bold','MyriadPro-It','MyriadPro-Regular','MyriadPro-Light','Arial','ArialNarrow'}
CJK_REGION = {
 'ZDS':'G','CMEXPatch':'G','Han01G':'G','Ming_MSCS':'G','FZSongYi_EXB-Z13':'G','GHe4IRG65':'G',
 'DFPHKNewStdSong-B5':'H','TW-Sung':'T','TW-Sung-Ext-B':'T',
 'RgHeiseiM-W3':'J','IPAmjMincho':'J','JapanBMPS':'J','JapanB':'J',
 'Hg_CJK_EUC_KR_v51':'K','KP1_UnihanMapped':'KP','NomNaTong':'V',
}

def fam(n): return n.split('+')[-1] if '+' in n else n

def font_xrefs(xrefs, name):
    if name in xrefs: return xrefs[name]
    for key in xrefs:
        if key.startswith(name) or name.startswith(key): return xrefs[key]
    return []

def in_block(cp, block):
    if block is None: return False
    assigned = CP_BLOCK.get(cp)
    if assigned is not None: return assigned == block
    span = BLOCK_RANGE.get(block)
    return bool(span and span[0] <= cp <= span[1])

def is_noncharacter(cp):
    return (0xFDD0 <= cp <= 0xFDEF) or ((cp & 0xFFFF) in (0xFFFE, 0xFFFF))

def valid_cp(cp, block, base_start):
    if in_block(cp, block): return True
    return is_noncharacter(cp) and base_start <= cp <= base_start + 0xFF

def labels_of(page):
    d={}
    for t in page.get_texttrace():
        if fam(t['font']) not in ('ArialNarrow','UnihanInfo'): continue
        for c in t['chars']:
            ch=chr(c[0])
            if ch in '0123456789ABCDEF': d[(round(c[2][0]),round(c[2][1]))]=ch
    return d

def label_rows(labels):
    rows={}
    for (x,y),ch in labels.items(): rows.setdefault(y,[]).append((x,ch))
    for y in rows: rows[y].sort()
    return rows

def cp_of(x,y,rows):
    candidates=[(abs(ly-y),ly) for ly in rows if abs(ly-y)<=4]
    if not candidates:
        candidates=[(abs(ly-(y+15)),ly) for ly in rows if 8<=ly-y<=22]
    if not candidates: return None
    _,ly=min(candidates)
    groups=[]; cur=[]
    for cx,ch in rows[ly]:
        if cur and cx-cur[-1][0]>5: groups.append(cur); cur=[]
        cur.append((cx,ch))
    if cur: groups.append(cur)
    best=None
    for group in groups:
        text=''.join(ch for _,ch in group)
        if not text or any(ch not in '0123456789ABCDEF' for ch in text): continue
        center=sum(cx for cx,_ in group)/len(group)
        distance=abs(center-x)
        if best is None or distance<best[0]: best=(distance,text)
    if best is None: return None
    hx=best[1].replace('.','')
    try: return int(hx,16)
    except ValueError: return None

def main():
    ap=argparse.ArgumentParser()
    ap.add_argument('--block',nargs='*',default=None)
    ap.add_argument('--limit',type=int,default=0)
    ap.add_argument('--sample',type=str,default='')
    a=ap.parse_args()
    files=[]
    if a.block:
        for b in a.block: files+=glob.glob(os.path.join(PDF_DIR,b+'.pdf'))
    else: files=sorted(glob.glob(os.path.join(PDF_DIR,'U*.pdf')))
    print('processing',len(files),'PDFs')
    gmap={}; font_cache={}; unresolved=0
    for idx,fp in enumerate(files):
        base=os.path.splitext(os.path.basename(fp))[0]
        try: base_start=int(base[1:],16)
        except ValueError: continue
        pos=bisect.bisect_right(BLOCK_STARTS, base_start)
        expected_block=BLOCK_START_BY_CP[BLOCK_STARTS[pos-1]] if pos else None
        doc=pymupdf.open(fp)
        page_numbers = range(len(doc)) if len(doc)==1 else range(1,len(doc))
        for pno in page_numbers:
            page=doc[pno]
            rows=label_rows(labels_of(page))
            xrefs={}
            for f in page.get_fonts(full=True):
                xrefs.setdefault(fam(f[3]),[]).append(f[0])
            for t in page.get_texttrace():
                f=fam(t['font'])
                if f in INTERNAL: continue
                tag=CJK_REGION.get(f,'')
                block_label=BLOCK_NAME[expected_block] if expected_block is not None else ''
                if tag and 'CJK' not in block_label: continue
                sz=round(t['size'],1)
                for c in t['chars']:
                    uni,gid,x,y=c[0],c[1],c[2][0],c[2][1]
                    cp=None
                    positional = uni==0xFFFD or uni==0 or f=='SpecialsUC6' or not valid_cp(uni, expected_block, base_start)
                    if positional:
                        cp=cp_of(x,y,rows)
                        if cp is not None and not valid_cp(cp, expected_block, base_start): cp=None
                    if cp is None and uni and uni<0x110000 and uni!=0xFFFD:
                        cp=uni
                        if not valid_cp(cp, expected_block, base_start): cp=None
                    if cp is None:
                        unresolved+=1; continue
                    xlist=font_xrefs(xrefs,f)
                    if not xlist: continue
                    for xref in xlist:
                        ck=(base,xref)
                        if ck in font_cache: continue
                        try:
                            raw=doc.extract_font(xref)[3]
                            tt=TTFont(io.BytesIO(raw))
                            font_cache[ck]={'gs':tt.getGlyphSet(),'order':tt.getGlyphOrder(),'upm':tt['head'].unitsPerEm}
                        except Exception:
                            font_cache[ck]=None
                    gmap.setdefault(cp,[]).append((base,f,gid,tag,sz,xlist))
        doc.close()
        if (idx+1)%50==0: print(' ',idx+1,'/',len(files),'pdfs,',len(gmap),'cps')
    print('collected',len(gmap),'code points,',len(font_cache),'font instances,',unresolved,'unresolved')
    result={}; path_cache={}
    sample_cps={int(x,16) for x in a.sample.split(',') if x} if a.sample else set()
    for cp,e in sorted(gmap.items()):
        if not e: continue
        if not any(z[3] for z in e):
            mx=max(z[4] for z in e); e=[z for z in e if z[4]>=mx-4]
        arr=[]
        for base,f,gid,tag,sz,xlist in e:
            if len(arr)>=12: break
            for xref in xlist:
                font=font_cache.get((base,xref))
                if not font or gid>=len(font['order']): continue
                gname=font['order'][gid]
                ck=(base,xref,gid)
                if ck not in path_cache:
                    pen=SVGPathPen(font['gs'])
                    try: font['gs'][gname].draw(pen); path=pen.getCommands()
                    except Exception: path=''
                    path_cache[ck]=path
                path=path_cache[ck]
                if not path or len(path)>200000: continue
                arr.append({'p':path,'t':tag,'f':f,'u':font['upm']})
                break
        if arr: result[str(cp)]=arr
        if a.limit and len(result)>=a.limit: break
    js='window.CHART_GLYPHS='+json.dumps(result,ensure_ascii=False,separators=(',',':'))+';'
    with open(OUT,'w',encoding='utf-8') as fo: fo.write(js)
    print('wrote',len(result),'glyph entries,',os.path.getsize(OUT)//1024,'KB ->',OUT)
    for cp in [0x0000,0x0001,0x0020,0x0041,0x0300,0x11700,0x2471,0x4E00]:
        e=result.get(str(cp))
        print('  U+%04X:'%cp, [(x['f'],x['t'],len(x['p'])) for x in e[:8]] if e else None)

if __name__=='__main__': main()