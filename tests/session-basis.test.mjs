import {test} from 'node:test'
import assert from 'node:assert/strict'
import {sessionBasis,referenceNote} from '../public/session-basis.js'
const d='2026-12-29', b='2026-12-28'
const q={market:'KOSDAQ',code:'036810',name:'에프에스티',close:28550,rate:-2.39}
const old={...q,close:29500}
test('public stock dividend uses the disclosed exchange base only on the ex date',()=>{
  assert.equal(sessionBasis(q,old,d,b),29250)
  assert.match(referenceNote(q.code,d),/20261228900790/)
  assert.equal(sessionBasis(q,old,'2026-12-30',d),null)
  assert.equal(sessionBasis(q,old,d,'2026-12-24'),null)
})
test('exchange base cannot override a conflicting rounded return, flag or identity',()=>{
  for(const a of [{rate:-2.40},{break:true},{rate:null},{corporateAction:true},{market:'KOSPI'},{name:''},{code:'000000'}])
    assert.equal(sessionBasis({...q,...a},old,d,b),null)
})
test('other announced rights and stock dividends validate on the named session',()=>{
  for(const [code,name,market,close,day,prior] of [
    ['024850','HLB이노베이션','KOSDAQ',16480,'2026-12-17','2026-12-16'],
    ['002240','고려제강','KOSPI',14940,d,b],['094170','동운아나텍','KOSDAQ',18130,d,b]]){
    const r={code,name,market,close,rate:0}
    assert.equal(sessionBasis(r,{...r,close:close*2},day,prior),close)
    assert.equal(sessionBasis({...r,rate:0.01},r,day,prior),null)
  }
})
test('validating an exchange name change does not accept a price gap',()=>{
  const r={...q,code:'086450',name:'DK센텔리안',rate:0},p={...r,name:'동국제약'}
  const base=t=>sessionBasis(t,p,'2026-12-21','2026-12-18')
  assert.equal(base(r),r.close)
  assert.equal(base({...r,rate:0.51}),null)
  assert.equal(sessionBasis(r,p,d,b),null)
})
test('intraday turnover does not guarantee availability at the close',()=>{
  const r={...q,market:'KOSPI',code:'000490',name:'대동',rate:0,value:1}
  assert.equal(sessionBasis(r,r,'2026-12-18','2026-12-17'),null)
})
test('ordinary quotes retain the original 0.50 percentage point test',()=>{
  const r={...q,code:'005930',name:'삼성전자',market:'KOSPI',rate:0.50}
  assert.equal(sessionBasis(r,r,d,b),r.close)
  assert.equal(sessionBasis({...r,rate:.501},r,d,b),null)
  assert.equal(referenceNote(r.code,d),'')
})
