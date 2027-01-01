// First internal sightings are immutable and never reconstructed from revised series.
import {validateArchive,forLedger,windowOf} from '../archive.mjs'
import {validBook,validStudy} from '../api/history.js'
import {collectSectorReleases,updateSectors} from './sector-refresh.mjs'
import {acceptSectors} from '../public/sector-map.js'
import {releases as sectorBaseline} from '../public/sector-data.js'
import {stockBaskets,buildTape} from '../public/stock-engine.js'
import {koreaModel} from '../public/kr-model.js'
import {kalmanSeries} from '../public/kalman.js'
import {study} from '../public/study-snapshot.js'
import {etfCatalog} from '../public/etf-v6.js'
import {todayKst,filings,validDay} from '../history-source.mjs'
import {collect,store,assertCoverage} from './publish.mjs'
import {branchStore} from './universe-publish.mjs'
import {riskSnapshot} from './risk-v5.mjs'
import {validRisk} from '../public/risk-v5.js'
import {equityWindow} from '../market-intel-feed.mjs'
import {fileURLToPath} from 'node:url'

const repo='wjdqlsl7794-boop/quant-insight'
const slots={'0 21':'06:00','30 21':'06:30','50 21':'06:50','0 22':'07:00','45 6':'15:45','0 7':'16:00',
  '15 7':'16:15','0 8':'17:00','0 9':'18:00','45 9':'18:45','20 23':'08:20','35 4':'13:35'}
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
// The ephemeral runner has no historic SQL disk. Share one backfill between
// the risk snapshot and a new closed month's exploratory study.
export async function rebuildHistory(before,{needStudy,asOf,deadline}){
  const {openResearch,collect:backfill}=await import('./backfill.mjs')
  const {generateStudy}=await import('./study.mjs')
  const {codes,selectedOn}=await import('./research-universe.mjs')
  const db=openResearch(':memory:')
  try{
    const status=await backfill(db,{deadline})
    if(status.failed||status.done!==codes.length||status.last!==asOf)throw Error('STUDY_INCOMPLETE')
    const risk=riskSnapshot(db,codes,selectedOn,10)
    if(!validRisk(risk)||risk.asOf!==asOf)throw Error('INVALID_RISK')
    const result={risk}
    if(needStudy)result.study=keepHistory(before,generateStudy(db,codes,selectedOn))
    return result
  }finally{db.close()}
}
export async function updateHistory(book,log,closed,at,rebuild){
  if(!['18:00','manual'].includes(log.slot)||!log.published)return
  const day=todayKst(at)
  const needRisk=!book.risk||log.asOf>book.risk.asOf
  const needStudy=log.slot==='18:00'&&closed>book.study.through
  if(!needStudy&&!needRisk)return
  if(needStudy){
    const prev=book.runs.filter(r=>r.studyAttempt===closed)
    if(prev.length>=2||prev.some(r=>todayKst(new Date(r.start))===day)){
      log.issues.push('study')
      if(!needRisk)return
    }else log.studyAttempt=closed
  }
  const rebuildStudy=!!log.studyAttempt
  try{
    // Leave time for a final request timeout and an atomic commit before Actions stops the runner.
    const deadline=(Date.parse(log.start)||Date.now())+350_000
    const next=await rebuild(book.study,{needStudy:rebuildStudy,asOf:log.asOf,deadline})
    if(!validRisk(next.risk)||next.risk.asOf!==log.asOf||book.risk?.asOf>log.asOf)throw Error('INVALID_RISK')
    if(rebuildStudy&&next.study?.through!==closed)throw Error('MISSING_MONTH')
    if(rebuildStudy)keepHistory(book.study,next.study)
    const candidate={...book,...next}
    if(!validBook(candidate)||Buffer.byteLength(JSON.stringify(candidate))>865000)throw Error('INVALID_SNAPSHOT')
    book.risk=next.risk
    if(rebuildStudy)book.study=next.study
    log.riskAsOf=book.risk.asOf
  }catch{
    if(rebuildStudy)log.issues.push('study')
    if(needRisk)log.issues.push('risk')
  }
}
export async function refresh(book,log,{read=collect,publish=store,prices=equityWindow,reports=filings,rebuild=rebuildHistory,clock=now,profiles=null}={}){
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
      log.calculated=true
      log.version=x.run.id+'@'+x.market.asOf
      const prior=book.runs.find(r=>r.published)
      if(prior){
        if(prior.asOf>log.asOf||prior.month>log.month)throw Error()
        log.changed=prior.asOf<log.asOf||prior.month<log.month
      }
      if(x.validation?.market!=='OK')log.issues.push('delayed')
      const sectorLedger=await updateSectors(book,log,profiles,validBook)
      // Use only the committed classification ledger for this job's audit.
      if(!acceptSectors([...sectorBaseline,...(book.sectorUpdates||[])]))throw Error('SECTOR_ORDER')
      if(['06:30','06:50','16:00','17:00','manual'].includes(slot)){
        try{
          const {days}=await prices()
          const {pairs,asOf}=auditBasket(days)
          if(asOf!==log.asOf)throw Error()
          log.pairs=pairs
          if(slot!=='06:30'){
            try{
              const {sectorReport}=await import('../public/sector-engine.js')
              const report=sectorReport(buildTape(days),{fields:['momentum']})
              if(report.date!==asOf||!report.release||report.release>=report.signal||report.signal>=asOf||
                 report.mapped<=0||report.mapped>report.total||!report.rows.some(r=>Number.isFinite(r.exposure.momentum?.z)))
                throw Error('NO_VALID_SECTOR')
              log.sectors=report.rows.length
              log.mapped=report.mapped
              log.sectorAsOf=report.release
            }catch{if(!log.issues.includes('sector'))log.issues.push('sector')}
          }
        }catch{log.issues.push('basket')}
      }
      if(['18:00','manual'].includes(slot)){
        try{
          const d=await reports()
          log.filings=d.rows.length
          log.disclosed=d.asOf
        }catch{log.issues.push('filings')}
      }
      if(['07:00','16:15','17:00','18:00','18:45','manual'].includes(slot)){
        step='publish'
        const draft=structuredClone(book)
        capture(draft,model.series,clock())
        if(log.profileAdded>0){
          const sectorUpdates=sectorLedger.slice(sectorBaseline.length)
          if(Buffer.byteLength(JSON.stringify({...draft,sectorUpdates}))>865000){
            log.profileCheck='SECTOR_BUDGET';log.issues.push('sector')
          }else draft.sectorUpdates=sectorUpdates
        }
        if(!validBook(draft))throw Error('INVALID_PUBLICATION')
        const saved=await publish(x)
        Object.assign(book,draft)
        log.published=true;log.newEdition=!!saved
        if(log.profileAdded>0)log.profilePublished=log.profileCheck==='updated'
      }
      await updateHistory(book,log,x.market.indexMonths?.at(-1)?.month,at,rebuild)
    }
    if(log.issues.length)log.status='partial'
  }catch{log.status='failed';log.issues.push(step)}
  log.finish=clock()
  book.runs=[log,...book.runs].slice(0,360)
  if(!validBook(book))throw Error('UNSAFE_OUTPUT')
}
// One public response per job, shared by the V5 checks and optional post-validation
// audit. Rejected requests stay rejected for the job, avoiding repeat long backfills.
export function oncePerRun(read){
  let task
  return ()=>task??=Promise.resolve().then(()=>read())
}

