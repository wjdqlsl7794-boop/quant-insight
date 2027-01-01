"""Local CC-BY Dartlab OpenDART transform. Only a derived quarterly cross section can be exported.
Usage python3 scripts/financial-v5.py path/to/dart/scan/finance.parquet 2026Q3
"""
import duckdb, sys, datetime, json, collections, pathlib, re, math
from hashlib import sha256
source=pathlib.Path(sys.argv[1])
m=re.fullmatch(r'(20\d\d)Q([1-4])',sys.argv[2])
year,quarter=map(int,m.groups())
end=year*4+quarter-1
accounts={
 'ifrs-full_Revenue':'rev','dart_OperatingIncomeLoss':'op',
 'ifrs-full_ProfitLossAttributableToOwnersOfParent':'net','ifrs-full_Assets':'assets',
 'ifrs-full_EquityAttributableToOwnersOfParent':'equity','ifrs-full_Equity':'total',
 'ifrs-full_Liabilities':'debt','ifrs-full_CashFlowsFromUsedInOperatingActivities':'cfo'}
query="""SELECT stockCode,corp_code,rcept_no,bsns_year::int,reprt_code,sj_div,account_id,
 try_cast(thstrm_amount as bigint),try_cast(thstrm_add_amount as bigint)
 FROM read_parquet(?) WHERE currency='KRW' AND fs_div='CFS' AND sj_div in ('BS','IS','CIS','CF')
 AND bsns_year::int BETWEEN ? AND ? AND account_id in (select unnest(?))"""
data=collections.defaultdict(lambda:collections.defaultdict(lambda:collections.defaultdict(set)))
issuers=collections.defaultdict(set)
for code,corp,no,y,k,stmt,key,amount,ytd in duckdb.execute(query,[str(source),year-3,year,list(accounts)]).fetchall():
 q={'11013':1,'11012':2,'11014':3,'11011':4}.get(k)
 if not q or not re.fullmatch(r'[0-9A-Z]{6}',code or '') or not re.fullmatch(r'20\d{12}',no or ''):continue
 t=y*4+q-1
 if t>end:continue
 # Exclude non-calendar and future-period filings. Restatements delay the entire dependent metric.
 try:dt=datetime.date.fromisoformat(no[:8])
 except ValueError:continue
 if dt<datetime.date(y+(q==4),q*3%12+1,1):continue
 a=accounts[key]
 if stmt=='CF' and a!='cfo' or stmt=='BS' and a not in ['assets','total','debt','equity']:continue
 if a in ['net','rev','op']:
  if stmt not in ['IS','CIS']:continue
  n=amount if q==4 else ytd
  if q==1 and n is None:n=amount
 else:n=amount
 if n is None:continue
 issuers[code].add(corp)
 r=data[code][t]
 r['receipt'].add(no)
 r[a].add(n)
 if q!=4 and a in ['net','rev','op'] and amount is not None:r[a+'_q'].add(amount)

def one(v):return next(iter(v)) if len(v)==1 else None
rows={}
for code,period in sorted(data.items()):
 if len(issuers[code])!=1 or not period.get(end):continue
 used=set()
 def get(t,a):
  z=period.get(t,{})
  v=one(z.get(a,()))
  no=one(z.get('receipt',()))
  if v is None or not no:return None
  used.add(no)
  return v
 def ttm(t,a):
  s=0
  for j in range(t-3,t+1):
   v=get(j,a)
   base=get(j-1,a) if j%4 else 0
   if v is None or base is None:return None
   diff=v-base
   stated=one(period[j].get(a+'_q',()))
   if stated is not None and abs(diff-stated)>max(1000,abs(stated)*1e-5):return None
   s+=diff
  return s
 A,E,P,D,T=get(end,'assets'),get(end,'equity'),get(end-4,'equity'),get(end,'debt'),get(end,'total')
 prior=get(end-4,'assets')
 rec=get(end,'receipt')
 if not rec or not A or A<=0 or not E or E<=0 or not T or T<=0 or D is None or D<0 or abs(A-T-D)>max(1000,A*1e-6):continue
 revenue,op,profit,cfo=[ttm(end,a) for a in ['rev','op','net','cfo']]
 oldrev,oldop=ttm(end-4,'rev'),ttm(end-4,'op')
 def ratio(a,b,sub=0):
  return round(a/b-sub,9) if a is not None and b and b>0 else None
 def mean(a,b):return (a+b)/2 if b and b>0 else None
 status=None if op is None or oldop is None else ('흑자전환' if oldop<=0<op else '적자축소' if oldop<op<=0 else '적자확대' if op<oldop<=0 else '흑자성장' if op>oldop>0 else '흑자감소' if oldop>op>0 else '적자전환' if op<=0<oldop else '변동 없음')
 rows[code]=[max(used)[:8],rec,E,profit,ratio(revenue,oldrev,1),ratio(op,oldop,1) if op and op>0 else None,
  ratio(profit,mean(E,P)),ratio(op,revenue),ratio(cfo,mean(A,prior)),ratio(A,prior,1),ratio(D,T),status]
assert len(rows)>1000
result=dict(source='OpenDART · dartlab CC BY 4.0',period=sys.argv[2],sha256=sha256(source.read_bytes()).hexdigest(),rows=rows)
path=pathlib.Path('public/financial-snapshot.js')
tmp=path.with_suffix('.tmp')
tmp.write_text('// Derived from https://huggingface.co/datasets/eddmpython/dartlab-data (CC BY 4.0), Open DART.\nexport const accounts='+json.dumps(result,ensure_ascii=False,separators=(',',':'))+'\n')
tmp.replace(path)
print(len(rows), {key:sum(row[i] is not None for row in rows.values()) for i,key in enumerate(['date','receipt','equity','net','sales','op','roe','margin','cfo','ag','debt','status'])},rows.get('005930'))
