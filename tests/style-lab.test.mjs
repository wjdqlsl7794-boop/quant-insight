import {test} from 'node:test'
import assert from 'node:assert/strict'
import {rememberPublic,readPublic,stylePerformance,windowRows,monthlyStyles,conditionalStyle,rollingFactors,sizeSpread,spreadPerformance,conditionalSharpe} from '../public/style-math.js'
import {byRegime} from '../public/quant-stats.js'
import {FACTORS} from '../public/factor-stats.js'
const series=(vw,ew)=>vw.map((r,i)=>({date:'2026-01-0'+(i+2),baseDate:'2026-01-0'+(i+1),vw:r,ew:ew?.[i]??null,n:400}))
const example=[
  {id:'large',series:series([.1,0,0,0,.01],[0,0,0,0,.03])},
  {id:'small',series:series([.2,0,0,0,-.1],[0,0,0,0,.04])}
]
const close=(v,w)=>assert.ok(Math.abs(v-w)<1e-10,v+' ≠ '+w)
test('styles use selected weights only, complete windows and current peers',()=>{
  assert.equal(stylePerformance(example,'vw','1D')[0].id,'large')
  assert.equal(stylePerformance(example,'ew','1D')[0].id,'small')
  const vw=stylePerformance(example,'vw','1W')[0]
  close(vw.values['1W'],1.1*1.01-1)
  assert.equal(vw.values['1M'],null)
  assert.equal(vw.values.YTD,null)
  assert.equal(vw.shift,null)
  assert.deepEqual(windowRows([{date:'2026-01-02',baseDate:'2025-12-30'}],'YTD').length,1)
  assert.throws(()=>stylePerformance(example,'all','1W'))
  assert.equal(stylePerformance([{id:'large',series:series([.1])}],'ew','1D')[0].values['1D'],null)
})
test('KOSPI excess is terminal return difference with exact date anchors',()=>{
  const levels=[{date:'2026-01-01',value:100},{date:'2026-01-06',value:121}]
  const s=stylePerformance(example,'vw','1W',levels,true)[0]
  close(s.values['1W'],1.1*1.01-1.21)
  assert.equal(s.values['1D'],null)
  assert.equal(stylePerformance(example,'vw','1W',[...levels,levels[1]],true)[0].values['1W'],null)
})
test('missing dates and duplicate daily returns are never substituted with zero',()=>{
  const missing=structuredClone(example)
  missing[1].series.splice(2,1)
  assert.equal(stylePerformance(missing,'vw','1W')[1].values['1W'],null)
  missing[1].series.push(missing[1].series.at(-1))
  assert.equal(stylePerformance(missing,'vw','1W').length,1)
})
test('daily size-spread pricing compounds the daily spreads independently',()=>{
  const rows=sizeSpread(example,'vw'),weekly=spreadPerformance(rows)[1]
  close(weekly.r,1.1*.89-1)
  assert.notEqual(weekly.r,weekly.long-weekly.short)
  close(spreadPerformance(sizeSpread(example,'ew'))[1].r,.01)
})
test('snapshot cache only accepts whitelisted public fields and correct model',()=>{
  let raw
  const store={getItem:()=>raw,setItem:(k,v)=>raw=v}
  const point={month:'2026-01',regime:'Expansion',delta:.1,level:1,private:'do not save'}
  const kr={id:'KR_PUBLIC_REGIME_V1',series:[point]}
  rememberPublic({market:{styles:example,stocks:['do not save']},macro:{kr},portfolio:'do not save'},store)
  assert.doesNotMatch(raw,/do not save|portfolio|stocks|private/)
  assert.equal(readPublic(store).kr.length,1)
  assert.equal(readPublic(store).styles.length,2)
  rememberPublic({macro:{kr:{...kr,id:'some-other-model',series:[{...point,month:'2026-02'}]}}},store)
  assert.equal(readPublic(store).kr[0].month,'2026-01')
  rememberPublic({market:{styles:[{id:'large',series:series([0])}]}},store)
  assert.equal(readPublic(store).styles.length,2)
})
test('monthly price compounding excludes stubs and joins the following month only',()=>{
  const rows=Array.from({length:21},(_,i)=>({date:'2026-02-'+String(2+i).padStart(2,'0'),baseDate:i?null:'2026-01-30',r:.01}))
  assert.deepEqual(monthlyStyles(rows),[])
  rows.push({date:'2026-03-02',r:.02})
  close(monthlyStyles(rows)[0].r,1.01**21-1)
  const result=conditionalStyle(rows,[{month:'2026-01',regime:'Recovery'},{month:'2026-02',regime:'Expansion'}])
  assert.equal(result.Recovery.n,1)
  assert.equal(result.Expansion.n,0)
  assert.equal(result.Recovery.hit,1)
})
test('rolling monthly factor windows reject gaps, next-month arithmetic Sharpe uses no extra RF',()=>{
  const rows=['2025-11-28','2025-12-30','2026-01-30'].map((date,i)=>({date,RF:.003,...Object.fromEntries(FACTORS.map(c=>[c,.01*(i+1)]))}))
  close(rollingFactors(rows,'SMB',3).at(-1).r,1.01*1.02*1.03-1)
  assert.equal(rollingFactors([rows[0],rows[2]],'SMB',2).at(-1).r,null)
  const stats=byRegime(rows,[{month:'2025-11',regime:'Expansion'},{month:'2025-12',regime:'Expansion'}],1).Expansion.SMB
  assert.equal(stats.n,2)
  close(stats.mean,.025)
  close(conditionalSharpe(stats),Math.sqrt(12)*.025/Math.sqrt(.00005))
  assert.equal(conditionalSharpe({mean:.02,sd:0}),null)
})