async function readEtf(){
  const response=await fetch('https://port-kr-market.onrender.com/api/etf',{
    signal:AbortSignal.timeout(48000),redirect:'error',credentials:'omit',headers:{Accept:'application/json'}})
  if(!response.ok||!response.headers.get('content-type')?.includes('application/json'))throw Error('ETF_UNAVAILABLE')
  return response.json()
}
export function etfMetadata(data,date){
  if(data?.source!=='FSC')return {status:'UPSTREAM'}
  if(['SETUP','AUTH','LIMIT','EMPTY','INVALID','UPSTREAM'].includes(data.error))return {status:data.error}
  if(data.error||!validDay(data.asOf)||!Array.isArray(data.funds)||!data.funds.length)return {status:'INVALID'}
  if(data.status==='STALE')return {status:'STALE'}
  if(data.asOf!==date)return {status:'DATE'}
  if(data.status!=='RESEARCH ONLY'||data.funds.length!==etfCatalog.length||
    new Set(data.funds.map(f=>f?.code)).size!==etfCatalog.length||
    data.funds.some(f=>!etfCatalog.some(x=>x.code===f?.code)||!Array.isArray(f.rows)||
      f.rows.at(-1)?.date!==date||!Number.isFinite(f.rows.at(-1)?.close)||!(f.rows.at(-1)?.close>0)))return {status:'INVALID'}
  return {status:'MATCH',count:data.funds.length}
}

