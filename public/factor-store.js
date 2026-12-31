// Local only. Each changed import keeps the original Blob separately from the
// normalized observations. Year buckets avoid thousands of IndexedDB writes.
import {parseWeights} from './factor-csv.js'

const codes=['MKT-RF','SMB','HML','RMW','CMA','MOM','RF']
// Official value-weighted series have staggered histories. No zeros or
// synthetic pre-launch returns should be written to the normalized table.
const inception={MOM:'1981-01',SMB:'1982-07',HML:'1982-07',RMW:'1982-07',CMA:'1983-07'}
const frequencies=['daily','monthly']
const regimes=['Recovery','Expansion','Slowdown','Contraction','Recession']
const source='KoreaFactors'
const market='KR'
const checkFrequency=f=>{
  if (!frequencies.includes(f)) throw Error('일별 또는 월별 자료를 선택해 주세요.')
}

function snapshot(meta,facts) {
  const rows=[]
  for (const fact of facts) {
    if (rows.at(-1)?.date!==fact.date) rows.push({date:fact.date})
    rows.at(-1)[fact.factor_code]=fact.factor_return
  }
  return {...meta,rows,facts,firstDate:rows[0].date,asOf:rows.at(-1).date}
}

// Portable long rows. The local raw-file reference stays in this browser.
export function* records(data) {
  for (const {raw_id,...record} of data.facts) yield record
}

// Exact dates only. This adapter neither infers regimes nor fills missing labels.
export function* joinRegimes(data,regimeByDate) {
  for (const record of records(data)) {
    const regime=regimeByDate.get(record.date)??null
    if (regime!==null && !regimes.includes(regime)) throw Error('경기국면 이름을 확인해 주세요.')
    yield {...record,regime}
  }
}

export function mergeFactors(previous,batch,raw_id=crypto.randomUUID()) {
  const {frequency,rows,source_url='https://www.koreafactors.com/',
    collected_at=new Date().toISOString(),methodology_version='unspecified'}=batch
  checkFrequency(frequency)
  if (previous && previous.frequency!==frequency) throw Error('일별과 월별 자료는 따로 저장하세요.')
  if ((batch.source && batch.source!==source) || (batch.market && batch.market!==market))
    throw Error('다른 공급원 또는 시장의 자료를 병합할 수 없습니다.')
  if (!Array.isArray(rows) || !rows.length || !Number.isFinite(Date.parse(collected_at)))
    throw Error('가져올 자료가 없거나 수집 시각이 잘못되었습니다.')
  const meta={frequency,market,source,source_url,collected_at,methodology_version,
    return_unit:'decimal',validation_status:'validated'}
  // Monthly dates are actual trading dates and can advance within the month.
  const period=date=>frequency==='monthly'?date.slice(0,7):date
  const dates=new Map()
  for (const fact of previous?.facts??[]) {
    const key=period(fact.date)
    if (!dates.has(key)) dates.set(key,new Map())
    dates.get(key).set(fact.factor_code,fact)
  }
  const changedYears=new Map()
  const stats={added:0,revised:0,unchanged:0}
  let last=''
  for (const row of rows) {
    const date=row?.date
    if (typeof date!=='string' || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date)) ||
        new Date(date).toISOString().slice(0,10)!==date || period(date)<=last)
      throw Error('날짜, 정렬 순서 또는 중복 일자를 확인해 주세요.')
    if (row.frequency && row.frequency!==frequency)
      throw Error('일별과 월별 자료를 구분해 주세요.')
    const key=period(date)
    last=key
    const prior=dates.get(key)
    const priorDate=prior?.get('MKT-RF')?.date
    if (priorDate && priorDate>date)
      throw Error(key+'월의 기준일이 저장된 자료보다 이전입니다. 최신 파일을 확인해 주세요.')
    // A replacement for a partial month must move every factor to the same
    // date, including unchanged numeric values and the risk-free rate.
    const factors=priorDate===date?prior:new Map()
    let changed=false
    for (const factor_code of codes) {
      const factor_return=row[factor_code]
      if (factor_return==null && inception[factor_code] && date.slice(0,7)<inception[factor_code]) continue
      if (!Number.isFinite(factor_return) || factor_return<=-1)
        throw Error('누락되거나 유효하지 않은 팩터 수익률이 있습니다.')
      const old=factors.get(factor_code)
      if (old && old.factor_return===factor_return && old.methodology_version===methodology_version) continue
      factors.set(factor_code,{...meta,date,factor_code,factor_return,raw_id})
      changed=true
    }
    if (changed) {
      dates.set(key,factors)
      changedYears.set(date.slice(0,4),[])
    }
    stats[!prior?'added':changed?'revised':'unchanged']++
  }
  const facts=[]
  for (const date of [...dates.keys()].sort()) {
    const group=dates.get(date)
    facts.push(...group.values())
    changedYears.get(date.slice(0,4))?.push(...group.values())
  }
  stats.total=dates.size
  return {data:snapshot(meta,facts),meta,stats,changedYears,raw_id}
}

