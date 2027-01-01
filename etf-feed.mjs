// FSC data.go.kr 15094806, V3. Fixed product allowlist. The public read
// path never calls KRX, accepts a URL from the client or reads a user session.
import {etfCatalog} from './public/etf-v6.js'
const endpoint='https://apis.data.go.kr/1160100/GetSecuritiesProductInfoService_V3/getETFPriceInfo_V3'
const DAY=86400000
const day=t=>new Date(t).toISOString().slice(0,10)
const compact=d=>d.replaceAll('-','')
const valid=ok=>{if(!ok)throw Error('INVALID')}
const known=new Set(['AUTH','EMPTY','LIMIT','INVALID'])
const auth=new Set(['20','30','31','32','401','403'])
function numeric(input,negative=false){
  if(input==null||String(input).trim()===''||input==='-')return null
  valid(['number','string'].includes(typeof input)&&/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/.test(String(input).trim()))
  const n=Number(input)
  valid(Number.isFinite(n)&&Math.abs(n)<=Number.MAX_SAFE_INTEGER&&(negative||n>=0))
  return n
}
const neutralName=s=>String(s).toLowerCase().replaceAll(/\s/g,'')
const beforeName={'275290':['KODEX MSCI밸류'],'275300':['KODEX MSCI퀄리티'],'279530':['KODEX 고배당'],'292150':['TIGER TOP10']}
export function normalizeETF(rows,product,from,through){
  const codes=new Set(),ids=new Set()
  const names=[product.name,...(beforeName[product.code]??[])].map(neutralName)
  return rows.map(r=>{
    valid(r.srtnCd===product.code&&names.includes(neutralName(r.itmsNm)))
    valid(/^KR7[A-Z0-9]{6}\d{3}$/.test(r.isinCd)&&r.isinCd.slice(3,9)===product.code)
    ids.add(r.isinCd)
    valid(ids.size===1&&/^\d{8}$/.test(r.basDt))
    const date=r.basDt.replace(/(\d{4})(\d\d)(\d\d)/,'$1-$2-$3')
    valid(date>=product.listed&&date>=from&&date<=through&&Number.isFinite(Date.parse(date))&&
      day(Date.parse(date))===date&&new Date(date).getUTCDay()%6!==0&&!codes.has(date))
    codes.add(date)
    const close=numeric(r.clpr),nav=numeric(r.nav),indexClose=numeric(r.bssIdxClpr)
    const rate=numeric(r.fltRt,true)
    valid(close>0&&(rate==null||rate>=-100))
    return {date,close,nav:nav>0?nav:null,aum:numeric(r.nPptTotAmt),value:numeric(r.trPrc),
      volume:numeric(r.trqu),indexClose:indexClose>0?indexClose:null,rate:rate==null?null:rate/100}
  }).sort((a,b)=>a.date.localeCompare(b.date))
}
async function quotes(product,key,fetchImpl,from,through,signal){
  const url=new URL(endpoint)
  url.search=new URLSearchParams({serviceKey:key,beginBasDt:compact(from),
    endBasDt:compact(day(Date.parse(through)+DAY)),srtnCd:product.code,
    numOfRows:'500',pageNo:'1',resultType:'json'})
  const response=await fetchImpl(url.toString(),{redirect:'error',credentials:'omit',cache:'no-store',
    signal:AbortSignal.any([signal,AbortSignal.timeout(8000)]),headers:{Accept:'application/json'}})
  if([401,403].includes(response.status))throw Error('AUTH')
  if(response.status===429)throw Error('LIMIT')
  if(!response.ok)throw Error('UPSTREAM')
  const payload=await response.json()
  const {header,body}=payload.response??{}
  const status=String(header?.resultCode??payload.OpenAPI_ServiceResponse?.cmmMsgHeader?.returnReasonCode)
  if(auth.has(status))throw Error('AUTH')
  if(status==='22')throw Error('LIMIT')
  if(status==='03')throw Error('EMPTY')
  valid(status==='00'||status==='0')
  if(numeric(body.totalCount)===0)throw Error('EMPTY')
  const items=body.items.item
  const block=Array.isArray(items)?items:[items]
  valid(block.length===numeric(body.totalCount)&&block.length<=500&&block.length>0)
  return normalizeETF(block,product,from,through)
}

export function etfFeed({env=process.env,clock=Date.now,fetchImpl=globalThis.fetch}={}){
  const key=env.DATA_GO_KR_KEY?.trim()
  let latest,active,next=0,error=null,checkedAt=null,failures=0
  async function refresh(now){
    const kst=now+9*3600000,through=day(kst-DAY)
    const timeout=AbortSignal.timeout(44000)
    const cutoff=day(kst-450*DAY)
    const previous=new Map(latest?.funds.map(f=>[f.code,f.rows]))
    // Refresh a 14-day overlap so recent corrections replace old points.
    // Keep previous rows only before the overlap. Require all products to
    // finish before the pointer can advance. Never use a user's date input.
    const from=latest?([cutoff,day(Date.parse(latest.asOf)-14*DAY)].sort().at(-1)):cutoff
    const funds=[]
    let cursor=0,failed=null
    async function worker(limit=etfCatalog.length){
      while(!failed&&cursor<limit&&!timeout.aborted){
        const product=etfCatalog[cursor++]
        try{
          const newRows=await quotes(product,decodeURIComponent(key),fetchImpl,from,through,timeout)
          const old=previous.get(product.code)??[]
          const dates=new Set(newRows.map(r=>r.date))
          valid(!old.some(r=>r.date>=from&&!dates.has(r.date)))
          const rows=[...old.filter(r=>r.date>=cutoff&&r.date<from),...newRows]
          funds.push({code:product.code,rows})
        }catch(e){
          if(!failed||e?.message==='AUTH')failed=known.has(e?.message)?e.message:'UPSTREAM'
        }
      }
    }
    // Start with just one request so a revoked key is not fanned out.
    try{
      await worker(1)
      await Promise.all([worker(),worker()])
      if(failed)throw Error(failed)
      valid(funds.length===etfCatalog.length)
      const asOf=funds[0].rows.at(-1).date
      valid(funds.every(f=>f.rows.at(-1).date===asOf)&&(!latest||asOf>=latest.asOf))
      latest={asOf,funds:funds.sort((a,b)=>a.code.localeCompare(b.code))}
      failures=0
      error=null
    }catch(e){
      error=known.has(e?.message)?e.message:'UPSTREAM'
      if(error==='AUTH')latest=null
      failures++
    }
    checkedAt=new Date(clock()).toISOString()
    next=Number(clock())+(!error?3600000:['LIMIT','AUTH'].includes(error)?6*3600000:
      Math.min(3600000,300000*2**Math.min(4,failures-1)))
  }
  return {async get(){
    const now=Number(clock())
    if(!key)return {source:'FSC',asOf:null,funds:[],status:'UNAVAILABLE',error:'SETUP',checkedAt:new Date(now).toISOString()}
    if(!active&&now>=next)active=refresh(now).finally(()=>{active=null})
    if(active)await active
    const status=!latest?'UNAVAILABLE':error||day(now+9*3600000-4*DAY)>latest.asOf?'STALE':'RESEARCH ONLY'
    return {source:'FSC',status,error,checkedAt,asOf:latest?.asOf??null,funds:latest?.funds??[]}
  }}
}
