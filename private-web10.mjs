// Render only. Never open a workbook, the research DB, or an arbitrary client path.
// A server operator must approve an exact aggregate projection for one source at a time.
import {slot} from './market-store.mjs'
import {createHash} from 'node:crypto'
import {constants} from 'node:fs'
import {open,realpath} from 'node:fs/promises'
import {isAbsolute,join,relative,sep} from 'node:path'
import {fileURLToPath} from 'node:url'

const root=fileURLToPath(new URL('.',import.meta.url))
const products=['master','fnindex','wiseindex','vendorETF','revision','surprise','forward','earnings','factor','backtest','regime']
const metrics={fnindex:['price_return','excess_return'],wiseindex:['price_return','excess_return'],
  vendorETF:['price_return','excess_return'],revision:['revision'],surprise:['surprise'],forward:['forward_ep'],
  earnings:['score','long_short'],backtest:['price_return','excess_return','long_short'],regime:['excess_return','long_short']}
const closed=(id,license='LOCAL_ONLY',quality='UNAVAILABLE')=>({id,license,quality})
const scope='PRIVATE_WEB_ALLOWED'
function check(ok){if(!ok) throw new Error('INVALID_PROJECTION')}
function count(x){check(Number.isSafeInteger(x)&&x>=0);return x}
function day(s){
  check(typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&new Date(s).toISOString().slice(0,10)===s)
  return s
}
function stamp(s){
  check(typeof s==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(s)&&Number.isFinite(Date.parse(s)))
  day(s.slice(0,10))
  return Date.parse(s)
}
function label(s){
  check(typeof s==='string'&&/^[A-Za-z가-힣0-9][A-Za-z가-힣0-9(). _-]{0,62}$/.test(s))
  return s
}
function project(row,id,now){
  check(row.id===id&&row.scope===scope&&row.schema==='qp.aggregate.1'&&row.quality==='PASS')
  const publish=stamp(row.publishedAt)
  check(stamp(row.checkedAt)<=publish&&publish<=now)
  const start=day(row.start),end=day(row.end)
  check(start<=end&&end<=new Date(publish+9*3600000).toISOString().slice(0,10))
  const result={id,license:scope,quality:'PASS',start,end,checkedAt:row.checkedAt,publishedAt:row.publishedAt}
  // Rebuild each result from a fixed schema. Never spread a vendor record.
  if(id==='master'){
    check(stamp(row.receivedAt)<=stamp(row.loadedAt)&&stamp(row.loadedAt)<=stamp(row.checkedAt))
    check(typeof row.filename==='string'&&/^MasterDB_\d{8}\.xlsx$/.test(row.filename))
    check(Array.isArray(row.sheets)&&row.sheets.length>0&&row.sheets.length<=256)
    const sheets=row.sheets.map(s=>{
      const rows=count(s.rows),added=count(s.added),revised=count(s.revised)
      check(added+revised<=rows&&Number.isFinite(s.missing)&&s.missing>=0&&s.missing<=1)
      check(day(s.start)<=day(s.end)&&s.start>=start&&s.end<=end)
      return {name:label(s.name),rows,added,revised,missing:s.missing,duplicates:count(s.duplicates),start:s.start,end:s.end}
    })
    check(new Set(sheets.map(s=>s.name)).size===sheets.length)
    return {...result,filename:row.filename,version:label(row.version),receivedAt:row.receivedAt,loadedAt:row.loadedAt,sheets}
  }
  check(stamp(row.calculatedAt)<=stamp(row.checkedAt))
  if(id==='factor'){
    check(Array.isArray(row.quintiles)&&row.quintiles.length===5)
    const quintiles=row.quintiles.map(count),signals=count(row.signals)
    check(quintiles.reduce((a,b)=>a+b)===signals&&Math.max(...quintiles)-Math.min(...quintiles)<=1)
    check(count(row.backtested)<=count(row.factors))
    return {...result,calculatedAt:row.calculatedAt,model:label(row.model),quintiles,signals,
      factors:row.factors,backtested:row.backtested,errors:count(row.errors)}
  }
  // Single-series period aggregates, never point records, holdings, or estimates.
  check(metrics[id]?.includes(row.metric))
  check(Number.isFinite(row.value)&&count(row.sample)>0)
  if(row.periods){
    check(['price_return','excess_return','long_short'].includes(row.metric))
    result.periods={}
    for(const key of ['1D','1W','1M','3M','6M','YTD','1Y','3Y','5Y','10Y','ALL']){
      if(!Object.hasOwn(row.periods,key))continue
      check(row.periods[key]===null||Number.isFinite(row.periods[key]))
      result.periods[key]=row.periods[key]
    }
  }
  return {...result,calculatedAt:row.calculatedAt,model:label(row.model),sample:row.sample,metric:row.metric,value:row.value}
}