function appendLog(tx,event) {
  const table=tx.objectStore('log')
  const previous=table.get('recent')
  previous.onsuccess=()=>table.put([event,...(previous.result??[]).slice(0,49)],'recent')
}

// Original imports retained both sets of observations in their private blobs.
// Decode them in collection order *outside* an active IDB transaction.
export async function recoverEqual(history,frequency) {
  checkFrequency(frequency)
  const selected=history.filter(entry=>entry.frequency===frequency)
    .sort((a,b)=>a.collected_at.localeCompare(b.collected_at))
  const byDate=new Map()
  for (const {file} of selected) {
    const {ew}=parseWeights(await file.text(),frequency,{legacy:true})
    for (const row of ew) byDate.set(row.date,row)
  }
  return [...byDate.values()].sort((a,b)=>a.date.localeCompare(b.date))
}

// The normalized VW dates are authoritative. An advancing month-end replaces
// that month's partial observation, even if that upload only supplied VW.
export function mergeEqual(previous,incoming,vw,imported=vw) {
  const byDate=new Map(previous.map(row=>[row.date,row]))
  const revisions=new Set()
  const validDates=new Set(imported.map(row=>row.date))
  let last=''
  for (const row of incoming) {
    if (!validDates.has(row.date) || row.date<=last) throw Error('동일가중 날짜를 확인하세요.')
    last=row.date
    for (const code of codes) {
      if (inception[code] && row.date.slice(0,7)<inception[code] && row[code]==null) continue
      if (!Number.isFinite(row[code]) || row[code]<=-1)
        throw Error('동일가중 '+code+' 수익률을 확인하세요.')
    }
    const prior=byDate.get(row.date)
    if (!prior || codes.some(code=>row[code]!==prior[code])) revisions.add(row.date)
    byDate.set(row.date,row)
  }
  const rows=vw.map(row=>byDate.get(row.date)).filter(Boolean)
  return {rows,revisions,changed:revisions.size>0 || rows.length!==previous.length}
}

