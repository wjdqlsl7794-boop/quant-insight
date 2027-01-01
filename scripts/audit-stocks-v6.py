"""Append-only derived CFS metrics for the pinned V5 release. No network or private filing inputs.
PYTHONPATH=/path/to/duckdb python3 scripts/audit-stocks-v6.py /path/to/finance.parquet
"""
import collections
import hashlib
import json
import math
import pathlib
import sys
import duckdb

public = pathlib.Path(__file__).resolve().parent.parent / 'public'
p = pathlib.Path(sys.argv[1])
base = json.loads((public/'financial-snapshot.js').read_text().split('export const accounts=')[1])
assert base['period'] == '2026Q3'
with p.open('rb') as f:
    assert hashlib.file_digest(f, 'sha256').hexdigest() == base['sha256']
codes = {
    'ifrs-full_Assets': 'assets',
    'ifrs-full_ProfitLoss': 'income',
    'dart_OperatingIncomeLoss': 'op',
    'ifrs-full_CashFlowsFromUsedInOperatingActivities': 'cfo',
    'ifrs-full_PurchaseOfPropertyPlantAndEquipmentClassifiedAsInvestingActivities': 'ppe',
    'ifrs-full_PurchaseOfIntangibleAssetsClassifiedAsInvestingActivities': 'intangible'
}
query = """SELECT stockCode,corp_code,rcept_no,bsns_year::int,reprt_code,sj_div,account_id,
 try_cast(thstrm_amount as bigint),try_cast(thstrm_add_amount as bigint)
 FROM read_parquet(?) WHERE currency='KRW' AND fs_div='CFS'
 AND bsns_year::int BETWEEN 2025 AND 2026 AND account_id in (select unnest(?))"""
books = collections.defaultdict(lambda: collections.defaultdict(set))
for code,corp,no,y,report,stmt,account,current,ytd in duckdb.execute(query,[str(p),list(codes)]).fetchall():
    t = (y-2025)*4 + {'11013':1,'11012':2,'11014':3,'11011':4}.get(report,-10)
    if not 3 <= t <= 7 or code not in base['rows'] or not no: continue
    k = codes[account]
    if k == 'assets' and stmt != 'BS': continue
    if k in ('cfo','ppe','intangible') and stmt != 'CF': continue
    if k in ('income','op'):
        if stmt not in ('IS','CIS'): continue
        x = current if t==4 or t==5 and ytd is None else ytd
    else: x = current
    if x is None: continue
    b = books[code]
    b[t,k].add(x)
    b[t,'receipt'].add(no)
    b['issuer'].add(corp)
    if k in ('income','op') and t!=4 and current is not None:
        b[t,k+'_quarter'].add(current)

out = {}
for code,b in sorted(books.items()):
    def one(t,k):
        s = b[t,k]
        return next(iter(s)) if len(s)==1 else None
    stamp,receipt = base['rows'][code][:2]
    receipts = [one(t,'receipt') for t in range(3,8)]
    if len(b['issuer']) != 1 or None in receipts or receipts[-1] != receipt: continue
    if any(no[:8] > stamp or no[:8] < start for no,start in zip(receipts,
           ['20251001','20260101','20260401','20260701','20261001'])): continue
    def ttm(k):
        v = [one(t,k) for t in range(3,8)]
        if None in v: return None
        quarters = [v[1]-v[0],v[2],v[3]-v[2],v[4]-v[3]]
        for t,x in enumerate(quarters,4):
            actual = one(t,k+'_quarter')
            if actual is not None and abs(x-actual)>max(1000,abs(actual)*1e-5): return None
        if k in ('ppe','intangible') and min(v+quarters)<0: return None
        assert sum(quarters) == v[4]+v[1]-v[0]
        return sum(quarters)
    a0,a1 = one(3,'assets'),one(7,'assets')
    if not a0 or not a1 or min(a0,a1)<=0: continue
    mean_assets = (a0+a1)/2
    def scaled(k):
        x = ttm(k)
        return round(x/mean_assets,9) if x is not None else None
    flows = [ttm(k) for k in ('cfo','ppe','intangible')]
    fcf = flows[0]-flows[1]-flows[2] if None not in flows else None
    if fcf is not None:
        assert scaled('cfo') == base['rows'][code][8] and abs(fcf) < 2**53
    values = [scaled('income'),scaled('op'),fcf]
    if any(x is not None for x in values): out[code] = values
assert len(out)>1000
data = dict(period=base['period'],sha256=base['sha256'],rows=out)
content = '// Open DART via dartlab CC BY 4.0, https://huggingface.co/datasets/eddmpython/dartlab-data\n'
content += 'export const supplemental='+json.dumps(data,separators=(',',':'),allow_nan=False)+'\n'
tmp = (public/'financial-v6.js').with_suffix('.tmp')
tmp.write_text(content)
tmp.replace(public/'financial-v6.js')
print(len(out),[sum(r[i] is not None for r in out.values()) for i in range(3)])
for name in ('091700','033160','033240','213420'): print(name,out.get(name))
