import {validateIndexMonths} from './public/index-strategies.js'
// Public derived observations only. Never store browser submissions or issuer-level data.
export const origin='https://raw.githubusercontent.com/wjdqlsl7794-boop/quant-insight/port-observations/latest.json'
const datePattern=/^20\d\d-\d\d-\d\d$/
const validDay=s=>datePattern.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s
export const kst=now=>new Date(+now+32400000).toISOString()
export function windowOf(now){
  const time=kst(now),hhmm=time.slice(11,16)
  const day=hhmm<'07:00'?kst(new Date(+now-86400000)).slice(0,10):time.slice(0,10)
  const bucket=['07:00','15:45','16:15','17:00','18:00','18:45'].filter(t=>t<=hhmm).at(-1)||'18:45'
  return {day,slot:bucket==='07:00'?'morning':'closing',id:day+'T'+bucket}
}
function sorted(a,k){
  return Array.isArray(a)&&a.every((r,i)=>r&&(!i||a[i-1][k]<r[k]))
}
const ratio=v=>v==null||Number.isFinite(v)&&v>=0&&v<=1
const daily=v=>v==null||Number.isFinite(v)&&v>=-1&&v<=3
const modelIds={kr:'KR_PUBLIC_REGIME_V1',krProxy:'KR_ECOS_VALUE_INDEX_V1',us:'US_PUBLIC_KALMAN_V1'}
export function validateMarket(m,day){
  if(m?.source!=='AIK'||!validDay(m.asOf)||m.asOf>day||!m.metrics||!sorted(m.history,'date')||!Array.isArray(m.styles))return false
  if(m.indexMonths!=null&&(!validateIndexMonths(m.indexMonths)||m.indexMonths.some(r=>r.month>=day.slice(0,7)||
    Object.keys(r).some(k=>!['month','kospi','kosdaq','momentum','lowVol'].includes(k)))))return false
  const good=r=>validDay(r.date)&&r.date<=m.asOf&&Number.isInteger(r.n)&&r.n>=2000&&r.n<=10000&&
    [r.up,r.down,r.flat].every(v=>Number.isInteger(v)&&v>=0)&&r.up+r.down+r.flat===r.n&&
    Number.isFinite(r.breadth)&&Math.abs(r.breadth-r.up/r.n)<1e-6&&
    [r.top2,r.top5,r.top10,r.ma20,r.ma60,r.ma120??null,r.ma200,r.high52,r.low52,r.priorCapCoverage,r.turnoverTop10,r.semiShare].every(ratio)&&
    (r.top2==null||r.top5==null||r.top2<=r.top5)&&(r.top5==null||r.top10==null||r.top5<=r.top10)&&
    [r.ew,r.vw,r.median,r.exTop10,r.exTop2,r.exTop5].every(daily)
  const last=m.history.at(-1)
  return !!last&&m.metrics.date===m.asOf&&good(m.metrics)&&m.history.every(good)&&
    ['date','n','up','down','flat','top10','vw','ew'].every(k=>last[k]===m.metrics[k])&&
    new Set(m.styles.map(s=>s?.id)).size===m.styles.length&&
    m.styles.every(s=>['large','mid','small','lowVol','momentum','market','weak','highVol','lowBeta','highBeta','liquid','illiquid','longTrend'].includes(s?.id)&&sorted(s.series,'date')&&
      s.series.every(r=>validDay(r.date)&&r.date<=m.asOf&&validDay(r.baseDate)&&r.baseDate<r.date&&
      [r.vw,r.ew].every(daily)&&ratio(r.coverage)))
}
export function validModel(m,day,key){
  return !!m&&(!key||m.id===modelIds[key])&&Array.isArray(m.inputs)&&sorted(m.series,'month')&&m.series.every(r=>
    validDay(r.month+'-01')&&r.month<day.slice(0,7)&&Number.isFinite(r.level)&&Number.isFinite(r.raw)&&
    [null,'Recovery','Expansion','Slowdown','Contraction'].includes(r.regime)&&
    (r.signals==null||typeof r.signals==='object'&&Object.keys(r.signals).length===3&&
      ['semiYoY','ktb3','fx20'].every(k=>[null,-1,0,1].includes(r.signals[k])))&&
    [r.z,r.blocks,r.contributions].every(field=>field==null||Array.isArray(field)&&field.every(Number.isFinite)))
}
export function validateArchive(x,now=new Date()){
  try{
  const day=kst(now).slice(0,10)
  if(x?.schema!==1||!x.run?.id||!Number.isFinite(Date.parse(x.checkedAt))||Date.parse(x.checkedAt)>+now+60000)return false
  const expected=windowOf(new Date(x.checkedAt))
  if(!['id','day','slot'].every(k=>x.run[k]===expected[k])||
    !validateMarket(x.market,day)||!x.macro||!['kr','us','krProxy'].every(k=>!x.macro[k]||validModel(x.macro[k],day,k)))return false
  const json=JSON.stringify(x)
  return Buffer.byteLength(json)<900000&&!/"(?:stocks|quotes|portfolio\w*|password|headers|cookie|key|weights|watch\w*|api[_-]?key|rawRows|observations|secrets?|holdings|access_token|authorization|token|session|credentials|__proto__)"\s*:|(?:api[_-]?key|servicekey|access_token)=|Bearer |github_pat_|ghp_|krx_api_key|port_password|javascript:|\\u0000/i.test(json)
  }catch{return false}
}
export async function remoteArchive(fetchImpl=fetch,now=new Date()){
  // An empty or slow edge cache must not discard the previous successful publication.
  const api='https://api.github.com/repos/wjdqlsl7794-boop/quant-insight/contents/latest.json?ref=port-observations'
  for(const url of [origin,api]){
    try{
      const response=await fetchImpl(url,{redirect:'error',credentials:'omit',cache:'no-store',
        headers:{Accept:url===api?'application/vnd.github.raw+json':'application/json'},signal:AbortSignal.timeout(8000)})
      if(!response.ok)continue
      if(Number(response.headers.get('content-length'))>1000000)return null
      const x=await response.json()
      if(validateArchive(x,now)&&JSON.stringify(x)===JSON.stringify(forLedger(x)))return x
      return null
    }catch{}
  }
  return null
}

