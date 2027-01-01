"""Private only, no web exports. Audit Dartlab annual price shards against SQL.
Usage: python scripts/universe-history.py --fetch (requires duckdb).
Uses only government-prefix annual shards. Legacy source rights are unresolved.
"""
import argparse
import datetime
import hashlib
import json
import os
from pathlib import Path
import sqlite3
import time
import urllib.request
from urllib.error import HTTPError
import duckdb

BASE = "https://huggingface.co/"
DATASET = "datasets/eddmpython/dartlab-data/"
REVIEWED = "CC BY 4.0 compilation / mixed legacy rights / local review only"

def get(path):
    for i in range(3):
        try:
            with urllib.request.urlopen(BASE + path, timeout=60) as response:
                return response.read(32_000_000)
        except HTTPError as e:
            if e.code < 500 or i == 2: raise
        except (OSError, TimeoutError):
            if i == 2: raise
        time.sleep(2 ** i)

def fetch(folder):
    folder.mkdir(exist_ok=True, parents=True)
    catalog = []
    card = get(DATASET + "raw/main/README.md").decode("utf8")
    if "license: cc-by-4.0" not in card: raise ValueError("LICENSE_REVIEW")
    for field in ["prices","indices"]:
        info = json.loads(get("api/" + DATASET + "tree/main/gov/" + field + "/date"))
        for f in info:
            if f["path"] not in {f"gov/{field}/date/{year}.parquet" for year in range(2010, 2027)}:
                continue
            target = folder / f["path"].replace("/", "-")
            catalog.append(f)
            if target.exists() and hashlib.sha256(target.read_bytes()).hexdigest() == f["lfs"]["oid"]:
                continue
            data = get(DATASET + "resolve/main/" + f["path"])
            if len(data) != f["size"] or hashlib.sha256(data).hexdigest() != f["lfs"]["oid"]:
                raise ValueError("CHECKSUM")
            if target.exists():
                # Keep prior versions for reproducibility. No destructive rewrite of the old shard.
                target.rename(target.with_suffix("." + hashlib.sha256(target.read_bytes()).hexdigest() + ".old"))
            tmp = target.with_suffix(".part")
            tmp.write_bytes(data)
            tmp.replace(target)
            time.sleep(.25)
    dest = folder / "catalog.json"
    tmp = dest.with_suffix(".part")
    tmp.write_text(json.dumps(catalog), encoding="utf8")
    tmp.replace(dest)

