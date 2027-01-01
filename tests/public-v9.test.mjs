import test from 'node:test'
import assert from 'node:assert/strict'
import {summary} from '../public/public-summary-v8.js'
import {archive9 as d,comparisonWeights,compound} from '../public/comparison-v8.js'
import {screenV6,factorsV9,definitionsV6} from '../public/screen-v6.js'
import {driftReport,researchWeight} from '../public/basket-v8.js'
import {buildTape} from '../public/stock-engine.js'
import {indexFamily} from '../public/index-v6.js'
import {orderRows} from '../public/sort-v5.js'

const sum=a=>a.reduce((s,v)=>s+v,0)
const near=(x,y)=>assert.ok(Number.isFinite(x)&&Math.abs(x-y)<1e-10,x+' vs '+y)
test('V9 fixed public summary contract excludes free text and raw constituents',()=>{
  assert.deepEqual(Object.keys(d),['date','signal','dates','kospi','rows','indices'])
  assert.equal(d.date,d.dates.at(-1))
  assert.equal(d.signal,d.dates.at(-2))
  assert.ok(d.dates.every((s,i)=>/^20\d\d-\d\d-\d\d$/.test(s)&&(!i||s>d.dates[i-1])))
  assert.deepEqual(d.rows.map(x=>x.id),factorsV9)
  const series=(a,n)=>assert.ok(a.length===n&&a.every(x=>x===null||Number.isFinite(x)))
  series(d.kospi,d.dates.length)
  for(const r of d.rows){
    assert.deepEqual(Object.keys(r),['id','n','trade','counts','misses',...comparisonWeights,'history'])
    for(const field of ['name','formula','rule','source','direction','meaning','window'])assert.ok(definitionsV6[r.id][field])
    assert.ok([r.n,r.trade,...r.misses,...r.counts].every(n=>Number.isSafeInteger(n)&&n>=0))
    assert.equal(sum(r.counts),r.n)
    assert.ok(Math.max(...r.counts)-Math.min(...r.counts)<=1)
    assert.equal(r.history.length,d.dates.length-1)
    for(const w of comparisonWeights){
      series(r[w],5)
      const min=w==='cap10'?10:w==='cap5'?20:1
      r[w].forEach((v,i)=>assert.equal(Number.isFinite(v),r.counts[i]>=min&&!r.misses[i]))
      for(const h of r.history){
        assert.deepEqual(Object.keys(h),comparisonWeights)
        series(h[w],2)
      }
    }
  }
  for(const r of d.indices){
    assert.deepEqual(Object.keys(r),['id','n',...comparisonWeights])
    assert.ok(indexFamily.some(row=>row.id===r.id)&&Number.isSafeInteger(r.n))
    for(const w of comparisonWeights)series(r[w],d.dates.length)
  }
})
test('V9 same-date public archive exactly preserves original VW and EW results',()=>{
  assert.ok(d.date>=summary.date)
  if(d.date===summary.date){
    assert.deepEqual(d.kospi,summary.kospi)
    for(const prev of [...summary.rows,...summary.indices]){
      const r=(prev.history?d.rows:d.indices).find(x=>x.id===prev.id)
      assert.equal(r.n,prev.n)
      for(const w of ['vw','ew']){
        assert.deepEqual(r[w],prev[w])
        assert.deepEqual(r.history?.map(x=>x[w]),prev.history?.map(x=>x[w]))
      }
    }
  }
})
// Unit arithmetic only. These cases do not enter the public snapshot.
function fixture(){
  const rows={},sectors={}
  const list=Array.from({length:130},(_,i)=>{
    const code='T'+String(i).padStart(4,'0')+'0'
    sectors[code]=i<60?'금융·보험':i<120?'제조':i<127?'소수':'부동산'
    rows[code]=['20261120','20261120000001',2e11+i*1e10,2e10+i*1e8,i/120,i/45,.10+i/400,.20+i/500,.04,.03,.4,'흑자성장']
    return code
  })
  const tape=buildTape(Array.from({length:26},(_,j)=>({date:'2026-12-'+String(j+1).padStart(2,'0'),kospi:2500+j,
    stocks:list.map((code,i)=>({code,name:'unit '+i,market:'KOSPI',cap:4e11+1e7*i,volume:10000,value:2e9,
      close:5e4+(i+1)*j,rate:100*(i+1)/(5e4+(i+1)*(j-1))}))})))
  const run=(factor,opts={})=>screenV6(tape,{sectors,snapshot:{period:'2026Q3',rows},financials:[{revision:false}],factor,...opts})
  return {run,rows,list}
}
test('V9 broad, financial and within-sector valuation have distinct eligible populations and scores',()=>{
  const {run}=fixture()
  assert.equal(run('value').eligible,67)
  assert.equal(run('broad9').eligible,127)
  const fin=run('finance9')
  assert.equal(fin.eligible,60)
  for(const r of fin.rows){
    near(r.raw,.5*r.components.bp+.3*r.components.ep+.2*r.components.roe)
    near(r.ep*r.per,1);near(r.bp*r.pbr,1)
    assert.equal(r.sector,'금융·보험')
  }
  const rel=run('sector9')
  assert.equal(rel.eligible,120)
  for(const sector of ['금융·보험','제조']){
    const group=rel.rows.filter(x=>x.sector===sector)
    near(sum(group.map(x=>x.raw)),0)
    near(sum(group.map(x=>x.raw**2))/group.length,1)
  }
})
test('V9 earnings compare trailing actuals, reject unresolved revisions and post-signal disclosures',()=>{
  const {run,rows,list}=fixture()
  const x=run('improve9',{w:'cap10'})
  for(const r of x.rows){
    const previous=r.margin*(1+r.sales)/(1+r.op)
    near(r.raw,r.margin-previous)
  }
  assert.ok(x.rows[0].score>x.rows.at(-1).score)
  near(x.spread,x.groups[0].impact-x.groups[4].impact)
  rows[list[60]][0]=x.signal.replaceAll('-','')
  rows[list[61]][5]=null
  rows[list[62]][5]=-.99999
  rows[list[63]][4]=-1
  assert.equal(run('improve9').eligible,x.eligible-4)
  const financials=[{code:list[64],basis:'연결',period:'2026.09',revision:true,filed:'2026-12-24',receipt:'20261224000001'}]
  assert.equal(run('improve9',{financials}).eligible,x.eligible-5)
  assert.equal(run('leverage9').eligible,x.eligible-3)
  assert.ok(run('op9').rows.every(x=>Number.isFinite(x.op)))
  assert.equal(run('finance9',{w:'cap5'}).spread,null)
})
test('V9 cash index benchmark and capped strategy are distinct, with pre-close and post-close drift',()=>{
  assert.equal(indexFamily.length,32)
  for(const idx of indexFamily)assert.equal(researchWeight(idx),idx.factor==='all'?'vw':'cap10')
  const rows=[{rebalance:true,fill:'a',turnover:1,positions:[{code:'a',weight:.1},{code:'b',weight:.9}]},
    {fill:'b',date:'c',turnover:0,positions:[{code:'a',weight:.12,r:.1},{code:'b',weight:.88,r:0}],r:.012}]
  const report=driftReport({rows,level:1020})
  near(report.before,.88);near(report.initial,.90);near(report.drift,-.02);near(report.close,.88/1.012)
  near(report.hhi,.12**2+.88**2)
  assert.equal(driftReport({rows}),null)
})
test('V9 factor controls render all groups, separate licensed references and preserve numerical order',async()=>{
  const root={dataset:{mode:'factor'},addEventListener(name,cb){this[name]=cb},querySelector(){return {focus(){}}}}
  globalThis.document={getElementById:()=>root}
  globalThis.window={addEventListener(){}}
  try{
    await import('../public/board-v8.js')
    const tabs=[...root.innerHTML.matchAll(/data-r8tab="(\w+)"/g)].map(m=>m[1])
    assert.deepEqual(tabs,['price','value','growth','quality','earnings','multi','academic'])
    const click=dataset=>root.click({target:{closest:()=>({dataset})}})
    const seen=new Set()
    for(const name of tabs){
      click({r8tab:name})
      if(name==='academic'){
        assert.match(root.innerHTML,/LICENSE_PENDING/)
        assert.doesNotMatch(root.innerHTML,/<table/)
        continue
      }
      for(const w of comparisonWeights){
        click({r8weight:w})
        const body=[...root.innerHTML.matchAll(/<tbody>(.*?)<\/tbody>/gs)][0][1]
        const rows=[...body.matchAll(/<tr>(.*?)<\/tr>/gs)].map(m=>m[1])
        const numbers=rows.map(r=>{
          const id=r.match(/factor=(\w+)/)[1],entry=d.rows.find(k=>k.id===id)
          seen.add(id)
          const cells=[...r.matchAll(/<td data-value="([^"]*)"/g)].map(x=>x[1])
          const [a,,,,b]=entry[w]
          if(a==null||b==null)assert.equal(cells[0],'')
          else near(+cells[0],a-b)
          const returns=[...entry.history.map(h=>h[w]),[a,b]]
          const week=compound(returns.slice(-5).map(([l,s])=>l==null||s==null?null:l-s))
          if(week==null)assert.equal(cells[1],'')
          else near(+cells[1],week)
          return [id,...cells]
        })
        for(const desc of [true,false])for(const col of [1,2]){
          const sorted=orderRows(numbers,col,desc,(r,i)=>r[i])
          assert.equal(sorted.length,rows.length)
          for(let i=1;i<sorted.length;i++){
            const last=sorted[i-1][col],now=sorted[i][col]
            if(now!=='')assert.ok(last!==''&&(desc?+last>=+now:+last<=+now))
          }
        }
      }
    }
    assert.deepEqual([...seen].sort(),factorsV9.filter(x=>x!=='weak').sort())
  }finally{delete globalThis.window;delete globalThis.document}
})