// The ledger contains no raw securities, feed payloads, macro input levels or client state.
export function forLedger(x){
  if(!x?.market||!x?.macro)throw Error('INCOMPLETE')
  const {market:m,macro}=x
  const aggregate=({asOf,source,url,license,indexURL,checkedAt,stale,status,version,lastSuccess,archive,
     credit,metrics,history,styles,brief,events,indexMonths})=>({asOf,source,url,license,indexURL,checkedAt,stale,status,version,
     lastSuccess,archive,credit,metrics,history:history.slice(-300),styles:styles.map(({id,label,detail,series})=>
      ({id,label,detail,series:series.slice(-320)})),brief,events,...(indexMonths?{indexMonths}:{})})
  const derived={providers:macro.providers,checkedAt:macro.checkedAt,risk:[]}
  for(const id of ['kr','us','krProxy']){
    const model=macro[id]
    if(model)derived[id]={...model,inputs:model.inputs.map(i=>({...i,value:null})),series:model.series.map(({benchmark,...r})=>r),revisions:model.revisions?.slice(-30)}
  }
  const {schema,run,checkedAt,attribution,validation,logs,revisions}=x
  return {schema,run,checkedAt,market:aggregate(m),macro:derived,validation,logs,revisions,attribution}
}

// Public workflow metadata only. The deployment's credentials, requester
// cookies, job payloads and logs never enter the request or the response.
export async function workflowHistory(fetchImpl=fetch){
  try{
    const r=await fetchImpl('https://api.github.com/repos/wjdqlsl7794-boop/quant-insight/actions/workflows/port-refresh.yml/runs?branch=main&per_page=16',
      {headers:{Accept:'application/vnd.github+json'},redirect:'error',credentials:'omit',signal:AbortSignal.timeout(8000)})
    if(!r.ok||Number(r.headers.get('content-length'))>1000000)return []
    const {workflow_runs:runs}=await r.json()
    return runs.filter(x=>x?.head_branch==='main'&&Number.isSafeInteger(x.id)&&x.id>0&&
        ['schedule','workflow_dispatch'].includes(x.event)&&Number.isFinite(Date.parse(x.created_at)))
      .slice(0,16).map(x=>({id:x.id,at:x.created_at,event:x.event,
        status:['success','failure','cancelled','timed_out','skipped'].includes(x.conclusion)?x.conclusion:
          ['in_progress','queued','waiting'].includes(x.status)?x.status:'unknown'}))
  }catch{return []}
}

const executionCache=new WeakMap()
export async function publicationStatus(fetchImpl=fetch){
  const previous=executionCache.get(fetchImpl)
  if(previous&&Date.now()-previous.time<300_000)return previous.result
  const result=Promise.all([workflowHistory(fetchImpl),remoteArchive(fetchImpl)]).then(([runs,latest])=>({
    runs,published:latest?{id:latest.run.id,checkedAt:latest.checkedAt,asOf:latest.market.asOf}:null
  }))
  executionCache.set(fetchImpl,{time:Date.now(),result})
  return result
}
