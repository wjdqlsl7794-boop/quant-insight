import test from 'node:test'
import assert from 'node:assert/strict'
import {initial} from '../public/initial-edition.js'
import {decisionModel,distribution,sampleBand,scenario,valuationBySector} from '../public/analysis-v6.js'
import {segments} from '../public/episode-math.js'
import {koreaModel} from '../public/kr-model.js'
import {routeLink} from '../public/route-v5.js'
import {definitionsV6,factorsV6,cutsV6} from '../public/screen-v6.js'
import {measure,nextSort,orderRows} from '../public/sort-v5.js'
import {estimatesAt} from '../forward-pit.mjs'
const days=(n,v)=>Array.from({length:n+1},(_,i)=>({date:new Date(Date.UTC(2019,1,i+1)).toISOString().slice(0,10),x:i===n?v:i}))
const near=(x,y)=>assert.ok(Math.abs(x-y)<1e-10)
test('comparison excludes current value and honors true 0, 100, ties and missing',()=>{
 for(const [v,rank] of [[-1,0],[100,1],[33,33.5/60]])assert.equal(distribution(days(60,v),'x').rank,rank)
 assert.equal(distribution(days(60,null),'x'),null)
 assert.equal(distribution(days(59,0),'x').rank,null)
 const a=days(60,100);a[2].x=null
 assert.equal(distribution(a,'x').rank,null)
 a[1].date=a[0].date;assert.throws(()=>distribution(a,'x'))
})
test('distribution uses selected window, boundaries and median',()=>{
 const a=days(1300,0)
 for(const n of [252,756,1260])assert.equal(distribution(a,'x',n).n,n)
 assert.equal(distribution(days(60,0),'x').median,29.5)
 assert.equal(distribution(days(126,0),'x').label,'부분 표본')
 assert.throws(()=>distribution(a,'x',29))
})
test('V6 phase months preserve input and recursive prefixes',()=>{
 const old=structuredClone(initial.macro),raw=koreaModel(old),d=decisionModel(old)
 assert.equal(d.id,'KR_PUBLIC_KALMAN_V1')
 assert.equal(raw.id,'KR_PUBLIC_REGIME_V2')
 assert.deepEqual(initial.macro,old)
 const next=structuredClone(old);next.krProxy.series.pop()
 assert.deepEqual(decisionModel(next).series,d.series.slice(0,-1))
 near(d.series.at(-1).level,d.series.at(-2).level*Math.SQRT1_2+raw.series.at(-1).level*(1-Math.SQRT1_2))
 assert.equal(segments(d.series).flatMap(s=>s.rows).length,d.series.filter(r=>r.regime).length)
 assert.deepEqual([11,12,35,36].map(sampleBand),['표본 부족','제한적 연구','제한적 연구','상대적으로 충분'])
})
test('phase sort round trip and stable numeric comparison',()=>{
 assert.deepEqual([null,{i:1,desc:true},{i:1,desc:false},{i:2,desc:false}].map(x=>nextSort(x,1)),[true,false,null,true])
 const v=[['X','N/A'],['A','-1.3%'],['C','+120bp'],['B','+1.2%']]
 for(const d of [true,false])assert.deepEqual(orderRows(v,1,d,(r,i)=>r[i]).map(r=>r[0]),d?['B','C','A','X']:['A','B','C','X'])
 near(measure('−10.1%p'),-.101)
})
test('registry routes cover V6 stock universe and omit unknown fields',()=>{
 for(const f of factorsV6){
  assert.ok(definitionsV6[f]?.formula)
  for(const cut of cutsV6){
   const p=new URL(routeLink('/stocks.html',{factor:f,cut,sector:'전자부품',scope:'market',private:'ignore'}),'https://quantport.vercel.app').searchParams
   assert.equal(p.get('factor'),f);assert.equal(p.get('cut'),cut);assert.equal(p.get('scope'),'market');assert.ok(!p.has('private'))
  }
 }
})
test('harmonic PBR ratio and coverage avoid zero fillers',()=>{
 const stocks=[1,2,3].map(code=>({code,value:1,cap:code}))
 const values=new Map(stocks.map(r=>[r.code,{bp:r.code/10,ep:r.code===2?null:.5}]))
 const sector=valuationBySector(stocks,{1:'a',2:'a',3:'a'},values).get('a')
 near(sector.pbr,6/1.4);assert.equal(sector.per,null)
})
const rows=Array.from({length:50},(_,i)=>({code:String(i),score:25-i,cap:1,quintile:1+Math.floor(i/10)}))
test('capital split does not mutate the original portfolio or exceed single caps',()=>{
 const a=scenario(rows),b=scenario(rows,{mode:'pair'})
 near(a.net,1);near(a.cash,0);near(b.net,.7);near(b.cash,.3)
 near(b.target[0].after,.044);near(b.target.at(-1).after,-.016);near(b.turnover,10*.024+30*.006+10*.036)
 assert.ok(b.scoreAfter>b.scoreBefore);assert.ok(rows.every(x=>!('after' in x)))
 const c=scenario(rows.map((x,i)=>({...x,cap:i===0?500:1})),{w:'vw'})
 near(c.target[0].after,.1);near(c.net,1)
 assert.throws(()=>scenario(rows,{limit:.01}))
 assert.throws(()=>scenario([...rows,rows[0]]))
})
test('forward adapter has no default authority, no post-cutoff revisions',async()=>{
 const at=i=>new Date(Date.UTC(2026,5,i)).toISOString()
 const row={issuer:'unit',field:'eps12m',unit:'KRW',horizon:'12m',vintage:'a',value:1,availableAt:at(1),receivedAt:at(2)}
 const adapter={authorized:true,scope:'internal',vintages:async()=>[row,{...row,vintage:'b',receivedAt:at(4)}]}
 await assert.rejects(estimatesAt(null,at(1)))
 assert.deepEqual(await estimatesAt(adapter,at(1)),[])
 assert.equal((await estimatesAt(adapter,at(3)))[0].vintage,'a')
 assert.equal((await estimatesAt(adapter,at(5)))[0].vintage,'b')
})
