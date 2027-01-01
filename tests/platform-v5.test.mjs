import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {measure,compareValue,orderRows} from '../public/sort-v5.js'
import {routeLink,readRoute,resetRoute,saveRoute} from '../public/route-v5.js'
import {confirmation,grade} from '../public/confirmation-v5.js'
import {riskBundle} from '../public/risk-snapshot.js'
import {validRisk} from '../public/risk-v5.js'
import {screenFactors} from '../public/screen-v5.js'
import {definitions} from '../public/definitions-v5.js'
import {koreaModel} from '../public/kr-model.js'
import {initial} from '../public/initial-edition.js'
const sample=riskBundle.confirmation,series=koreaModel(initial.macro).series
test('V5 sorting compares rates and traded amounts in common units',()=>{
  assert.equal(measure('−1,200bp'),measure('-12%'))
  assert.equal(measure('▲ 1.25%p'),measure('125bps'))
  assert.equal(measure('1.2조'),measure('12,000억'))
  assert.equal(measure('▼ 1%'),-.01)
  for(const d of [true,false])assert.ok(compareValue(measure('N/A'),-1,d)>0)
})
test('Missing rows last and consistent ties under reverse sorting',()=>{
 const r=[['Y','-'],['B','4%'],['Z','N/A'],['A','400bp'],['C','+3%']]
 const order=desc=>orderRows(r,1,desc,(x,i)=>x[i]).map(x=>x[0]).join('')
 assert.equal(order(true),'ABCYZ')
 assert.equal(order(false),'CABYZ')
})
test('Top-down links retain valid filters, no account state, reject invalid weights and dates',()=>{
 const u=new URL(routeLink('/stocks.html#v5-stock',{market:'KOSPI',sector:'제약·의약품',factor:'lowBeta',w:'ew',date:'2026-12-29',cut:'top10',regime:'Slowdown',period:'1M',portfolio:'PRIVATE',weights:'5,5,5,5'}),'https://localhost')
 assert.equal(u.hash,'#v5-stock')
 assert.deepEqual(Object.fromEntries(u.searchParams),{market:'KOSPI',sector:'제약·의약품',factor:'lowBeta',w:'ew',date:'2026-12-29',cut:'top10',regime:'Slowdown',period:'1M'})
 assert.equal(routeLink('/x',{factor:'no',sector:'<tag>',date:'2026-02-31',minRatio:1.1}),'/x')
 assert.equal(routeLink('/x',{weights:'25,25,25,25'}),'/x?weights=25%2C25%2C25%2C25')
})
test('Reset changes one session preference only',()=>{
 const values=new Map([['portfolio','intact']])
 globalThis.sessionStorage={getItem:k=>values.get(k),setItem:(k,v)=>values.set(k,v),removeItem:k=>values.delete(k)}
 try{
   saveRoute({factor:'momentum',cut:'base',sector:'반도체'})
   saveRoute({w:'vw'})
   assert.equal(readRoute().sector,'반도체')
   resetRoute()
   assert.deepEqual(readRoute(),{})
   assert.equal(values.get('portfolio'),'intact')
 }finally{delete globalThis.sessionStorage}
})
test('Versioned screening dictionary covers every selectable signal and flags blocked dividend',()=>{
 const doc=readFileSync(new URL('../docs/STYLE_FACTOR_DICTIONARY.md',import.meta.url),'utf8')
 for(const f of screenFactors){
   const d=definitions[f]
   for(const v of Object.values(d))assert.ok(v&&doc.includes(v),f+' / '+v)
 }
 assert.match(definitions.dividend.rule,/미가동/)
 assert.ok(!screenFactors.includes('dividend'))
})
test('Confirmation thresholds include sample equality, require strictly positive return and never fill missing',()=>{
 const r={nExcess:12,excess:.01}
 assert.equal(grade(r,.01),'과거 우수 · 현재 우수')
 assert.equal(grade(r,.01,12,.01),'과거 부진 · 현재 부진')
 assert.equal(grade(r,null),'판단 보류')
 assert.equal(grade(r,.01,13),'판단 보류')
})
test('Historical confirmation excludes the current partial month and future observations',()=>{
 const a=confirmation(sample,series,'Slowdown')
 const next={...sample,months:[...sample.months,{month:'2026-12',lowBeta:1,benchmark:0}]}
 assert.deepEqual(confirmation(next,[...series,{month:'2026-12',regime:'Slowdown'}],'Slowdown'),a)
 const beta=a.find(r=>r.factor==='lowBeta')
 assert.equal(beta.past.nExcess,12)
 assert.equal(beta.past.beat,.5)
 assert.equal(beta.grade,'과거 우수 · 현재 부진')
 assert.equal(a.filter(r=>r.grade==='과거 우수 · 현재 우수').length,0)
 assert.ok(confirmation(sample,series,'Slowdown',{asOf:'2025-11-21'}).every(x=>x.grade==='판단 보류'))
})
test('Risk dates and cohort cannot regress, duplicate months and nonfinite scores fail closed',()=>{
 assert.ok(validRisk(riskBundle))
 const d=structuredClone(riskBundle)
 d.confirmation.months[1].month=d.confirmation.months[0].month
 assert.ok(!validRisk(d))
 const b=structuredClone(riskBundle)
 b.confirmation.current.lowBeta['1M']=Infinity
 assert.ok(!validRisk(b))
 assert.ok(!validRisk({...riskBundle,selectedOn:'2025-01-01'}))
})
