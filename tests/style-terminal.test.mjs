import test from 'node:test'
import assert from 'node:assert/strict'
import {addPriceStyles} from '../price-portfolios.mjs'
import {initial} from '../public/initial-edition.js'
import {readPublic,rememberPublic,priceSpread,publicPairs,pairMetrics,rollingSharpe,rollingDaily,stylePerformance,continuous,rollingRank,pairCorrelation,monthlyPair} from '../public/style-math.js'
const close=(actual,expected)=>assert.ok(Math.abs(actual-expected)<1e-11,actual+' vs '+expected)
const rows=Array.from({length:10},(_,i)=>({code:String(i),cap:1000,r:.01*i}))
const history=n=>Array.from({length:n},(_,j)=>({byCode:new Map(rows.map(({code},i)=>[code,{
  close:100,rate:(j%2===0?2:-1)*(i+1)/10,cap:1000,value:i*100}]))}))
function baskets(panel,stocks=rows){
  const output={}
  addPriceStyles(stocks,panel,(k,group)=>{output[k]=group.map(s=>s.code).sort()})
  return output
}

test('lagged factor buckets never look at the observed return or fill insufficient history',()=>{
  assert.deepEqual(baskets(history(19)),{})
  const output=baskets(history(20))
  assert.deepEqual(output.lowBeta,['0','1'])
  assert.deepEqual(output.highBeta,['8','9'])
  assert.deepEqual(output.highVol,['8','9'])
  assert.deepEqual(output.weak,['0','1'])
  assert.deepEqual(output.liquid,['8','9'])
  assert.deepEqual(output.illiquid,['0','1'])
  assert.equal(output.longTrend,undefined)
  assert.deepEqual(output,baskets(history(20),rows.map(s=>({...s,r:-.5}))))
  assert.equal(baskets(history(251)).longTrend,undefined)
  const full=history(252)
  const long=baskets(full).longTrend
  assert.deepEqual(long,['8','9'])
  for(const day of full.slice(-21))day.byCode.get('9').rate=-25
  assert.deepEqual(baskets(full).longTrend,long)
})
test('no constant market beta, no synthetic volume or data for incomplete lookbacks',()=>{
  const missing=history(20)
  for(const d of missing)for(const q of d.byCode.values()){delete q.value;q.rate=0}
  assert.deepEqual(baskets(missing),{})
  const short=history(20)
  short[0].byCode.delete('9')
  assert.ok(!Object.values(baskets(short)).flat().includes('9'))
})
test('daily spread requires matched prior dates and the selected weighting scheme',()=>{
  const leg=(id,baseDate,vw,ew)=>({id,series:[{date:'2026-07-03',baseDate,vw,ew}]})
  const x=leg('lowBeta','2026-07-02',.1,.2),y=leg('highBeta','2026-07-02',.02,.17)
  close(priceSpread([x,y],'vw',x.id,y.id)[0].r,.08)
  close(priceSpread([x,y],'ew',x.id,y.id)[0].r,.03)
  close(priceSpread([x,y],'ew',y.id,x.id)[0].r,-.03)
  y.series[0].baseDate='2026-07-01'
  assert.equal(priceSpread([x,y],'vw',x.id,y.id)[0].r,null)
  assert.deepEqual(publicPairs([x,y],'vw'),[])
})
test('returns, drawdown from initial wealth, hit ratio and rolling ranks use the true sample',()=>{
  const series=[-.1,.2,-.15].map((r,i)=>({date:'2026-01-0'+(i+1),r}))
  const stats=pairMetrics(series)
  close(stats.net,.9*1.2*.85-1)
  close(stats.mdd,-.15)
  close(stats.hit,1/3)
  close(rollingDaily(series,2).at(-1).r,.02)
  const ranks=rollingRank([{id:'a',rows:series},{id:'b',rows:series.map(s=>({...s,r:0}))}],1)
  assert.deepEqual(ranks[0].rows.map(s=>s.r),[2,1,2])
  series[1].r=null
  assert.equal(pairMetrics(series),null)
  assert.equal(rollingDaily(series,2).at(-1).r,null)
  assert.equal(continuous(series).length,1)
})
test('monthly rolling Sharpe uses the supplier geometric return and excludes gaps and flat samples',()=>{
  const observations=[.01,.03].map((SMB,i)=>({date:'2026-0'+(i+1)+'-23',SMB,RF:.99}))
  close(rollingSharpe(observations,'SMB',2)[0].r,((1.01*1.03)**6-1)/Math.sqrt(.0002*12))
  observations[1].SMB=.01
  assert.equal(rollingSharpe(observations,'SMB',2)[0].r,null)
  observations[1]={date:'2026-03-24',SMB:.03}
  assert.equal(rollingSharpe(observations,'SMB',2)[0].r,null)
})
test('launch snapshot supports public pair views with no local file, V1 data never overwrites V2 cache',()=>{
  const styles=initial.market.styles
  for(const w of ['vw','ew']){
    const pairs=publicPairs(styles,w)
    assert.ok(pairs.length>=6)
    assert.ok(pairs.every(p=>p.rows.length>=5&&p.rows.at(-1).date===initial.market.asOf))
    const signals=stylePerformance(styles,w,'1W').filter(s=>s.rank)
    assert.ok(signals.length>=11)
    assert.ok(signals.every(s=>Number.isFinite(s.values['1W'])))
  }
  let raw
  const store={getItem:()=>raw,setItem:(_,v)=>raw=v}
  rememberPublic(initial,store)
  const v2=readPublic(store)
  assert.equal(v2.modelId,'KR_PUBLIC_REGIME_V2')
  assert.ok(v2.kr.length>0)
  rememberPublic({macro:{kr:{id:'KR_PUBLIC_REGIME_V1',series:[{month:'2027-11',regime:'Expansion',level:.1,delta:.1}]}}},store)
  assert.deepEqual(readPublic(store).kr,v2.kr)
})
test('paired returns use only matching months and correlation excludes constant or mismatched legs',()=>{
  const rows=[{date:'2025-10-31',MOM:.1,HML:.02},{date:'2025-12-30',MOM:-.03,HML:.01},{date:'2026-01-30',MOM:.1,HML:.03}]
  const forward=monthlyPair(rows,'MOM','HML'),reverse=monthlyPair(rows,'HML','MOM')
  assert.equal(forward.length,2)
  close(pairMetrics(forward).net,.96*1.07-1)
  const pairs=[{label:'first',rows:forward},{label:'second',rows:reverse},{label:'flat',rows:reverse.map(r=>({...r,r:0}))}]
  const result=pairCorrelation(pairs)
  assert.equal(result.n,2)
  assert.equal(result.labels.length,2)
  close(result.values[0][1],-1)
  pairs[0].rows[0].date='2025-11-28'
  assert.equal(pairCorrelation(pairs),null)
})
