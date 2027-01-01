import {koreaModel} from './public/kr-model.js'
import {openFeed} from './open-feed.mjs'
import {windowOf,kst,validateMarket,validateArchive,validModel,remoteArchive} from './archive.mjs'
import {collectMarket,makeBrief} from './market-intelligence.mjs'
import {collectMacro,finalizeMacro,archiveMacro} from './public-macro.mjs'

const safe=async fn=>{try{return await fn()}catch{return null}}
const models=['kr','us','krProxy']
function mergeRows(old,next,max){
  const rows=new Map(old.map(r=>[r.date,r]))
  for(const row of next){
    const prior=rows.get(row.date)
    // A partial archive can still contain the breadth for a day whose prior weights are missing.
    if(prior&&Number.isFinite(prior.vw)&&!Number.isFinite(row.vw))continue
    rows.set(row.date,row)
  }
  return [...rows.values()].sort((a,b)=>a.date.localeCompare(b.date)).slice(-max)
}
export function stitchMarket(old,next){
  if(!old)return {...next}
  const history=mergeRows(old.history,next.history,300)
  const styles=new Map(old.styles.map(s=>[s.id,s]))
  for(const s of next.styles)styles.set(s.id,{...s,series:mergeRows(styles.get(s.id)?.series||[],s.series,320)})
  const months=new Set(next.indexMonths?.map(r=>r.month))
  const retain=old.indexMonths?.some(r=>!months.has(r.month))
  return {...next,...(retain?{indexMonths:old.indexMonths}:{}),history,metrics:history.at(-1),styles:[...styles.values()]}
}
export function reconcile(last,macro,now){
  let changes=[]
  for(const key of models){
    const old=last?.[key],next=macro[key]
    if(!next&&!old)continue
    if(!validModel(next,kst(now).slice(0,10),key)||old?.series.some(r=>!next.series.some(s=>s.month===r.month))){
      if(old)macro[key]={...old,stale:true,lastCheckedAt:now.toISOString(),status:'STALE'}
      else delete macro[key]
      continue
    }
    if(!old?.series?.length)continue
    const prior=new Map(old.series.map(r=>[r.month,r]))
    let identical=old.series.length===next.series.length
    for(const r of next.series){
      const p=prior.get(r.month)
      if(!p){identical=false;continue}
      if(Math.abs(p.level-r.level)>1e-9||Math.abs(p.raw-r.raw)>1e-9||p.regime!==r.regime){
        identical=false
        changes.push({model:next.id,month:r.month,from:p.level,to:r.level})
      }
    }
    if(identical)next.computedAt=old.computedAt
  }
  return changes
}
// This instance coalesces concurrent work. The archive is the cross-restart authority.
export function pipeline({env={},clock=()=>new Date(),fetchImpl=fetch,feed=openFeed({fetchImpl,clock}),
  marketReader=collectMarket,macroReader=collectMacro,finish=finalizeMacro,compact=archiveMacro,
  restore=()=>remoteArchive(fetchImpl,clock()),log=console.info}={}){
  let latest,initial,running,attempt=-Infinity,lastWindow,restoreTime=-Infinity
  async function read(){
    if(!initial||(!latest&&!running&&+clock()-restoreTime>=300000)){
      restoreTime=+clock()
      initial=safe(restore).then(x=>{
        if(validateArchive(x,clock())){
          latest={...x,macro:compact(x.macro)}
          log('research_restored',x.run.id,x.market.asOf)
        }
      })
    }
    await initial
    return latest
  }
  async function run(now,run){
    const started=Date.now()
    const previous=await read()
    const [candidate,live]=await Promise.all([
      safe(async()=>marketReader({now,slot:run.slot,previous:previous?.market,fetchImpl,snapshot:(await safe(()=>feed.get()))?.snapshot})),
      safe(()=>macroReader({env,now,fetchImpl,previous:previous?.macro,historyFrom:'2001-01'}))
    ])
    const checkedAt=now.toISOString(), day=kst(now).slice(0,10)
    const good=validateMarket(candidate,day)&&(!previous||candidate.asOf>=previous.market.asOf)
    const market=good?stitchMarket(previous?.market,candidate):previous?{...previous.market,stale:true}:null
    const macro=live&&await safe(()=>finish({macro:live,kospi:market?.kospi||[]}))||{providers:[],risk:[]}
    const revisions=reconcile(previous?.macro,macro,now)
    // FRED levels are only for the request in flight. Strip them even if the
    // US model is missing but Korea's CLI was obtained through FRED.
    const stored=compact(macro)
    if(market){
      market.brief=makeBrief({market,macro:stored,previous:previous?.market,now,slot:run.slot})
      if(run.day!==day||market.asOf!==run.day&&run.slot==='closing')market.brief.provisional=true
    }
    const korean=koreaModel(macro)
    const validation={market:!good?'FALLBACK':market.stale?'STALE':'OK',revisions:revisions.length,
      kr:korean?.series.length?(korean.stale?'STALE':'OK'):'WAITING',us:macro.us?.series.length?(macro.us.stale?'STALE':'OK'):'WAITING',n:market?.metrics.n||0,asOf:market?.asOf||null}
    const old=previous?.logs?.find(item=>item.id===run.id)
    const priorDates=new Set(previous?.market?.history.map(r=>r.date))
    const providers=macro.providers||[]
    const logs=[...(previous?.logs||[]).filter(item=>item.id!==run.id),{
      id:run.id,checkedAt,...validation,durationMs:Math.max(0,Date.now()-started),attempt:(old?.attempt??0)+1,
      sourceOk:providers.filter(p=>p.status==='OK').length,sourceTotal:providers.length,
      added:(market?.history||[]).filter(r=>!priorDates.has(r.date)).length,krId:'KR_PUBLIC_REGIME_V2',
      krMonth:korean?.series.at(-1)?.month??null,usMonth:macro.us?.series.at(-1)?.month??null,
      errors:providers.filter(p=>p.status!=='OK'&&p.status!=='KEY_REQUIRED')
        .map(p=>[p.id,p.status]).slice(0,12)
    }].slice(-80)
    const base={schema:1,run,checkedAt,market,validation,logs,revisions,
      attribution:'한국주식데이터(aikstockdata.com) · 원천 금융위원회 공공데이터포털 · 비영리 이용 · https://aikstockdata.com/terms'}
    log('research_run',run.id,JSON.stringify(validation))
    const archive={...base,macro:stored}
    if(!validateArchive(archive,now)||!validateArchive({...base,macro},now)){
      log('research_archive_rejected',run.id)
      return latest?{...latest,warning:'STALE'}:null
    }
    latest=archive
    return {...base,macro}
  }
  async function get({archive=false}={}){
    const now=clock(),run=windowOf(now)
    await read()
    if(running&&lastWindow!==run.id)await running
    const complete=latest?.run.id===run.id&&latest.market.version==='KR_PUBLIC_MARKET_V2'&&
      latest.validation?.market!=='FALLBACK'&&latest.market.status==='ok'&&
      latest.validation?.kr==='OK'&&latest.validation?.us==='OK'&&latest.macro.us?.series?.length>0
    const scheduled=lastWindow!==run.id
    const retry=!complete&&+now-attempt>=(!latest||latest.validation?.market==='FALLBACK'?65000:15*60000)
    if(!running&&!(archive&&complete)&&(scheduled||retry)){
      lastWindow=run.id
      attempt=+now
      running=runSafe(now,run).finally(()=>{running=null})
    }
    const fresh=running?await running:null
    if(archive)return latest
    return fresh||latest||null
  }
  async function runSafe(now,slot){
    try{return await run(now,slot)}
    catch{log('research_failed',slot.id);return latest?{...latest,warning:'STALE'}:null}
  }
  return {get,read}
}
