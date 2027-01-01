import test from 'node:test'
import assert from 'node:assert/strict'
import {collectMarket,makeBrief,marketSeries,marketRisk} from '../market-intelligence.mjs'
import {archiveCSV,indexSeries,newExtremes,calendar} from '../market-intel-feed.mjs'

const today='2026-12-30',now=new Date(today+'T07:00Z')
const stamp=k=>new Date(+new Date(today)+k*86400000).toISOString().slice(0,10)
const code=i=>String(i).padStart(6,'0')
function stocks({rate=0,day=0}={}){
  return Array.from({length:2100},(_,i)=>({
    code:code(i),market:i<800?'KOSPI':'KOSDAQ',close:1000+day,cap:2100-i,
    rate:typeof rate==='function'?rate(i):rate
  }))
}
const snapshot=(asOf,options)=>({asOf,source:'AIK',stocks:stocks(options)})
const license={id:'aiksd-public-1.2'}
const csv=day=>['basDt,종목코드,종목명,mrktCtg,clpr,vs,fltRt,mkp,hipr,lopr,trqu,trPrc,lstgStCnt,mrktTotAmt',
  ...stocks().map(s=>[day,s.code,'"공개, 자료"',s.market,1200,30,'2.56',0,0,0,0,0,0,s.cap].join(','))].join('\r\n')
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-10,a+' != '+b)
const compute=(snapshots,dates=snapshots.map(s=>s.asOf))=>marketSeries({snapshots,dates,today})

