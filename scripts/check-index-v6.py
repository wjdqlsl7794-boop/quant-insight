"""Independent December 2026 audit. No Node imports or writes to the ledger."""
import json
import math
from pathlib import Path
import re
import sqlite3
import sys

root = Path(__file__).resolve().parents[1]
db = sqlite3.connect(Path(sys.argv[1]).resolve().as_uri() + '?mode=ro', uri=True)
db.row_factory = sqlite3.Row
raw = json.loads(Path(sys.argv[2]).read_text())['days']
dates = [d['date'] for d in raw]
assert dates[20] == '2026-12-15' and dates[-1] == '2026-12-29'
prices = [{s['code']: s for s in d['stocks']} for d in raw]
releases = json.loads((root / 'public' / 'sector-data.js').read_text().split('export const releases=')[1])
codes = {}
for when, _, _, updates in releases:
    if when < dates[20]:
        codes.update(updates)


def eligible(s):
    code, name = s['code'], s['name']
    if not code.endswith('0') or re.search('스팩|인수목적|ETF|ETN|SPAC|리츠(코크렙)?$', name, re.I):
        return False
    if name.endswith('인프라') and (codes.get(code) or '')[1:].startswith('642'):
        return False
    if s['cap'] < 100_000_000_000 or not s['value'] or not s['close']:
        return False
    quotes = [p.get(code) for p in prices[1:21]]
    if any(not q or q['value'] is None for q in quotes):
        return False
    if sum(q['value'] > 0 and q['close'] > 0 for q in quotes) < 19:
        return False
    if sum(q['value'] for q in quotes) < 20_000_000_000 or len({q['close'] for q in quotes}) == 1:
        return False
    for i, q in enumerate(quotes):
        prev = prices[i].get(code)
        if abs(q['rate']) > 30.5 or (prev and prev['close'] and q['close'] and
                                    abs(q['close'] / prev['close'] - 1 - q['rate'] / 100) > .005):
            return False
    return True


universe = sorted([q for q in prices[20].values() if eligible(q)], key=lambda q: (-q['cap'], q['code']))
liq = sorted(universe, key=lambda q: -math.fsum(p[q['code']]['value'] / p[q['code']]['cap'] for p in prices[1:21]))
quintiles = [[q for i, q in enumerate(liq) if int((i + .5)*5/len(liq)) == j] for j in range(5)]
expected = {'k200': universe[:200], 'large': universe[:math.ceil(len(universe) / 3)], 'liquid': quintiles[0]}
checks = 0
members = 0
paths = 0
max_diff = 0.


def close(a, b):
    global checks, max_diff
    d = abs(a - b)
    assert d < 1e-8, (a, b)
    max_diff = max(max_diff, d)
    checks += 1


def initial_units(names, vw):
    total = sum(q['cap'] if vw else 1 for q in names)
    return {q['code']: (q['cap'] if vw else 1) / total / prices[21][q['code']]['close'] for q in names}


def value(units, t):
    return {c: qty * prices[t][c]['close'] for c, qty in units.items()}


for rec in db.execute("SELECT series FROM qp_index_checkpoint WHERE series LIKE 'QP_INDEX_6.1/2026-12-15/%'"):
    series = rec['series']
    _, _, key, weight, freq, group, top = series.split('/')
    if (freq, group, top) != ('1', '1', '0'):
        continue
    paths += 1
    ds = list(db.execute('SELECT * FROM qp_index_day WHERE series=? AND revision=0 ORDER BY day', (series,)))
    assert [r['day'] for r in ds] == dates[22:]
    names = {r['code'] for r in db.execute('SELECT code FROM qp_index_member WHERE series=? AND day=? AND revision=0', (series, dates[22]))}
    if key in expected:
        assert {q['code'] for q in expected[key]} == names
    selected = [q for q in universe if q['code'] in names]
    assert len(selected) == len(names)
    units = initial_units(selected, weight == 'vw')
    for i, row in enumerate(ds, 22):
        assert row['prior_close'] == dates[i-1] and row['signal'] == dates[20]
        prior, today = value(units, i - 1), value(units, i)
        capital, nav = math.fsum(prior.values()), math.fsum(today.values())
        close(row['level'], nav*1000)
        close(row['daily'], nav/capital-1)
        close(row['benchmark'], raw[i]['kospi']/raw[i-1]['kospi']-1)
        rows = list(db.execute('SELECT * FROM qp_index_member WHERE series=? AND day=? AND revision=0', (series, dates[i])))
        assert {q['code'] for q in rows} == names
        for q in rows:
            members += 1
            code = q['code']
            close(q['weight'], prior[code]/capital)
            close(q['daily'], today[code]/prior[code]-1)
            close(q['contribution'], (today[code]-prior[code])/capital)
        close(math.fsum(q['contribution'] for q in rows), row['daily'])


# Independent sleeve values. Equity after yesterday's costs is the denominator
# for today's rebalance. Last marked positions remain invested.
def spread(bps):
    units = [initial_units(quintiles[q], True) for q in [0, 4]]
    wealth = 1
    previous = {}
    for i in range(22, len(prices)):
        target, marked = {}, {}
        for side, group in zip([1, -1], units):
            before, after = value(group, i-1), value(group, i)
            scale = side*wealth/math.fsum(before.values())
            target.update({k: scale*v for k, v in before.items()})
            marked.update({k: scale*v for k, v in after.items()})
        gross = math.fsum(marked.values())
        fee = bps/10_000 * math.fsum(abs(target[c]-previous.get(c, 0)) for c in target)
        wealth += gross-fee
        previous = marked
    return wealth-1


assert paths and members
print(dict(eligible=len(universe), paths=paths, members=members, checks=checks, max_diff=max_diff,
           liquid_vw_spread={bp: spread(bp) for bp in (0, 10, 25, 50)}))