// Only after the publication guard accepted a draft, never during private KRX checks.
// Optional diagnostics must not block the original atomic commit. No raw provider JSON.
export async function operationalAudit(book,log,{prices,reports,etf=readEtf,clock=Date.now}){
  if(!log.published||log.status==='failed'||book.runs[0]!==log)return
  const at=clock()
  if(!Number.isFinite(Date.parse(log.start))||at-Date.parse(log.start)>390000)return
  if(Buffer.byteLength(JSON.stringify(book))>850000)return
  let timer
  const deadline=new Promise((_,reject)=>{
    timer=setTimeout(()=>reject(Error('V6_DEADLINE')),55000)
    timer.unref()
  })
  const [px,fin,product]=await Promise.allSettled([prices,reports,etf].map(fn=>
    Promise.race([Promise.resolve().then(fn),deadline])))
  clearTimeout(timer)
  const v6={index:'UPSTREAM',etf:'UPSTREAM'}
  try{
    const data=px.value,f=fin.value
    if(data&&!data.stale&&data.asOf===log.asOf&&data.days?.at(-1)?.date===log.asOf&&data.days.length>=23){
      const {indexAudit}=await import('../public/index-v6.js')
      const {acceptRisk}=await import('../public/risk-v5.js')
      if(book.risk)acceptRisk(book.risk)
      if(!acceptSectors([...sectorBaseline,...(book.sectorUpdates||[])]))throw Error('SECTOR_ORDER')
      const financials=f?.rows?.length&&!f.stale&&validDay(f.asOf)?f.rows:null
      const r=indexAudit(buildTape(data.days),{financials})
      if(r.date!==log.asOf||!(r.signal<r.fill&&r.fill<r.date)||!r.complete||r.complete>r.count)throw Error('INVALID_INDEX')
      Object.assign(v6,{index:financials?'CHECKED':'PRICE_ONLY',signal:r.signal,fill:r.fill,complete:r.complete,count:r.count})
      if(r.levels.k200)v6.k200=r.levels.k200
    }else if(data)v6.index='DATE'
  }catch{v6.index='INVALID'}
  try{
    const meta=etfMetadata(product.value,log.asOf)
    v6.etf=meta.status
    if(meta.count)v6.funds=meta.count
  }catch{v6.etf='INVALID'}
  const updated={...log,v6,finish:new Date(clock()).toISOString()}
  if(validBook({...book,runs:[updated,...book.runs.slice(1)]}))Object.assign(log,updated)
}

async function run(){
  const {GITHUB_RUN_ID:id,GITHUB_REPOSITORY,GITHUB_REF,GITHUB_RUN_ATTEMPT:attempt,GITHUB_EVENT_NAME:event,QP_SLOT=''}=process.env
  if(GITHUB_REPOSITORY!==repo||GITHUB_REF!=='refs/heads/main'||!['schedule','workflow_dispatch'].includes(event))throw Error('WRONG_REF')
  const slot=event==='workflow_dispatch'?'manual':slots[QP_SLOT.split(' ').slice(0,2).join(' ')]
  if(!slot)throw Error('UNKNOWN_SLOT')
  const log={id,event,slot,attempt,start:now(),status:'ok',issues:[],published:false,changed:null}
  const remote=branchStore(),state=await remote.read(),book=structuredClone(state.book)
  if(book.runs.some(r=>r.id===id&&r.attempt===attempt))return
  let edition
  const prices=oncePerRun(equityWindow),reports=oncePerRun(filings)
  await refresh(book,log,{prices,reports,profiles:collectSectorReleases,publish:async x=>{
    assertCoverage(state.edition,x)
    if(x.checkedAt===state.edition.checkedAt){
      if(JSON.stringify(x)!==JSON.stringify(state.edition))throw Error('EDITION_CONFLICT')
      return false
    }
    edition=x
    return true
  }})
  try{await operationalAudit(book,log,{prices,reports})}catch{console.warn('Optional V6 audit unavailable')}
  const commit=await remote.write(state,book,edition)
  console.log({...log,commit})
  if(log.status==='failed')process.exitCode=1
}
if(process.argv[1]===fileURLToPath(import.meta.url))await run()