async function readBounded(path){
  const f=await open(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK)
  try{
    const stat=await f.stat()
    check(stat.isFile()&&stat.nlink===1&&stat.size>0&&stat.size<=131072)
    const bytes=Buffer.alloc(stat.size)
    check((await f.read(bytes)).bytesRead===stat.size)
    return bytes
  }finally{await f.close()}
}

async function approved(directory,clock){
  const denied=products.map(id=>closed(id))
  if(!directory||!isAbsolute(directory))return denied
  let dir,rights
  try{
    dir=join(directory,'private-web10')
    check(await realpath(dir)===dir&&relative(root,dir).startsWith('..'+sep))
    rights=JSON.parse(await readBounded(join(dir,'approvals.json')))
    check(rights.schema==='qp.approvals.1'&&Array.isArray(rights.grants))
  }catch(e){
    return e.code==='ENOENT'?denied:products.map(id=>closed(id,'LOCAL_ONLY','QUARANTINED'))
  }
  const grants=new Map()
  const rows=await Promise.all(products.map(async id=>{
    const entries=rights.grants.filter(g=>g?.id===id)
    if(!entries.length)return closed(id)
    try{
      check(entries.length===1)
      const [g]=entries
      if(g.scope!==scope)return closed(id,['RESTRICTED','LICENSE_PENDING'].includes(g.scope)?g.scope:'LOCAL_ONLY')
      check(g.audience==='admin'&&g.permissions?.internalCloud===true&&g.permissions?.aggregates===true)
      const until=stamp(g.expiresAt)
      if(clock()<stamp(g.effectiveAt)||clock()>=until)return closed(id,'RESTRICTED')
      const buffer=await readBounded(join(dir,id+'.json'))
      check(createHash('sha256').update(buffer).digest('hex')===g.sha256)
      const item=project(JSON.parse(buffer),id,clock())
      check(stamp(item.publishedAt)>=stamp(g.effectiveAt))
      grants.set(id,until)
      return {...item,validUntil:g.expiresAt}
    }catch(e){
      return closed(id,'RESTRICTED',e.code==='ENOENT'?'UNAVAILABLE':'QUARANTINED')
    }
  }))
  return rows.map(row=>grants.has(row.id)&&clock()>=grants.get(row.id)?closed(row.id,'RESTRICTED'):row)
}

export async function privateWeb({directory,clock,market}){
  const rows=await approved(directory,clock)
  const {snapshot,error}=market
  const received=snapshot&&['KRX','FSC'].includes(snapshot.source)
  const delayed=received&&Date.parse(snapshot.fetchedAt)<slot(new Date(clock()))
  const feed=received?{
    id:snapshot.source,license:scope,quality:error||delayed?'WARNING':'PASS',
    end:day(snapshot.asOf),receivedAt:snapshot.fetchedAt,rows:snapshot.stocks.length
  }:closed('quotes',scope)
  // These are access policies. They do not certify freshness, publication or entitlement.
  return {schema:'qp.admin.1',checkedAt:new Date(clock()).toISOString(),feed,
    access:[{id:'public',license:'PUBLIC_ALLOWED'},...rows,closed('academic','LICENSE_PENDING'),closed('raw','RESTRICTED')]}
}
