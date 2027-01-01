import test from 'node:test'
import assert from 'node:assert/strict'
import {forecastStudy,kalmanSeries,sensitivitySteps,transitionMatrix} from '../public/kalman.js'
import {sampleBand,quantiles,segments,summary,panels,checkedStudy,rankRun} from '../public/episode-math.js'

const month=i=>new Date(Date.UTC(2010,i,1)).toISOString().slice(0,7)
const near=(a,b)=>assert.ok(Number.isFinite(a)&&Math.abs(a-b)<1e-11, [a,b].join(' vs '))
const series=xs=>xs.map((level,i)=>({level,month:month(i)}))

test('rolling model uses 23 forecast errors inside the prior 24 observations, with unchanged past predictions',()=>{
  const raw=series(Array.from({length:140},(_,i)=>i<65?Math.sin(i*.06):(-1)**i))
  const study=forecastStudy(raw),prefix=forecastStudy(raw.slice(0,91))
  assert.equal(study.rows.length,116)
  assert.deepEqual(prefix.rows,study.rows.slice(0,67))
  assert.ok(new Set(study.rows.map(r=>r.rollingH)).size>1)
  const states=sensitivitySteps.map(h=>kalmanSeries(raw,h))
  for(const [offset,r] of study.rows.entries()){
    const t=offset+24
    const losses=states.map(s=>raw.slice(t-23,t).reduce((sum,y,j)=>sum+(y.level-s[t-24+j].level)**2,0))
    const best=losses.indexOf(Math.min(...losses))
    assert.equal(r.rollingH,sensitivitySteps[best])
    near(r.prediction.rolling,states[best][t-1].level)
  }
  near(study.rmse.rolling,Math.sqrt(study.rows.reduce((acc,r)=>acc+(r.actual-r.prediction.rolling)**2,0)/116))
  assert.equal(forecastStudy([...raw.slice(0,23),...raw.slice(24,48)]).rows.length,0)
})

test('transitions count adjacent labeled months only and normalize by outgoing count',()=>{
  const [r,e,s,c]=transitionMatrix(['Recovery','Recovery','Expansion',null,'Contraction','Expansion','Slowdown'].map((regime,i)=>({regime,month:month(i+(i>=5))})))
  assert.deepEqual(r.cells.map(x=>x.share),[.5,.5,0,0])
  assert.deepEqual(e.cells.map(x=>x.share),[0,0,1,0])
  assert.equal(r.n+e.n+s.n+c.n,3)
  assert.ok(c.cells.every(x=>x.share===null&&x.count===0))
})
test('coverage labels include all boundaries and quartiles use linear interpolation',()=>{
  assert.deepEqual([0,5,6,11,12,23,24].map(sampleBand),['공통월 없음','탐색적 참고','표본 제한','표본 제한','분석 가능','분석 가능','상대적으로 충분'])
  assert.deepEqual(quantiles([20,null,30,NaN,0,10]),[0,7.5,15,22.5,30])
  assert.equal(quantiles([]),null)
  assert.deepEqual(quantiles([2]),[2,2,2,2,2])
})
test('pairwise valid hit, beat and risk samples do not bridge separate episodes or impute RF',()=>{
  const rows=[0,1,3,4].map(i=>({month:month(i),regime:'Recovery'}))
  const map=a=>new Map(a.map((v,i)=>[rows[i].month,v]))
  const asset={values:map([.1,-.2,-.1,0])},bm=map([0,null,-.1,.1]),rf=map([.02,0])
  const runs=segments(rows)
  const x=summary(runs,asset,bm,rf)
  assert.deepEqual([x.n,x.nExcess,x.nSharpe,x.paths],[4,3,2,2])
  near(x.hit,.25);near(x.beat,1/3);near(x.mean,-.05);near(x.ir,0)
  near(x.sharpe,-.06*Math.sqrt(12)/(.14*Math.sqrt(2)))
  near(x.se,Math.sqrt(.05/3)/2)
  near(x.worst,-.2);near(x.avgDD,-.15)
  assert.equal(x.total,null)
  const ls=summary(runs,{...asset,spread:true},bm,rf)
  assert.deepEqual([ls.nSharpe,ls.excess,ls.beat,ls.ir],[4,null,null,null])
  near(ls.sharpe,Math.sqrt(12)*x.mean/x.sd)
  const other={values:map([.5,null,.1,.2])}
  assert.equal(rankRun(runs[0],{list:[asset,other]},bm,rf).length,1)
})
const indexMonths=[{month:month(0),kospi:.02,kosdaq:0,momentum:null,lowVol:null},
  {month:month(1),kospi:.1,kosdaq:.2,momentum:.2,lowVol:(.1+.2)/2}]
const data={market:{indexMonths}}
test('two-market spreads disclose warmup, use correct legs and leave neutral ties at zero',()=>{
  const {groups}=panels(data,{},{},'vw')
  assert.deepEqual(groups.map(g=>g.id),['index','markets'])
  const [daq,trend,risk]=groups[1].list
  assert.ok(groups[1].list.every(a=>a.spread))
  near(daq.values.get(month(0)),-.02)
  near(trend.values.get(month(1)),.1)
  near(risk.values.get(month(1)),0)
  assert.equal(trend.values.has(month(0)),false)
})
test('fixed cohort requires EW, displays caveat and keeps null legs out of monthly spreads',()=>{
  const study={from:month(0),through:month(2),universe:120,rows:[
    {month:month(0),n:62,momentum:.04,weak:null},
    {month:month(1),n:64,momentum:null,weak:null},
    {month:month(2),n:60,momentum:-.03,weak:-.1}]}
  assert.equal(checkedStudy(study),study)
  for(const bad of [{n:121},{month:month(0)},{momentum:'0.01'},{weak:-1.2}]){
    const copy=structuredClone(study)
    Object.assign(copy.rows[1],bad)
    assert.equal(checkedStudy(copy),null)
  }
  const view=w=>panels(data,{},{},w,study).groups
  assert.deepEqual(view('vw').map(g=>g.id),['index','markets'])
  const [,long,pairs]=view('ew')
  assert.match(long.label,/생존편향.*미수정 종가.*동일가중.*거래 전제 없음/)
  assert.equal(long.list[0].values.size,2)
  assert.equal(pairs.list[0].values.size,1)
  near(pairs.list[0].values.get(month(2)),.07)
})