test('AIK archive supports provider headers and quoted names, rejects malformed rows, unreviewed licenses, duplicate codes and wrong dates',()=>{
  const raw=csv('20261230')
  const result=archiveCSV(raw,'20261230',license,now)
  assert.equal(result.stocks.length,2100)
  assert.equal(result.stocks[0].rate,2.56)
  for(const invalid of [raw.replace('fltRt','?'),raw.replace('000002','000001'),raw.replace('20261230','20261229'),raw.replace('2.56','')])
    assert.throws(()=>archiveCSV(invalid,'20261230',license,now))
  assert.throws(()=>archiveCSV(raw,'20261230',{id:'aiksd-public-2.0'},now))
})
test('benchmark levels require positive values, monotonic unique dates, no future observations',()=>{
  const data=rows=>({series:{'코스피':{rows,n:rows.length,first:rows[0][0],last:rows.at(-1)[0]}}})
  const rows=[['20261229',5000],['20261230',5200]]
  assert.deepEqual(indexSeries(data(rows),today).at(-1),{date:today,value:5200})
  for(const row of [['20261230',5300],['20261231',5400],['20261229',0]])assert.throws(()=>indexSeries(data([...rows,row]),today))
})
test('frozen prior cap weights, independent EW, exact concentration, contribution, median and dispersion',()=>{
  const prior=snapshot(stamp(-1)),current=snapshot(today,{rate:i=>i<10?10:0})
  current.stocks[2099].cap=1e9
  const {metrics:m,styles}=compute([prior,current])
  const weight=(2100+2091)*10/(2100*2101)
  close(m.ew,10*.1/2100)
  close(m.vw,weight*.1)
  close(m.contribution,weight*.1)
  close(m.dispersion,Math.sqrt((10*(.1-m.ew)**2+2090*m.ew**2)/2100))
  assert.equal(m.exTop10,0)
  assert.equal(m.median,0)
  assert.equal(m.ad,10)
  assert.ok(m.top2>.99)
  assert.equal(styles.find(s=>s.id==='small').series[0].vw,0)
  assert.equal(styles.find(s=>s.id==='large').series[0].n,700)
})
test('missing session or insufficient prior-cap coverage holds back weighted returns, preserves breadth',()=>{
  const a=snapshot(stamp(-2)),b=snapshot(today,{rate:1})
  let m=compute([a,b],[stamp(-2),stamp(-1),today]).metrics
  assert.equal(m.vw,null)
  assert.equal(m.ew,null)
  assert.equal(m.breadth,1)
  assert.equal(m.ad,2100)
  a.stocks[0].cap=1e9
  b.stocks[0].code='AAAAAA'
  m=compute([a,b]).metrics
  assert.equal(m.vw,null)
  assert.equal(m.contribution,null)
})
test('no non-AIK source, future snapshots, duplicate or unknown listings accepted',()=>{
  const a=snapshot(today)
  assert.equal(compute([{...a,source:'KRX'}]),null)
  assert.equal(compute([snapshot(stamp(1))]),null)
  for(const bad of [{rate:Infinity},{market:'KONEX'},{code:'000001'},{cap:-1}]){
    const s=snapshot(today)
    Object.assign(s.stocks[0],bad)
    assert.equal(compute([s]),null)
  }
})
test('20-session portfolios formed before trade day, no future leakage, no missing observation as zero',()=>{
  const data=Array.from({length:24},(_,i)=>snapshot(stamp(i-23),{day:i,rate:j=>j<420?(i<20?1:-3):j<840?0:i%2?.3:-.5}))
  const result=compute(data)
  const first=result.styles.find(s=>s.id==='momentum').series[0]
  close(first.vw,-.03)
  assert.equal(first.baseDate,data[19].asOf)
  assert.equal(first.n,420)
  assert.equal(result.metrics.ma20,1)
  assert.equal(result.metrics.breadth21,result.metrics.breadth-result.history[2].breadth)
  assert.equal(result.metrics.ma60,null)
  assert.equal(result.metrics.ma200,null)
  assert.equal(result.history[18].ma20,null)
  assert.deepEqual(compute(data.slice(0,22)).history,result.history.slice(0,22))
  assert.equal(result.history[19].volatility,null)
  assert.ok(result.history[20].volatility>0)
})
test('market risk requires 20 complete rows and applies negative sign only to advancing share',()=>{
  const rows=Array.from({length:20},(_,i)=>({breadth:i/25,vol5:i/30,top10:i/50,dispersion:i/20}))
  const m=marketRisk(rows)
  for(const k of ['volatility','concentration','dispersion'])close(m[k],9.5/Math.sqrt(33.25))
  close(m.breadth,-m.volatility)
  assert.equal(marketRisk(rows.slice(1)),null)
  rows[10].vol5=null
  assert.equal(marketRisk(rows),null)
})
test('52-week counts use own all-market denominator and matching reference date',()=>{
  const d={quote_as_of:'20261230',highs_lows_52w:{n_high:28,n_low:56},market_breadth:{total:2800}}
  assert.equal(newExtremes(d,today).high52,.01)
  assert.equal(newExtremes(d,today).low52,.02)
  assert.equal(newExtremes(d,stamp(-1)),null)
  d.highs_lows_52w.n_high=null
  assert.equal(newExtremes(d,today),null)
})
test('BLS event list handles US-Eastern, UTC, cancellation and no unverified text',()=>{
  const events=calendar(['BEGIN:VEVENT','DTSTART;TZID=US-Eastern:20270105T100000','SUMMARY:Job Openings and Labor Turnover','END:VEVENT',
    'BEGIN:VEVENT','DTSTART:20270109T013000Z','SUMMARY:Employment Situation','END:VEVENT',
    'BEGIN:VEVENT','DTSTART:20270106T113000Z','SUMMARY:Consumer Price Index','STATUS:CANCELLED','END:VEVENT'].join('\r\n'),now)
  assert.deepEqual(events.map(e=>e.date).slice(0,3),['2027-01-05','2027-01-08','2027-01-27'])
})
test('integration uses only catalog-approved archives, never sends credentials, caches aggregate on failure, changes slot and preserves date',async()=>{
  const calls=[]
  const fetchImpl=async(url,opts)=>{
    calls.push(url)
    assert.equal(opts.credentials,'omit')
    assert.equal(opts.redirect,'error')
    assert.deepEqual(Object.keys(opts.headers),['Accept'])
    if(url.endsWith('/index.json'))return Response.json({license,daily_archive:{quotes_available_dates:['20261229','20261230','20261231']}})
    if(url.endsWith('quotes_20261229.csv'))return new Response(csv('20261229'))
    return new Response('unavailable',{status:502})
  }
  const previous=await collectMarket({fetchImpl,now,slot:'closing',snapshot:snapshot(today,{rate:1})})
  assert.equal(previous.asOf,today)
  assert.equal(previous.brief.lines.length,3)
  assert.equal(previous.brief.provisional,false)
  close(previous.metrics.vw,.01)
  assert.equal(calls.filter(s=>s.endsWith('.csv')).length,1)
  assert.ok(!JSON.stringify(previous).includes('"stocks"'))
  const degraded=await collectMarket({now:new Date(stamp(1)+'T07:30Z'),previous,slot:'closing',fetchImpl:async()=>{throw Error('secret')}})
  assert.equal(degraded.status,'cached')
  assert.equal(degraded.stale,true)
  assert.equal(degraded.brief.provisional,true)
  assert.deepEqual(degraded.metrics,previous.metrics)
  assert.ok(!JSON.stringify(degraded).includes('secret'))
  const brief=makeBrief({market:degraded,now,slot:'morning'})
  assert.equal(brief.slot,'morning')
})
test('brief supports signed US conditions from closed months only without redistributing raw observations',()=>{
  const market=compute([snapshot(today,{rate:2})])
  const macro={us:{id:'US_PUBLIC_KALMAN_V1',series:[{month:'2026-11',blocks:[1,0,1,0,-.25]}]}}
  const run=()=>makeBrief({market,macro,now,slot:'closing'})
  assert.match(run().risk,/−NFCI.*-0.25.*2026-11/)
  macro.us.series.at(-1).month='2026-12'
  assert.doesNotMatch(run().risk,/NFCI/)
  assert.equal(compute([snapshot(today),snapshot(today)]),null)
})
