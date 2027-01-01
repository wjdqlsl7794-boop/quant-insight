import test from 'node:test'
import assert from 'node:assert/strict'
import {buildTape} from '../public/stock-engine.js'
import {screenV5,screenEligibility} from '../public/screen-v5.js'
const near=(a,b)=>assert.ok(Number.isFinite(a)&&Math.abs(a-b)<1e-10,String(a)+' vs '+String(b))
const sum=values=>values.reduce((a,b)=>a+b,0)
function fixture(n=58){
  // Isolated arithmetic fixtures, never used by the web client or publisher.
  return Array.from({length:30},(_,d)=>({
    date:new Date(Date.UTC(2024,0,1+d)).toISOString().slice(0,10),kospi:2000+d,
    stocks:Array.from({length:n},(_,j)=>{
      const price=1e5+d*(j-28)*12
      return {code:String((j+1)*10).padStart(6,'0'),name:'테스트 '+j,market:j<30?'KOSPI':'KOSDAQ',
        close:price,cap:(j+2)*1e11,value:2e9+j*1e8,rate:(price/(price-(j-28)*12)-1)*100}
    })
  }))
}
test('eligibility excludes inactive, flags, identity, flat prices and split boundaries across codes',()=>{
  const days=fixture(),j=28
  for(const d of days){
    d.stocks[0].value=0
    d.stocks[1].name='테스트스팩'
    d.stocks[2].name='테스트리츠'
    d.stocks[3].code='000045';d.stocks[3].name='테스트우'
  }
  days[j].stocks[4].managed=true
  days[j].stocks[5].suspended=true
  days[j].stocks[6].close*=2
  days[j-1].stocks[7].value=0
  days[j-1].stocks[8].value=0
  days[j-2].stocks[8].value=0
  const tape=buildTape(days)
  const result=screenV5(tape,{factor:'small'})
  const rejected=new Map(result.excluded.map(r=>[r.code,r.reasons]))
  for(const k of [0,1,2,3,4,5,6,8,28])assert.ok(rejected.has(days[j].stocks[k].code))
  assert.deepEqual(screenEligibility(tape,j,days[j].stocks[7]).reasons,[])
  assert.ok(rejected.get(days[j].stocks[8].code).includes('거래일 비율'))
  assert.equal(screenV5(tape,{factor:'small',type:'preferred'}).eligible,1)
  assert.equal(screenV5(tape,{factor:'small',type:'reit'}).eligible,1)
  assert.equal(screenV5(tape,{factor:'small',i:19}).eligible,0)
})
test('21-day signal, percentile, annual risk, sign, disjoint quintiles and tie handling',()=>{
  const days=fixture()
  for(const d of days)Object.assign(d.stocks[0],{close:d.stocks[1].close,rate:d.stocks[1].rate})
  const tape=buildTape(days),q=screenV5(tape,{cut:'quintiles'})
  assert.equal(q.eligible,57)
  assert.deepEqual(q.groups.map(g=>g.rows.length),[11,11,13,11,11])
  assert.equal(new Set(q.groups.flatMap(g=>g.rows.map(r=>r.code))).size,q.eligible)
  near(q.scores.at(-1).percentile,1/57)
  assert.equal(q.scores.at(-1).percentile,q.scores.at(-2).percentile)
  near(q.scores[0].raw,days[28].stocks[57].close/days[7].stocks[57].close-1)
  near(sum(q.scores.map(r=>r.score)),0)
  near(sum(q.scores.map(r=>r.score**2)),q.eligible)
  near(q.spread,q.groups[0].impact-q.groups[4].impact)
  near(q.spread,-screenV5(tape,{factor:'weak'}).spread)
  assert.equal(screenV5(tape,{factor:'lowVol'}).eligible,0)
  const metrics=Object.fromEntries(days[28].stocks.map((s,k)=>[s.code,{lowVol:.2+k*.005,lowBeta:2-k*.01,n:k<2?180:252}]))
  const risks={[days[28].date]:metrics}
  const v=screenV5(tape,{factor:'lowVol',risks})
  assert.equal(v.eligible,q.eligible-2)
  near(v.scores[0].raw,.21)
  assert.ok(v.scores[0].score>0)
  near(screenV5(tape,{factor:'lowBeta',risks}).scores[0].raw,1.43)
  assert.equal(screenV5(tape,{factor:'lowBeta',risks,i:28}).eligible,0)
})
test('Top 10 reweights each side; ordinary 20% representative ten retain original weights',()=>{
  const tape=buildTape(fixture(85))
  for(const w of ['ew','vw']){
    const q=screenV5(tape,{w}),t=screenV5(tape,{w,cut:'top10'})
    for(const side of ['long','short']){
      assert.equal(t[side].rows.length,10)
      near(t[side].topWeight,1)
      assert.ok(q[side].topWeight<1)
      assert.deepEqual(t[side].rows.map(s=>s.code),q[side].rows.slice(0,10).map(s=>s.code))
      const rows=t[side].rows,denom=sum(rows.map(s=>s.cap))
      near(t[side].impact,sum(rows.map(s=>(side==='long'?1:-1)*s.r*(w==='ew'?.1:s.cap/denom))))
    }
    const only=screenV5(tape,{w,cut:'long10'})
    assert.equal(only.short.rows.length,0)
    assert.equal(only.spread,null)
    near(only.long.impact,t.long.impact)
    assert.equal(screenV5(tape,{cut:'long20'}).long.rows.length,16)
  }
  assert.equal(screenV5(buildTape(fixture(19)),{cut:'top10'}).long.rows.length,0)
  assert.throws(()=>screenV5(tape,{cut:'10'}))
})
test('today cannot change prior membership; missing trade does not silently become zero',()=>{
  const days=fixture(),tape=buildTape(days)
  const original=screenV5(tape,{withChanges:true})
  const leader=original.long.rows[0]
  assert.ok(Number.isInteger(leader.weeklyShift))
  const changed=days.at(-1).stocks.find(s=>s.code===leader.code)
  changed.value=0;changed.cap=1
  const result=screenV5(buildTape(days))
  assert.equal(result.long.impact,null)
  assert.equal(result.spread,null)
  assert.equal(result.long.rows[0].impact,null)
  assert.deepEqual(result.long.rows.map(s=>[s.code,s.weight,s.score]),original.long.rows.map(s=>[s.code,s.weight,s.score]))
})
test('sector, market and size filters intersect; sparse sectors hold back baskets and composite rejects invalid weights',()=>{
  const tape=buildTape(fixture())
  const sectors=Object.fromEntries(tape[28].stocks.map((s,j)=>[s.code,j<6?'소집단':'대집단']))
  const allowed=screenV5(tape,{sectors,market:'KOSDAQ',sector:'대집단',size:'large'})
  assert.equal(allowed.eligible,10)
  assert.ok(allowed.scores.every(s=>s.market==='KOSDAQ'&&s.sector==='대집단'))
  const few=screenV5(tape,{sectors,sector:'소집단'})
  assert.equal(few.eligible,6)
  assert.equal(few.long.rows.length,0)
  assert.throws(()=>screenV5(tape,{factor:'composite',weights:{value:25,growth:40,quality:25,momentum:25}}))
  assert.throws(()=>screenV5(tape,{minRatio:1.5}))
})
