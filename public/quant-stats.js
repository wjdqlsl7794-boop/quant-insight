import {FACTORS} from './factor-stats.js'
import {openStore} from './factor-store.js'

const phases=['Recovery','Expansion','Slowdown','Contraction']
const keyed=fn=>Object.fromEntries(FACTORS.map(key=>[key,fn(key)]))
const valid=value=>Number.isFinite(value) && value>-1

export async function readWeights(frequency='monthly') {
  const store=await openStore()
  try {return await store.readWeights(frequency)}
  finally {store.close()}
}

function monthId(month) {
  if (typeof month!=='string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month))
    throw Error('월별 기준일을 확인하세요.')
  return Number(month.slice(0,4))*12+Number(month.slice(5))
}

function monthly(rows) {
  let last=-1
  return rows.map(row=>{
    const date=row?.date
    if ((row?.frequency && row.frequency!=='monthly') || typeof date!=='string' ||
        !/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date)) ||
        new Date(date).toISOString().slice(0,10)!==date)
      throw Error('월별 팩터의 거래일을 확인하세요.')
    const id=monthId(date.slice(0,7))
    if (id<=last) throw Error('기준월은 중복 없이 날짜순이어야 합니다.')
    last=id
    return id
  })
}

// One unit invested in the supplied return series. RMRF already excludes RF
// and the five spreads are long-short returns. The newest row may still be MTD.
export function trailing(rows,n) {
  if (!Number.isSafeInteger(n) || n<1) throw Error('누적 수익률 기간을 확인하세요.')
  const months=monthly(rows)
  if (months.length<n || months.at(-1)-months.at(-n)!==n-1) return keyed(()=>null)
  const sample=rows.slice(-n)
  return keyed(code=>{
    if (!sample.every(row=>valid(row[code]))) return null
    const total=Math.expm1(sample.reduce((sum,row)=>sum+Math.log1p(row[code]),0))
    return Number.isFinite(total)?total:null
  })
}

// Earlier provider EOM labels include exchange holidays. The terminal month
// can advance with every import. With no KRX holiday calendar, require its
// last weekday (second to last in December due to the year-end closure).
export function closed(row,terminal) {
  if (row.complete===false) return false
  const date=new Date(row.date)
  const end=new Date(Date.UTC(date.getUTCFullYear(),date.getUTCMonth()+1,0))
  if (!terminal) return end-date<=7*86400000
  const weekday=()=>{
    while ([0,6].includes(end.getUTCDay())) end.setUTCDate(end.getUTCDate()-1)
  }
  weekday()
  if (date.getUTCMonth()===11) {
    end.setUTCDate(end.getUTCDate()-1)
    weekday()
  }
  return date>=end
}

function summarize(rows,code) {
  const n=rows.length
  if (!n) return {mean:null,hit:null,sd:null,n}
  const mean=rows.reduce((sum,row)=>sum+row[code],0)/n
  const hit=rows.filter(row=>row[code]>0).length/n
  const sd=n>1?Math.sqrt(rows.reduce((sum,row)=>sum+(row[code]-mean)**2,0)/(n-1)):null
  return {mean,hit,sd,n}
}

// Retrospective conditioning on Model B's supplied vintage, not a simulated
// point-in-time signal. Never carry a label through a missing calendar month.
export function byRegime(rows,series,lag=1) {
  if (lag!==0 && lag!==1) throw Error('동월 또는 다음 달을 선택하세요.')
  const months=monthly(rows)
  const labels=new Map()
  for (const {month,regime} of series) {
    const id=monthId(month)+lag
    if (labels.has(id) || (regime!=null && !phases.includes(regime)))
      throw Error('국면 분류 또는 기준월 중복을 확인하세요.')
    labels.set(id,regime)
  }
  const buckets=Object.fromEntries(phases.map(phase=>[phase,[]]))
  rows.forEach((row,i)=>{
    const regime=labels.get(months[i])
    if (regime && FACTORS.every(code=>valid(row[code])) && closed(row,i===rows.length-1))
      buckets[regime].push(row)
  })
  return Object.fromEntries(phases.map(phase=>[phase,keyed(code=>summarize(buckets[phase],code))]))
}
