import assert from 'node:assert/strict'
import test from 'node:test'
import {initial} from '../public/initial-edition.js'
import {koreaModel} from '../public/kr-model.js'
import {forecastStudy,kalmanDiagnostics} from '../public/kalman.js'

const near=(a,b)=>assert.ok(Number.isFinite(a)&&Math.abs(a-b)<1e-12,a+' vs '+b)
const methods=['raw','fixed','initial','expanding','rolling']
const hs=[1,2,3,6]
const sum=xs=>xs.reduce((s,x)=>s+x,0)
const average=xs=>sum(xs)/xs.length

// Independent direct weighted sum for each candidate and brute-force clock.
// Every loss used to select the forecast at t ends strictly before t.
function reference(rows){
  const obs=rows.map(r=>r.level)
  const states=new Map(hs.map(h=>{
    const a=.5**(1/h)
    return [h,obs.map((_,t)=>obs[0]*a**t+(1-a)*sum(obs.slice(1,t+1).map((v,j)=>v*a**(t-j-1))))]
  }))
  function chosen(start,end){
    const loss=h=>sum(obs.slice(start,end).map((v,j)=>(v-states.get(h)[start+j-1])**2))
    return [...hs].sort((a,b)=>loss(a)-loss(b)||a-b)[0]
  }
  const results=[]
  for(let t=24;t<obs.length;t++){
    const initialH=chosen(1,24),expandingH=chosen(1,t),rollingH=chosen(t-23,t)
    const prior=h=>states.get(h)[t-1]
    results.push({initialH,expandingH,rollingH,actual:obs[t],prediction:{
      raw:obs[t-1],fixed:prior(2),initial:prior(initialH),expanding:prior(expandingH),rolling:prior(rollingH)
    }})
  }
  return results
}

test('V5 baseline and MAE use only the public Korean level history, never ECOS coverage counts or US rows',()=>{
  const macro=structuredClone(initial.macro)
  const before=koreaModel(macro).series
  macro.krProxy.validationHistory={from:'2005-01',through:'2026-11',n:263,common:299,overlap:84,matched:83}
  macro.us.series=[]
  const baseline=koreaModel(macro).series
  assert.deepEqual(baseline,before)
  const rows=baseline.filter(r=>r.month>='2023-01'&&r.month<='2026-11')
  assert.equal(rows.length,47)
  const {study,baseline:stats,state,matched}=kalmanDiagnostics(rows)
  assert.deepEqual([stats.n,stats.segments,state.segments,matched],[46,30,19,31])
  assert.equal(study.rows.length,23)
  assert.equal(study.rows[0].month,'2025-01')
  for(const row of rows)near(row.level,average(row.z))
  near(study.rmse.raw,.6228059181966522)
  near(study.mae.raw,.4951841644891424)
  near(study.rmse.fixed,.6727937677098194)
  near(study.mae.fixed,.5395435462299529)
  for(const method of ['initial','expanding','rolling']){
    near(study.rmse[method],.6052677760485234)
    near(study.mae[method],.4875983446312446)
  }
})

test('V5 changing volatility makes rolling and expanding choices diverge while retaining a strict one-step boundary',()=>{
  // Deterministic functional fixture, independent of research inputs.
  const rows=Array.from({length:90},(_,i)=>({month:new Date(Date.UTC(2010,i)).toISOString().slice(0,7),
    level:i<45?i*.3:13.5+(i%2?1:-1)}))
  const expected=reference(rows),actual=forecastStudy(rows)
  assert.ok(expected.some(r=>r.expandingH!==r.rollingH))
  for(const [i,r] of expected.entries()){
    for(const key of ['initialH','expandingH','rollingH'])assert.equal(actual.rows[i][key],r[key])
    for(const method of methods)near(actual.rows[i].prediction[method],r.prediction[method])
  }
  for(const method of methods){
    const errors=expected.map(r=>r.actual-r.prediction[method])
    near(actual.mae[method],average(errors.map(Math.abs)))
    near(actual.rmse[method],Math.sqrt(average(errors.map(v=>v*v))))
  }
  const changed=rows.map((r,i)=>i===72?{...r,level:1000}:r)
  const revised=forecastStudy(changed)
  assert.deepEqual(actual.rows.slice(0,48),revised.rows.slice(0,48))
  assert.deepEqual(actual.rows[48].prediction,revised.rows[48].prediction)
})

test('V5 metrics are null below 25 consecutive observations and the training clock restarts at gaps',()=>{
  const rows=koreaModel(initial.macro).series
  for(const sample of [[],rows.slice(0,24),rows.filter((_,i)=>i!==23)]){
    const result=forecastStudy(sample)
    assert.equal(result.rows.length,0)
    for(const method of methods){
      assert.equal(result.rmse[method],null)
      assert.equal(result.mae[method],null)
    }
  }
  const first=forecastStudy(rows.slice(0,25))
  for(const method of methods)near(first.mae[method],first.rmse[method])
})
