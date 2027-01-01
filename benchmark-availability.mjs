// Private technical receipts only. No instrument identifiers, quotes, amounts, weights,
// MP data or constituents leave this diagnostic. It cannot create a benchmark.
const validCode = /^[0-9A-Z]{6}$/
const positive = value => /^(?:[1-9]\d*|[1-9]\d{0,2}(?:,\d{3})+)$/.test(String(value??''))
const preferred = new Set(['우선주','신형우선주','구형우선주','종류주','종류주권'])
const other = new Set(['사회간접자본투융자회사','선박투자회사','투자회사','투자유한회사','수익증권','주식예탁증권','외국주권','외국주식예탁증권','외국주식','신주인수권증권','신주인수권증서'])
function issueGroup(row) {
  switch (row.SECUGRP_NM) {
    case '주권': return row.KIND_STKCERT_TP_NM==='보통주'?'ordinary':preferred.has(row.KIND_STKCERT_TP_NM)?'preferred_other_class':'unknown'
    case '부동산투자회사': return 'reit'
    case '기업인수목적회사': return 'spac'
    case 'ETF': case '상장지수펀드': return 'etf'
    case 'ETN': return 'etn'
    default: return other.has(row.SECUGRP_NM)?'other':'unknown'
  }
}
const dayPattern = /^\d{8}$/
export function krxAvailability({env,fetchRows,fetchImpl,clock}) {
  const cache=new Map()
  let active=0, minute=-1, starts=0
  async function read(date,key) {
    const day=date.replaceAll('-','')
    const sources=['stk_bydd_trd','ksq_bydd_trd','stk_isu_base_info']
    const statuses=[]
    const data=await Promise.all(sources.map(async (endpoint,index)=>{
      try {return await fetchRows(fetchImpl,key,day,endpoint,{fullTable:true,observeStatus:http=>{statuses[index]=http}})}
      catch(e){return {error:['AUTH','SCHEMA','FORMAT','NETWORK'].includes(e?.code)?e.code:'UPSTREAM'}}
    }))
    const all=new Set(), kospi=new Set(), master=new Set()
    const tables=data.map((rows,i)=>{
      if (!Array.isArray(rows)) return {...rows,http_status:statuses[i]}
      const isMaster=i===2, codes=new Set(), days=new Set()
      let valid=0, invalidCode=0, duplicates=0, wrongMarket=0, wrongDate=0, missingDate=0, invalidListingDate=0
      const groups={ordinary:0,preferred_other_class:0,reit:0,spac:0,etf:0,etn:0,other:0,unknown:0}
      for(const row of rows){
        const code=isMaster?row.ISU_SRT_CD:row.ISU_CD
        if(!validCode.test(code??'')||code==='000000')invalidCode++
        else {
          if(codes.has(code))duplicates++
          codes.add(code)
          if(isMaster)master.add(code)
          else {all.add(code);if(!i)kospi.add(code)}
        }
        if (row.BAS_DD==null)missingDate++
        else if(row.BAS_DD!==day)wrongDate++
        if(dayPattern.test(row.BAS_DD??''))days.add(row.BAS_DD)
        if (isMaster) {
          if(!['KOSPI','유가증권','유가증권시장'].includes(row.MKT_TP_NM))wrongMarket++
          const listed=String(row.LIST_DD??'').replaceAll(/[-/]/g,'')
          if(!dayPattern.test(listed)||listed>day)invalidListingDate++
          groups[issueGroup(row)]++
        } else {
          if(row.MKT_NM!==(i?'KOSDAQ':'KOSPI'))wrongMarket++
          if([row.TDD_CLSPRC,row.MKTCAP,row.LIST_SHRS].every(positive))valid++
        }
      }
      return {http_status:statuses[i],rows:rows.length,unique:codes.size,duplicates,invalid_code:invalidCode,
        response_dates:[...days].sort().slice(0,5),missing_date:missingDate,wrong_date:wrongDate,wrong_market:wrongMarket,
        ...(isMaster?{source_class_counts:groups,invalid_listing_date:invalidListingDate}:{positive_close_cap_shares:valid})}
    })
    return {codes:kospi,observed_at:new Date(clock()).toISOString(),kospi:tables[0],kosdaq:tables[1],master:tables[2],
      unique_daily:data.slice(0,2).every(Array.isArray)?all.size:null,
      code_comparison:Array.isArray(data[0])&&Array.isArray(data[2])?{
        daily_only:[...kospi].filter(c=>!master.has(c)).length,master_only:[...master].filter(c=>!kospi.has(c)).length}:null}
  }
  return async date=>{
    const key=env.KRX_API_KEY?.trim()
    if(!key)return {error:'KRX_API_KEY_MISSING'}
    const now=clock(), old=cache.get(date)
    if(old && now<old.expires)return old.job
    const slot=Math.floor(now/60000)
    if(slot!==minute){minute=slot;starts=0}
    if(active>=2 || starts>=6)return {error:'BENCHMARK_FETCH_LIMIT'}
    active++;starts++
    const job=read(date,key).finally(()=>{active--})
    cache.set(date,{job,expires:now+60000})
    if(cache.size>12)cache.delete(cache.keys().next().value)
    return job
  }
}
