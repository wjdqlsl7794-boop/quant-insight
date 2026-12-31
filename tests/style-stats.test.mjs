import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {parseStyle,performance,etfs,sizeBuckets} from '../public/style-stats.js'

const header=['date',...Object.keys(etfs)].join(',')
const row=(date,r)=>[date,...Array(12).fill(r)].join(',')
test('ETF return series preserve compounding, never substitute zero for a short horizon',()=>{
  const rows=parseStyle([header,row('2025-12',.1),row('2026-01',-.1)].join('\r\n'))
  assert.ok(Math.abs(performance(rows,2).IVV+.01)<1e-10)
  assert.equal(performance(rows,3).IVE,null)
  assert.equal(rows.at(-1).date,'2026-01')
})
test('missing, duplicate, mixed, partial and invalid ETF rows stop import',()=>{
  for(const bad of [row('2025-12',.1),row('2026-02',.1),row('2026-01-01',.1),row('2026-01',-1),row('2026-01',''),row('2026-01','4%'),'2026-01,0.2']){
    assert.throws(()=>parseStyle([header,row('2025-12',.1),bad].join('\n')))
  }
})
test('stock buckets use prior cap estimates, remove invalid values and retain equal weights',()=>{
  const stocks=[{cap:330,rate:10},{cap:200,rate:0},{cap:90,rate:-10},{cap:0,rate:0},{cap:123,rate:-100}]
  const result=sizeBuckets(stocks)
  assert.equal(result.length,4)
  assert.equal(result[0].name,'대형')
  assert.equal(result[2].ew,-.1)
  assert.equal(result[3].n,3)
  assert.equal(result[3].ew,0)
  assert.ok(Math.abs(result[3].vw-1/30)<1e-10)
  assert.equal(result[3].breadth,1/3)
})
test('each public page links to all research views and the shared theme',async()=>{
  for(const page of ['index','data','regime','styles','factors']){
    const html=await readFile(new URL('../public/'+page+'.html',import.meta.url),'utf8')
    for(const file of ['regime.html','styles.html','factors.html','research.css'])assert.ok(html.includes('href="/'+file+'"'))
  }
})
