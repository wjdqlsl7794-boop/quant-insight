// Input is one validated wide row per observation in decimal return units.
// RF is optional. MKT-RF is already an excess return and the spreads are
// long-short portfolios. No further subtraction of the money-market rate.
export const FACTORS = Object.freeze(['MKT-RF','SMB','HML','RMW','CMA','MOM'])
const windows = ['1W','1M','3M','6M','YTD','1Y','ALL']
const day = 86400000
const iso = ms => new Date(ms).toISOString().slice(0,10)
const monthEnd = (year,month) => new Date(Date.UTC(year,month+1,0)).getUTCDate()
const finite = v => Number.isFinite(v) ? v : null

function validate(rows,frequency) {
  if (!['daily','monthly'].includes(frequency) || !Array.isArray(rows)) throw Error('팩터 주기를 확인하세요.')
  let last=''
  for (const row of rows) {
    const date=row?.date
    if (typeof date!=='string' || !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
        !Number.isFinite(Date.parse(date)) || iso(Date.parse(date))!==date || date<=last)
      throw Error('관측일은 중복 없이 날짜순이어야 합니다.')
    // Keep the supplier's actual last trading date, including month-to-date labels.
    if ((row.frequency!==undefined && row.frequency!==frequency) ||
        (frequency==='monthly' && last.slice(0,7)===date.slice(0,7)))
      throw Error('팩터 주기와 기준일을 확인하세요.')
    for (const code of FACTORS) {
      if (!Number.isFinite(row[code]) || row[code]<=-1) throw Error(date+' · '+code+' 수익률을 확인하세요.')
    }
    last=date
  }
}

function adjacentWeekday(date,step) {
  const d=new Date(date)
  do { d.setUTCDate(d.getUTCDate()+step) } while ([0,6].includes(d.getUTCDay()))
  return iso(d)
}

// Trailing returns include observations strictly after the calendar boundary.
// For daily data, use the last available observation on or before the cutoff
// as the reference close. Never silently substitute ALL for an unavailable window.
function select(rows,frequency,period) {
  if (!rows.length || period==='ALL') return rows
  const monthly=frequency==='monthly'
  const last=rows.at(-1).date
  const [y,m,d]=last.split('-').map(Number)
  if (monthly) {
    if (period==='1W') return []
    const n=period==='YTD'?m:period==='1Y'?12:parseInt(period,10)
    if (rows.length<n) return []
    const cutoff=iso(Date.UTC(y,m-n,0))
    if (rows.at(-n).date.slice(0,7)!==iso(Date.parse(cutoff)+day).slice(0,7)) return []
    return rows.slice(-n)
  }
  const month=m-1-({'1M':1,'3M':3,'6M':6,'1Y':12}[period]??0)
  const cutoff=period==='1W' ? iso(Date.parse(last)-7*day)
    : period==='YTD' ? iso(Date.UTC(y,0,0))
    : iso(Date.UTC(y,month,Math.min(d,monthEnd(y,month))))
  if (rows[0].date>adjacentWeekday(cutoff,1)) return []
  return rows.filter(row=>row.date>cutoff)
}

