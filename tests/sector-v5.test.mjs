import test from 'node:test'
import assert from 'node:assert/strict'
import {buildTape} from '../public/stock-engine.js'
import {screenV5} from '../public/screen-v5.js'
import {sectorReport,sectorMap,industry,sectorRelease} from '../public/sector-engine.js'
import {releases} from '../public/sector-data.js'

const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-12,[a,b].join(' != '))
test('DART publication dates, market validation, deltas and expiry',()=>{
  let prev=''
  for(const [date,rev,sha,rows] of releases){
    assert.ok(date>prev);assert.match(rev,/^[a-f0-9]{40}$/);assert.match(sha,/^[a-f0-9]{64}$/)
    assert.equal(new Set(rows.map(([c])=>c)).size,rows.length)
    assert.ok(rows.every(([code,v])=>/^[A-Z0-9]{6}$/.test(code)&&(!v||/^[KY]\d{2,5}$/.test(v))))
    prev=date
  }
  assert.equal(sectorRelease(releases[0][0]),null)
  assert.equal(sectorRelease('2026-12-25').day,'2026-12-24')
  assert.equal(sectorRelease('2026-12-28').day,'2026-12-25')
  assert.equal(sectorRelease('2099-01-01'),null)
  assert.equal(industry('005930','2026-12-28','KOSPI'),'264')
  assert.equal(industry('005930','2026-12-28','KOSDAQ'),null)
  assert.equal(sectorMap('2026-12-28',[{code:'000660',market:'KOSPI'}])['000660'],'반도체')
  assert.deepEqual(sectorMap('2026-12-28',[{code:'999999',market:'KOSPI'}]),{})
})

// Unit-only fixtures isolate weights, missing quotes, effective dates and Z-scoring.
function fixture(){
  const days=[]
  for(let j=0;j<24;j++){
    const stocks=Array.from({length:21},(_,k)=>({
      code:String(100000+k*10),name:'검산'+k,market:k%2?'KOSDAQ':'KOSPI',
      close:10000+j*(k+1),rate:j?(k+1)/(10000+(j-1)*(k+1))*100:0,value:2e9,cap:(j===23?21-k:k+1)*1e11
    }))
    days.push({date:'2026-12-'+String(j+1).padStart(2,'0'),stocks,kospi:2200+j})
  }
  return buildTape(days)
}
const sectorsAt=(_,stocks)=>Object.fromEntries(stocks.slice(0,20).map((s,k)=>[s.code,k<10?'A':'B']))
const options={sectorsAt,fields:['momentum']}
test('Market contribution reconciles across all groups and unclassified using prior weights',()=>{
  const tape=fixture()
  for(const w of ['ew','vw']){
    const r=sectorReport(tape,{...options,w})
    assert.equal(r.total,21);assert.equal(r.mapped,20);assert.equal(r.unmapped.n,1)
    const all=tape.at(-1).stocks,weights=tape.at(-2).stocks.map(q=>w==='vw'?q.cap:1)
    const ret=all.reduce((s,x,k)=>s+x.rate*weights[k]/100,0)/weights.reduce((a,b)=>a+b)
    close(r.rows.reduce((s,x)=>s+x.impact,r.unmapped.impact),ret)
    const a=r.rows.find(x=>x.sector==='A'),weightsA=weights.slice(0,10)
    close(a.day,all.slice(0,10).reduce((s,x,k)=>s+x.rate*weightsA[k]/100,0)/weightsA.reduce((a,b)=>a+b))
    close(a.week-a.excessWeek,tape.at(-1).kospi/tape.at(-6).kospi-1)
  }
})
test('Global score before aggregation, selection within sector, market subset still uses global denominator',()=>{
  const tape=fixture(),sectors=sectorsAt('',tape.at(-2).stocks)
  const base=screenV5(tape,{sectors}).scores
  for(const market of ['ALL','KOSPI'])for(const w of ['vw','ew']){
    const group=base.filter(s=>s.sector==='A'&&(market==='ALL'||s.market===market))
    const exposure=sectorReport(tape,{...options,w,market}).rows.find(x=>x.sector==='A').exposure.momentum
    const weight=s=>w==='vw'?s.cap:1
    close(exposure.z,group.reduce((a,s)=>a+s.score*weight(s),0)/group.reduce((a,s)=>a+weight(s),0))
    assert.ok(exposure.z<0)
    assert.equal(exposure.n,group.length)
  }
  const screen=screenV5(tape,{sector:'A',sectors})
  assert.equal(screen.long.rows.length,2)
  assert.ok(screen.long.rows.every(row=>row.sector==='A'))
  assert.equal(screenV5(tape,{market:'KOSPI',sector:'A',sectors}).long.rows.length,0)
})
test('No future classification leakage or imputation of missing delisting price',()=>{
  const tape=fixture(),r=sectorReport(tape,{...options,i:22})
  assert.deepEqual(r,sectorReport(tape.slice(0,23),options))
  tape.at(-1).byCode.delete('100000')
  const changed=sectorReport(tape,options),a=changed.rows.find(r=>r.sector==='A')
  assert.equal(a.day,null);assert.equal(a.week,null);assert.equal(a.month,null);assert.equal(a.impact,null)
  assert.equal(a.n,10);assert.equal(a.matched,9)
  assert.equal(changed.rows.find(r=>r.sector==='B').matched,10)
  assert.equal(changed.rows.find(r=>r.sector==='B').quarter,null)
})
test('New price base and inactive quotations are labeled, not treated as known fills',()=>{
  const tape=fixture()
  tape.at(-1).byCode.get('100000').value=0
  tape.at(-1).byCode.get('100010').close*=2
  const rows=sectorReport(tape,options).rows
  assert.equal(rows.find(r=>r.sector==='A').inactive,1)
  assert.equal(rows.find(r=>r.sector==='A').resets,1)
  const screen=screenV5(tape,{sector:'A',sectors:sectorsAt('',tape.at(-2).stocks)})
  assert.equal(screen.short.impact,null)
})

test('Sector ledger rejects bad prefix, malformed or duplicate changes, future or stale releases',async()=>{
  const {validSectors,acceptSectors}=await import('../public/sector-map.js')
  assert.ok(validSectors(releases));assert.ok(acceptSectors(releases))
  const snapshot=structuredClone(releases)
  snapshot[0][3].splice(0,1)
  assert.equal(validSectors(snapshot),false)
  const invalid=(date,diff)=>[...releases,[date,'0'.repeat(40),'a'.repeat(64),diff]]
  assert.equal(validSectors(invalid('2099-01-01',[])),false)
  assert.equal(validSectors(invalid('2026-11-30',[])),false)
  assert.equal(validSectors(invalid('2026-12-31',[['005930','<abc>']])),false)
  assert.equal(validSectors(invalid('2026-12-31',[['005930','Y263'],['005930','Y265']])),false)
  if(releases.at(-1)[0]==='2026-12-30'){
    const next=invalid('2026-12-31',[['005930','Y263']])
    assert.ok(acceptSectors(next))
    assert.equal(acceptSectors(releases),false)
    next.at(-1)[3][0][1]='Y265'
    assert.equal(industry('005930','2027-01-01','KOSPI'),'263')
    assert.equal(industry('005930','2026-12-31','KOSPI'),'264')
  }
})
