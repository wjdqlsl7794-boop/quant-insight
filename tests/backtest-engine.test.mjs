import {test} from 'node:test'
import assert from 'node:assert/strict'
import {simulate,defaults,parseReleases,rank,summarize,indexTarget} from '../public/backtest-engine.js'
import {buildTape,scoreStocks} from '../public/stock-engine.js'
import {initial} from '../public/initial-edition.js'

const almost=(a,b)=>assert.ok(Math.abs(a-b)<1e-10,a+' ≠ '+b)
const zero={fee:0,buy:0,sell:0}
const manual={...zero,mode:'portfolio',portfolio:[{code:'000001'}],frequency:'day'}
const make=(returns)=> {
  let close=1000
  const days=returns.map(([a,b=0,c=0],i)=>{
    close*=1+a/100
    return {date:'2026-11-'+String(i+1).padStart(2,'0'),kospi:close,
      stocks:[a,b,c].map((rate,k)=>({code:'00000'+(k+1),name:'테스트 '+k,market:'KOSPI',cap:(k+1)*1e9,close:100000,rate,value:2e10}))}
  })
  return {tape:buildTape(days),score:scoreStocks,kospi:days.map(r=>({date:r.date,value:r.kospi}))}
}
const months=initial.market.indexMonths
test('one security and benchmark track the same returns from the first actual fill',()=>{
  const d=make([[8],[5],[10],[-20],[5]])
  const r=simulate(d,manual)
  assert.equal(r.orders[0].signal,'2026-11-01')
  assert.equal(r.orders[0].trade,'2026-11-02')
  assert.equal(r.rows[0].date,'2026-11-03')
  almost(r.stats.total,1.1*.8*1.05-1)
  almost(r.stats.benchmark,r.stats.total)
  almost(r.stats.mdd,-.2)
  almost(r.stats.turnover,1)
  assert.equal(r.stats.sharpe,null)
})
test('buy and hold drifts while equal, cap and manual weights rebalance correctly',()=>{
  const d=make([[0],[0],[10,0],[0,20]])
  const p={...manual,portfolio:[{code:'000001',weight:.7},{code:'000002',weight:.3}]}
  almost(simulate(d,{...p,frequency:'hold'}).stats.total,.15)
  almost(simulate(d,p).stats.total,1.05*1.1-1)
  almost(simulate(d,{...p,weighting:'cap'}).stats.total,(1+.1/3)*(1+.4/3)-1)
  almost(simulate(d,{...p,weighting:'custom'}).stats.total,1.07*1.06-1)
  const capped=simulate(d,{...p,weighting:'cap',limit:.6})
  almost(capped.rows[0].positions.find(x=>x.code==='000002').weight,.6)
  assert.throws(()=>simulate(d,{...p,limit:.45}),/상한/)
  assert.throws(()=>simulate(d,{...p,limit:.6,weighting:'custom'}),/초과/)
})
test('cost charge is self-financing, not a free initial fill',()=>{
  const d=make([[0],[0],[10],[0]])
  const r=simulate(d,{...manual,fee:15,buy:5,sell:10})
  almost(r.stats.total,1.1/1.002-1)
  almost(r.stats.turnover,1/1.002)
  almost(r.stats.costEffect,.1-r.stats.total)
  almost(r.orders[0].trades[0].fee,1-1/1.002)
})
test('DD limit exits one close later, paying the observed gap and sell fees, then stays in cash',()=>{
  const d=make([[0],[0],[-4],[-12],[55]])
  const r=simulate(d,{...manual,stop:.03,sell:10})
  almost(r.stats.total,.96*.88*.999-1)
  assert.deepEqual(r.rows.map(x=>[x.pending,x.halted]),[[true,false],[false,true],[false,true]])
  assert.equal(r.orders.at(-1).signal,'2026-11-03')
  assert.equal(r.orders.at(-1).trade,'2026-11-04')
  const end=simulate(d,{...manual,stop:.03,to:'2026-11-03'})
  assert.equal(end.rows.at(-1).pending,true)
  assert.equal(end.orders.length,1)
})
test('missing security, suspension on execution and skipped index sessions do not imply a zero return',()=>{
  const d=make([[0],[0],[0],[0]])
  d.tape.at(-1).byCode.delete('000001')
  assert.throws(()=>simulate(d,manual),/누락/)
  d.tape[1].byCode.get('000001').value=0
  assert.throws(()=>simulate(d,manual),/체결 불가/)
  d.kospi.splice(1,1)
  assert.throws(()=>simulate(d,manual),/거래일/)
})
test('signal selection uses dated cap, not tomorrow membership, and borrow applies only to the short',()=>{
  const d=make([[0],[0],[5,0,-2]])
  d.tape[1].byCode.get('000001').cap=1e12
  const p={...zero,mode:'pair',benchmark:'cash',count:1,quantile:.5,factor:'cap',borrow:.0365}
  const r=simulate(d,p)
  almost(r.stats.total,.07-.0001)
  almost(r.stats.turnover,2)
  assert.deepEqual(r.rows[0].positions.map(r=>[r.code,r.weight]),[['000001',1],['000003',-1]])
  const v=simulate(d,{...p,short:.5})
  almost(v.stats.total,.06-.00005)
})
test('multifactor clipping, missing observations and log-cap residualization use only the scoring cross-section',()=>{
  const list=Array.from({length:20},(_,i)=>({cap:(i+1)*100,code:String(i),vol:Math.sin(i)+1,trend:i===19?1e4:i}))
  list.push({cap:300,code:'missing',vol:null,trend:500})
  const p={...defaults,mode:'blend',blend:{vol:.5,trend:.5},neutral:true}
  const ranked=rank(list,p)
  assert.equal(ranked.length,20)
  almost(ranked.reduce((s,r)=>s+r.score*Math.log(r.cap),0),0)
  assert.throws(()=>rank(list,{...p,blend:{vol:1.1}}),/100%/)
})
test('annual statistics independently match arithmetic sample sd and compound total',()=>{
  const rows=Array.from({length:12},(_,i)=>({r:i%2?.03:-.01,rf:.002,bm:.005,turnover:0,gross:0}))
  const x=summarize(rows,12)
  almost(x.cagr,Math.pow(.99*1.03,6)-1)
  const sigma=Math.sqrt(.02**2*12/11)
  almost(x.sharpe,.008/sigma*Math.sqrt(12))
  almost(x.ir,.005/sigma*Math.sqrt(12))
  almost(x.te,sigma*Math.sqrt(12))
  almost(x.hit,.5)
  almost(x.mdd,-.01)
  assert.equal(summarize(rows.map(x=>({...x,bm:x.r})),12).ir,null)
})
test('true historical labels do not come from revised series, and release in the signal month cannot trade',()=>{
  const releases=parseReleases('month,released,raw,kalman\n2020-02,2020-03-24,Recovery,Expansion\n2020-03,2020-04-03,Slowdown,Contraction')
  const p={...defaults,mode:'regime',mix:{Recovery:.65,Expansion:.40,Slowdown:.25,Contraction:.15}}
  assert.throws(()=>indexTarget(months,1,p,releases),/발표 이력/)
  almost(indexTarget(months,2,p,releases)[0].target,.65)
  almost(indexTarget(months,2,{...p,model:'kalman'},releases)[0].target,.40)
  almost(indexTarget(months,3,p,releases)[0].target,.25)
  assert.throws(()=>simulate({months,labels:[{month:'2020-02',regime:'Recovery'}]},p),/발표 이력/)
  assert.throws(()=>parseReleases('month,released,raw,kalman\n2020-02,2020-02-29,Recovery,Recovery'),/공표일/)
})
test('calendar quarters rebalance on the first recorded close of a new quarter',()=>{
  const r=simulate({months},{...zero,frequency:'quarter',to:'2020-11'})
  assert.deepEqual(r.orders.map(o=>o.trade),['2020-03','2020-04','2020-07','2020-10'])
})
test('same monthly input reproduces the ledger and OOS windows stay independent of all later returns',()=>{
  const p={method:'walk'},before=months.slice(0,65)
  const a=simulate({months:before},p)
  assert.deepEqual(a,simulate({months:before},p))
  const b=simulate({months},p)
  assert.deepEqual(a.rows,b.rows.slice(0,a.rows.length))
  assert.deepEqual(a.orders,b.orders.slice(0,a.orders.length))
  assert.deepEqual(a.folds.map(x=>x.method),b.folds.slice(0,a.folds.length).map(x=>x.method))
  assert.equal(b.folds[0].from,months[50].month)
  assert.equal(b.folds[0].signal,months[48].month)
})
test('published index default is independently reconstructed from the two monthly index legs',()=>{
  const r=simulate({months},{...zero})
  const m=months.slice(2)
  almost(r.stats.total,m.reduce((w,x)=>w*(1+(x.kospi+x.kosdaq)/2),1)-1)
  almost(r.stats.benchmark,m.reduce((w,x)=>w*(1+x.kospi),1)-1)
  assert.throws(()=>simulate({months:months.filter((x,i)=>i!==20)}),/불연속/)
})

