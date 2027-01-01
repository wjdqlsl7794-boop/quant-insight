"""Strict local coverage audit only. No stock list or performance leaves the local database."""
from pathlib import Path
import argparse
import hashlib
import json
import re
import statistics
import math
from collections import Counter,defaultdict
import duckdb

def inspect(folder):
    manifest={x['path']:x for x in json.loads((folder/'catalog.json').read_bytes())}
    files=[]
    for year in range(2010,2027):
        path=f'gov/prices/date/{year}.parquet'
        file=folder/path.replace('/','-')
        if hashlib.sha256(file.read_bytes()).hexdigest()!=manifest[path]['lfs']['oid']:raise ValueError('CHECKSUM')
        files.append(str(file))
    db=duckdb.connect()
    db.execute("SET threads=3; SET memory_limit='1400MB'; SET preserve_insertion_order=false")
    db.read_parquet(files).create_view('all_quotes')
    db.execute("""CREATE VIEW raw AS SELECT * FROM all_quotes WHERE MKT_NM IN ('KOSPI','KOSDAQ');
        CREATE TEMP TABLE cal AS SELECT BAS_DD, row_number() OVER (ORDER BY BAS_DD) AS seq
           FROM (SELECT DISTINCT BAS_DD FROM raw);
        CREATE TEMP TABLE months AS SELECT ym,sig,lead(sig) OVER (ORDER BY ym) AS entry,
        lead(sig,2) OVER (ORDER BY ym) AS ex FROM (
           SELECT substr(BAS_DD,1,6) ym,max(seq) sig FROM cal
           WHERE substr(BAS_DD,1,6)<(SELECT max(substr(BAS_DD,1,6)) FROM cal) GROUP BY 1)""")
    diagnostics=Counter()
    counts=[]
    for year in range(2010,2027):
        # Scan a small time partition with prior and subsequent context.
        db.execute(f"""CREATE OR REPLACE TEMP TABLE q AS SELECT seq,ISU_CD code, ISU_NM nm, MKT_NM board,
                TDD_CLSPRC px, CMPPREVDD_PRC delta, FLUC_RT rt, MKTCAP cap, ACC_TRDVOL vol, ACC_TRDVAL val
                FROM raw JOIN cal USING(BAS_DD) WHERE BAS_DD BETWEEN '{year-1}1101' AND '{year+1}0229'""")
        db.execute("""CREATE OR REPLACE TEMP TABLE r AS
            SELECT *, (lag(seq) OVER w=seq-1 AND px>0 AND vol>0 AND val>0 AND abs(rt)<=30.5
            AND lag(px) OVER w=px-delta AND abs(px/(px-delta)-1-rt/100)<=.005
            AND lag(board) OVER w=board AND lag(nm) OVER w=nm) AS good
            FROM q WINDOW w AS (PARTITION BY code ORDER BY seq)""")
        db.execute(f"""CREATE OR REPLACE TEMP TABLE ranked AS
            WITH windows AS (
                SELECT *, count(*) FILTER (WHERE good) OVER w AS valid_sum,
                  avg(val) OVER trailwindow AS adv, min(px) OVER trailwindow AS lo, max(px) OVER trailwindow AS hi,
                  product(1+rt/100) OVER w AS signal
                FROM r WINDOW w AS (PARTITION BY code ORDER BY seq ROWS BETWEEN 20 PRECEDING AND CURRENT ROW),
                  trailwindow AS (PARTITION BY code ORDER BY seq ROWS BETWEEN 19 PRECEDING AND CURRENT ROW))
            SELECT m.*,code,nm,board,signal, row_number() OVER (PARTITION BY ym ORDER BY signal DESC,cap DESC,code ASC) AS pos,
                  count(*) OVER (PARTITION BY ym) AS n
            FROM windows JOIN months m ON seq=sig
            WHERE m.ym LIKE '{year}%' AND m.ex IS NOT NULL AND valid_sum=21 AND adv>=1e9 AND cap>=1e11
              AND hi>lo AND ends_with(code,'0')
              AND NOT regexp_matches(nm,'스팩|인수목적|ETF|ETN|SPAC|리츠(코크렙)?$','i')""")
        # Freeze selection first. Unknown or invalid holdings invalidate the whole leg.
        rows=db.execute("""WITH selected AS (
            SELECT *,pos<=floor(n/5) AS long_leg FROM ranked WHERE pos<=floor(n/5) OR pos>n-floor(n/5)),
            scored AS (
              SELECT s.ym,s.sig,s.entry,s.ex,s.code,s.n,s.long_leg,count(r.seq) mark_count,
                count(*) FILTER (WHERE r.good AND r.nm=s.nm AND r.board=s.board) AS usable,
                count(*) FILTER (WHERE r.seq=s.ex) AS has_exit,
                count(*) FILTER (WHERE r.seq=s.entry) AS has_entry,
                count(*) FILTER (WHERE r.vol=0 OR r.val=0) AS not_traded,
                count(*) FILTER (WHERE r.px<=0 OR r.nm<>s.nm OR r.board<>s.board
                  OR r.good IS NOT TRUE AND r.val>0 AND r.vol>0) AS discontinuity
              FROM selected s LEFT JOIN r ON r.code=s.code AND r.seq BETWEEN s.entry AND s.ex GROUP BY ALL)
            SELECT ym,sig,entry,ex,n,long_leg,count(*) k,count(distinct code) unique_n,
                sum(usable<>ex-entry+1) bad, sum(has_exit=0) AS no_exit,sum(has_entry=0) AS no_entry,
                sum(not_traded>0) AS stopped, sum(discontinuity>0) AS broken
            FROM scored GROUP BY ALL ORDER BY ym,long_leg""").fetchall()
        months=defaultdict(list)
        for ym,sig,entry,ex,n,long_leg,k,distinct,bad,no_exit,no_entry,stopped,broken in rows:
            assert sig<entry<ex and k==distinct==n//5 and 2*k<=n
            diagnostics.update(selected=k,invalid_position=bad,no_exit=no_exit,no_entry=no_entry,
                               untraded=stopped,broken=broken)
            months[ym].append(bad)
            diagnostics['long_ok' if long_leg else 'short_ok']+=int(bad==0)
            if long_leg:counts.append(n)
        for ym,bad in months.items():
            assert len(bad)==2
            diagnostics['both_ok']+=int(sum(bad)==0)
        if months:
            # Independent signal and threshold check on one month of each year.
            ym=min(months)
            sig=db.execute("SELECT sig FROM months WHERE ym=?",[ym]).fetchone()[0]
            quotes=defaultdict(list)
            for code,seq,nm,board,px,delta,rt,cap,vol,val in db.execute(
                    "SELECT code,seq,nm,board,px,delta,rt,cap,vol,val FROM q WHERE seq BETWEEN ? AND ? ORDER BY seq",[sig-21,sig]).fetchall():
                quotes[code].append((seq,nm,board,px,delta,rt,cap,vol,val))
            verified={}
            for code,q in quotes.items():
                if len(q)!=22 or q[-1][6]<1e11 or not code.endswith('0') or re.search(r'스팩|인수목적|ETF|ETN|SPAC|리츠(코크렙)?$',q[-1][1],re.I):continue
                if statistics.mean(r[8] for r in q[-20:])<1e9 or len({r[3] for r in q[-20:]})<=1:continue
                if not all(b[7]>0 and b[8]>0 and b[1:3]==a[1:3] and b[3]-b[4]==a[3] and abs(b[5])<=30.5
                          and abs(b[3]/a[3]-1-b[5]/100)<=.005 for a,b in zip(q,q[1:])):continue
                verified[code]=math.prod(1+r[5]/100 for r in q[1:])
            result=dict(db.execute("SELECT code,signal FROM ranked WHERE ym=?",[ym]).fetchall())
            assert result.keys()==verified.keys() and all(abs(result[k]-v)<1e-12 for k,v in verified.items())
            diagnostics['replicated_signals']+=len(verified)
    print(json.dumps(dict(diagnostics,signal_months=len(counts),min_eligible=min(counts),max_eligible=max(counts))))
if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument("--folder",type=Path,default=Path("data/research/gov-audit"))
    inspect(parser.parse_args().folder)
