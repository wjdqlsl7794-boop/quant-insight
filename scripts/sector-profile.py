"""Update the QuantPort sector ledger from filed DART company profiles.
Python 3.12, duckdb==2.0.1. Run from the project root. No token or account.
Keep the cache private and outside the repository. --output writes JSON only.
"""
import argparse
import concurrent.futures
import datetime
import hashlib
import html
import json
from pathlib import Path
import re
import tempfile
import time
import urllib.error
import urllib.request
import duckdb

BASE = "https://huggingface.co/datasets/eddmpython/dartlab-data"
API = "https://huggingface.co/api/datasets/eddmpython/dartlab-data/tree/"
FILE = "dart/scan/corpProfile.parquet"
BUNDLE = Path("public/sector-data.js")
PREFIX = "// 금융감독원 Open DART 기업개황 · dartlab (CC BY 4.0) · QuantPort 업종 변경분\nexport const releases="
AUDIT_HASH = "fb3765991f33c332ba45e7cf3e7c06730b7143ada5c7305115c934273d2eb12d"
KST = datetime.timezone(datetime.timedelta(hours=9))
TODAY = datetime.datetime.now(KST).date().isoformat()


def compact(data):
    return json.dumps(data, separators=(',', ':'))


def check(ok, reason):
    if not ok:
        raise ValueError(reason)


def remote(url, limit):
    for trial in range(3):
        try:
            with urllib.request.urlopen(url, timeout=24) as stream:
                check(stream.url.startswith('https://'), "Non HTTPS data")
                data = stream.read(limit+1)
                check(len(data)<=limit, "Unexpected feed size")
                return data
        except (urllib.error.URLError,TimeoutError) as exc:
            if trial==2 or getattr(exc,'code',500)<500:
                raise ValueError("Sector provider unavailable") from None
            time.sleep(2**trial)


def release_day(timestamp):
    return datetime.datetime.fromisoformat(timestamp).astimezone(KST).date().isoformat()


def history():
    page=html.unescape(remote(BASE+"/commits/main/"+FILE,2500000).decode())
    readme=remote(BASE+"/resolve/main/README.md",50000).decode()
    check(re.search(r'license:\s*cc-by-4\.0\b',readme), "License changed")
    pattern=r'\{"date":"(20\d\d-[0-9-]{5}T[0-9.:]+Z)","verified":"([^"]+)".{0,640}?"commit":\{"id":"([0-9a-f]{40})'
    latest={}
    previous=''
    for stamp,verified,revision in re.findall(pattern,page):
        release=release_day(stamp)
        if release<'2026-10-30':
            break
        check(verified=='verified',"Upstream commit signature is not marked verified")
        check((not previous or previous>stamp) and release<=TODAY,"Review commit chronology")
        latest.setdefault(release,revision)
        previous=stamp
    check(latest,"No releases")
    return latest


def archive(cache,day,rev):
    for delay in (0,3,8):
        if delay:
            time.sleep(delay)
        files=json.loads(remote(API+rev+'/dart/scan?expand=true',300000))
        entry,=[x for x in files if x['path']==FILE]
        status=entry['securityFileStatus']['status']
        if status not in ('pending','queued','scanning','unscanned','unknown'):
            break
    last=entry['lastCommit']
    check(last['id']==rev and release_day(last['date'])==day,"Unconfirmed commit metadata")
    check(entry['securityFileStatus']['status']=='safe',"File status requires review")
    target=cache/("sector-"+rev+".parquet")
    check(not target.is_symlink(), "Untrusted path")
    binary=target.read_bytes() if target.exists() else remote(BASE+"/resolve/"+rev+"/"+FILE,1024*1024)
    digest=hashlib.sha256(binary).hexdigest()
    check(len(binary)==entry['lfs']['size'] and digest==entry['lfs']['oid'],"LFS checksum mismatch")
    check(binary.startswith(b'PAR1') and binary.endswith(b'PAR1'),"Not parquet")
    if not target.exists():
        target.write_bytes(binary)
    return digest,target


