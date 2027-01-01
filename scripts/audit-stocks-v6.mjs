// Run offline with validated GET /api/prices and /api/history?financials=1 responses.
// Data remains local. Emits only aggregates plus the requested control group.
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {buildTape} from '../public/stock-engine.js'
import {signalV6,screenV6,factorsV6,definitionsV6} from '../public/screen-v6.js'
import {screenV5} from '../public/screen-v5.js'
import {accounts} from '../public/financial-snapshot.js'
import {industry,sectorMap} from '../public/sector-map.js'

const read=p=>JSON.parse(readFileSync(p,'utf8'))
const [prices,filings]=process.argv.slice(2)
const tape=buildTape(read(prices).days),updates=read(filings)
assert.ok(updates.rows.length&&!updates.stale)
const financials=updates.rows,j=tape.length-2,signal=tape[j].date,sector='전자부품'
const args={factor:'value',financials}
const markets=screenV6(tape,args),slice=screenV6(tape,{...args,sector,scope:'sector'})
const sectors=sectorMap(signal,tape[j].stocks)
const old=screenV5(tape,args),oldSector=screenV5(tape,{...args,sector})
const describe=x=>({coverage:x.coverage,eligible:x.eligible,counts:x.groups.map(g=>g.rows.length),excluded:x.reasonCounts})
const factors=[]
for(const factor of factorsV6){
  const d=screenV6(tape,{factor,financials})
  const ranks=d.groups.flatMap(g=>g.rows.map(x=>x.code))
  assert.equal(new Set(ranks).size,ranks.length)
  if(d.available)assert.equal(ranks.length,d.eligible)
  assert.equal(d.excluded.length+d.eligible,d.coverage.scope)
  assert.deepEqual(signalV6(tape.slice(0,-1),j,{factor,financials}).rows.map(x=>[x.code,x.score]),d.scores.map(x=>[x.code,x.score]))
  factors.push([definitionsV6[factor].name,d.eligible,d.groups.map(x=>x.rows.length),d.long.impact,d.groups[4].impact,d.spread])
}
const numeric=a=>Number.isFinite(a)?a:null
const examples=[]
for(const code of ['091700','033160','033240','213420','001570','024110','032830','003550','005490','010130','005930']){
  const {name,cap}=tape[j].byCode.get(code)||{}
  const [date,receipt,equity,net]=accounts.rows[code]||[]
  const x=markets.scores.find(x=>x.code===code)
  const rank=d=>d.scores.find(x=>x.code===code)?.rank
  const example={code,name,sector:sectors[code],ksic:industry(code,signal),cap,date,receipt,equity,net,
    v5:[rank(old),rank(oldSector)],v6:[rank(markets),x?.sectorRank],q:[x?.marketQ,x?.sectorQ],pbr:x?.pbr,per:x?.per,
    fcfYield:numeric(x?.fcfYield),z:x?.components,raw:x?.raw,score:x?.score,
    reasons:markets.excluded.find(x=>x.code===code)?.reasons}
  examples.push(example)
}
const complete=markets.scores.filter(s=>Number.isFinite(s.fcfYield)).length
console.log(JSON.stringify({signal,date:tape[j+1].date,market:describe(markets),sector:describe(slice),legacy:describe(oldSector),
  complete,examples,factors},null,1))