function compound(rows,code) {
  if (!rows.length) return null
  let sum=0
  for (const row of rows) sum+=Math.log1p(row[code])
  return finite(Math.expm1(sum))
}
function splitMonths(rows) {
  const months=new Map()
  for (const row of rows) {
    const date=row.date.slice(0,7)
    if (!months.has(date)) months.set(date,[])
    months.get(date).push(row)
  }
  return months
}
// KoreaFactors measures daily elapsed time from the prior close. For the
// complete history, extend the first interval by the observed mean spacing.
function elapsedYears(all,rows,frequency) {
  const n=rows.length
  if (!n) return null
  if (frequency==='monthly') return n/12
  const prior=all[all.length-n-1]
  const end=Date.parse(rows.at(-1).date)
  if (prior) return (end-Date.parse(prior.date))/day/365.25
  if (n<2) return null
  return (end-Date.parse(rows[0].date))/day*n/(n-1)/365.25
}
function summarize(rows,code,years,chart) {
  const n=rows.length
  let sum=0, peak=0, maxDrawdown=0, wins=0, mean=0
  for (let i=0;i<n;i++) {
    const r=rows[i][code]
    sum+=Math.log1p(r)
    chart[i][code]=finite(Math.expm1(sum))
    peak=Math.max(peak,sum)
    maxDrawdown=Math.min(maxDrawdown,Math.expm1(sum-peak))
    if (r>0) wins++
    mean+=(r-mean)/(i+1)
  }
  const deviations=rows.map(row=>row[code]-mean)
  const ss=deviations.reduce((s,r)=>s+r*r,0)
  const annualReturn=years?finite(Math.expm1(sum/years)):null
  const volatility=years && n>=2?finite(Math.sqrt(ss/(n-1))*Math.sqrt(n/years)):null
  const stats={
    code,annualReturn,volatility,
    // The provider defines Sharpe as geometric annual return / annual volatility.
    sharpe:volatility>0 && annualReturn!==null?finite(annualReturn/volatility):null,
    maxDrawdown:n?maxDrawdown:null,
    hitRatio:n?wins/n:null
  }
  return {stats,deviations,ss}
}
function correlate(a,b) {
  if (!a.ss || !b.ss || !Number.isFinite(a.ss) || !Number.isFinite(b.ss)) return null
  if (a===b) return 1
  const dot=a.deviations.reduce((s,d,i)=>s+d*b.deviations[i],0)
  const r=dot/Math.sqrt(a.ss)/Math.sqrt(b.ss)
  return Number.isFinite(r)?Math.max(-1,Math.min(1,r)):null
}

export function analyze(rows,frequency,period='1Y') {
  validate(rows,frequency)
  if (!windows.includes(period)) throw Error('지원하지 않는 분석 기간입니다.')
  const groups=Object.fromEntries(windows.map(w=>[w,select(rows,frequency,w)]))
  const selected=groups[period]
  const overview=FACTORS.map(code=>({
    code,latest:rows.at(-1)?.[code]??null,
    returns:Object.fromEntries(windows.map(w=>[w,compound(groups[w],code)])),
    rank:null
  }))
  for (const item of overview) {
    const score=item.returns[period]
    if (score!==null) item.rank=1+overview.filter(v=>v.returns[period]!==null && v.returns[period]>score+1e-12).length
  }
  const chart=selected.map(({date})=>({date}))
  const years=elapsedYears(rows,selected,frequency)
  const series=FACTORS.map(code=>summarize(selected,code,years,chart))
  const heatmap=Array.from(splitMonths(selected),([date,group])=>({
    date,...Object.fromEntries(FACTORS.map(code=>[code,compound(group,code)]))
  }))
  return {
    asOf:rows.at(-1)?.date??null,start:selected[0]?.date??null,count:selected.length,overview,
    stats:series.map(s=>s.stats),correlation:series.map(a=>series.map(b=>correlate(a,b))),
    chart,heatmap
  }
}

// A reconciliation is a diagnostic, not a reason to replace a published month.
// Long-short monthly spreads can differ from compounded daily spreads. Use
// 1bp by default. Compare through exactly the supplier's end date, including
// the latest partial month only when both series have that same cutoff.
// Requires all daily observations in the import. An end-date match alone
// cannot prove that no trading day was omitted from an imported file.
export function compareMonthly(daily,monthly,tolerance=1e-4) {
  validate(daily,'daily')
  validate(monthly,'monthly')
  if (!Number.isFinite(tolerance) || tolerance<0) throw Error('비교 오차 한도를 확인하세요.')
  const byMonth=splitMonths(daily), details=[]
  let months=0, maxAbsDiff=null
  for (const row of monthly) {
    const date=row.date.slice(0,7)
    const group=byMonth.get(date)
    if (group?.at(-1).date!==row.date) continue
    months++
    for (const code of FACTORS) {
      const dailyCompound=compound(group,code)
      if (dailyCompound===null || !Number.isFinite(dailyCompound-row[code])) throw Error(date+' · '+code+' 월간 수익률을 계산할 수 없습니다.')
      const diff=dailyCompound-row[code]
      maxAbsDiff=Math.max(maxAbsDiff??0,Math.abs(diff))
      if (Math.abs(diff)>tolerance+1e-12) details.push({date,code,dailyCompound,monthlyReturn:row[code],diff})
    }
  }
  return {months,comparisons:months*FACTORS.length,differences:details.length,maxAbsDiff,tolerance,
    skipped:monthly.length-months,details}
}
