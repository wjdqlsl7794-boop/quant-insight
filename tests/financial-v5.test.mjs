import test from 'node:test'
import assert from 'node:assert/strict'
import {accounts} from '../public/financial-snapshot.js'
import {financialMap,standardize} from '../public/fundamental-v5.js'
import {definitions} from '../public/definitions-v5.js'
import {screenFactors} from '../public/screen-v5.js'

const near=(a,b)=>assert.ok(Number.isFinite(a)&&Math.abs(a-b)<1e-10,a+' != '+b)
function fixture(){
  // Unit-only boundary values. No fixture is shipped to a public endpoint.
  const rows={},sectors={},stocks=[],momentumByCode=new Map()
  for(let i=0;i<25;i++){
    const code=String((i+1)*10).padStart(6,'0')
    stocks.push({code,cap:100+i,name:'발행사'+i})
    sectors[code]='생활제품'
    momentumByCode.set(code,i/100)
    rows[code]=['20261116','20261116000001',50+i,10+i,.2+i/5,.1+i/4,(25-i)/100,.03+i/25,.11+i/50,.1+i/10,.3+i/12,'흑자성장']
  }
  const snapshot={period:'2026Q3',rows}
  const run=(signal='2026-12-28',updates=[],changes={})=>financialMap(updates,signal,stocks,sectors,{momentumByCode,snapshot,...changes})
  return {rows,sectors,stocks,momentumByCode,run}
}
test('V5 disallows ownership ratios when a corresponding preferred issue exists under its five-character prefix',()=>{
  const {stocks,run}=fixture()
  const code=stocks[0].code
  near(run().get(code).bp,.5)
  stocks.push({code:'000015',name:'발행사0우',cap:12})
  const r=run()
  assert.equal(r.has('000015'),false)
  assert.equal(r.get(code).bp,null)
  assert.equal(r.get(code).ep,null)
  assert.equal(r.get(code).value,null)
  assert.equal(r.get(code).composite,null)
  assert.ok(Number.isFinite(r.get(code).quality))
  assert.ok(Number.isFinite(r.get('000020').value))
})
test('V5 excludes losses, invalid equity, unclassified, finance and property for the indicated metrics',()=>{
  const {rows,sectors,run}=fixture()
  rows['000010'][3]=-7
  rows['000020'][2]=0
  sectors['000030']='금융·보험';sectors['000040']='부동산';delete sectors['000050']
  rows['000060'][5]=null
  const r=run()
  for(const code of ['000010','000020'])assert.equal(r.get(code).value,null)
  for(const code of ['000030','000040','000050'])assert.equal(r.has(code),false)
  assert.equal(r.get('000060').growth,null)
})
test('V5 applies strict filing date, last required statement, known correction and expiry gates',()=>{
  const {run,rows}=fixture()
  const code='000010'
  assert.equal(run('2026-11-16').size,0)
  assert.equal(run('2026-11-17').size,25)
  rows[code][0]='20261228'
  assert.equal(run('2026-12-28').has(code),false)
  assert.equal(run('2026-12-29').has(code),true)
  const correction={code,period:'2026.09',filed:'2026-12-29',receipt:'20261229000003',basis:'연결',revision:true}
  assert.equal(run('2026-12-29',[correction]).has(code),true)
  assert.equal(run('2026-12-30',[correction]).has(code),false)
  assert.equal(run('2026-12-30',[{...correction,basis:'별도'}]).has(code),true)
  assert.equal(run('2027-04-01').size,0)
})
test('V5 standardization uses population dispersion after 1% clipping, and never assigns synthetic scores to missing data',()=>{
  const rows=Array.from({length:100},(_,i)=>({x:i===99?10000:i}))
  rows.push({x:null})
  standardize(rows,'x')
  near(rows[0].xZ,rows[1].xZ)
  near(rows[99].xZ,rows[98].xZ)
  assert.equal(rows[100].xZ,undefined)
  const z=rows.slice(0,100).map(r=>r.xZ)
  near(z.reduce((s,v)=>s+v,0),0)
  near(z.reduce((s,v)=>s+v*v,0)/100,1)
  const flat=Array(6).fill(0).map(x=>({x}))
  standardize(flat,'x')
  assert.equal(flat[0].xZ,undefined)
})
test('V5 composite has complete components and valid weights even when a missing component is set to zero percent',()=>{
  const {run,momentumByCode}=fixture(),code='000010'
  const r=run().get(code)
  near(r.composite,(r.valueZ+r.growthZ+r.qualityZ+r.momentumZ)/4)
  near(run(undefined,[],{weights:{value:100,growth:0,quality:0,momentum:0}}).get(code).composite,r.valueZ)
  assert.throws(()=>run(undefined,[],{weights:{value:25,growth:25,quality:25,momentum:50}}))
  assert.throws(()=>run(undefined,[],{weights:{value:-10,growth:35,quality:25,momentum:50}}))
  momentumByCode.delete(code)
  assert.equal(run(undefined,[],{weights:{value:100,growth:0,quality:0,momentum:0}}).get(code).composite,null)
})
test('bundled CFS snapshot has valid issuer keys, positive equity, dated receipts and complete methodology coverage',()=>{
  assert.match(accounts.period,/^20\d{2}Q[1-4]$/)
  assert.ok(Object.keys(accounts.rows).length>1000)
  for(const [code,[filed,no,equity]] of Object.entries(accounts.rows)){
    assert.match(code,/^[0-9A-Z]{6}$/)
    assert.match(filed,/^20\d{6}$/)
    assert.match(no,/^20\d{12}$/)
    assert.ok(filed>=no.slice(0,8))
    assert.ok(equity>0&&Number.isFinite(equity))
  }
  for(const key of screenFactors)for(const label of ['name','en','formula','meaning','direction','rule','source','window'])assert.ok(definitions[key]?.[label],key+' '+label)
})
