import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {LONG_HEADER,parseLongHistory} from '../public/long-history.js'
import {kalmanSeries} from '../public/kalman.js'
import {fitPublicRegime} from '../public-macro.mjs'

const month=i=>new Date(Date.UTC(2001,i+1,1)).toISOString().slice(0,7)
const row=i=>[month(i),89+Math.sin(i),1010+i*i/20,80+(i%29)+i/7,(i%3-1)*.5]
const data=n=>Array.from({length:n},(_,i)=>row(i))
const csv=a=>'\uFEFF'+LONG_HEADER+'\r\n'+a.map(r=>r.join(',')).join('\r\n')+'\r\n'
const now=new Date('2027-01-01T00:00:00Z')
const preview=rows=>parseLongHistory(csv(rows),{now})
test('private monthly history reproduces V2 arithmetic, dates and labels without changing the public model',()=>{
  const a=data(167)
  const result=preview(a)
  assert.equal(result.id,'KR_LOCAL_HISTORY_V1')
  assert.equal(result.series[0].month,'2005-01')
  assert.equal(result.series.length,120)
  assert.equal(result.series[0].regime,null)
  assert.equal(result.excluded,0)
  const expected=fitPublicRegime('krProxy',a.slice(12).map(([month,cli,price,semi,spread],i)=>({
    month,benchmark:price,values:[cli,100*(price/a[i+11][2]-1),100*(semi/a[i][3]-1),spread]
  })))
  assert.deepEqual(result.series,expected.map(({blocks,...r})=>r))
  assert.deepEqual(kalmanSeries(result.series),kalmanSeries(expected))
})
test('47 lead-in observations and a full month are required, preview starts no earlier than 2005',()=>{
  assert.throws(()=>preview(data(47)),/48개월/)
  assert.equal(preview(data(48)).series.length,1)
  const early=data(52).map((r,i)=>[month(i-4),...r.slice(1)])
  const first=preview(early).series[0]
  assert.equal(first.month,'2005-01')
  assert.equal(first.delta,null)
  const n=49
  const a=data(n)
  assert.throws(()=>parseLongHistory(csv(a),{now:new Date('2005-02-28T14:59:59.000Z')}),/종료한 달/)
  assert.equal(parseLongHistory(csv(a),{now:new Date('2005-02-28T15:00:00.000Z')}).series.length,2)
})
test('reject duplicate months, gaps, injection, nonpositive levels, mixed units and invalid windows',()=>{
  for(const [field,value] of [[0,month(3)],[0,'2001-13'],[0,'2001-06-01'],[1,0],[2,-1],[3,0],[4,'=1+1'],[1,'NaN'],[3,''],[4,'2%'],[4,'1e-999'],[1,'12,345']]){
    const a=data(52)
    a[4][field]=value
    assert.throws(()=>preview(a))
  }
  assert.throws(()=>parseLongHistory(csv(data(52)).replace('curve_pp','curve'),{now}))
  assert.throws(()=>preview(data(52).filter((_,i)=>i!==12)),/누락/)
  assert.throws(()=>preview(data(52).map(r=>[...r.slice(0,4),0])),/표준편차/)
  const a=data(96)
  for(let i=20;i<58;i++)a[i][4]=0
  const result=preview(a)
  assert.ok(result.excluded>0)
  assert.equal(result.series.find(x=>x.month===month(59)).delta,null)
})
test('long-history code has no data transmission or persistence dependencies',async()=>{
  for(const filename of ['long-history.js','kalman-view.js','kalman.js']){
    const src=await readFile(new URL('../public/'+filename,import.meta.url),'utf8')
    assert.doesNotMatch(src,/\b(fetch|XMLHttpRequest|sendBeacon|localStorage|sessionStorage|indexedDB|WebSocket|BroadcastChannel|postMessage)\b/)
  }
})
