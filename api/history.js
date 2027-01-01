import {codeOK,stockHistory,filings,validDay,todayKst} from '../history-source.mjs'
import {study} from '../public/study-snapshot.js'
import {validRisk} from '../public/risk-v5.js'
import {validSectors} from '../public/sector-map.js'
import {releases as sectorBaseline} from '../public/sector-data.js'
import {origin} from '../archive.mjs'
export const journalURL=origin.replace('latest.json','research-v4.json')
const phases=['Recovery','Expansion','Slowdown','Contraction']
const legs=Object.keys(study.rows[0]).slice(6)
export function validStudy(x){
  if(x?.version!==study.version||x.universe!==study.universe||x.selectedOn!==study.selectedOn||
    !validDay(x.asOf)||x.asOf>todayKst()||x.asOf<study.asOf||!Array.isArray(x.rows)||x.rows.length<study.rows.length||
    x.from!==study.from||x.through!==x.rows.at(-1)?.month||x.through<study.through)return false
  for(const [i,r] of x.rows.entries()){
    if(![r.signal,r.entry,r.exit].every(validDay)||!(r.signal<r.entry&&r.entry<r.exit&&r.exit<=x.asOf)||
      r.month!==r.exit.slice(0,7)||i&&x.rows[i-1].month>=r.month||!Number.isInteger(r.n)||r.n<40||r.n>200||
      legs.some(k=>r[k]!==null&&(!Number.isFinite(r[k])||r[k]<-1||r[k]>10)))return false
  }
  return true
}
export function validBook(x){
  try{
    const data=JSON.stringify(x)
    if(!x||Buffer.byteLength(data)>875000||/"(?:stocks|holdings|password|api_key|credentials|token|headers|cookies|portfolio|session|__proto__)"\s*:/i.test(data))return false
    return x.schema===4&&(x.sectorUpdates===undefined||Array.isArray(x.sectorUpdates)&&validSectors([...sectorBaseline,...x.sectorUpdates]))&&
      (!x.risk||validRisk(x.risk)&&x.risk.asOf<=todayKst())&&Array.isArray(x.runs)&&x.runs.length<=360&&Array.isArray(x.revisions)&&
      Array.isArray(x.releases)&&x.releases.every((r,i)=>validDay(r.month+'-01')&&validDay(r.released)&&
        r.released<=todayKst()&&r.released.slice(0,7)>r.month&&r.kind==='first_seen'&&phases.includes(r.raw)&&phases.includes(r.kalman)&&
        (!i||r.month>x.releases[i-1].month&&r.released>=x.releases[i-1].released))&&
      x.runs.every(r=>/^\d{1,18}$/.test(r.id)&&Number.isFinite(Date.parse(r.start))&&Date.parse(r.finish)>=Date.parse(r.start)&&
        ['ok','failed','partial'].includes(r.status)&&Array.isArray(r.issues)&&(!r.asOf||validDay(r.asOf)))&&(!x.study||validStudy(x.study))
  }catch{return false}
}
export async function history(fetchImpl=fetch){
  const r=await fetchImpl(journalURL,{signal:AbortSignal.timeout(8000),redirect:'error',credentials:'omit'})
  if(!r.ok||Number(r.headers.get('content-length'))>900000)throw Error('NO_JOURNAL')
  const book=await r.json()
  if(!validBook(book))throw Error('INVALID_JOURNAL')
  return {...(book.sectorUpdates?.length?{sectorReleases:[...sectorBaseline,...book.sectorUpdates]}:{}),...(book.risk?{risk:book.risk}:{}),study:book.study||study,runs:book.runs,releases:book.releases,revisions:book.revisions}
}
export function historyHandler(get=stockHistory,financial=filings,ledger=history){
  const cache=new Map()
  return async function handle(req,res){
    const send=(status,body)=>{
      res.statusCode=status
      res.setHeader('Content-Type','application/json; charset=utf-8')
      res.setHeader('Cache-Control',status===200&&!body.stale?'public, max-age=60':'no-store')
      if(status===200&&!body.stale)res.setHeader('Vercel-CDN-Cache-Control','public, s-maxage=300, stale-while-revalidate=120')
      res.end(JSON.stringify(body))
    }
    if(req.method!=='GET')return send(405,{error:'METHOD'})
    const args=new URL(req.url,'http://localhost').searchParams
    const code=args.get('code'),fin=args.get('financials')==='1'
    if(args.size>1||args.size===1&&!(fin||codeOK(code)))return send(400,{error:'INVALID_QUERY'})
    const key=fin?'disclosures':code||'ledger'
    let record=cache.get(key)
    if(!record){
      if(cache.size>=40)cache.delete(cache.keys().next().value)
      record={};cache.set(key,record)
    }
    if(!(record.next>Date.now())){
      record.pending??=Promise.resolve().then(()=>fin?financial():code?get(code):ledger()).then(body=>{
        if(record.last?.asOf>body.asOf||body.sectorReleases&&!validSectors(body.sectorReleases)||
          record.last?.sectorReleases&&JSON.stringify(body.sectorReleases?.slice(0,record.last.sectorReleases.length))!==JSON.stringify(record.last.sectorReleases))throw Error('STALE')
        record.last=body;record.next=Date.now()+(code||fin?1800000:120000);record.stale=false
      }).catch(()=>{record.next=Date.now()+60000;record.stale=true}).finally(()=>{record.pending=null})
      await record.pending
    }
    if(record.last)return send(200,{...record.last,stale:record.stale})
    if(!code&&!fin)return send(200,{study,runs:[],releases:[],revisions:[],stale:true})
    send(503,{error:'HISTORY_UNAVAILABLE'})
  }
}
export default historyHandler()
