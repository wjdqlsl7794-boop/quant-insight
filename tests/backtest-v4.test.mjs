import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {initial} from '../public/initial-edition.js'
import {koreaModel} from '../public/kr-model.js'
import {serial} from '../public/index-strategies.js'
import {simulate,defaults,summarize,validateHistory,regimeWindow,revisedHistory,studyWindows,factorAttribution,stockTarget} from '../public/backtest-engine.js'

const months=initial.market.indexMonths
const labels=koreaModel(initial.macro).series
const revised={mode:'regime',sleeves:'styles',evidence:'revised',mix:{Recovery:.6,Expansion:.7,Slowdown:.3,Contraction:.2}}
const study={rows:months.slice(2,15).map(({month},i)=>({month,momentum:i===7?null:.02,lowVol:.01,weak:-.02}))}
const close=(x,y)=>assert.ok(Math.abs(x-y)<1e-10, [x,y].join(' ≠ '))
const observed=i=>({kind:'first_seen',month:months[i].month,released:months[i+1].month+'-17',raw:'Recovery',kalman:'Expansion'})
const noCost={fee:0,buy:0,sell:0}
test('V4 revised data remain explicitly dated at observation month, no fabricated release or contemporaneous trade',()=>{
  assert.ok(revisedHistory(labels).length>0)
  for(const model of ['raw','kalman']){
    const {rows,orders,releases}=simulate({months,labels},{...revised,model})
    assert.ok(rows.length>2)
    assert.ok(releases.every(r=>r.kind==='revised'&&!('released' in r)))
    orders.forEach(({signal,trade,book},i)=>{
      const m=serial(book[0].release.month)
      assert.equal(serial(signal),m+2)
      assert.equal(serial(trade),m+3)
      assert.equal(serial(rows[i].date),m+4)
    })
    const shorter=simulate({months:months.slice(0,-1),labels:labels.slice(0,-1)},{...revised,model})
    assert.deepEqual(orders.slice(0,shorter.orders.length),shorter.orders)
    assert.throws(()=>simulate({months,releases},revised))
  }
})
test('V4 earliest recorded observation becomes eligible strictly after first-seen month and expires',()=>{
  const p={...defaults,mode:'regime',evidence:'first_seen',mix:revised.mix}
  const releases=[observed(5)]
  const x=simulate({months,releases},p)
  assert.deepEqual(x.rows.map(r=>r.date),months.slice(9,11).map(r=>r.month))
  assert.equal(x.orders[0].book[0].target,.6)
  assert.equal(x.orders[0].signal,months[7].month)
  assert.equal(x.orders[0].trade,months[8].month)
  assert.throws(()=>simulate({months,releases},{...p,from:months[8].month}))
  assert.throws(()=>simulate({months,releases:[]},p))
  assert.throws(()=>simulate({months,releases:[observed(months.length-2)]},p))
  assert.deepEqual(regimeWindow(months,p,[...releases,observed(18)]),months.slice(22,24).map(r=>r.month))
  for(const malformed of [[observed(2),observed(2)],[observed(3),observed(1)],[{...observed(1),kind:'revised'}],[{...observed(1),released:months[1].month+'-01'}]]){
    assert.throws(()=>validateHistory(malformed,'first_seen'))
  }
})
test('V4 core sleeve and cash budget use only previous signal returns, charging interest on residual cash',()=>{
  const a=simulate({months},{method:'core',cash:.2,rf:.04,...noCost})
  const rate=k=>months.slice(0,6).reduce((v,m)=>v*(1+m[k]),1)
  const w=rate('kospi')>rate('kosdaq')?1:.7
  close(a.rows[0].long,.8)
  close(a.orders[0].book[0].target,.8*w)
  close(a.rows[0].r,.8*(w*months[7].kospi+(1-w)*months[7].kosdaq)+.2*(1.04**(1/12)-1))
  close(a.attribution.net,a.attribution.price+a.attribution.carry-a.attribution.cost)
  const book=stockTarget([{code:'1',cap:1},{code:'2',cap:3}],{...defaults,mode:'portfolio',cash:.2,weighting:'cap',portfolio:[{code:'1'},{code:'2'}]})
  close(book[0].target,.2);close(book[1].target,.6)
  assert.throws(()=>simulate({months},{cash:1}))
  assert.throws(()=>simulate({months},{mode:'pair',cash:.2}),/잔여 현금/)
})
test('V4 Sortino uses all downside deviations around cash, Calmar uses compounded drawdown and short samples stay unavailable',()=>{
  const rows=Array.from({length:12},(_,i)=>({r:i===0?-.05:.02,rf:.01,bm:0,gross:.02,turnover:0}))
  const a=summarize(rows,12)
  close(a.sortino,Math.sqrt(12)*(.11-.06)/12/Math.sqrt(.06**2/12))
  close(a.calmar,(.95*1.02**11-1)/.05)
  for(const k of ['calmar','sortino']){
    assert.equal(summarize(rows.slice(1),12)[k],null)
    assert.equal(summarize(rows,252)[k],null)
    assert.equal(summarize(rows.map(r=>({...r,r:.02})),12)[k],null)
  }
})
test('V4 realized cross-sectional factor attribution reconciles independently and rejects singular or incomplete designs',()=>{
  const cohort=Array.from({length:30},(_,i)=>({code:String(i),inputs:{trend:i/30,vol:Math.sin(i)}}))
  const quotes=new Map(cohort.map(({code,inputs:i})=>[code,{rate:1+2*i.trend-3*i.vol}]))
  const positions=[{code:'8',weight:.75,impact:quotes.get('8').rate*.0075}]
  const {contributions:c}=factorAttribution(cohort,quotes,positions)
  close(c.constant,.0075);close(c.trend,.02*.75*8/30);close(c.vol,-.03*.75*Math.sin(8));close(c.residual,0)
  close(Object.values(c).reduce((a,b)=>a+b),positions[0].impact)
  assert.equal(factorAttribution(cohort.slice(0,12),quotes,positions),null)
  assert.equal(factorAttribution(cohort.map(r=>({...r,inputs:{trend:1}})),quotes,positions),null)
  quotes.delete('29')
  assert.equal(factorAttribution(cohort,quotes,positions),null)
})
test('V4 frozen cohort history excludes missing months and can never bridge separate intervals',()=>{
  const p={...defaults,method:'study',...noCost}
  const runs=studyWindows(months,p,study.rows)
  assert.deepEqual(runs.map(s=>s.length),[7,5])
  const x=simulate({months,study},p)
  assert.equal(x.cohort.survivorshipBias,true)
  assert.equal(x.cohort.underlyingCosts,false)
  close(x.stats.total,1.02**7-1)
  const y=simulate({months,study},{...p,from:runs[1][0]})
  close(y.stats.total,1.02**5-1)
  assert.throws(()=>simulate({months,study},{...p,from:runs[0][0],to:runs[1][0]}))
  assert.throws(()=>simulate({months,study:{rows:[study.rows[0],study.rows[0]]}},p))
  assert.throws(()=>simulate({months,study},{...p,studyLeg:'lowBeta'}))
})
test('V4 rotation applies first-observed weights to fixed baskets and requires both legs throughout',()=>{
  const p={mode:'regime',sleeves:'sample',evidence:'first_seen',mix:revised.mix,...noCost}
  const releases=[observed(1),observed(2)]
  const x=simulate({months,study,releases},p)
  close(x.rows[0].r,.6*.02+.4*.01)
  assert.equal(x.rows.length,3)
  const rows=study.rows.map(r=>({...r,lowVol:null}))
  assert.throws(()=>simulate({months,study:{rows},releases},p))
})
test('V4 backtest UI obtains histories automatically with no file reader or input',()=>{
  const ui=readFileSync(new URL('../public/backtest.js',import.meta.url),'utf8')
  assert.doesNotMatch(ui,/type=["']file|FileReader|\.csv\b|parseReleases/)
  assert.match(ui,/await loadHistory\(\)/)
  assert.match(ui,/pitVerified=false/)
})
