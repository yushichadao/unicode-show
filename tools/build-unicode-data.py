# -*- coding: utf-8 -*-
"""Build compact Unicode 18.0 dataset with interned dictionaries."""
import os, json, bisect
ROOT=os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
UCD=os.path.join(ROOT,'18.0.0','ucd')
def read(name):
    with open(os.path.join(UCD,name),encoding='utf-8-sig') as f:
        return [l.split('#')[0].strip() for l in f if l.strip() and not l.startswith('#')]
def parse_ranges(lines):
    out=[]
    for line in lines:
        if not line.strip(): continue
        p=[x.strip() for x in line.split(';')]
        if '..' in p[0]:
            a,b=p[0].split('..'); out.append((int(a,16),int(b,16),p[1]))
        else:
            cp=int(p[0],16); out.append((cp,cp,p[1]))
    out.sort()
    return out
blocks=parse_ranges(read('Blocks.txt'))
ages=parse_ranges(read('DerivedAge.txt'))
scripts=parse_ranges(read('Scripts.txt'))
eaws=parse_ranges(read('EastAsianWidth.txt'))
starts={'block':[x[0] for x in blocks],'age':[x[0] for x in ages],'script':[x[0] for x in scripts],'eaw':[x[0] for x in eaws]}
def lookup(cp,rs,st,default=''):
    i=bisect.bisect_right(st,cp)-1
    if i>=0 and rs[i][0]<=cp<=rs[i][1]: return rs[i][2]
    return default
ud=[l for l in read('UnicodeData.txt') if l.strip()]
records=[]; pending=None
for line in ud:
    f=line.split(';'); cp=int(f[0],16)
    if f[1].endswith(', First>'):
        pending=[cp,f]; continue
    if f[1].endswith(', Last>') and pending:
        st,pf=pending; base=pf[1].replace(', First>','')
        for c in range(st,cp+1): records.append((c,base,*pf[2:]))
        pending=None; continue
    records.append((cp,*f[1:]))
print('records',len(records))
# intern strings
intern={}
def I(s):
    if not s: return 0
    if s not in intern: intern[s]=len(intern)+1
    return intern[s]
rows=[]
for r in records:
    cp=r[0]; f=list(r[1:])+['']*15
    name=f[0]; cat=f[1]; ccc=f[2]; bidi=f[3]; decomp=f[4]
    num=f[5] or f[6] or f[7]; mirror=f[8]; upper=f[11]; lower=f[12]
    blk=block=I(lookup(cp,blocks,starts['block']))
    scr=I(lookup(cp,scripts,starts['script']))
    age=I(lookup(cp,ages,starts['age']))
    ew=I(lookup(cp,eaws,starts['eaw']))
    # name: keep short generic as-is, intern full names; CJK range name is generic
    rows.append([cp,I(name),I(cat),blk,scr,age,I(bidi),ew,I(ccc),I(decomp),I(num),I(upper),I(lower),I(mirror)])
# string table
block_ranges=[[b[0],b[1],I(b[2])] for b in blocks]
rev=['']*(len(intern)+1)
for s,i in intern.items(): rev[i]=s
result={'S':rev,'D':rows,'B':block_ranges}
js='window.UCDATA='+json.dumps(result,ensure_ascii=False,separators=(',',':'))+';'
open(os.path.join(ROOT,'unicode-data.js'),'w',encoding='utf-8').write(js)
print('wrote',len(rows),'chars,',len(intern),'strings,',len(js)//1024//1024,'MB')
print('strings sample',rev[1:15])
