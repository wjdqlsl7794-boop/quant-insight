import test from 'node:test'
import assert from 'node:assert/strict'
import {newBook,refresh} from '../scripts/refresh-v4.mjs'
import {updateSectors,sectorRunnerAllowed,sectorEnv} from '../scripts/sector-refresh.mjs'
import {validBook,history} from '../api/history.js'
import {forLedger} from '../archive.mjs'
import {initial} from '../public/initial-edition.js'
import {riskBundle} from '../public/risk-snapshot.js'
import {releases} from '../public/sector-data.js'

const delta=['2026-12-31','f'.repeat(40),'b'.repeat(64),[]]
const append=async rows=>[...rows,delta]
const entry=()=>({id:'10',slot:'18:00',start:new Date().toISOString(),issues:[],status:'ok'})
test('Only scheduled close or manual GitHub main may install the isolated optional profile reader',()=>{
  const gh={GITHUB_ACTIONS:'true',GITHUB_REPOSITORY:'wjdqlsl7794-boop/quant-insight',GITHUB_REF:'refs/heads/main',
    GITHUB_EVENT_NAME:'schedule',QP_SLOT:'0 9 * * 1-5'}
  const allowed=(s,env={},os='linux')=>sectorRunnerAllowed(s,{...gh,...env},os,'x64')
  assert.ok(allowed('18:00'))
  assert.ok(allowed('manual',{GITHUB_EVENT_NAME:'workflow_dispatch'}))
  for(const slot of ['07:00','16:00','06:50','manual'])assert.equal(allowed(slot),false)
  for(const env of [{GITHUB_ACTIONS:''},{GITHUB_REF:'refs/pull/1'},{GITHUB_REPOSITORY:'foreign'},{QP_SLOT:'* * * * *'}])
    assert.equal(allowed('18:00',env),false)
  assert.equal(allowed('18:00',{},'darwin'),false)
  assert.deepEqual(sectorEnv('/tmp/private'),{HOME:'/tmp/private',TMPDIR:'/tmp/private',PATH:'/usr/bin:/bin',LANG:'C.UTF-8',PIP_CONFIG_FILE:'/dev/null'})
})
test('Validated tail survives a replay and is reassembled for the history response',async()=>{
  const book={...newBook(),risk:riskBundle},log=entry()
  const next=await updateSectors(book,log,append,validBook)
  assert.equal(log.profileAdded,1)
  assert.equal(book.sectorUpdates,undefined)
  book.sectorUpdates=next.slice(releases.length)
  const again=entry()
  assert.deepEqual(await updateSectors(book,again,async prior=>prior,validBook),next)
  assert.equal(again.profileCheck,'unchanged')
  assert.equal(again.profileAdded,0)
  assert.deepEqual((await history(async()=>Response.json(book))).sectorReleases,next)
  await assert.rejects(history(async()=>Response.json({...book,sectorUpdates:[delta,delta]})),/INVALID_JOURNAL/)
  assert.equal(validBook({...book,revisions:['가'.repeat(176000)]}),false)
})
test('Provider errors, stale ledger, bad provenance, deadline or size retain prior delta without leaking child details',async()=>{
  const book={...newBook(),sectorUpdates:[delta]}
  for(const collect of [async()=>{throw Error('sensitive')},async()=>releases,async rows=>{rows.at(-1)[1]='c'.repeat(40);return rows}]){
    const log=entry()
    assert.deepEqual(await updateSectors(book,log,collect,validBook),[...releases,delta])
    assert.deepEqual(log.issues,['sector'])
    assert.ok(!JSON.stringify(log).includes('sensitive'))
  }
  const late={...entry(),start:new Date(Date.now()-420000).toISOString()}
  await updateSectors(book,late,append,validBook)
  assert.equal(late.profileCheck,'SECTOR_DEADLINE')
  const oversized=entry()
  await updateSectors(newBook(),oversized,append,()=>false)
  assert.equal(oversized.profileCheck,'SECTOR_BUDGET')
  const off={...entry(),slot:'07:00'}
  assert.deepEqual(await updateSectors(book,off,append,validBook),[...releases,delta])
  assert.equal(off.profileCheck,undefined)
})
test('18:00 audit journals profile deltas only with successful edition validation and publication',async t=>{
  const x=forLedger(initial),book={...newBook(),risk:riskBundle}
  t.mock.method(Date,'now',()=>Date.parse(x.checkedAt))
  const options={read:async()=>x,clock:()=>x.checkedAt,profiles:append,reports:async()=>({rows:[],asOf:x.market.asOf}),
    rebuild:async()=>{throw Error('offline')}}
  const log=()=>({...entry(),start:x.checkedAt})
  await refresh(book,log(),{...options,publish:async()=>{throw Error('blocked')}})
  assert.equal(book.sectorUpdates,undefined)
  assert.equal(book.runs[0].status,'failed')
  await refresh(book,{...log(),id:'11'},{...options,publish:async()=>true})
  assert.deepEqual(book.sectorUpdates,[delta])
  assert.equal(book.runs[0].profilePublished,true)
  assert.equal(validBook(book),true)
})
