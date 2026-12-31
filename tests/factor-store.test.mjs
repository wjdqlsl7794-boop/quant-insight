import test from 'node:test'
import assert from 'node:assert/strict'
import {mergeFactors,records,joinRegimes} from '../public/factor-store.js'

const row=(date,extra={})=>({date,'MKT-RF':.01,SMB:0,HML:.02,RMW:-.03,CMA:.04,MOM:.05,RF:.0001,...extra})
const t1='2025-01-03T01:00:00.000Z',t2='2025-01-04T01:00:00.000Z'
const base={frequency:'daily',collected_at:t1,methodology_version:'fixture',
  rows:[row('2024-12-30'),row('2025-01-02',{RF:.0001})]}
const initial=()=>mergeFactors(null,base,'first').data

test('storage preserves decimals and emits the portable long schema with RF',()=>{
  const data=initial()
  assert.deepEqual(data.rows,base.rows)
  assert.equal(data.firstDate,'2024-12-30')
  assert.equal(data.asOf,'2025-01-02')
  const all=[...records(data)]
  assert.equal(all.length,14)
  assert.equal(new Set(all.map(r=>[r.date,r.frequency,r.market,r.factor_code].join('/'))).size,14)
  assert.deepEqual(all.at(-1),{
    date:'2025-01-02',frequency:'daily',market:'KR',factor_code:'RF',factor_return:.0001,
    return_unit:'decimal',source:'KoreaFactors',source_url:'https://www.koreafactors.com/',
    collected_at:t1,methodology_version:'fixture',validation_status:'validated'
  })
  assert.ok(data.facts.every(r=>r.raw_id==='first'))
})

test('reimport is idempotent, revisions affect one factor, only touched year buckets change',()=>{
  const previous=initial(),copy=structuredClone(previous)
  const next=mergeFactors(previous,{...base,collected_at:t2,rows:[
    row('2024-12-30'),row('2025-01-02',{SMB:.009}),row('2025-01-03')
  ]},'second')
  assert.deepEqual(previous,copy)
  assert.deepEqual(next.stats,{added:1,revised:1,unchanged:1,total:3})
  assert.deepEqual([...next.changedYears.keys()],['2025'])
  assert.equal(next.changedYears.get('2025').length,14)
  assert.equal(next.data.rows[1].RF,.0001)
  assert.equal(next.data.rows[1].SMB,.009)
  assert.equal(next.data.facts.filter(f=>f.raw_id==='second' && f.collected_at===t2).length,8)
  const again=mergeFactors(next.data,{...base,rows:next.data.rows,collected_at:t2},'third')
  assert.deepEqual(again.stats,{added:0,revised:0,unchanged:3,total:3})
  assert.equal(again.changedYears.size,0)
  assert.deepEqual(again.data.facts,next.data.facts)
  const backfill=mergeFactors(next.data,{...base,rows:[row('2024-11-29')],collected_at:t2})
  assert.equal(backfill.data.firstDate,'2024-11-29')
  assert.equal(backfill.data.asOf,'2025-01-03')
  assert.equal(backfill.data.rows.length,4)
})

test('bad rows never mutate any existing observation, including earlier valid revisions in the same batch',()=>{
  const previous=initial(),copy=structuredClone(previous)
  for (const batch of [
    {rows:[]},{frequency:'weekly'},{source:'other'},{market:'US'},
    {rows:[row('2025-02-30')]},{rows:[row('2025-01-01',{frequency:'monthly'})]},
    {rows:[row('2025-01-03'),row('2025-01-03')]},{rows:[row('2025-01-04'),row('2025-01-03')]},
    ...[null,undefined,NaN,Infinity,-1].map(MOM=>({
      rows:[row('2025-01-02',{SMB:.03}),row('2025-01-03',{MOM})]
    }))
  ]) {
    assert.throws(()=>mergeFactors(previous,{...base,...batch}))
    assert.deepEqual(previous,copy)
  }
})

test('monthly trading dates and daily series stay isolated and regime joins never infer or forward fill',()=>{
  const monthly={...base,frequency:'monthly',rows:[row('2024-02-29'),row('2024-03-29')]}
  assert.throws(()=>mergeFactors(initial(),monthly))
  assert.throws(()=>mergeFactors(null,{...monthly,rows:[row('2024-02-28'),row('2024-02-29')]}))
  const data=mergeFactors(null,monthly).data
  assert.equal(data.asOf,'2024-03-29')
  const labels=[...joinRegimes(data,new Map([['2024-02-29','Recovery']]))]
  assert.equal(labels.length,14)
  assert.ok(labels.every(r=>r.frequency==='monthly'))
  assert.ok(labels.slice(0,7).every(r=>r.regime==='Recovery'))
  assert.ok(labels.slice(7).every(r=>r.regime===null))
  assert.throws(()=>[...joinRegimes(data,new Map([['2024-02-29','unknown']]))])
})

test('an advancing monthly vintage supersedes all seven observations together and cannot regress',()=>{
  const batch={...base,frequency:'monthly',rows:[row('2024-11-29'),row('2024-12-27')]}
  const previous=mergeFactors(null,batch,'first').data
  const update={...batch,collected_at:t2,rows:[row('2024-12-30',{MOM:.006})]}
  const next=mergeFactors(previous,update,'second')
  assert.deepEqual(next.stats,{added:0,revised:1,unchanged:0,total:2})
  assert.deepEqual(next.data.rows,[batch.rows[0],update.rows[0]])
  assert.equal(next.changedYears.get('2024').length,14)
  assert.ok(next.data.facts.slice(7).every(f=>f.raw_id==='second' && f.date==='2024-12-30'))
  assert.equal(previous.asOf,'2024-12-27')
  const copy=structuredClone(next.data)
  assert.throws(()=>mergeFactors(next.data,{...batch,rows:[
    row('2024-11-29',{SMB:.02}),row('2024-12-27')
  ]}),/기준일/)
  assert.deepEqual(next.data,copy)
})

test('pre-launch dates preserve exactly the available columns and reject any post-launch gaps',()=>{
  const early=(date,extra={})=>({date,'MKT-RF':0,RF:.0001,...extra})
  const rows=[
    early('1980-12-30'),
    early('1981-01-30',{MOM:.02}),
    early('1982-07-30',{MOM:.02,SMB:0,HML:.01,RMW:.001}),
    row('1983-07-29')
  ]
  for (const frequency of ['daily','monthly']) {
    const next=mergeFactors(null,{...base,frequency,rows})
    assert.deepEqual(next.data.rows,rows)
    assert.equal(next.data.facts.length,2+3+6+7)
    for (const invalid of [
      {...rows[0],RF:null},{...rows[0],'MKT-RF':null},{...rows[1],MOM:null},
      {...rows[2],SMB:undefined},{...rows[2],RMW:undefined},{...rows[2],HML:null},
      {...rows[3],CMA:undefined}
    ]) assert.throws(()=>mergeFactors(next.data,{...base,frequency,rows:[invalid]}))
  }
})
