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

import {treemap} from '../public/model.js'
test('treemap covers both orientations without overlap and preserves source indices',()=>{
  const values=[12,7,0,4,2,1,-1,Infinity,NaN]
  for (const [width,height] of [[950,320],[350,670]]) {
    const cells=treemap(values,width,height)
    assert.deepEqual(cells,treemap(values,width,height))
    assert.deepEqual(cells.map(c=>c.index),[0,1,3,4,5])
    for (const [i,{index,x,y,w,h}] of cells.entries()) {
      assert.ok(x>=0 && y>=0 && x+w<=width+1e-9 && y+h<=height+1e-9)
      assert.ok(Math.abs(w*h/(width*height)-values[index]/26)<1e-12)
      for (const b of cells.slice(0,i)) {
        assert.ok(x+w<=b.x+1e-9 || b.x+b.w<=x+1e-9 || y+h<=b.y+1e-9 || b.y+b.h<=y+1e-9)
      }
    }
  }
})
test('treemap has no artificial area for zero, missing or extremely small amounts',()=>{
  assert.deepEqual(treemap([0,-1,NaN],10,10),[])
  assert.deepEqual(treemap([1],0,10),[])
  assert.deepEqual(treemap([0,1],25,30),[{index:1,x:0,y:0,w:25,h:30}])
  const [,tiny]=treemap([1e18,1],500,300)
  assert.ok(Math.abs(tiny.w*tiny.h/1.5e-13-1)<1e-12)
  assert.ok(treemap([1,1,1,1],100,100).every(c=>c.w===50 && c.h===50))
})