export async function openStore() {
  if (!globalThis.indexedDB) throw Error('브라우저의 로컬 저장소를 사용할 수 없습니다.')
  const db=await new Promise((resolve,reject)=>{
    const request=indexedDB.open('quantport.koreafactors',1)
    request.onupgradeneeded=()=>{
      for (const name of ['meta','series','raw','log']) request.result.createObjectStore(name)
    }
    request.onerror=()=>reject(request.error)
    request.onsuccess=()=>resolve(request.result)
  })
  db.onversionchange=()=>db.close()
  function transaction(tables,mode,start) {
    return new Promise((resolve,reject)=>{
      const tx=db.transaction(tables,mode)
      let result,reason
      tx.oncomplete=()=>resolve(result)
      tx.onabort=()=>reject(reason??tx.error??Error('저장하지 못했습니다.'))
      // Keep all read/compare/write steps in one transaction across browser tabs.
      const finish=callback=>()=>{
        try {result=callback()} catch (error) {reason=error;tx.abort()}
      }
      start(tx,finish)
    })
  }
  // A disjoint key in the existing store keeps v1 VW readers and exports intact.
  // Concurrent tabs may both decode legacy blobs. The active transaction always
  // prefers the newest committed EW set to a pre-transaction recovery result.
  async function legacyRows(frequency) {
    const files=await transaction(['series','raw'],'readonly',(tx,finish)=>{
      const key=tx.objectStore('series').getKey(['ew',frequency])
      key.onsuccess=finish(()=>{
        if (key.result) return null
        const raw=tx.objectStore('raw').getAll()
        raw.onsuccess=finish(()=>raw.result.filter(entry=>entry.frequency===frequency))
      })
    })
    return files?.length?recoverEqual(files,frequency):null
  }
  async function access(frequency,batch,view='legacy') {
    checkFrequency(frequency)
    const paired=view!=='legacy'
    const recovered=batch || paired?await legacyRows(frequency):null
    const tables=batch?['series','meta','raw','log']:['series','meta']
    return transaction(tables,batch || recovered?'readwrite':'readonly',(tx,finish)=>{
      const meta=tx.objectStore('meta')
      const series=tx.objectStore('series')
      const info=meta.get(frequency)
      const equal=batch || paired?series.get(['ew',frequency]):null
      const years=series.getAll(IDBKeyRange.bound([frequency,'0000'],[frequency,'9999']))
      years.onsuccess=finish(()=>{
        const previous=info.result?snapshot(info.result,years.result.flat()):null
        if (!batch && !paired) return previous
        const prior=equal.result??recovered??[]
        if (!batch) {
          const vw=previous?.rows??[]
          const {rows:ew}=mergeEqual(prior,[],vw)
          if (!equal.result && recovered) series.put(ew,['ew',frequency])
          if (view==='panel') return {
            vw,ew,collected:previous?.collected_at,firstDate:previous?.firstDate,asOf:previous?.asOf,
            counts:{vw:previous?.facts.length??0,ew:ew.reduce((n,row)=>n+Object.keys(row).length-1,0)}
          }
          return {vw,ew}
        }
        if (!(batch.raw instanceof Blob) || !batch.raw.size) throw Error('원본 파일을 확인해 주세요.')
        const next=mergeFactors(previous,batch)
        const ew=mergeEqual(prior,batch.ew??[],next.data.rows,batch.rows)
        const {revisions}=ew
        // Count each changed observation date once across the two weights.
        if (revisions.size && next.stats.unchanged) {
          for (const fact of next.data.facts) if (fact.raw_id===next.raw_id) revisions.delete(fact.date)
          next.stats.revised+=revisions.size
          next.stats.unchanged-=revisions.size
        }
        for (const [year,values] of next.changedYears) series.put(values,[frequency,year])
        if (!equal.result || ew.changed) series.put(ew.rows,['ew',frequency])
        if (next.changedYears.size || ew.changed) tx.objectStore('raw').add({
          ...next.meta,weights:batch.ew?.length?['vw','ew']:['vw'],file:batch.raw
        },next.raw_id)
        meta.put(next.meta,frequency)
        appendLog(tx,{frequency,collected_at:next.meta.collected_at,status:'success',...next.stats})
        return next.stats
      })
    })
  }
  return {
    read:async frequency=>access(frequency),
    readWeights:frequency=>access(frequency,null,'weights'),
    readPanel:frequency=>access(frequency,null,'panel'),
    save:async batch=>{
      const stats=await access(batch.frequency,batch)
      globalThis.window?.dispatchEvent(new CustomEvent('quantport:weights',{detail:{frequency:batch.frequency}}))
      return stats
    },
    logFailure:(frequency,reason)=>transaction(['log'],'readwrite',tx=>{
      appendLog(tx,{frequency,collected_at:new Date().toISOString(),status:'error',
        error:String(reason?.message??reason??'가져오기 실패').slice(0,160)})
    }),
    logs:()=>transaction(['log'],'readonly',(tx,finish)=>{
      const recent=tx.objectStore('log').get('recent')
      recent.onsuccess=finish(()=>recent.result??[])
    }),
    close:()=>db.close()
  }
}
