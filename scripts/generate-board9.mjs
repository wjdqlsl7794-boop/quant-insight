// Rebuild the isolated factors board from the three existing unauthenticated public feeds.
// node scripts/generate-board9.mjs [--write]     Never reads credentials or vendor snapshots.
import assert from 'node:assert/strict'
import {readFileSync,writeFileSync,renameSync} from 'node:fs'
import {buildTape} from '../public/stock-engine.js'
import {acceptRisk,validRisk} from '../public/risk-v5.js'
import {acceptSectors} from '../public/sector-map.js'
import {indexDesk,indexFamily} from '../public/index-v6.js'
import {factorsV9} from '../public/screen-v6.js'
import {comparison,archive9,comparisonWeights} from '../public/comparison-v8.js'
import {concentrationOf} from '../public/basket-v8.js'

async function get(path){
  const r=await fetch('https://quantport.vercel.app/api/'+path,{credentials:'omit',redirect:'error',signal:AbortSignal.timeout(60000)})
  if(!r.ok)throw Error(path+' HTTP '+r.status)
  const d=await r.json()
  assert.ok(!d.stale,path+' stale')
  return d
}
const [p,h,f]=await Promise.all(['prices','history','history?financials=1'].map(get))
assert.equal(p.source,'한국주식데이터 · 금융위원회 공공데이터포털')
assert.equal(p.license,'https://aikstockdata.com/terms')
assert.equal(f.source,'한국주식데이터 · DART 정기보고서')
assert.ok(f.asOf>=p.asOf&&f.rows.length>0&&p.asOf===p.days.at(-1).date)
assert.ok(p.days.every((x,i)=>/^20\d\d-\d\d-\d\d$/.test(x.date)&&(!i||x.date>p.days[i-1].date)))
assert.ok(validRisk(h.risk))
acceptRisk(h.risk)
if(h.sectorReleases)assert.ok(acceptSectors(h.sectorReleases))
const tape=buildTape(p.days),data=comparison(tape,f.rows)
assert.ok(data.date===p.asOf&&(!archive9||data.date>=archive9.date))
assert.deepEqual(data.rows.map(x=>x.id),factorsV9)
assert.ok(data.indices.length&&data.indices.every(r=>indexFamily.some(i=>i.id===r.id)))
for(const x of data.rows){
  assert.ok(x.n>0&&x.n===x.counts.reduce((s,n)=>s+n,0)&&x.n<=x.trade)
  for(const w of comparisonWeights)for(const [i,v] of x[w].entries()){
    const min=w==='cap5'?20:w==='cap10'?10:1
    assert.equal(Number.isFinite(v),!x.misses[i]&&x.counts[i]>=min)
  }
}
const desk=indexDesk(tape,{financials:f.rows})
for(const w of comparisonWeights){
  const run=desk.run({id:'composite',w})
  if(!run.level)continue
  const entry=run.rows.findLast(r=>r.rebalance)
  const today=run.rows.at(-1),peak=concentrationOf(entry.positions).peak
  const prev=concentrationOf(today.positions).peak
  if(w.startsWith('cap'))assert.ok(peak<=Number(w.slice(3))/100+1e-10)
  // Verify drift from first principles with the full, unchanged basket.
  const levels=entry.positions.map(({code})=>{
    const initial=tape.find(x=>x.date===entry.signal).byCode.get(code)
    const buy=tape.find(x=>x.date===entry.fill).byCode.get(code)
    const end=tape.find(x=>x.date===today.fill).byCode.get(code)
    return initial.cap*end.close/buy.close
  })
  if(w==='vw'){
    assert.ok(Math.abs(prev-Math.max(...levels)/levels.reduce((a,b)=>a+b,0))<1e-10)
    if(entry.signal==='2026-12-15'&&today.date==='2026-12-29')assert.equal((prev*100).toFixed(2),'89.39')
  }
  console.log(w,entry.fill,peak,today.fill,prev)
}
const serialized=JSON.stringify(data)
console.log(data.date,data.rows.length,'signals',data.indices.length,'indices')
if(process.argv.includes('--write')){
  const path=new URL('../public/comparison-v8.js',import.meta.url)
  const temp=new URL(path.href+'.new')
  const text=readFileSync(path,'utf8'),mark='\nexport const archive9='
  assert.equal(text.split(mark).length,2)
  writeFileSync(temp,text.split(mark)[0]+mark+serialized+'\n',{flag:'wx'})
  renameSync(temp,path)
}else assert.ok(JSON.stringify(archive9)===serialized,'Archive differs from public calculations')
