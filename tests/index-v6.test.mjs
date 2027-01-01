import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {indexDesk,indexFamily,indexVersion,indexAudit,indexStudy,costStudy,performance} from '../public/index-v6.js'
import {buildTape} from '../public/stock-engine.js'
import {openIndexStore,saveIndices} from '../scripts/index-v6.mjs'

// Deterministic test-only arithmetic fixture; never used by the publisher or UI.
const nearly=(a,b)=>assert.ok(Math.abs(a-b)<1e-10, a+' vs '+b)
const fixture=(n=23)=>buildTape(Array.from({length:30},(_,i)=>({
  date:new Date(Date.UTC(2026,10,8+i)).toISOString().slice(0,10),
  kospi:100+i,
  stocks:Array.from({length:n},(_,j)=>{
    const close=2000+i*(j+1)
    return {code:'T'+String(j).padStart(4,'0')+'0',name:'unit '+j,market:j%2?'KOSPI':'KOSDAQ',
      cap:(j+1)*1e11,close,rate:100*(j+1)/(close-j-1),value:2e9+j*1e6}
  })
})))

test('Index registry and QP family keep unsupported dividend and frozen long histories off the tape',()=>{
  const t=fixture(),r=indexAudit(t)
  assert.equal(new Set(indexFamily.map(x=>x.id)).size,32)
  assert.equal(r.count,32);assert.equal(r.version,indexVersion)
  for(const key of ['k200','k500','value','growth','lowBeta','defensive','dividend'])assert.ok(!Object.hasOwn(r.levels,key))
  assert.match(indexStudy(t,{id:'lowVol'}).reason,/선정일/)
  assert.match(indexStudy(t,{id:'value'}).reason,/공시/)
  assert.ok(r.levels.all.every(x=>x>1000))
})
test('Index Q1 has highest turnover scores, reversal likes lower 21-day return, all 23 unique',()=>{
  const desk=indexDesk(fixture())
  for(const id of ['liquid','reversal']){
    const profiles=[1,2,3,4,5].map(q=>desk.run({id,q,end:22}).rows[0].positions)
    assert.deepEqual(profiles.map(arr=>arr.length),[5,4,5,4,5])
    assert.equal(new Set(profiles.flat().map(x=>x.code)).size,23)
    assert.equal(profiles[0][0].code,'T00000')
    assert.ok(profiles[0].at(-1).score>profiles[4][0].score)
    assert.equal(desk.run({id,top:10}).count,10)
    assert.ok(!desk.run({id,top:30}).level)
  }
})
test('Index next close and daily drift match independent fixed units under both initial weights',()=>{
  const t=fixture()
  for(const w of ['vw','ew']){
    const x=indexStudy(t,{id:'all',w,frequency:12})
    assert.equal(x.signal,t[20].date);assert.equal(x.fill,t[21].date)
    const weights=t[20].stocks.map((s,j)=>w==='ew'?1/23:(j+1)/(23*12))
    for(const [k,r] of x.rows.entries()){
      assert.equal(r.date,t[22+k].date)
      nearly(r.level,1000*weights.reduce((a,w,j)=>a+w*t[22+k].stocks[j].close/t[21].stocks[j].close,0))
      nearly(r.positions.reduce((s,a)=>s+a.weight,0),1)
      nearly(r.positions.reduce((s,a)=>s+a.impact,0),r.r)
    }
    nearly(costStudy(x,null,{cost:25}).turnover,1)
  }
})
test('Index periodic review observes a new month first, trades the next close without rewriting any prefix',()=>{
  const t=fixture(),x=indexStudy(t,{id:'all',w:'ew'})
  assert.deepEqual(x.rows.filter(r=>r.rebalance).map(r=>r.signal),['2026-11-28','2026-12-01'])
  assert.deepEqual(x.rows.filter(r=>r.rebalance).map(r=>r.fill),['2026-11-29','2026-12-02'])
  assert.equal(indexStudy(t,{id:'all',frequency:3}).rows.filter(x=>x.rebalance).length,1)
  assert.deepEqual(indexStudy(t.slice(0,25),{id:'all',w:'ew'}).rows,x.rows.slice(0,3))
  t[25].stocks[0].value=0
  const stopped=indexStudy(t,{id:'all',w:'ew'})
  assert.equal(stopped.status,'STALE');assert.equal(stopped.level,undefined)
  assert.deepEqual(stopped.rows,x.rows.slice(0,3))
})
test('No return or post-event reweighting for stale, halted, delisted or action-distorted prices',()=>{
  for(const change of [{volume:0},{suspended:true},{delisted:true},{corporateAction:true},{close:1},{market:'KOSPI'},{break:true}]){
    const t=fixture()
    Object.assign(t[21].stocks[0],change)
    const p=indexStudy(t,{id:'all'})
    assert.equal(p.rows.length,0);assert.equal(p.stopped,t[21].date)
  }
  const t=fixture();t[23].byCode.delete(t[23].stocks[0].code)
  const x=indexStudy(t,{id:'all'})
  assert.equal(x.rows.length,1);assert.ok(!x.level)
})
test('Index daily spread, proportional implementation costs and loan ACT/365 are separate',()=>{
  const desk=indexDesk(fixture())
  const a=desk.run({id:'liquid'}),b=desk.run({id:'liquid',q:5})
  const gross=costStudy(a,b),net=costStudy(a,b,{cost:10,slippage:2,loan:3})
  nearly(net.rows[0].turnover,2)
  nearly(net.rows[0].expense,2*.0012+.03/365)
  nearly(gross.total,a.rows.reduce((w,r,i)=>w*(1+r.r-b.rows[i].r),1)-1)
  assert.ok(net.total<gross.total)
  assert.throws(()=>costStudy(a,a),/중복/)
  assert.throws(()=>costStudy(a,desk.run({id:'liquid',q:5,end:25})),/완결/)
})
test('Index wealth starts at 1000 and drawdown includes initial losses while missing returns stay absent',()=>{
  const rows=[{r:-.1,bm:.07},{r:.2,bm:.01},{r:-.15,bm:0}]
  const p=performance(rows)
  nearly(p.total,.9*1.2*.85-1);nearly(p.excess,.9*1.2*.85-1.07*1.01);nearly(p.mdd,-.15)
  assert.equal(performance([{r:null}]),null)
  assert.equal(performance([{r:.1,bm:null}]).excess,null)
})
test('Private QP ledger is append-only, idempotent and atomic across corrections and checkpoints',()=>{
  const t=fixture(),desk=indexDesk(t),x=desk.run({id:'all'}),db=openIndexStore(':memory:')
  try{
    const first=desk.run({id:'all',end:24})
    assert.equal(saveIndices(db,[first]).written,3)
    assert.equal(saveIndices(db,[x]).written,5)
    assert.equal(saveIndices(db,[x]).written,0)
    assert.equal(saveIndices(db,[desk.run({id:'lowVol'})]).withheld,1)
    assert.throws(()=>saveIndices(db,[first]),/CHECKPOINT/)
    const corrected=structuredClone(x)
    corrected.rows[0].positions[0].sector='metadata'
    assert.throws(()=>saveIndices(db,[desk.run({id:'liquid'}),corrected]),/REVISION/)
    assert.equal(db.prepare('SELECT count(*) n FROM qp_index_checkpoint').get().n,1)
    assert.equal(saveIndices(db,[corrected],'correct metadata').revised,1)
    assert.equal(db.prepare('SELECT count(*) n FROM qp_index_day').get().n,9)
    corrected.rows[1].positions[0].impact+=1
    assert.throws(()=>saveIndices(db,[corrected],'invalid row'),/ATTRIBUTION/)
  }finally{db.close()}
})
test('Every QP index display name is covered in the methodology',()=>{
  const doc=readFileSync(new URL('../docs/V6_INDEX_METHODOLOGY.md',import.meta.url),'utf8')
  assert.ok(doc.includes(indexVersion))
  for(const x of indexFamily)assert.ok(doc.includes(x.name),x.name)
})
