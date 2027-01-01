import test from 'node:test'
import assert from 'node:assert/strict'
import {study} from '../public/study-snapshot.js'
import {acceptsStudy,disclosurePanel,summarize} from '../public/study-view.js'

test('Monthly spreads use both legs in the same month, never a zero fill',()=>{
  const rows=[{month:'2026-08',a:.3,b:.1},{month:'2026-09',a:null,b:.3},
    {month:'2026-10',a:.1,b:.2},{month:'2026-11',a:.5,b:null}]
  const s=summarize(rows,'a','b')
  assert.equal(s.n,2)
  assert.equal(s.last,'2026-10')
  assert.equal(s.hit,.5)
  assert.ok(Math.abs(s.mean-.05)<1e-12)
  assert.ok(Math.abs(s.vol-Math.sqrt(12*.045))<1e-12)
  assert.equal(summarize(rows,'a').n,3)
  assert.equal(summarize(rows.slice(1,2),'a','b').mean,null)
  assert.equal(summarize(rows.slice(0,1),'a','b').vol,null)
})

test('Reject incomplete, inconsistent or older study caches',()=>{
  assert.equal(acceptsStudy(study),true)
  for(const x of [null,{}, {...study,asOf:'2020-01-01'}, {...study,rows:[]},
    {...study,version:'vendor'}, {...study,through:'2010-06'}])assert.equal(acceptsStudy(x),false)
  const copy=structuredClone(study)
  copy.rows[0].exit=copy.rows[0].entry
  assert.equal(acceptsStudy(copy),false)
})

test('DART panel excludes later revisions, same-day filings and separate accounts',()=>{
  const stock={code:'005930'}
  const d={...stock,period:'2026.09',filed:'2026-11-05',receipt:'20261105000001',basis:'연결',growth:.05,margin:.15,opGrowth:null}
  const history=[d,{...d,growth:3,filed:'2026-11-10',receipt:'20261110000001',revision:true},
    {...d,growth:5,filed:'2026-11-09',receipt:'20261109000001',basis:'별도'},
    {...d,growth:9,filed:'2026-12-01',receipt:'20261201000001',revision:true}]
  const at=date=>disclosurePanel(history,[stock,stock],date,1)
  assert.equal(at('2026-11-05').n,0)
  assert.equal(at('2026-11-10').n,1)
  assert.equal(at('2026-11-10').stats[0].mid,.05)
  assert.equal(at('2026-11-11').stats[0].mid,3)
  assert.equal(at('2026-11-11').stats[1].mid,null)
  assert.equal(disclosurePanel(history,[stock],'2026-12-01').n,0)
})
