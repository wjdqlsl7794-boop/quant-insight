import test from 'node:test'
import assert from 'node:assert/strict'
import {operationalAudit,oncePerRun,etfMetadata,newBook} from '../scripts/refresh-v4.mjs'
import {validBook} from '../api/history.js'
import {etfCatalog} from '../public/etf-v6.js'

const start='2026-12-29T01:00:00.000Z',date='2026-12-29'
const clock=()=>Date.parse(start)+30000
function job(){
  const log={start,finish:start,id:'1001',attempt:'1',slot:'manual',status:'ok',asOf:date,published:true,issues:[]}
  return {book:{...newBook(),runs:[log]},log}
}
const testDays=()=>Array.from({length:29},(_,i)=>({
  date:'2026-12-'+String(i+1).padStart(2,'0'),kospi:100+i,
  stocks:Array.from({length:20},(_,j)=>{
    const close=1000+i*(j+1)
    return {name:'test '+j,code:'U'+String(j).padStart(4,'0')+'0',market:'KOSPI',cap:(j+1)*1e11,
      value:3e9,close,rate:100*(j+1)/(close-j-1)}
  })
}))
const etf=()=>({source:'FSC',status:'RESEARCH ONLY',asOf:date,funds:etfCatalog.map(e=>({code:e.code,rows:[{date,close:1}]}))})

test('V6 reads each source once even if the shared request rejects',async()=>{
  let hits=0
  const request=oncePerRun(async()=>{hits++;throw Error('offline')})
  await Promise.all([assert.rejects(request),assert.rejects(request)])
  await assert.rejects(request)
  assert.equal(hits,1)
})
test('V6 optional checks never start before publication, after failure, on tight deadline or near ledger capacity',async()=>{
  let hits=0
  const read=()=>{hits++}
  for(const mode of ['unpublished','failed','deadline','budget']){
    const {book,log}=job()
    if(mode==='unpublished')log.published=false
    if(mode==='failed')log.status='failed'
    if(mode==='budget')book.extra='x'.repeat(850000)
    await operationalAudit(book,log,{prices:read,reports:read,etf:read,clock:mode==='deadline'?()=>clock()+400000:clock})
    assert.equal(log.v6,undefined)
  }
  assert.equal(hits,0)
})
test('V6 aggregate checks are same-day, sanitized and independent of ETF authorization',async()=>{
  const {book,log}=job()
  await operationalAudit(book,log,{clock,prices:()=>({days:testDays(),asOf:date}),reports:()=>{throw Error('unavailable')},
    etf:()=>({source:'FSC',error:'AUTH',credentials:'never publish'})})
  assert.equal(log.v6.index,'PRICE_ONLY')
  assert.equal(log.v6.etf,'AUTH')
  assert.equal(log.v6.count,32)
  assert.ok(log.v6.complete>0)
  assert.ok(!/credentials|test |never publish|stocks|positions/.test(JSON.stringify(log)))
  assert.ok(validBook(book));assert.ok(log.published)
})
test('V6 rejects ETF duplicates, dates outside the edition and unrecognized provider responses',()=>{
  assert.deepEqual(etfMetadata(etf(),date),{status:'MATCH',count:etfCatalog.length})
  const repeated=etf()
  repeated.funds[0]=repeated.funds[1]
  assert.equal(etfMetadata(repeated,date).status,'INVALID')
  assert.equal(etfMetadata(etf(),'2026-12-28').status,'DATE')
  assert.equal(etfMetadata({source:'FSC',error:'SECRET'},date).status,'INVALID')
})
test('V6 upstream faults preserve the staged core snapshot and leave no raw error',async()=>{
  const {book,log}=job()
  const denied=()=>{throw Error('DO_NOT_ECHO')}
  await operationalAudit(book,log,{clock,prices:denied,reports:denied,etf:denied})
  assert.deepEqual(log.v6,{index:'UPSTREAM',etf:'UPSTREAM'})
  assert.equal(log.status,'ok')
  assert.equal(log.published,true)
  assert.ok(!JSON.stringify(book).includes('DO_NOT_ECHO'))
  assert.ok(validBook(book))
})
test('V6 market date mismatch withholds QP levels without contaminating a valid ETF result',async()=>{
  const {book,log}=job()
  await operationalAudit(book,log,{clock,prices:()=>({asOf:'2026-12-28',days:testDays()}),reports:()=>null,etf})
  assert.deepEqual(log.v6,{index:'DATE',etf:'MATCH',funds:etfCatalog.length})
  assert.ok(validBook(book))
  const bad=etf()
  bad.funds[0].rows[0].close=Infinity
  assert.equal(etfMetadata(bad,date).status,'INVALID')
})
