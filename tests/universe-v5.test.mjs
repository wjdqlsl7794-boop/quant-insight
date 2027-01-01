import test from 'node:test'
import assert from 'node:assert/strict'
import {openUniverse,recordDay,availableOn,adjacent,summary,observedReturn} from '../scripts/universe-v5.mjs'
import {newBook,updateHistory,refresh} from '../scripts/refresh-v4.mjs'
import {branchStore} from '../scripts/universe-publish.mjs'
import {forLedger} from '../archive.mjs'
import {initial} from '../public/initial-edition.js'
import {riskBundle} from '../public/risk-snapshot.js'

const license='aiksd-public-1.2',day='2024-02-01',at='2024-02-02T00:00:00.000Z',later='2024-02-03T00:00:00.000Z'
const a={code:'000010',market:'KOSPI',name:'A',close:100,cap:200,shares:2,change:0,rate:0,traded:300,volume:3}
const b={...a,code:'000020',name:'B'}
test('Dated universe never fills retroactively, replays idempotently and keeps corrections',()=>{
  const db=openUniverse(':memory:')
  try{
    assert.equal(recordDay(db,day,[a,b],license,at).added,2)
    assert.equal(recordDay(db,day,[b,a],license,later).added,0)
    assert.deepEqual(availableOn(db,day,'2024-02-01T08:00:00Z'),[])
    assert.throws(()=>availableOn(db,day,'2024-01-30T08:00:00Z'),/FUTURE/)
    assert.equal(recordDay(db,day,[{...a,name:'corrected'},b],license,later).version,2)
    assert.equal(availableOn(db,day,at)[0].name,'A')
    assert.equal(availableOn(db,day,later)[0].name,'corrected')
    const counts=summary(db)
    assert.equal(counts.n,2)
    assert.equal(counts.corrections,1)
    assert.equal(counts.identityVerified,false)
  }finally{db.close()}
})
test('Incomplete versions, license changes, mismatches and duplicate IDs do not replace good data',()=>{
  const db=openUniverse(':memory:')
  try{
    recordDay(db,day,[a,b],license,at)
    for(const rows of [[a],[a,a],[a,{...b,cap:202}],[a,{...b,volume:-1}]])
      assert.throws(()=>recordDay(db,day,rows,license,later))
    assert.throws(()=>recordDay(db,day,[a,b],'new',later),/SCOPE/)
    assert.throws(()=>recordDay(db,day,[a,{...b,name:'late'}],license,at),/OUT_OF_ORDER/)
    assert.equal(summary(db).n,2)
    assert.equal(summary(db).corrections,0)
  }finally{db.close()}
})
test('Disappearance, changed share count, trading gaps and resets never receive a zero return',()=>{
  const before={...a,day},after={...a,day:'2024-02-02',change:1,close:101}
  assert.ok(Math.abs(observedReturn(before,after)-.01)<1e-12)
  for(const q of [null,{...after,volume:0},{...after,shares:3},{...after,market:'KOSDAQ'},{...after,change:0}])
    assert.equal(observedReturn(before,q),null)
  const flags=adjacent([a,b],[{...a,name:'C',market:'KOSDAQ',shares:3}])
  assert.deepEqual(flags.absent,[b.code])
  for(const field of ['renamed','moved','sharesChanged'])assert.deepEqual(flags[field],[a.code])
})
test('Only matching dates are published for fixed-universe signals; interrupted rebuilds retain prior state',async()=>{
  const book=newBook(),log={slot:'18:00',published:true,issues:[],asOf:riskBundle.asOf}
  let calls=0
  const rebuild=async()=>{calls++;return {risk:riskBundle}}
  await updateHistory(book,log,null,new Date(),rebuild)
  await updateHistory(book,log,null,new Date(),rebuild)
  assert.equal(calls,1)
  assert.equal(book.risk.asOf,riskBundle.asOf)
  log.asOf='2027-01-05'
  await updateHistory(book,log,null,new Date(),rebuild)
  assert.deepEqual(log.issues,['risk'])
  assert.equal(book.risk.asOf,riskBundle.asOf)
})
const edition=forLedger(initial),parent='a'.repeat(40),baseTree='b'.repeat(40),commit='c'.repeat(40)
function fake({race=false,conflict=false,lost=false}={}){
  let reads=0,ref=parent
  const pushed=[]
  const json=(x,status=200)=>new Response(JSON.stringify(x),{status})
  const fetchImpl=async(url,options)=>{
    assert.ok(url.startsWith('https://api.github.com/repos/wjdqlsl7794-boop/quant-insight/'))
    assert.equal(options.redirect,'error')
    const body=options.body&&JSON.parse(options.body)
    if(options.method==='GET'){
      if(url.endsWith('/git/ref/heads/port-observations')){
        if(++reads===2&&race)ref=commit
        return json({object:{sha:ref}})
      }
      if(url.endsWith('/git/commits/'+parent))return json({tree:{sha:baseTree}})
      if(url.endsWith('?ref='+parent))return json({encoding:'base64',
        content:Buffer.from(JSON.stringify(url.includes('latest.json')?edition:newBook())).toString('base64')})
      return json({},404)
    }
    pushed.push(body)
    if(url.endsWith('/git/trees'))return json({sha:'d'.repeat(40)})
    if(url.endsWith('/git/commits'))return json({sha:commit})
    if(options.method==='PATCH'&&url.endsWith('/git/refs/heads/port-observations')){
      if(conflict)return json({},409)
      ref=commit
      if(lost)throw Error('interrupted')
      return json({object:{sha:ref}})
    }
    return json({},404)
  }
  return {remote:branchStore({token:'test',fetchImpl,pause:async()=>{}}),pushed}
}
async function prepare(remote){
  const state=await remote.read()
  const book=structuredClone(state.book)
  const log={id:'15',attempt:'1',start:edition.checkedAt,status:'ok',slot:'07:00',issues:[]}
  await refresh(book,log,{read:async()=>edition,publish:async()=>true,clock:()=>edition.checkedAt})
  return [state,book,edition]
}
test('New aggregate and journal share a single fast-forward commit rooted at the exact previous tree',async()=>{
  const {remote,pushed}=fake()
  const args=await prepare(remote)
  assert.equal(await remote.write(...args),commit)
  assert.equal(pushed[0].base_tree,baseTree)
  assert.deepEqual(pushed[0].tree.map(x=>x.path),['research-v4.json','latest.json'])
  assert.deepEqual(pushed[1].parents,[parent])
  assert.deepEqual(pushed[2],{sha:commit,force:false})
})
test('Concurrent writer or HTTP 409 leaves the previous head in place without override',async()=>{
  for(const scenario of [{race:true},{conflict:true}]){
    const {remote,pushed}=fake(scenario)
    await assert.rejects(remote.write(...await prepare(remote)),/BRANCH_CONFLICT/)
    assert.equal(pushed.length,scenario.race?0:3)
  }
})
test('Ambiguous update response is accepted only after confirming the expected target',async()=>{
  const {remote,pushed}=fake({lost:true})
  assert.equal(await remote.write(...await prepare(remote)),commit)
  assert.equal(pushed.length,3)
})
test('Refuse an out-of-sync publication or replay before preparing a tree',async()=>{
  const {remote,pushed}=fake()
  const [state,book,edition]=await prepare(remote)
  await assert.rejects(remote.write(state,book),/MISSING_EDITION/)
  book.runs[0].observed=at
  await assert.rejects(remote.write(state,book,edition),/UNMATCHED_EDITION/)
  state.book.runs=book.runs
  await assert.rejects(remote.write(state,book,edition),/DUPLICATE_RUN/)
  assert.equal(pushed.length,0)
})
