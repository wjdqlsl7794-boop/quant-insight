import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {legWeights,concentrationOf} from '../public/basket-v8.js'
import {adjacent,compound,difference,drawdown} from '../public/comparison-v8.js'
import {summary} from '../public/public-summary-v8.js'
import {buildTape} from '../public/stock-engine.js'
import {screenV6,factorsV6} from '../public/screen-v6.js'
import {indexDesk} from '../public/index-v6.js'

const sum=xs=>xs.reduce((s,v)=>s+v,0)
const near=(x,y)=>assert.ok(Number.isFinite(x)&&Math.abs(x-y)<1e-10,x+' vs '+y)
test('V8 capped redistribution preserves relative sizes of unconstrained constituents',()=>{
  const rows=Array.from({length:34},(_,i)=>({cap:i===0?50000:i===1?1000:60-i,sector:i<2?'A':'B'}))
  const raw=legWeights(rows)
  near(raw[0],50000/sum(rows.map(r=>r.cap)))
  for(const [w,limit] of [['cap5',.05],['cap10',.1]]){
    const targets=legWeights(rows,w)
    near(sum(targets),1)
    near(targets[0],limit)
    near(targets[1],limit)
    near(targets[9]/targets[10],rows[9].cap/rows[10].cap)
    const c=concentrationOf(rows.map((r,i)=>({...r,weight:targets[i]})))
    near(c.hhi,sum(targets.map(x=>x*x)))
    near(c.effective,1/c.hhi)
    near(c.five,sum(targets.slice(0,5)))
    near(c.ten,sum(targets.slice(0,10)))
    near(c.share,1-2*limit)
    assert.equal(c.leader,'B')
    assert.equal(legWeights(rows.slice(0,1/limit-1),w),null)
    assert.ok(legWeights(rows.slice(0,1/limit),w).every(v=>Math.abs(v-limit)<1e-10))
  }
})
test('V8 research weighting uses opposite score signs for opposing legs',()=>{
  const rows=[-4,-1,0,1,3].map(score=>({score}))
  const long=legWeights(rows,'score'),short=legWeights(rows,'score',true)
  near(sum(long),1)
  near(sum(short),1)
  short.reverse().forEach((s,i)=>near(s,long[i]))
  assert.equal(legWeights([{}],'score'),null)
})
test('V8 incomplete observations interrupt legs, compounding and drawdown',()=>{
  assert.equal(compound([.1,null]),null)
  assert.equal(drawdown([.1,null]),null)
  assert.equal(difference(.2,null),null)
  assert.equal(adjacent([.1,.05,.05,-.1,-.2]),3)
  assert.equal(adjacent([.1,.05,.05,null,-.2]),null)
  near(drawdown([.1,-.1,-.2,.05]),-.28)
  near(compound([.1,-.1,-.2,.05]),1.1*.9*.8*1.05-1)
})
test('V8 public aggregate schema contains only approved summary fields, group counts and returns',()=>{
  assert.deepEqual(Object.keys(summary),['date','signal','dates','kospi','rows','indices'])
  assert.equal(summary.date,summary.dates.at(-1))
  assert.equal(summary.signal,summary.dates.at(-2))
  assert.ok(summary.dates.every((d,i)=>/^20\d\d-\d\d-\d\d$/.test(d)&&(!i||d>summary.dates[i-1])))
  assert.equal(summary.kospi.length,summary.dates.length)
  assert.deepEqual(summary.rows.map(x=>x.id),factorsV6)
  for(const r of summary.rows){
    assert.deepEqual(Object.keys(r),['id','n','trade','counts','misses','vw','ew','history'])
    assert.equal(sum(r.counts),r.n)
    assert.ok(Math.max(...r.counts)-Math.min(...r.counts)<=1)
    assert.equal(r.history.length,summary.dates.length-1)
    for(const w of ['ew','vw']){
      assert.equal(r[w].length,5)
      for(const [k,v] of r[w].entries())assert.equal(Number.isFinite(v),!!r.counts[k]&&!r.misses[k])
      for(const h of r.history){
        assert.deepEqual(Object.keys(h),['vw','ew'])
        assert.equal(h[w].length,2)
        assert.ok(h[w].every(x=>x===null||Number.isFinite(x)))
      }
    }
  }
  for(const r of summary.indices){
    assert.deepEqual(Object.keys(r),['id','n','vw','ew'])
    for(const w of ['ew','vw']){
      assert.ok(r[w].every(Number.isFinite))
      assert.equal(r[w].length,summary.dates.length)
    }
  }
})
test('V8 factor page remains isolated, both comparison screens use one registry',()=>{
  for(const page of ['styles','factors']){
    const html=readFileSync(new URL('../public/'+page+'.html',import.meta.url),'utf8')
    assert.match(html,/src="\/board-v8.js"/)
    if(page==='factors')assert.match(html,/connect-src 'none'/)
  }
})
// Deterministic unit inputs confined to this test. No fixture is served.
test('V8 caps apply on formation, not by forcibly trading after price changes',()=>{
  const tape=buildTape(Array.from({length:28},(_,i)=>({
    date:new Date(Date.UTC(2026,11,i+1)).toISOString().slice(0,10),kospi:2500+i,
    stocks:Array.from({length:110},(_,j)=>{
      const close=25000+i*(j+1)
      return {code:'T'+String(j).padStart(4,'0')+'0',name:'unit '+j,market:'KOSPI',cap:(j===109?2e4:j+1)*1e11,close,rate:100*(j+1)/(close-j-1),value:2e9+j*1e6}
    })
  })))
  const desk=indexDesk(tape)
  for(const w of ['ew','vw','cap10','cap5']){
    const index=desk.run({id:'all',w})
    const [entry,next]=index.rows
    assert.equal(entry.date,tape[22].date)
    assert.equal(entry.fill,tape[21].date)
    near(next.turnover,0)
    if(w.startsWith('cap'))near(entry.positions[0].weight,w==='cap10'?.10:.05)
    near(next.positions[0].weight,entry.positions[0].weight*(1+entry.positions[0].r)/(1+entry.r))
    const x=screenV6(tape,{factor:'momentum',w})
    near(x.spread,x.groups[0].impact-x.groups[4].impact)
    for(const g of [x.long,x.short,...x.groups])near(sum(g.rows.map(s=>s.weight)),1)
  }
  const held=screenV6(tape,{factor:'momentum',cut:'long10',w:'cap5'})
  assert.match(held.long.constraint,/20종목/)
  assert.equal(held.long.impact,null)
  assert.equal(held.long.rows.length,0)
  assert.equal(desk.run({id:'liquid',w:'cap5',top:10}).level,undefined)
})
