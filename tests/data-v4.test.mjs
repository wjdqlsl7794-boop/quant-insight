import test from 'node:test'
import assert from 'node:assert/strict'
import {parseStock,parseFilings} from '../history-source.mjs'
import {newBook,capture,keepHistory,refresh} from '../scripts/refresh-v4.mjs'
import {validBook,historyHandler} from '../api/history.js'
import {initial} from '../public/initial-edition.js'
import {study} from '../public/study-snapshot.js'
import {openResearch,ingest} from '../scripts/backfill.mjs'
import {portfolio,exposures} from '../scripts/study.mjs'
import {readFileSync,readdirSync} from 'node:fs'
import {forLedger} from '../archive.mjs'
const license={id:'aiksd-public-1.2'}
const source={license,code:'005930',columns:['date','close','volume'],period:{from:'20231201',to:'20231204'},
  rows:[['20231201',100,7],['20231204',50,3]],count:2,as_of:'20231204'}
test('Strict days, licensed data, gaps and split markers',()=>{
  const d=parseStock(source,source.code)
  assert.equal(d.series.at(-1).break,true)
  for(const x of [{license:null},{rows:source.rows.toReversed()},{count:1},{as_of:'20231030'},{code:'001234'}])
    assert.throws(()=>parseStock({...source,...x},source.code))
})
test('Separate SQL cache handles replay, correction and rollback without data loss',()=>{
  const db=openResearch(':memory:')
  try{
    const a=parseStock(source,source.code)
    assert.equal(ingest(db,a).added,2)
    assert.deepEqual(ingest(db,a),{added:0,corrected:0})
    a.series[0].volume=8
    assert.equal(ingest(db,a).corrected,1)
    a.series[0].volume=0;a.series[1].close=null
    assert.throws(()=>ingest(db,a))
    assert.equal(db.prepare('select count(*) as n from corrections').get().n,1)
    assert.equal(db.prepare('select volume from daily_prices order by day').get().volume,8)
    assert.throws(()=>ingest(db,{...a,series:a.series.slice(1)}))
  }finally{db.close()}
})
test('DART strictly periodic cumulative report, no divided negative base',()=>{
  const r={rcept_dt:'20241113',code:'005930',kind:'earnings_periodic',basis:'연결',period:'2024.09',is_correction:true,
    is_subsidiary_filing:false,rcept_no:'20241113000031',parse_status:'ok',
    fin:{누적:true,기준:'연결',매출액:{당기:125,전년:100},영업이익:{당기:25,전년:-9}}}
  const data=parseFilings({license,count:3,as_of:'20241111',max_rcept_dt:'20241113',items:[r,r,{...r,is_subsidiary_filing:true,rcept_no:'20241113000032'}]})
  assert.deepEqual(data.rows,[{code:r.code,period:r.period,filed:'2024-11-13',basis:r.basis,receipt:r.rcept_no,revision:true,growth:.25,margin:.2,opGrowth:null}])
})
test('Public route never requests unsupported symbols or writes',async()=>{
  let calls=0
  const handler=historyHandler(async code=>{calls++;return {code}},null,async()=>{throw Error()})
  const req=async(url,method='GET')=>{
    const res={setHeader(){},end(data){this.body=JSON.parse(data)}}
    await handler({url,method},res)
    return res
  }
  for(const query of ['code=../foo','code=005930&code=005930','url=example.com','financials=2'])assert.equal((await req('/api/history?'+query)).statusCode,400)
  assert.equal((await req('/api/history','POST')).statusCode,405)
  assert.equal((await req('/api/history')).body.stale,true)
  assert.equal(calls,0)
  await Promise.all([1,2].map(()=>req('/api/history?code=005930')))
  assert.equal(calls,1)
})
test('Latest first-seen month only, updates never rewrite the initial sighting',()=>{
  const book=newBook(),rows=structuredClone(initial.macro.krProxy.series),at='2026-12-30T01:00:00Z'
  capture(book,rows,at);capture(book,rows,at)
  assert.equal(book.releases.length,1)
  const first=structuredClone(book.releases[0])
  const r=rows.at(-1)
  r.level+=1;r.raw=r.level;r.z[0]+=4
  capture(book,rows,'2026-12-31T00:00:00Z')
  assert.deepEqual(book.releases[0],first)
  assert.ok(book.revisions.length>0)
  assert.equal(validBook(book),true)
  assert.equal(validBook({...book,portfolio:[]}),false)
  assert.throws(()=>capture(book,rows.slice(0,-1),at))
})
test('Publication failure leaves observations untouched; delayed market recorded separately',async()=>{
  const x=forLedger(initial),book=newBook(),clock=()=>x.checkedAt,read=async()=>x
  const log=id=>({id,slot:'07:00',start:clock(),issues:[],status:'ok'})
  await refresh(book,log('1'),{read,clock,publish:async()=>{throw Error()}})
  assert.equal(book.releases.length,0)
  assert.deepEqual(book.runs[0].issues,['delayed','publish'])
  await refresh(book,log('2'),{read,clock,publish:async()=>true})
  assert.ok(book.runs[0].published)
  assert.equal(book.runs[0].status,'partial')
  await refresh(book,log('3'),{read,clock,publish:async()=>false})
  assert.equal(book.runs[0].changed,false)
  assert.equal(book.releases.length,1)
  await refresh(book,log('4'),{read:async()=>{throw Error()},clock})
  assert.equal(book.releases.length,1)
  assert.equal(book.runs[0].status,'failed')
})
test('Fixed cohort master has chronological triples and no observation loss',()=>{
  assert.equal(keepHistory(study,study),study)
  for(const row of study.rows){
    assert.ok(row.signal<row.entry&&row.entry<row.exit)
    for(const n of Object.values(row.sizes))assert.ok(n>=0&&n<=40)
  }
  const d=structuredClone(study)
  d.rows.find(r=>Number.isFinite(r.momentum)).momentum=null
  assert.throws(()=>keepHistory(study,d))
  const values=Array.from({length:50},(_,i)=>({signals:{m:i},code:String(i),realized:i/100}))
  values.at(-1).realized=null
  const [l,s,n]=portfolio(values,'m')
  assert.equal(l,null);assert.equal(n,10);assert.ok(Math.abs(s-.045)<1e-10)
  const returns=Array(252).fill(0);returns[250]=.07
  assert.equal(exposures(returns,returns).m231,0)
})
test('Public workflows no longer require file inputs',()=>{
  const root=new URL('../public/',import.meta.url)
  for(const name of readdirSync(root).filter(n=>/\.(js|html)$/.test(n))){
    assert.doesNotMatch(readFileSync(new URL(name,root),'utf8'),/<input\b[^>]*\btype\s*=\s*["']?file\b|CSV\s*(?:업로드|가져오기)/i,name)
  }
})
