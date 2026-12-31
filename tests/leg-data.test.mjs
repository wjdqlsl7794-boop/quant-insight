import test from 'node:test'
import assert from 'node:assert/strict'
import {parseLegs,legs,verifyLegs} from '../public/leg-data.js'

const header='eom,factor,bucket,ret_vw,ret_ew,n_stocks,frequency'
const date='2025-01-31'
const codes=['SMB','HML','RMW','CMA','MOM']
const values=[.01,.02,.06,.04,.05,.09]
const market=d=>[d+',MKT,rm,0.03,0.03,,monthly',d+',MKT,rf,0.01,0.01,,monthly']
const groups=(d,code,quintile=false)=>(quintile?['Q1','Q2','Q3','Q4','Q5']:['S1','S2','S3','B1','B2','B3'])
  .map((bucket,i)=>[d,code,bucket,values[i],-values[i],i+10,'monthly'].join(','))
const block=(d=date)=>[...market(d),...codes.flatMap(c=>groups(d,c))]
const text=lines=>[header,...lines].join('\n')
const reference=(d=date)=>Object.fromEntries(['vw','ew'].map(w=>{
  const k=w==='vw'?1:-1
  return [w,[{date:d,'MKT-RF':.02,RF:.01,SMB:-.03*k,HML:.05*k,RMW:.05*k,CMA:-.05*k,MOM:.05*k}]]
}))
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-12)

test('monthly portfolio sorts reconstruct all six returns separately for both weights',()=>{
  const {kind,rows}=parseLegs('\uFEFF'+text(block().reverse()).replaceAll('\n','\r\n'))
  const row=rows[0]
  assert.equal(kind,'portfolio')
  assert.equal(row.date,date)
  assert.deepEqual(row.MKT.rm,{vw:.03,ew:.03,n:null})
  assert.deepEqual(row.SMB.B3,{vw:.09,ew:-.09,n:15})
  assert.deepEqual(legs(row,'MKT-RF','ew'),{long:.03,short:.01})
  near(legs(row,'SMB','vw').long,.03)
  near(legs(row,'SMB','vw').short,.06)
  for (const code of ['HML','RMW','MOM']) {
    near(legs(row,code,'vw').long,.075)
    near(legs(row,code,'vw').short,.025)
    near(legs(row,code,'ew').long,-.075)
  }
  near(legs(row,'CMA','vw').long,.025)
  near(legs(row,'CMA','vw').short,.075)
  const check=verifyLegs(rows,reference())
  assert.equal(check.count,12)
  near(check.maxError,0)
  assert.equal(legs(row,'SMB','unknown'),null)
  assert.equal(legs(row,'OTHER','vw'),null)
  assert.equal(legs({...row,SMB:{}},'SMB','vw'),null)
})

test('one-way quintile archives have an earlier SMB start and cannot replace the published spread',()=>{
  const first=groups('1980-07-31','SMB',true)
  const early=parseLegs(text(first))
  assert.equal(early.kind,'quintile')
  assert.deepEqual(early.rows[0].SMB.Q1,{vw:.01,ew:-.01,n:10})
  assert.equal(early.rows[0].MKT,undefined)
  assert.equal(legs(early.rows[0],'SMB','vw'),null)
  const lines=codes.flatMap(c=>groups(date,c,true))
  const {rows}=parseLegs(text(lines).replace('Q1,0.01','Q1,1.41'))
  assert.equal(rows[0].SMB.Q1.vw,1.41)
  assert.throws(()=>verifyLegs(rows,reference()),/누락/)
  assert.throws(()=>parseLegs(text(lines.slice(1))),/Q1/)
  assert.throws(()=>parseLegs(text([...first,...market(date)])),/구분/)
  assert.throws(()=>parseLegs(text(groups('1980-06-30','SMB',true))),/시작 전/)
})

test('pre-inception portfolio months verify available factors only and keep exact dates',()=>{
  const d='1980-01-31'
  const {rows}=parseLegs(text(market(d)))
  const pair={vw:[{date:d,'MKT-RF':.02,RF:.01}],ew:[{date:d,'MKT-RF':.02,RF:.01}]}
  assert.equal(verifyLegs(rows,pair).count,2)
  assert.equal(legs(rows[0],'CMA','vw'),null)
  assert.throws(()=>parseLegs(text([...market(d),...groups(d,'SMB')])),/시작 전/)
  const two=parseLegs(text([...market('1980-02-29'),...market(d)]))
  assert.equal(two.rows[0].date,d)
  assert.throws(()=>parseLegs(text([...market(d),...market('1980-03-31')])),/직전 월/)
})

test('reject missing, mixed, duplicate, out-of-scale and malformed portfolio observations',()=>{
  const lines=block(),raw=text(lines)
  for (const bad of [
    header,raw.replace('eom','date'),raw.replace('monthly','daily'),raw.replace(date,'2025-02-29'),
    raw.replace(date,'2025-01-30'),raw.replace('SMB','OTHER'),raw.replace('SMB','__proto__'),
    raw.replace('S1','B4'),raw.replace('S1','rm'),raw.replace('MKT,rm','MKT,S1'),
    text(lines.slice(0,-1)),text([...lines,lines[5]]),text(lines.filter(s=>!s.includes('SMB'))),
    ...['','0','-1','2.5','1e5'].map(n=>raw.replace(',10,monthly',','+n+',monthly')),
    ...['','NaN','1%','-1.1','3.5','1e-500','Infinity'].map(v=>raw.replace('rm,0.03','rm,'+v)),
    raw.replace('rf,0.01','rf,.12')
  ]) assert.throws(()=>parseLegs(bad))
})

test('verification fails closed on either weight, RF, period or date mismatch',()=>{
  const {rows}=parseLegs(text(block()))
  const original=structuredClone(rows)
  for (const change of [{date:'2025-01-30'},{RF:.012},{CMA:null},{MOM:.0501}]) {
    const pair=reference()
    Object.assign(pair.ew[0],change)
    assert.throws(()=>verifyLegs(rows,pair))
  }
  assert.throws(()=>verifyLegs([],reference()))
  assert.throws(()=>verifyLegs(rows,{...reference(),ew:[]}),/관측월/)
  assert.throws(()=>verifyLegs(rows,null))
  assert.deepEqual(rows,original)
})
