import test from 'node:test'
import assert from 'node:assert/strict'
import {app} from '../server.mjs'
import {KEYS} from '../public/regime-input.js'
import {confidence,phase,kalman,fitModel,withRealYield} from '../public/regime-model.js'
const row=(month,x)=>({month,...Object.fromEntries(KEYS.map((k,i)=>[k,x*(i+1)]))})
const sample=[row('2020-01',0),row('2020-02',2),row('2020-03',1)]
const near=(x,y)=>assert.ok(Math.abs(x-y)<1e-12,x+' ≠ '+y)
test('Model B uses equal blocks, population standardisation, signed risks and no PCA',()=>{
  const {series}=fitModel(sample)
  const z=Math.sqrt(1.5)
  assert.equal(series.length,3)
  series[1].blocks.forEach((x,i)=>near(x,i<4?z:-z))
  near(series[1].raw,z/7)
  near(series[0].level,-z/7)
  assert.equal(series[0].regime,null)
  assert.equal(series[1].regime,'Recovery')
  const changed=structuredClone(sample)
  changed[0][KEYS[0]]=2;changed[1][KEYS[0]]=0
  near(fitModel(changed).series[1].blocks[0],z/3)
})
test('Kalman updates first covariance, variance floors and forward state',()=>{
  const signal=kalman([0,1,0,-1])
  near(signal.R,8/9)
  near(signal.Q,2/45)
  near(signal.levels[1],.35987509758001557)
  near(signal.levels[3],-.06374508162108539)
  near(kalman([1,1]).R,1e-6)
  near(kalman([1,1]).Q,1e-7)
  assert.throws(()=>kalman([1,null]))
})
test('Only reported trailing cells affect normalization, no partial signal or hidden monthly gap',()=>{
  const pending={month:'2020-04',[KEYS[3]]:400}
  const result=fitModel([...sample,pending])
  assert.equal(result.series.length,3)
  assert.notEqual(result.series[0].raw,fitModel(sample).series[0].raw)
  assert.deepEqual(result.pending,[pending])
  assert.throws(()=>fitModel([sample[0],sample[2]]),/직전/)
  assert.throws(()=>fitModel([sample[0],{month:'2020-02',[KEYS[1]]:1},sample[2]]),/누락/)
  assert.throws(()=>fitModel([sample[0],row('2020-02',0)]),/표준편차/)
  assert.equal(fitModel([]).series.length,0)
})
test('Native H.15 completes the matching month only. No comparison rates enter the model or mutate manual observations',()=>{
  const a=structuredClone(sample)
  delete a[1][KEYS[8]]
  delete a[2][KEYS[3]]
  delete a[2][KEYS[8]]
  const b=withRealYield(a,['T10Y2Y','FII10','T5YIE','T10YIE'].map(id=>({id,points:
    [...sample,{month:'2020-04'}].map(r=>({month:r.month,value:5}))})))
  assert.equal(a[1][KEYS[8]],undefined)
  assert.deepEqual(b,[sample[0],{...sample[1],[KEYS[8]]:5},a[2]])
})
test('Directional quadrants and auxiliary signal agreement',()=>{
  assert.deepEqual([[1,1],[1,-1],[-1,-1],[-1,1],[0,1],[1,0]].map(a=>phase(...a)),
    ['Expansion','Slowdown','Contraction','Recovery',null,null])
  assert.equal(confidence('Slowdown','Expansion',.415),'Medium')
  assert.equal(confidence('Recovery','Expansion',-3),'Medium-High')
  assert.equal(confidence('Contraction','Contraction',4),'Low')
  assert.equal(confidence('Contraction','Contraction',-4),'High')
  assert.equal(confidence('Expansion','',null),null)
})
test('Public assets are explicitly allowlisted and no upload endpoint is created',async()=>{
  const server=await app({env:{}})
  const request=async (url,method='GET')=>{
    let status,body
    await server.listeners('request')[0]({url,method,headers:{}},{
      setHeader(){},writeHead(code){status=code},end(bytes){body=String(bytes)}
    })
    return {status,body}
  }
  for (const path of ['regime.html','regime.css','regime.js','regime-model.js','regime-input.js'])
    assert.equal((await request('/'+path)).status,200)
  assert.match((await request('/data.html')).body,/href="\/regime.html"/)
  assert.equal((await request('/convert-regime.py')).status,404)
  assert.equal((await request('/api/insights?source=regime','POST')).status,405)
})
