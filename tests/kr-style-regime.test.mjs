import test from 'node:test'
import assert from 'node:assert/strict'
import {initial} from '../public/initial-edition.js'
import {koreaModel} from '../public/kr-model.js'
import {styleRegimes,phases} from '../public/style-math.js'
import {kalmanSeries} from '../public/kalman.js'
import {conditional,regimeKeys} from '../public/rotation.js'

const seed=initial.macro
const raw=koreaModel(seed).series
const slice=n=>({...seed,krProxy:{...seed.krProxy,series:raw.slice(0,n)}})
test('Style and KRX phase labels use the same one-sided index as the Korean dashboard',()=>{
  const rows=styleRegimes(seed)
  assert.deepEqual(rows,kalmanSeries(raw).filter(r=>r.regime))
  assert.notDeepEqual(rows.map(r=>r.regime),raw.filter(r=>r.regime).map(r=>r.regime))
  assert.equal(phases.Slowdown,'후퇴')
  assert.equal(rows[0].month,raw[1].month)
  assert.equal(rows[0].level,raw[0].level+(raw[1].level-raw[0].level)*(1-Math.sqrt(.5)))
})
test('A stale or malformed release cannot replace the complete baseline, and new months preserve earlier states',()=>{
  const earlier=slice(-5), latest=styleRegimes(seed)
  const invalid=structuredClone(seed)
  invalid.krProxy.series[0].level+=1
  assert.deepEqual(styleRegimes(seed,earlier),latest)
  assert.deepEqual(styleRegimes(seed,invalid),latest)
  assert.deepEqual(styleRegimes(earlier,seed),latest)
  const prefix=styleRegimes(earlier)
  assert.deepEqual(prefix,latest.slice(0,prefix.length))
  assert.deepEqual(styleRegimes(undefined,undefined),[])
})
test('Each regime count uses the intersection of real observations and matching months',()=>{
  const phases=styleRegimes(seed)
  const observed=raw.slice(0,-3).map(r=>({date:r.month+'-01',x:r.level,y:r.raw}))
  const stats=conditional({list:[{id:'x'}],rows:observed,benchmark:'y'},phases,0,true)
  for(const k of regimeKeys){
    const n=phases.filter(r=>r.regime===k&&observed.some(p=>p.date.startsWith(r.month))).length
    assert.equal(stats[k].x.n,n)
    if(n)assert.equal(stats[k].x.avg,0)
  }
})
