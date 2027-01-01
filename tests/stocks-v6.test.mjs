import test from 'node:test'
import assert from 'node:assert/strict'
import {buildTape} from '../public/stock-engine.js'
import {screenV6,signalV6,cutsV6,factorsV6,singleV6,definitionsV6} from '../public/screen-v6.js'
import {accounts} from '../public/financial-snapshot.js'
import {supplemental} from '../public/financial-v6.js'
import {replay} from '../public/replay-engine-v5.js'

// Arithmetic fixtures only. They are not published, stored or queried by an application page.
const close=(d,k)=>100000+(k+1)*d
const codes=n=>Array.from({length:n},(_,i)=>String((i+1)*10).padStart(6,'0'))
const near=(x,y)=>assert.ok(Number.isFinite(x)&&Math.abs(x-y)<1e-10,x+' vs '+y)
const sum=a=>a.reduce((s,v)=>s+v,0)
function observation(n=58){
  const list=codes(n),sectors={},rows={},risks={'2026-12-28':{}}
  for(const [k,c] of list.entries()){
    sectors[c]=k<23?'업종 가':'업종 나'
    rows[c]=['20261116','20261116000001',1e11+(k%9)*1e10,5e9+(k%5)*1e9,k/80,k/45,1/(k+10),k/90,k/800,k/200,k/50,'흑자성장']
    risks['2026-12-28'][c]={n:252,lowVol:.5-k/200,lowBeta:2-k/100,midTrend:k/100,longTrend:k/50}
  }
  const tape=buildTape(Array.from({length:29},(_,d)=>({
    date:'2026-12-'+String(d+1).padStart(2,'0'),kospi:2450+d,
    stocks:list.map((code,k)=>({code,name:'U'+k,market:'KOSPI',cap:3e11+k*1e9,close:close(d,k),
      rate:(close(d,k)/close(d-1,k)-1)*100,value:2e9+k*1e8,volume:2000}))
  })))
  const opts={sectors,risks,snapshot:{period:'2026Q3',rows},financials:[{revision:false}]}
  return {tape,opts,run:(factor,extra={})=>screenV6(tape,{...opts,factor,...extra})}
}
test('V6 membership is disjoint, complete, balanced, and centered across all remainders',()=>{
  for(let n=10;n<40;n++){
    const q=observation(n).run('momentum'),members=q.groups.flatMap(g=>g.rows.map(r=>r.code))
    const sizes=q.groups.map(g=>g.rows.length)
    assert.equal(sum(sizes),n)
    assert.equal(new Set(members).size,n)
    assert.ok(Math.max(...sizes)-Math.min(...sizes)<=1)
    if(n===23)assert.deepEqual(sizes,[5,4,5,4,5])
    assert.ok(q.scores[0].score>q.scores.at(-1).score)
  }
})
test('V6 market sector mask preserves weights and P&L. A sector refit changes component Z and cohort.',()=>{
  const {run}=observation(),all=run('value'),mask=run('value',{sector:'업종 가'}),sector=run('value',{sector:'업종 가',scope:'sector'})
  assert.deepEqual(mask.scores,all.scores)
  assert.equal(mask.visible.length,23)
  assert.equal(sector.eligible,23)
  assert.equal(mask.eligible,58)
  assert.equal(mask.long.impact,all.long.impact)
  assert.ok(mask.long.visible.length<all.long.rows.length)
  near(mask.long.visibleImpact,sum(mask.long.visible.map(r=>r.impact)))
  assert.ok(sum(mask.long.visible.map(r=>r.weight))<1)
  assert.deepEqual(sector.groups.map(g=>g.rows.length),[5,4,5,4,5])
  for(const r of sector.scores){
    const market=all.scores.find(v=>v.code===r.code)
    assert.equal(r.marketRank,market.rank)
    assert.equal(r.sectorRank,r.rank)
    assert.equal(r.rank,market.sectorRank)
    assert.notEqual(r.components.bp,market.components.bp)
    near(r.raw,(r.components.bp+r.components.ep)/2)
    near(r.per,1/r.ep)
  }
})
test('V6 each weight scheme and explicit Top/Bottom N uses the complete selected sleeve',()=>{
  const {run}=observation()
  for(const w of ['ew','vw'])for(const cut of cutsV6){
    const s=run('value',{w,cut})
    for(const g of [...s.groups,s.long,...(singleV6(cut)?[]:[s.short])]){
      near(sum(g.rows.map(x=>x.weight)),1)
      near(sum(g.rows.map(x=>x.impact)),g.impact)
      const cap=sum(g.rows.map(x=>x.cap))
      for(const r of g.rows)near(r.weight,w==='vw'?r.cap/cap:1/g.rows.length)
    }
    if(singleV6(cut))assert.equal(s.short.rows.length,0)
    if(cut==='base'||cut==='quintiles'){
      near(s.groups[4].impact,-s.short.impact)
      near(s.spread,s.groups[0].impact-s.groups[4].impact)
    }
    if(['top10','top20','top30','top50','bottom10','bottom20','long10'].includes(cut)){
      assert.equal(s.long.rows.length,Number(cut.slice(-2)))
      assert.equal(s.long.rows[0].code,s.scores.at(cut.startsWith('bottom')?-1:0).code)
    }
  }
  assert.equal(observation(49).run('value',{cut:'top50'}).long.rows.length,0)
})
test('V6 score direction, reversal, defensive pair and low-risk valid-day threshold',()=>{
  const {opts,run}=observation()
  for(const [a,b] of [['lowVol','highVol'],['lowBeta','highBeta'],['investment','aggressive'],['momentum','reversal']]){
    const good=run(a),bad=run(b)
    assert.deepEqual(good.scores.map(s=>s.code),bad.scores.map(s=>s.code).reverse())
    near(good.spread,-bad.spread)
  }
  const d=run('defensive')
  assert.equal(d.scores[0].code,codes(58).at(-1))
  const risk=opts.risks['2026-12-28']
  risk['000010'].n=239;risk['000020'].n=240;risk['000030'].lowVol=0
  assert.equal(run('lowBeta').eligible,56)
})
test('V6 disclosure gate, corrections, preferred class, missing TTM and financial sector exclusions',()=>{
  const {opts,run}=observation(),r=opts.snapshot.rows
  opts.sectors['000010']='금융·보험'
  r['000020'][0]='20261228';r['000030'][3]=-33;r['000040'][2]=0
  opts.financials.push({period:'2026.09',code:'000050',filed:'2026-12-27',receipt:'20261227000001',revision:true,basis:'연결'})
  assert.equal(run('value').eligible,53)
  assert.equal(run('value',{financials:null}).eligible,0)
  assert.equal(run('value',{financials:[]}).eligible,0)
  r['000060'][5]=null
  assert.equal(run('growth').eligible,54)
  assert.equal(run('composite').eligible,52)
  assert.throws(()=>run('composite',{weights:{value:100,quality:0,momentum:0,growth:1}}))
})
test('V6 held return missing, no future impact on membership, and no artificial stale risk score',()=>{
  const {run,opts,tape}=observation()
  const before=signalV6(tape.slice(0,28),27,opts)
  tape[28].stocks.at(-1).value=0
  assert.deepEqual(signalV6(tape,27,opts),before)
  const s=run('momentum')
  assert.equal(s.long.impact,null);assert.equal(s.spread,null)
  assert.equal(s.scores[0].r,null)
  assert.equal(s.scores[0].ytd,null)
  assert.equal(s.scores[0].half,null)
  tape[27].stocks.at(-2).suspended=true
  tape[27].stocks.at(-3).break=true
  for(const d of tape.slice(0,28))Object.assign(d.stocks.at(-4),{close:12345,rate:0,value:0})
  const l=run('lowVol')
  assert.equal(l.eligible,55)
  assert.equal(l.coverage.scope,l.eligible+l.excluded.length)
})
test('V6 replay preserves timing and exact holdings for a Bottom 10 purchase',()=>{
  const {tape}=observation()
  const p={scope:'market',cut:'bottom10',w:'ew',factor:'momentum'}
  const result=replay(tape,p,{days:1})
  const day=result.rows[0]
  assert.equal(day.signal,tape.at(-3).date)
  assert.equal(day.fill,tape.at(-2).date)
  assert.equal(day.positions.length,10)
  near(sum(day.positions.map(r=>r.weight)),1)
  assert.deepEqual(day.positions.map(r=>r.code),codes(10))
  assert.throws(()=>replay(tape,{...p,factor:'lowVol'},{days:1}),/선정일/)
})
test('V6 published registry and OpenDART derived metrics retain the pinned source identity',()=>{
  assert.equal(supplemental.sha256,accounts.sha256)
  assert.equal(supplemental.period,accounts.period)
  for(const [code,[roa,opra,fcf]] of Object.entries(supplemental.rows)){
    assert.ok(accounts.rows[code])
    for(const v of [roa,opra,fcf])assert.ok(v===null||Number.isFinite(v))
    if(fcf!=null)assert.ok(Number.isSafeInteger(fcf))
  }
  for(const k of factorsV6)for(const field of ['formula','rule','source','direction','name','en','window','meaning'])
    assert.ok(definitionsV6[k][field])
  assert.equal(factorsV6.includes('dividend'),false)
})
