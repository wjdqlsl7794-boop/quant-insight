import test from 'node:test'
import assert from 'node:assert/strict'
import {parseWeights,parseFactors,makeBatch} from '../public/factor-csv.js'
import {mergeEqual,recoverEqual} from '../public/factor-store.js'
import {FACTORS} from '../public/factor-stats.js'
import {byRegime,trailing} from '../public/quant-stats.js'

const row=(date,v=0,extra={})=>({date,...Object.fromEntries(FACTORS.map(k=>[k,v])),RF:.005,...extra})
function csv(date,ew=.04,vw=.01) {
  const block=(w,value)=>Object.entries({RM:.025,RF:.005,RMRF:.02,SMB:value,HML:0,RMW:.01,CMA:-.01,MOM:.02})
    .map(([key,v])=>[date,key,w,v,'monthly'].join(','))
  return ['eom,factor,weight,ret,frequency',...block('vw',vw),...ew==null?[]:block('ew',ew)].join('\n')
}
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-12,a+' ≠ '+b)

test('KoreaFactors maintains separately validated decimals and legacy VW imports',()=>{
  const text=csv('2024-12-30')
  const {vw,ew}=parseWeights(text,'monthly')
  assert.deepEqual(parseFactors(text,'monthly'),vw)
  const batch=makeBatch(text,'monthly',new Blob([text]),new Date('2025-01-01'))
  assert.deepEqual(batch.rows,vw)
  assert.deepEqual(batch.ew,ew)
  assert.equal(vw[0].SMB,.01)
  assert.equal(ew[0].SMB,.04)
  assert.equal(ew[0]['MKT-RF'],.02)
  assert.deepEqual(parseWeights(csv('2024-12-30',null),'monthly').ew,[])
  assert.throws(()=>parseWeights(text.replace('ew,0.02,','ew,0.03,'),'monthly'),/동일가중.*RMRF/)
  assert.throws(()=>parseWeights(text.split('\n').slice(0,-1).join('\n'),'monthly'),/동일가중 MOM/)
  assert.throws(()=>parseWeights(text,'daily'))
})

test('private raw recovery honors chronological revisions and periodicity',async()=>{
  const entry=(date,v,t)=>({file:new Blob([csv(date,v)]),frequency:'monthly',collected_at:t})
  const history=[
    entry('2024-12-30',-.04,'2025-01-05'),
    {frequency:'daily',file:new Blob(['unrelated'])},
    entry('2024-11-29',.02,'2024-11-30'),
    entry('2024-12-30',.03,'2025-01-01')
  ]
  const ew=await recoverEqual(history,'monthly')
  assert.deepEqual(ew.map(r=>[r.date,r.SMB]),[['2024-11-29',.02],['2024-12-30',-.04]])
  assert.equal(history[0].collected_at,'2025-01-05')
  const partial=csv('2024-12-30').split('\n').slice(0,-1).join('\n')
  assert.equal(parseFactors(partial,'monthly').length,1)
  assert.deepEqual(await recoverEqual([{...history[0],file:new Blob([partial])}],'monthly'),[])
  assert.throws(()=>makeBatch(partial,'monthly',new Blob([partial])),/동일가중 MOM/)
})

test('equal-weight-only revisions persist, stale MTD rows disappear and repeat saves are idempotent',()=>{
  const vw=[row('2024-11-29'),row('2024-12-20')]
  const copy=structuredClone(vw)
  const revision={...vw[0],MOM:-.05}
  const a=mergeEqual(vw,[revision],vw)
  assert.equal(a.changed,true)
  assert.deepEqual([...a.revisions],['2024-11-29'])
  assert.deepEqual(a.rows,[revision,vw[1]])
  assert.equal(mergeEqual(a.rows,[revision],vw).changed,false)
  const b=mergeEqual(a.rows,[],[vw[0],row('2024-12-30')])
  assert.deepEqual(b,{rows:[revision],revisions:new Set(),changed:true})
  assert.throws(()=>mergeEqual(vw,[{...revision,MOM:null}],vw))
  assert.throws(()=>mergeEqual(vw,[row('2024-12-30')],vw))
  assert.deepEqual(vw,copy)
})

test('1/3/6/12-month windows compound exactly, require consecutive data, never subtract RF',()=>{
  const rows=Array.from({length:12},(_,i)=>row('2024-'+String(i+1).padStart(2,'0')+'-25',i%2?.12:-.1))
  for (const n of [1,3,6,12]) {
    const observed=trailing(rows,n)
    assert.deepEqual(Object.keys(observed),FACTORS)
    const expected=rows.slice(-n).reduce((v,r)=>v*(1+r.SMB),1)-1
    for (const code of FACTORS) close(observed[code],expected)
  }
  assert.equal(trailing([],3).HML,null)
  assert.equal(trailing(rows.slice(1),12).SMB,null)
  assert.equal(trailing([rows[0],rows[2]],2).SMB,null)
  assert.equal(trailing([rows[0],rows[2]],1).SMB,-.1)
  const partial=trailing([{...rows[0],HML:null}],1)
  assert.equal(partial.HML,null)
  close(partial.SMB,-.1)
  assert.throws(()=>trailing(rows,0))
  assert.throws(()=>trailing([rows[2],rows[2]],1))
  assert.throws(()=>trailing([{...rows[0],frequency:'daily'}],1))
})

test('T+1 matches exact calendar months across year boundaries with common six-factor samples',()=>{
  const series=[
    {month:'2023-11',regime:null},
    {month:'2023-12',regime:'Contraction'},
    {month:'2024-01',regime:'Recovery'},
    {month:'2024-02',regime:'Contraction'},
    {month:'2024-03',regime:'Expansion'},
    {month:'2024-04',regime:'Slowdown'}
  ]
  const rows=[
    row('2023-12-28',.10),row('2024-01-31',.06),
    row('2024-03-29',-.02),row('2024-04-30',0),row('2024-05-31',.05,{CMA:null})
  ]
  const after=byRegime(rows,series)
  const same=byRegime(rows,series,0)
  const x=after.Contraction['MKT-RF']
  assert.equal(x.n,2)
  close(x.mean,.02)
  close(x.sd,.04*Math.sqrt(2))
  assert.equal(x.hit,.5)
  assert.deepEqual(after.Expansion.HML,{n:1,mean:0,hit:0,sd:null})
  assert.deepEqual(after.Recovery.SMB,{n:0,mean:null,hit:null,sd:null})
  assert.equal(after.Slowdown.HML.n,0)
  assert.equal(same.Recovery.SMB.mean,.06)
  assert.equal(same.Contraction.SMB.mean,.10)
  assert.throws(()=>byRegime(rows,series,2))
  assert.throws(()=>byRegime(rows,[series[0],series[0]]))
})

test('partial months stay out of regime means while the KR December closing day is included',()=>{
  const labels=[{month:'2026-11',regime:'Slowdown'}]
  for (const [date,n] of [['2026-12-15',0],['2026-12-29',0],['2026-12-30',1]]) {
    assert.equal(byRegime([row(date)],labels).Slowdown.MOM.n,n)
  }
  assert.equal(byRegime([row('2026-12-30',0,{complete:false})],labels).Slowdown.MOM.n,0)
})
