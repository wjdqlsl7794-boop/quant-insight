import {test} from 'node:test'
import assert from 'node:assert/strict'
import {initial} from '../public/initial-edition.js'
import {koreaModel,KR_MODEL_ID} from '../public/kr-model.js'
import {kalmanSeries,kalmanParameters,KR_KALMAN_ID,forecastStudy,kalmanDiagnostics,regimeSummary,transitionDelays} from '../public/kalman.js'
import {koreaPath} from '../public/kalman-view.js'
import {fitPublicRegime} from '../public-macro.mjs'
const month=i=>new Date(Date.UTC(2020,i,1)).toISOString().slice(0,7)
const rows=xs=>xs.map((level,i)=>({month:month(i),level}))
const near=(x,y)=>assert.ok(Math.abs(x-y)<1e-11,x+' vs '+y)
const daily=koreaModel(initial.macro).series

test('Korean state uses the frozen four-variable mean after 36 observations and rejects the US series',()=>{
  const source=Array.from({length:60},(_,i)=>({month:month(i),values:[i,i*i,i%5,Math.sin(i)]}))
  const raw=fitPublicRegime('krProxy',source)
  assert.equal(raw.length,25)
  const copy=structuredClone(raw)
  const filtered=kalmanSeries(raw)
  const w=source.slice(0,36)
  const z=w[0].values.map((_,j)=>{
    const avg=w.reduce((s,r)=>s+r.values[j],0)/36
    const varPop=w.reduce((s,r)=>s+r.values[j]**2,0)/36-avg**2
    return (w.at(-1).values[j]-avg)/Math.sqrt(varPop)
  })
  near(filtered[0].level,z.reduce((s,a)=>s+a,0)/4)
  assert.deepEqual(raw,copy)
  assert.deepEqual(raw.map(r=>r.level),filtered.map(r=>r.raw))
  assert.equal(KR_KALMAN_ID,'KR_PUBLIC_KALMAN_V1')
  assert.equal(KR_MODEL_ID,'KR_PUBLIC_REGIME_V2')
  assert.throws(()=>kalmanSeries(initial.macro.us.series))
})

test('Korea Kalman steady-state local level agrees with a direct exponential sum and has the declared half-life',()=>{
  for(const h of [1,2,3,6]){
    const {Q,R,P0,gain}=kalmanParameters(h)
    near((P0+Q)/(P0+Q+R),gain)
    const check=kalmanSeries(rows([1,0,0,0,0,0,0]),h)
    near(check[h].level,.5)
    const k=1-2**(-1/h)
    const states=kalmanSeries(daily,h)
    states.forEach((s,i)=>{
      const expected=daily[0].level*(1-k)**i+daily.slice(1,i+1).reduce((sum,r,j)=>sum+r.level*k*(1-k)**(i-j-1),0)
      near(s.level,expected)
      if(i) near(s.delta,s.level-states[i-1].level)
    })
  }
  assert.throws(()=>kalmanParameters(0))
})

test('first point, zero, gaps and invalid months are not assigned arbitrary labels',()=>{
  const k=kalmanSeries(rows([1,-1,-2,0,2,0]),1)
  assert.deepEqual(k.map(r=>r.regime),[null,null,'Contraction','Recovery','Expansion','Slowdown'])
  assert.equal(kalmanSeries(rows([1,1]))[1].regime,null)
  const [a,b,c]=rows([1,2,3])
  const gap=kalmanSeries([a,c]).at(-1)
  assert.equal(gap.delta,null)
  assert.equal(gap.gain,null)
  assert.equal(gap.level,3)
  assert.equal(gap.regime,null)
  for(const bad of [[a,a],[b,a],[{...a,month:'2025-13'}],[{...a,level:NaN}],[{...a,raw:2}]])assert.throws(()=>kalmanSeries(bad))
})

test('new months leave all prior states and one-step forecasts unchanged; revisions propagate only from the affected month',()=>{
  const full=kalmanSeries(daily)
  const study=forecastStudy(daily)
  for(let i=1;i<=daily.length;i++){
    const prefix=daily.slice(0,i)
    assert.deepEqual(kalmanSeries(prefix),full.slice(0,i))
    assert.deepEqual(forecastStudy(prefix).rows,study.rows.slice(0,Math.max(0,i-24)))
  }
  const source=rows(Array.from({length:48},(_,i)=>Math.sin(i/9)))
  const revised=structuredClone(source)
  revised[29].level+=2
  assert.deepEqual(kalmanSeries(source).slice(0,29),kalmanSeries(revised).slice(0,29))
  assert.notEqual(kalmanSeries(source)[29].level,kalmanSeries(revised)[29].level)
  assert.deepEqual(forecastStudy(source).rows[5].prediction,forecastStudy(revised).rows[5].prediction)
  const interrupted=source.filter((_,i)=>i!==23)
  assert.equal(forecastStudy(interrupted).rows.length,0)
})

test('transition frequency excludes gaps and boundaries and distinguishes missed, prior and right-censored responses',()=>{
  const r=sequence=>[...sequence].map((regime,i)=>({month:month(i),regime:regime==='R'?'Recovery':'Expansion'}))
  const baseline=r('REREERRRE')
  const filtered=r('RRRREERRR')
  const s=regimeSummary(baseline)
  assert.equal(s.n,9)
  assert.equal(s.transitions,5)
  assert.equal(s.average,9/6)
  near(s.perYear,12*5/8)
  const t=transitionDelays(baseline,filtered)
  assert.deepEqual(t.events.map(e=>e.status),['missed','prior','matched','matched','pending'])
  assert.equal(t.mean,1)
  assert.equal(regimeSummary([baseline[0],baseline[3]]).transitions,0)
  assert.throws(()=>transitionDelays(filtered,baseline.slice(1)))
  const d=kalmanDiagnostics(daily)
  assert.equal(d.transitions.events.length,d.baseline.transitions)
  assert.equal(d.sensitivity.length,4)
})

test('KOSPI history uses contiguous public monthly price returns, never guessed prices for gaps',()=>{
  const idx=[{month:'2020-02',kospi:.1},{month:'2020-03',kospi:-.05}]
  const path=koreaPath([],idx)
  assert.equal(path.rebased,true)
  near(path.close.get('2020-03'),104.5)
  const k=[{month:'2020-02',benchmark:2345}]
  const gap=koreaPath(k,[idx[0],{month:'2020-04',kospi:.5}])
  assert.deepEqual([...gap.close],[['2020-02',2345]])
  assert.equal(gap.rebased,false)
})