test('regime sleeves use disclosed weights only and merge identical market legs before costs',()=>{
  const lines=months.map((r,i)=>i<months.length-1?r.month+','+months[i+1].month+'-14,Recovery,Contraction':'').filter(Boolean)
  const releases=parseReleases(['month,released,raw,kalman',...lines].join('\n'))
  const p={mode:'regime',sleeves:'styles',mix:{Recovery:1,Expansion:.5,Slowdown:.5,Contraction:0}}
  const a=simulate({months,releases},p)
  const b=simulate({months,releases},{...p,model:'kalman'})
  const c=simulate({months},{method:'momentum',from:months[13].month})
  const d=simulate({months},{method:'lowVol'})
  almost(a.stats.total,c.stats.total)
  almost(b.stats.total,d.stats.total)
  assert.ok(a.orders.every(o=>o.book[0].release.released.slice(0,7)<o.signal))
  const invalid=releases.slice()
  invalid[2]={...invalid[2],released:invalid[2].month+'-20'}
  assert.throws(()=>simulate({months,releases:invalid},p),/공표일/)
})
test('borrow, buy and sell slippage, collateral and turnover reconcile for a signed basket',()=>{
  const d=make([[0],[0],[5,0,-2]])
  const p={mode:'pair',benchmark:'cash',fee:5,buy:10,sell:20,count:1,quantile:.5,factor:'cap',borrow:.0365,short:.5}
  const x=simulate(d,p)
  almost(x.stats.total,(1+.05+.01-.00005)/(1+.0015+.0025*.5)-1)
  almost(x.stats.turnover,1.5/(1+.0015+.0025*.5))
})
