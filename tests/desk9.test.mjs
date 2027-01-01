import {test} from 'node:test'
import assert from 'node:assert/strict'
import {joinEarn9} from '../public/desk-v5.js'

// Pure intersection arithmetic. Fixture values are not used by the dashboard.
const snap=rows=>({available:true,date:'2026-12-29',signal:'2026-12-28',rows})
const base=snap(Array.from({length:14},(_,i)=>({code:String(i),sector:i<11?'A':'B',quintile:i===13?2:1})))
const filing=(id,raw,quintile=1,filed='2026-11-10')=>({
  code:String(id),sector:id<11?'A':'B',quintile,raw,fundamental:{period:'2026.09',filed}
})
const earn=snap([filing(1,.3),filing(2,-.2,3),filing(10,.1),filing(11,.4,5),filing(13,99)])
test('Q1 checks use all same-date Long candidates, not just the displayed ten',()=>{
 const all=joinEarn9(base,earn)
 assert.equal(all.candidates,13)
 assert.equal(all.count,4)
 assert.equal(all.median,.2)
 assert.equal(all.q1,2)
 assert.equal(all.fraction,.5)
 const subset=joinEarn9(base,earn,'A')
 assert.equal(subset.candidates,11)
 assert.equal(subset.count,3)
 assert.equal(subset.q1,2)
 assert.equal(subset.median,.1)
 assert.equal(subset.fraction,2/3)
})
test('Missing or mixed dates, failed screens and duplicate codes cannot create observations',()=>{
 for(const other of [{...earn,date:'2026-12-30'},{...earn,signal:'2026-12-27'},
  {...earn,available:false},snap([filing(1,.5),filing(1,.2)]),null]){
  assert.equal(joinEarn9(base,other),null)
 }
 assert.equal(joinEarn9({...base,available:false},earn),null)
 assert.equal(joinEarn9(base,earn,'C'),null)
 assert.equal(joinEarn9(base,snap([filing(1,.2),{...filing(2,.5),fundamental:{period:'2025.12',filed:'2026-03-20'}}])),null)
})
test('Disclosure must precede signal, excluded or absent metrics differ from measured zero',()=>{
 const blocked=snap([filing(1,.2,1,base.signal),filing(2,.4,1,base.date),filing(3,null),filing(4,NaN)])
 assert.equal(joinEarn9(base,blocked),null)
 const observation=joinEarn9(base,snap([...blocked.rows,filing(5,0,3)]))
 assert.equal(observation.count,1)
 assert.equal(observation.median,0)
 assert.equal(observation.q1,0)
 assert.equal(observation.fraction,0)
})