def run(folder, out):
    catalog = {x["path"]:x for x in json.loads((folder/"catalog.json").read_bytes())}
    db = duckdb.connect()
    db.execute("SET threads=3; SET memory_limit='1GB'")
    manifest = {}
    for field in ["prices","indices"]:
        paths = []
        for year in range(2010, 2027):
            key = f"gov/{field}/date/{year}.parquet"
            f = folder/key.replace("/", "-")
            digest = hashlib.sha256(f.read_bytes()).hexdigest()
            if catalog[key]["lfs"]["oid"] != digest: raise ValueError("CHECKSUM")
            paths.append(str(f))
            manifest[key] = digest
        db.read_parquet(paths).create_view("raw_" + field)
    db.execute("""CREATE VIEW p AS SELECT * FROM raw_prices WHERE MKT_NM IN ('KOSPI','KOSDAQ');
        CREATE VIEW idx AS SELECT BAS_DD, CLSPRC_IDX FROM raw_indices WHERE IDX_CLSS='KOSPI' AND IDX_NM='코스피';
        CREATE TEMP TABLE ends AS SELECT substr(BAS_DD,1,6) AS ym, max(BAS_DD) AS BAS_DD FROM p
           GROUP BY 1 HAVING ym < (SELECT max(substr(BAS_DD,1,6)) FROM p);
        CREATE TEMP TABLE snapshots AS SELECT ym, p.BAS_DD, ISU_CD, ISU_NM, MKT_NM, TDD_CLSPRC, MKTCAP,
          LIST_SHRS, ACC_TRDVOL, ACC_TRDVAL FROM p JOIN ends USING(BAS_DD);""")
    def one(sql): return db.execute(sql).fetchone()[0]
    def many(sql): return db.execute(sql).fetchall()
    metrics = {
        "invalid": one("""SELECT count(*) FROM p WHERE NOT regexp_full_match(ISU_CD, '[A-Z0-9]{6}')
            OR try_strptime(BAS_DD,'%Y%m%d') IS NULL OR TDD_CLSPRC<=0 OR LIST_SHRS<=0
            OR MKTCAP!=TDD_CLSPRC*LIST_SHRS OR ACC_TRDVOL<0 OR ACC_TRDVAL<0
            OR coalesce(ISU_NM,'')='' OR coalesce(ISU_CD,'')=''
            OR MKTCAP IS NULL OR TDD_CLSPRC IS NULL OR LIST_SHRS IS NULL OR ACC_TRDVOL IS NULL OR ACC_TRDVAL IS NULL"""),
        "duplicate": one("SELECT count(*) FROM (SELECT BAS_DD,ISU_CD FROM p GROUP BY ALL HAVING count(*)>1)"),
        "duplicateIndex": one("SELECT count(*)-count(distinct BAS_DD) FROM idx"),
        "daily": many("""SELECT min(BAS_DD),max(BAS_DD),count(*),count(distinct BAS_DD),count(distinct ISU_CD),
                          sum(ACC_TRDVOL=0) FROM p""")[0],
        "annual": many("""SELECT substr(BAS_DD,1,4),count(distinct BAS_DD),count(*),count(distinct ISU_CD)
                           FROM p GROUP BY 1 ORDER BY 1"""),
        "monthEnd": many("""SELECT min(BAS_DD),max(BAS_DD),count(*),count(distinct BAS_DD),count(distinct ISU_CD)
                            FROM snapshots""")[0],
        "monthCoverage": many("SELECT min(n),max(n) FROM (SELECT ym,count(*) n FROM snapshots GROUP BY ym)")[0],
        "index": many("SELECT min(BAS_DD),max(BAS_DD),count(*),count(distinct BAS_DD) FROM idx")[0],
        "indexMissing": [r[0] for r in many("SELECT DISTINCT BAS_DD FROM p EXCEPT SELECT BAS_DD FROM idx ORDER BY 1")],
        "notInLast": one("""SELECT count(*) FROM (SELECT DISTINCT ISU_CD FROM p EXCEPT
                           SELECT ISU_CD FROM p WHERE BAS_DD=(SELECT max(BAS_DD) FROM p))"""),
        "missingLastSession": one("""SELECT count(*) FROM snapshots ANTI JOIN
          (SELECT ISU_CD FROM p WHERE BAS_DD=(SELECT max(BAS_DD) FROM p)) l USING(ISU_CD)""")
    }
    if any(metrics[k] for k in ["invalid","duplicate","duplicateIndex"]):
        raise ValueError({k:metrics[k] for k in ["invalid","duplicate","duplicateIndex"]})
    with sqlite3.connect((out/"history.sqlite").resolve().as_uri()+"?mode=ro", uri=True) as old:
        db.execute("CREATE TABLE old_index(BAS_DD VARCHAR, kospi DOUBLE)")
        db.executemany("INSERT INTO old_index VALUES (?,?)", old.execute("SELECT replace(day,'-',''),kospi FROM trading_calendar").fetchall())
    db.execute("CREATE TEMP TABLE dates AS SELECT DISTINCT BAS_DD FROM p")
    metrics["indexOverlap"] = many("""SELECT count(*),sum(CLSPRC_IDX IS NULL),sum(abs(kospi-CLSPRC_IDX)>.00001),
      max(abs(kospi-CLSPRC_IDX)) FROM old_index o LEFT JOIN idx USING(BAS_DD) WHERE o.BAS_DD BETWEEN
      (SELECT min(BAS_DD) FROM p) AND (SELECT max(BAS_DD) FROM p)""")[0]
    metrics["sessionsMissing"] = [r[0] for r in many("""SELECT BAS_DD FROM old_index ANTI JOIN dates USING(BAS_DD)
      WHERE BAS_DD < (SELECT max(BAS_DD) FROM p) ORDER BY 1""")]
    with sqlite3.connect((out/"universe-v5.sqlite").resolve().as_uri()+"?mode=ro", uri=True) as old:
        db.execute("CREATE TABLE aik(BAS_DD VARCHAR,ISU_CD VARCHAR,cap BIGINT,px BIGINT,volume BIGINT,traded BIGINT)")
        db.executemany("INSERT INTO aik VALUES (?,?,?,?,?,?)", old.execute(
            "SELECT replace(day,'-',''),code,cap,close,volume,traded FROM current_v5").fetchall())
    metrics["priceOverlap"] = many("""SELECT count(distinct a.BAS_DD),count(*),sum(p.ISU_CD IS NULL),
        sum(cap!=MKTCAP),sum(px!=TDD_CLSPRC),sum(volume!=ACC_TRDVOL),sum(traded!=ACC_TRDVAL)
        FROM aik a JOIN dates USING(BAS_DD) LEFT JOIN p USING(BAS_DD,ISU_CD)""")[0]
    version = hashlib.sha256(json.dumps(manifest,sort_keys=True).encode()).hexdigest()
    with sqlite3.connect(out/"universe-history.sqlite") as result:
        result.execute("""CREATE TABLE IF NOT EXISTS vintages(version TEXT PRIMARY KEY, observed TEXT, manifest TEXT,
            license TEXT, audit TEXT)""")
        result.execute("""CREATE TABLE IF NOT EXISTS month_ends(version TEXT, ym TEXT, day TEXT,
            code TEXT, name TEXT, market TEXT, close INTEGER, cap INTEGER, shares INTEGER, volume INTEGER, traded INTEGER,
            PRIMARY KEY(version,ym,code)) WITHOUT ROWID""")
        if not result.execute("SELECT 1 FROM vintages WHERE version=?", (version,)).fetchone():
            result.execute("INSERT INTO vintages VALUES(?,?,?,?,?)",
               (version,datetime.datetime.now(datetime.timezone.utc).isoformat(),json.dumps(manifest),REVIEWED,json.dumps(metrics)))
            cursor = db.execute("SELECT * FROM snapshots ORDER BY ym,ISU_CD")
            while rows := cursor.fetchmany(10_000):
                result.executemany("INSERT INTO month_ends VALUES(?,?,?,?,?,?,?,?,?,?,?)", ((version,*r) for r in rows))
        if result.execute("SELECT count(*) FROM month_ends WHERE version=?",(version,)).fetchone()[0]!=metrics["monthEnd"][2]:
            raise ValueError("INCOMPLETE_VERSION")
    print(json.dumps(dict(version=version,**metrics),ensure_ascii=False))
if __name__=="__main__":
    os.umask(0o077)
    parser=argparse.ArgumentParser()
    parser.add_argument("--fetch",action="store_true")
    parser.add_argument("--folder",type=Path,default=Path("data/research/gov-audit"))
    parser.add_argument("--out",type=Path,default=Path("data/research"))
    args=parser.parse_args()
    if args.fetch: fetch(args.folder)
    run(args.folder,args.out)
