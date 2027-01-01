"""Independent Value rank reconstruction from public tape, filings, pinned account and sector releases.
Usage python3 scripts/check-stocks-v6.py prices.json filings.json stock-audit.json
"""
import json
import math
import pathlib
import re
import statistics
import sys

public=pathlib.Path(__file__).resolve().parent.parent/'public'
days,updates,report=[json.loads(pathlib.Path(x).read_text()) for x in sys.argv[1:]]
days=days['days']
signal=days[-2]['date']
assert report['signal']==signal
sliced=[{s['code']:s for s in d['stocks']} for d in days[:-1]]
raw=sliced[-1]
def module(name,variable):
    return json.loads((public/name).read_text().split('export const '+variable+'=')[1])
cfs=module('financial-snapshot.js','accounts')
assert cfs['period']=='2026Q3'
industry={}
for d,_,_,changes in module('sector-data.js','releases'):
    if d<signal: industry.update(changes)
groups={}
for name,prefix in re.findall(r"'([^']+)':\[([0-9,']+)\]",(public/'sector-map.js').read_text()):
    groups.update((p,name) for p in re.findall(r"'(\d+)'",prefix))
preferred={c[:5] for c,s in raw.items() if not c.endswith('0') and re.search(r'우[BC]?$|우선주|전환우',s['name'])}
market={}
sector={}
for c,s in raw.items():
    if not c.endswith('0') or re.search('리츠|스팩|인수목적|ETF|ETN|SPAC',s['name'],re.I) or c not in cfs['rows']:continue
    ksic=industry.get(c)
    if not ksic or ksic[0]!=('Y' if s['market']=='KOSPI' else 'K'):continue
    group=groups.get(ksic[1:4],groups.get(ksic[1:3]))
    if not group or group in ('금융·보험','부동산'):continue
    cap=s['cap']
    if cap<1e11 or s['value']<=0 or s['close']<=0:continue
    observations=[d.get(c) for d in sliced[-20:]]
    if not all(r and r['value'] is not None for r in observations):continue
    if statistics.mean(r['value'] for r in observations)<1e9:continue
    if sum(r['value']>0 and r['close']>0 for r in observations)<19:continue
    if len({r['close'] for r in observations})==1:continue
    if any(abs(r['rate'])>30.5 or p and p['close']>0 and abs(r['close']/p['close']-1-r['rate']/100)>.005
           for r,p in zip(observations,[d.get(c) for d in sliced[-21:-1]])):continue
    date,receipt,equity,profit=cfs['rows'][c][:4]
    if date>=signal.replace('-','') or equity<=0 or not profit or profit<=0 or c[:5] in preferred:continue
    if any(r['code']==c and r['filed']<signal and r['revision'] and r['basis']=='연결' and
           r['period']=='2026.09' and r['receipt']>receipt for r in updates['rows']):continue
    market[c]=(equity/cap,profit/cap)
    if group=='전자부품':sector[c]=market[c]
def standardized(xs,clip):
    if clip:
        ordered=sorted(xs.values())
        k=len(xs)//100
        xs={code:min(ordered[-k-1],max(ordered[k],x)) for code,x in xs.items()}
    mu=statistics.mean(xs.values())
    std=statistics.pstdev(xs.values())
    return {code:(x-mu)/std for code,x in xs.items()}
for i,(key,group) in enumerate([('market',market),('sector',sector)]):
    assert len(group)==report[key]['eligible']
    bp,ep=[standardized({c:x[j] for c,x in group.items()},True) for j in (0,1)]
    composite={c:(bp[c]+ep[c])/2 for c in group}
    z=standardized(composite,False)
    order=sorted(group,key=lambda c:(-composite[c],-raw[c]['cap'],c))
    q={c:1+math.floor((j+.5)*5/len(order)) for j,c in enumerate(order)}
    assert [list(q.values()).count(j) for j in range(1,6)]==report[key]['counts']
    for r in report['examples']:
        c=r['code']
        if c not in group:
            if not i: assert not r['v6'][0]
            continue
        assert r['v6'][i]==1+order.index(c) and r['q'][i]==q[c]
        if not i:
            for lhs,rhs in [(r['pbr'],1/group[c][0]),(r['per'],1/group[c][1]),(r['z']['bp'],bp[c]),(r['z']['ep'],ep[c]),
                            (r['raw'],composite[c]),(r['score'],z[c])]:
                assert abs(lhs-rhs)<1e-10
    print(key,len(order),report[key]['counts'],'examples, ratios and ranks matched')
