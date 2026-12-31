import test from 'node:test'
import assert from 'node:assert/strict'
import {bucket,sample,setWeight,summarize} from '../public/model.js'
test('all bands disjoint; zero and endpoints exact',()=>{
  assert.deepEqual([-5,-3,-1,-.1,0,.2,1,3,5].map(bucket), [0,1,2,3,4,5,6,7,8])
  const {stocks}=sample()
  const {up,flat,down,bins}=summarize(stocks,{})
  assert.equal(up+flat+down,stocks.length)
  assert.equal(bins.reduce((a,b)=>a+b),stocks.length)
  assert.equal(new Set(stocks.map(s=>s.code)).size,stocks.length)
})
test('daily return uses prior close weights and marks missing prices',()=>{
  const quotes = [{code:'010000',rate:-2},{code:'0000A0',rate:4}]
  const weights = setWeight(setWeight({},'010000',200),'0000A0',300)
  assert.equal(summarize(quotes,weights).median,1)
  assert.ok(Math.abs(summarize(quotes,weights).pnl-.8)<1e-10)
  assert.equal(summarize(quotes.slice(0,1),weights).pnl,null)
  assert.equal(summarize([],{}).median,null)
})
test('weight steps, cap and removal',()=>{
  const weights = setWeight({},'123456',999)
  assert.throws(()=>setWeight(weights,'1234A0',2))
  assert.throws(()=>setWeight(weights,'123456',2.5))
  assert.throws(()=>setWeight(weights,'123456',-1))
  assert.deepEqual(setWeight(weights,'123456',0),{})
  assert.equal(setWeight(weights,'123456',1000)['123456'],1000)
})
