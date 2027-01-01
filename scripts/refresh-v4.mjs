// First internal sightings are immutable and never reconstructed from revised series.
import {validateArchive,forLedger,windowOf} from '../archive.mjs'
import {validBook,validStudy} from '../api/history.js'
import {stockBaskets,buildTape} from '../public/stock-engine.js'
import {koreaModel} from '../public/kr-model.js'
import {kalmanSeries} from '../public/kalman.js'
import {study} from '../public/study-snapshot.js'
import {todayKst,filings} from '../history-source.mjs'
import {collect,store} from './publish.mjs'
import {equityWindow} from '../market-intel-feed.mjs'
import {fileURLToPath} from 'node:url'
import {setTimeout as delay} from 'node:timers/promises'

const repo='wjdqlsl7794-boop/quant-insight',branch='port-observations'
const route='https://api.github.com/repos/'+repo+'/contents/research-v4.json'
const slots={'0 21':'06:00','30 21':'06:30','50 21':'06:50','0 22':'07:00','45 6':'15:45','0 7':'16:00',
  '15 7':'16:15','0 9':'18:00','20 23':'08:20','35 4':'13:35'}
export function newBook(){return {schema:4,runs:[],releases:[],revisions:[],study}}
const now=()=>new Date().toISOString()
export function capture(book,rows,at){
  const current=rows.at(-1),last=book.releases.at(-1)
  const released=todayKst(new Date(at))
  if(!current?.regime||current.month>=released.slice(0,7)||last&&current.month<last.month)throw Error('STALE_MODEL')
  const filtered=kalmanSeries(rows)
  if(!filtered.at(-1)?.regime)throw Error('NO_CLASSIFICATION')
  const levels=rows.map((r,i)=>({month:r.month,level:r.level,raw:r.regime,kalman:filtered[i].regime}))
  for(const prior of book.levels||[]){
    const value=levels.find(r=>r.month===prior.month)
    if(!value)throw Error('LOST_HISTORY')
    if(value.level!==prior.level||value.raw!==prior.raw||value.kalman!==prior.kalman)book.revisions.unshift({at,prior,value})
  }
  book.levels=levels
  book.revisions=book.revisions.slice(0,180)
  if(!last||last.month<current.month)book.releases.push({month:current.month,raw:current.regime,kalman:filtered.at(-1).regime,kind:'first_seen',released})
}
export function auditBasket(days){
  const tape=buildTape(days)
  let pairs=0
  for(const factor of ['momentum','lowVol','lowBeta','small','liquid'])for(const w of ['vw','ew']){
    const b=stockBaskets(tape,{factor,w})
    if(!b||!(b.date>b.signal)||!Number.isFinite(b.spread))throw Error('LEG_INCOMPLETE')
    for(const side of ['long','short']){
      const r=b[side].rows
      if(r.length<10||Math.abs(r.reduce((s,v)=>s+v.weight,0)-1)>1e-9||
        Math.abs(r.reduce((s,v)=>s+v.impact,0)-b[side].impact)>1e-9)throw Error('WEIGHT')
    }
    pairs++
  }
  return {pairs,asOf:tape.at(-1).date}
}
export function keepHistory(before,after){
  if(!validStudy(after)||before.asOf>after.asOf)throw Error('OBSOLETE_STUDY')
  for(const prior of before.rows){
    const curr=after.rows.find(r=>r.month===prior.month)
    if(!curr||Object.keys(prior).slice(6).some(k=>Number.isFinite(prior[k])&&!Number.isFinite(curr[k])))throw Error('STUDY_COVERAGE')
  }
  return after
}
async function journal(method='GET',data){
  const headers={Authorization:'Bearer '+process.env.GITHUB_TOKEN,Accept:'application/vnd.github+json','Content-Type':'application/json'}
  for(let n=0;n<3;n++){
    try{
      const response=await fetch(route+(data?'':'?ref='+branch),{method,headers,body:data&&JSON.stringify(data),redirect:'error',signal:AbortSignal.timeout(15000)})
      if(!data&&response.status===404)return {}
      if(response.ok)return await response.json()
      if(response.status===409)break
    }catch{}
    await delay(1500*2**n)
  }
  throw Error('JOURNAL_CONFLICT_OR_UNAVAILABLE')
}
export async function monthly(before){
  // Source offers per-code full histories only. Run only on a new closed
  // month once a subsequent session exists, never at every daily job.
  const {openResearch,collect:backfill}=await import('./backfill.mjs')
  const {generateStudy}=await import('./study.mjs')
  const {codes,selectedOn}=await import('./research-universe.mjs')
  const db=openResearch(':memory:')
  try{
    const status=await backfill(db)
    if(status.failed||status.done!==codes.length)throw Error('STUDY_INCOMPLETE')
    return keepHistory(before,generateStudy(db,codes,selectedOn))
  }finally{db.close()}
}
export async function refresh(book,log,{read=collect,publish=store,prices=equityWindow,reports=filings,rebuild=monthly,clock=now}={}){
  const {slot}=log
  let step='source'
  try{
    if(['08:20','13:35'].includes(slot)){
      if(!(await read('/api/refresh')).ok)throw Error()
    }else if(slot==='06:00'){
      await Promise.all(['fred','ecos'].map(async source=>{
        try{
          const d=await read('/api/insights?source='+source)
          if(!d.items?.length||!d.asOf||d.error||d.warning)throw Error()
        }catch{log.issues.push(source)}
      }))
      if(log.issues.length===2)throw Error()
    }else{
      const data=await read('/api/research?edition=1')
      step='validation'
      const x=forLedger(data),model=koreaModel(x.macro)
      const at=new Date(clock())
      if(!validateArchive(x,at)||x.run.id!==windowOf(at).id||JSON.stringify(x)!==JSON.stringify(data)||!model?.series.length||
          !x.market.brief?.lines?.length||!x.market.styles.length)throw Error()
      log.asOf=x.market.asOf
      log.month=model.series.at(-1).month
      log.observed=x.checkedAt
      const prior=book.runs.find(r=>r.published)
      if(prior){
        if(prior.asOf>log.asOf||prior.month>log.month)throw Error()
        log.changed=prior.asOf<log.asOf||prior.month<log.month
      }
      if(x.validation?.market!=='OK')log.issues.push('delayed')
      if(['06:30','16:00','manual'].includes(slot)){
        try{
          const {pairs,asOf}=auditBasket((await prices()).days)
          if(asOf!==log.asOf)throw Error()
          log.pairs=pairs
        }catch{log.issues.push('basket')}
      }
      if(['18:00','manual'].includes(slot)){
        try{
          const d=await reports()
          log.filings=d.rows.length
          log.disclosed=d.asOf
        }catch{log.issues.push('filings')}
      }
      if(['07:00','16:15','18:00','manual'].includes(slot)){
        step='publish'
        const draft=structuredClone(book)
        capture(draft,model.series,clock())
        const saved=await publish(x)
        Object.assign(book,draft)
        log.published=true;log.newEdition=!!saved
      }
      if(slot==='18:00'&&x.market.indexMonths?.at(-1)?.month>book.study.through){
        const day=todayKst(at)
        const attempts=book.runs.filter(r=>r.studyAttempt===x.market.indexMonths.at(-1).month)
        if(attempts.length<2&&!attempts.some(r=>todayKst(new Date(r.start))===day)){
          log.studyAttempt=x.market.indexMonths.at(-1).month
          try{book.study=await rebuild(book.study)}catch{log.issues.push('study')}
        }else log.issues.push('study')
      }
    }
    if(log.issues.length)log.status='partial'
  }catch{log.status='failed';log.issues.push(step)}
  log.finish=clock()
  book.runs=[log,...book.runs].slice(0,360)
  if(!validBook(book))throw Error('UNSAFE_OUTPUT')
}
async function run(){
  const {GITHUB_RUN_ID:id,GITHUB_REPOSITORY,GITHUB_REF,GITHUB_RUN_ATTEMPT:attempt,GITHUB_EVENT_NAME:event,QP_SLOT=''}=process.env
  if(GITHUB_REPOSITORY!==repo||GITHUB_REF!=='refs/heads/main'||!['schedule','workflow_dispatch'].includes(event))throw Error('WRONG_REF')
  const slot=event==='workflow_dispatch'?'manual':slots[QP_SLOT.split(' ').slice(0,2).join(' ')]
  if(!slot)throw Error('UNKNOWN_SLOT')
  const log={id,event,slot,attempt,start:now(),status:'ok',issues:[],published:false,changed:null}
  const file=await journal(),book=file.sha?JSON.parse(Buffer.from(file.content,'base64').toString()):newBook()
  if(!validBook(book))throw Error('JOURNAL_INVALID')
  if(book.runs.some(r=>r.id===id&&r.attempt===attempt))return
  await refresh(book,log)
  await journal('PUT',{branch,sha:file.sha,content:Buffer.from(JSON.stringify(book)).toString('base64'),message:'V4 checks '+id+' [skip ci]'})
  console.log(log)
  if(log.status==='failed')process.exitCode=1
}
if(process.argv[1]===fileURLToPath(import.meta.url))await run()