def classify(path):
    config={'allow_unsigned_extensions':False,'autoinstall_known_extensions':False,
            'autoload_known_extensions':False,'threads':1,'memory_limit':'128MB','max_temp_directory_size':'0B'}
    with duckdb.connect(':memory:',config=config) as db:
        db.execute("SET allowed_paths = ?",[[str(path.resolve())]])
        db.execute("SET enable_external_access = false")
        db.execute("SET lock_configuration = true")
        records=db.execute("""SELECT stockCode,corp_cls,induty_code FROM read_parquet(?)
            WHERE corp_cls IN ('Y','K') ORDER BY stockCode LIMIT 3501""",[str(path.resolve())]).fetchall()
    now={}
    for code,market,industry in records:
        check(re.fullmatch('[A-Z0-9]{6}',code) and code not in now,"Code or duplicate")
        if re.fullmatch('[0-9]{2,5}',industry or ''):
            now[code]=market+industry
    check(2300<=len(now)<=3500,"Provider coverage")
    return now


def validate(ledger):
    check(type(ledger) is list and 24<=len(ledger)<=500,"Ledger length")
    check(hashlib.sha256(compact(ledger[:24]).encode()).hexdigest()==AUDIT_HASH,"Baseline changed")
    check(len(compact(ledger))<=200000,"Ledger size")
    prev,seen,last={},set(),''
    for day,rev,sha,items in ledger:
        check(datetime.date.fromisoformat(day).isoformat()==day and last<day<=TODAY,"Invalid date")
        check(re.fullmatch('[0-9a-f]{40}',rev) and rev not in seen,"Invalid revision")
        check(re.fullmatch('[0-9a-f]{64}',sha),"Invalid hash")
        check(type(items) is list and (not prev or len(items)<=100),"Unexpected change volume")
        seen.add(rev)
        last=day
        first=''
        for code,value in items:
            check(re.fullmatch('[A-Z0-9]{6}',code) and code>first and prev.get(code)!=value,"Invalid delta")
            first=code
            if value is None:
                del prev[code]
            else:
                check(re.fullmatch('[KY][0-9]{2,5}',value),"Invalid classification")
                prev[code]=value
        check(2300<=len(prev)<=3500,"Corrupt release")
    return prev


def refresh(args):
    check(BUNDLE.read_text().startswith(PREFIX),"Unknown module")
    baseline=json.loads(BUNDLE.read_text()[len(PREFIX):])
    validate(baseline)
    ledger=json.loads(args.prior.read_text()) if args.prior else baseline[:]
    check(ledger[:len(baseline)]==baseline,"Incoming snapshot diverges from bundled evidence")
    prev=validate(ledger)
    sources=history()
    check(sources.get(ledger[-1][0])==ledger[-1][1],"Unverified gap or rollback")
    known={row[0]:row[1] for row in ledger}
    check(all(known.get(day)==rev for day,rev in sources.items() if day<=ledger[-1][0]),"Review changed revision")
    jobs=[t for t in sorted(sources.items()) if t[0]>ledger[-1][0]]
    check(len(jobs)<=15,"Review delayed publication")
    if args.audit:
        # Reproduce archived deltas from authenticated source files.
        prev={}
        def verify(row):
            day,rev,sha,_=row
            digest,target=archive(args.cache,day,rev)
            check(sha==digest,"Archive changed")
            return target
        with concurrent.futures.ThreadPoolExecutor(3) as pool:
            for (day,_,_,items),target in zip(ledger,pool.map(verify,ledger)):
                for code,value in items:
                    if value:prev[code]=value
                    else:del prev[code]
                check(classify(target)==prev,"Mismatched sector snapshot")
                print('verified',day,flush=True)
    for day,rev in jobs:
        sha,target=archive(args.cache,day,rev)
        now=classify(target)
        delta=[[code,now.get(code)] for code in sorted(prev.keys()|now.keys()) if prev.get(code)!=now.get(code)]
        ledger.append([day,rev,sha,delta])
        print(day,len(now),len(delta),flush=True)
        prev=now
    validate(ledger)
    dst=args.output or BUNDLE
    if args.output:
        check(dst.suffix=='.json',"Expected JSON destination")
    if args.output or jobs:
        with tempfile.NamedTemporaryFile('w',dir=dst.parent,delete=False) as f:
            f.write(('' if args.output else PREFIX)+compact(ledger)+'\n')
        Path(f.name).replace(dst)
    print("sector",ledger[-1][0],len(ledger),"releases",len(jobs),"new")


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('cache',type=Path)
    parser.add_argument('--prior',type=Path)
    parser.add_argument('--output',type=Path)
    parser.add_argument('--audit',action='store_true')
    args=parser.parse_args()
    args.cache.mkdir(exist_ok=True,parents=True)
    refresh(args)
