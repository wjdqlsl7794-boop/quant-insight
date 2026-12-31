import test from 'node:test'
import assert from 'node:assert/strict'
import {parseIndices,conditional,leaders,spread,cumulative,krxPanel,sidePanel,breakdown,trailingRank} from '../public/rotation.js'
import {decode} from '../public/rotation-store.js'

const csv='date,WMS30,WMS40,IKS001\n2024-01-31,0.1,,0.02\n2024-02-29,-0.1,0.04,0.03'
const panel=parseIndices(csv)
const eq=(v,w)=>assert.ok(Number.isFinite(v)&&Math.abs(v-w)<1e-10)
test('styles independently compound index and benchmark without filling blanks',()=>{
  eq(cumulative(panel.rows,'WMS30',2),-.01)
  eq(spread(panel.rows,'WMS30','IKS001',2),-.0606)
  assert.equal(cumulative(panel.rows,'WMS40',2),null)
  assert.equal(trailingRank(panel,2)[0].id,'WMS30')
  assert.equal(trailingRank(panel,1)[0].id,'WMS40')
  assert.equal(cumulative([{date:'2024-01-31',x:1},{date:'2024-03-31',x:1}],'x',2),null)
})
test('imports reject duplicated columns, dates, missing benchmark and ambiguous units',()=>{
  for(const [a,b] of [['WMS40','WMS30'],['2024-02-29','2024-01-31'],['02-29','02-30'],['02-29','02-02'],['0.02',''],['0.02','2%'],['0.02','10']])assert.throws(()=>parseIndices(csv.replace(a,b)))
  const dg='date,FI00.WLT.MMT,I.001\n2024-02-29,-0.02,0.03'
  assert.equal(decode(dg).kind,'dg')
  assert.throws(()=>parseIndices(dg))
})
test('conditional returns join only the exact next calendar month and require adequate sample for ranking',()=>{
  const series=[{month:'2023-11',regime:'Expansion'},{month:'2024-01',regime:'Recovery'}]
  const c=conditional(panel,series)
  eq(c.Recovery.WMS30.avg,-.13)
  assert.equal(c.Recovery.WMS40.hit,1)
  assert.equal(c.Expansion.WMS30.n,0)
  assert.equal(c.Recovery.WMS40.sd,null)
  assert.deepEqual(leaders(panel,c,'Recovery'),[])
  assert.equal(leaders(panel,c,'Recovery',1)[0].id,'WMS40')
  eq(conditional(panel,series,0,false).Recovery.WMS30.avg,.1)
  assert.throws(()=>conditional(panel,series,-1))
})
test('KRX prices keep the market as benchmark and require a valid last observation',()=>{
  const p=krxPanel([{asOf:'2024-02-29',items:[
    {market:'KOSPI',name:'코스피',style:'시장대표',return:.1},
    {market:'KOSPI',code:'l',name:'대형주',style:'대형주',return:.15},
    {market:'KOSPI',code:'s',name:'소형주',style:'소형주',return:null}]}])
  assert.deepEqual(p.list.map(x=>x.id),['l'])
  eq(spread(p.rows,'l',p.benchmark,1),.05)
})
test('monthly spreads compound separately and unfinished latest month is excluded in regime tests',()=>{
  const pos={vw:.1},neg={vw:-.05}
  const portfolio=['2024-01-31','2024-02-12'].map(date=>({date,MKT:{rm:{vw:.01}},HML:{S1:neg,B1:neg,S3:pos,B3:pos}}))
  const rows=sidePanel(portfolio,'vw')
  const series=['2024-01','2024-02'].map(month=>({month,regime:'Recovery'}))
  assert.equal(conditional(rows,series,0).Recovery.HML0.n,1)
  eq(breakdown(portfolio,'HML','vw',2).ls,1.15**2-1)
  eq(spread(rows.rows,'HML0','HML1',2),1.1**2-.95**2)
})
