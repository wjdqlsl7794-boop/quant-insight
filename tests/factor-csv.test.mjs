import test from 'node:test'
import assert from 'node:assert/strict'
import {parseFactors,makeBatch} from '../public/factor-csv.js'

const keys=['RM','RF','RMRF','SMB','HML','MOM','RMW','CMA']
const sample=['.012','2e-4','.0118','.003','-.002','0','.0001','.004']
const block=(date='2020-02-28',frequency='daily',weight='vw',limit=8)=>
  keys.slice(0,limit).map((k,i)=>[date,k,weight,sample[i],frequency].join(',')).join('\n')
const daily='date,factor,weight,ret,frequency\n'
const monthly='eom,factor,weight,ret,frequency\n'
const parse=text=>parseFactors(text,'daily')

test('VW decimal returns sorted by original dates, without double-subtracting RF or pooling EW',()=>{
  const text=daily+block()+'\n'+block(undefined,'daily','ew').replace('.003','.013')+'\n'+block('2020-02-27')
  const rows=parse('\uFEFF'+text.replaceAll('\n','\r\n')+'\r\n')
  assert.deepEqual(rows.map(r=>r.date),['2020-02-27','2020-02-28'])
  assert.deepEqual(rows[1],{date:'2020-02-28','MKT-RF':.0118,SMB:.003,RF:.0002,HML:-.002,MOM:0,RMW:.0001,CMA:.004})
  const early=parse(daily+block('1980-09-01','daily','vw',3))
  assert.equal(Object.keys(early[0]).length,3)
  assert.equal(early[0].CMA,undefined)
  assert.throws(()=>parse(daily+block('1980-09-01')),/시작 전/)
})

test('exact month-end trading date, source metadata, and no mixed frequencies or repeated months',()=>{
  const text=monthly+block('2020-02-28','monthly')
  const raw=new Blob([text])
  const now=new Date('2020-02-27T16:00:00Z')
  const batch=makeBatch(text,'monthly',raw,now)
  assert.equal(batch.raw,raw)
  assert.equal(batch.rows[0].date,'2020-02-28')
  assert.equal(batch.collected_at,now.toISOString())
  assert.equal(batch.source_url,'https://data.koreafactors.com/ff/returns_monthly.csv')
  assert.throws(()=>makeBatch(text,'monthly',raw,new Date('2020-02-27T10:00:00Z')),/미래/)
  assert.throws(()=>parseFactors(text+'\n'+block('2020-02-27','monthly'),'monthly'),/기준일/)
  assert.throws(()=>parse(text))
  assert.throws(()=>parse(daily+block().replace('daily','monthly')))
  assert.throws(()=>parseFactors(text,'weekly'))
})

test('reject malformed, incomplete, duplicate or inconsistent records, including RF scale errors',()=>{
  for (const value of ['','NaN','4%','Infinity','-1','1e700','1e-600','0x01','0.46'])
    assert.throws(()=>parse(daily+block().replace('.003',value)),/이상치/)
  assert.throws(()=>parse(daily+block().replace('2e-4','0.02')),/이상치/)
  assert.throws(()=>parse(daily+block().replace('.0118','.0108')),/RMRF/)
  assert.throws(()=>parse(daily+block('2021-02-29')),/거래일/)
  assert.throws(()=>parse(daily+block()+'\n'+block()),/중복/)
  assert.throws(()=>parse(daily+block(undefined,'daily','vw',7)),/CMA/)
  assert.throws(()=>parse(daily+block(undefined,'daily','ew')),/시가총액가중/)
  assert.throws(()=>parse(daily+block().replace('SMB','ZZZ')))
  assert.throws(()=>parse(daily))
})
