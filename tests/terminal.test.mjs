import {test} from 'node:test'
import assert from 'node:assert/strict'
import {indexSet,matrix,forward} from '../public/lab-math.js'
import {indexMonths,validateIndexMonths} from '../public/index-strategies.js'
import {koreaModel} from '../public/kr-model.js'
import {initial} from '../public/initial-edition.js'
import {readFile} from 'node:fs/promises'
const index=indexSet(initial.market.indexMonths)
const series=koreaModel(initial.macro).series
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-9)
test('public research joins only observed, complete months and preserves the ECOS classification',()=>{
  const x=matrix(index,series)
  assert.ok(initial.market.indexMonths.length>=82)
  assert.ok(x.matched.length>=45)
  assert.equal(x.columns.reduce((n,c)=>n+c.n,0),x.matched.length)
  const cutoff=series.filter(x=>x.month<='2026-11')
  const p={...index,rows:index.rows.filter(x=>x.month<='2026-11')}
  assert.deepEqual(matrix(p,cutoff).columns.map(x=>x.n),[10,14,12,9])
  assert.deepEqual([1,3,6].map(n=>forward(p,cutoff,x=>x.regime==='Slowdown','kosdaq',n).n),[12,10,8])
  assert.equal(matrix(p,cutoff,0).matched.length,46)
  assert.ok(!matrix(p,cutoff,1,true).keys.includes('kospi'))
})
test('momentum and low-risk rankings are determined before each holding month',()=>{
  function sample(last){
    const data=c=>{const rows=Array.from({length:16},(_,i)=>[new Date(Date.UTC(2020,i,26)).toISOString().slice(0,10).replaceAll('-',''),c?100+i+(i===14?last:0):100])
      return {n:rows.length,rows,first:rows[0][0],last:rows.at(-1)[0]}}
    return {license:{id:'aiksd-public-1.2'},series:{코스피:data(1),코스닥:data(0)}}
  }
  const normal=indexMonths(sample(0),'2021-05-01'),crash=indexMonths(sample(-60),'2021-05-01')
  assert.ok(validateIndexMonths(normal))
  assert.equal(normal.at(-1).month,'2021-03')
  assert.deepEqual(normal.slice(0,-1),crash.slice(0,-1))
  assert.equal(crash.at(-1).momentum,crash.at(-1).kospi)
  assert.equal(crash.at(-1).lowVol,0)
  const broken=sample(0);broken.series.코스피.rows[3][0]='20201326'
  assert.deepEqual(indexMonths(broken,'2021-05-01'),[])
  assert.equal(validateIndexMonths([normal[1],normal[1]]),false)
})
test('conditional event windows compound, include starting wealth and exclude incomplete windows',()=>{
  const p={names:{a:'x'},benchmark:'b',rows:[.1,-.2,0].map((a,i)=>({month:'2026-0'+(i+2),a,b:0}))}
  const list=[{month:'2026-01',regime:'Recovery'}]
  const f=forward(p,list,()=>true,'a',3)
  near(f.mean,-.12);near(f.median,-.12);near(f.dd,-.2);near(f.excess,-.12)
  assert.equal(f.hit,0)
  assert.equal(matrix(p,list).columns[0].stats.a.sd,null)
  assert.equal(matrix(p,list).columns[0].stats.a.sharpe,null)
  assert.equal(forward(p,list,()=>false,'a',3),null)
  p.rows[1].a=null;assert.equal(forward(p,list,()=>true,'a',3),null)
  p.rows[1].a=0;p.rows.push(p.rows[1]);assert.throws(()=>matrix(p,list))
})
test('every page has the same terminal, market and lab navigation and local factor analysis stays isolated',async()=>{
  for(const id of ['index','lab','data','regime','styles','factors']){
    const text=await readFile(new URL('../public/'+id+'.html',import.meta.url),'utf8')
    for(const item of ['/lab.html','#market','/terminal.css','/terminal.js'])assert.ok(text.includes(item))
    if(id==='factors')assert.match(text,/connect-src 'none'/)
  }
})

test('KoreaFactors history starting in 1980 joins by full calendar month without contaminating current returns',()=>{
  const regimes=[{month:'2026-10',regime:'Slowdown'}]
  const panel={names:{SMB:'규모'},type:'factor',rows:[
    {month:'1980-01',SMB:null},{month:'1999-11',SMB:0.4},{month:'2026-11',SMB:0}
  ]}
  assert.deepEqual(matrix(panel,regimes).matched,['2026-11'])
  assert.equal(forward(panel,regimes,()=>true,'SMB',1).mean,0)
  for(const month of ['1999-13','2026-00','99-11','2026-11-30']){
    assert.throws(()=>matrix({...panel,rows:[{month,SMB:0}]},regimes),/월 형식/)
  }
  assert.throws(()=>matrix({...panel,rows:panel.rows.concat(panel.rows[1])},regimes),/중복/)
})
