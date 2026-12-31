// Column names from raw_input_data. Rates and YoY changes are in percentage points.
export const KEYS=Object.freeze([
  'ISM_Manufacturing','ISM_Services','Consumer_Confidence',
  'US_10Y_2Y_Spread','SP500_12MF_EPS_YoY',
  'US_2Y_Breakeven','US_5Y_Breakeven','US_10Y_Breakeven',
  'US_10Y_Real_Yield','BBB_Corporate_Spread','Global_Financial_Stress'
])
const auxiliary=['US_10Y_Yield','US_2Y_Yield','SP500_12MF_EPS']
const allowed=new Set(['date',...KEYS,...auxiliary])
const rates=new Set([...KEYS.slice(3,10),...auxiliary.slice(0,2)])
const numeric=/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[Ee][+-]?\d+)?$/
const bad=(line,message)=>{throw Error(line+'행 · '+message)}

export function template() {
  return ['date',...KEYS].join(',')+'\r\n'
}

// Headers, dates and numeric cells cannot contain a delimiter, quote or newline.
function fields(line,sep,n) {
  return line.split(sep).map(cell=>{
    const v=cell.trim()
    if (!v.includes('"')) return v
    if (!/^"[^"]*"$/.test(v)) bad(n,'따옴표와 구분 기호를 확인하세요.')
    return v.slice(1,-1).trim()
  })
}

function asMonth(value,line) {
  if (/^\d{6}$/.test(value)) value=value.slice(0,4)+'-'+value.slice(4)
  const date=value.length===7 ? value+'-01' : value
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date)) ||
      new Date(date).toISOString().slice(0,10)!==date)
    bad(line,'날짜는 YYYY-MM, YYYYMM 또는 YYYY-MM-DD 형식으로 입력하세요.')
  return date.slice(0,7)
}

function asNumber(cell,key,line) {
  const raw=rates.has(key) ? cell.replace(/\s*%$/,'') : cell
  const value=Number(raw)
  if (!numeric.test(raw) || !Number.isFinite(value) ||
      (value===0 && /[1-9]/.test(raw.split(/[Ee]/)[0])))
    bad(line,key+' 값을 숫자로 입력하거나 빈칸으로 두세요.')
  return value
}

export function parseInput(text) {
  if (typeof text!=='string' || !text || text.length>2*1024*1024)
    throw Error('빈 파일이거나 용량이 너무 큽니다. 월별 CSV 또는 TSV를 확인하세요.')
  const lines=text.replace(/^\uFEFF/,'').split(/\r\n?|\n/)
  const start=lines.findIndex(line=>line.trim())
  if (start<0) throw Error('빈 파일입니다.')
  const sep=lines[start].includes('\t') ? '\t' : ','
  const header=fields(lines[start],sep,start+1)
  const offset=header[0]==='' ? 1 : 0
  const names=header.slice(offset)
  if (new Set(names).size!==names.length) bad(start+1,'열 이름이 중복됩니다.')
  if (!names.includes('date') || names.length<2 || names.some(key=>!allowed.has(key)))
    bad(start+1,'date와 지표 열 이름을 CSV 양식과 동일하게 입력하세요.')
  const observations=new Map()
  for (let i=start+1;i<lines.length;i++) {
    if (!lines[i].trim()) continue
    const row=fields(lines[i],sep,i+1)
    if (row.length!==header.length || (offset && row[0])) bad(i+1,'열 개수와 구분 기호를 확인하세요.')
    if (!row.some(Boolean)) continue
    const month=asMonth(row[header.indexOf('date')],i+1)
    if (observations.has(month)) bad(i+1,month+' 자료가 중복됩니다.')
    const values={}
    header.forEach((key,j)=>{
      if (key && key!=='date' && row[j]) values[key]=asNumber(row[j],key,i+1)
    })
    observations.set(month,values)
  }

  const result=[]
  for (const [month,v] of observations) {
    if (v.US_10Y_Yield!=null && v.US_2Y_Yield!=null)
      v.US_10Y_2Y_Spread ??= v.US_10Y_Yield-v.US_2Y_Yield
    // Look up the calendar month, even for unsorted or incomplete files.
    const prior=String(Number(month.slice(0,4))-1).padStart(4,'0')+month.slice(4)
    const base=observations.get(prior)?.SP500_12MF_EPS
    if (base && v.SP500_12MF_EPS!=null)
      v.SP500_12MF_EPS_YoY ??= 100*(v.SP500_12MF_EPS/base-1)
    const row={month}
    for (const key of KEYS) if (v[key]!=null) row[key]=v[key]
    if (Object.keys(row).length>1) result.push(row)
  }
  if (!result.length) throw Error('가져올 지표가 없습니다. EPS 수준으로 전년비를 계산하려면 전년 동월 자료도 필요합니다.')
  return mergeInput([],result)
}

// Validate both batches before the caller replaces local data. Blank cells never erase history.
export function mergeInput(oldRows,newRows) {
  const merged=new Map()
  for (const rows of [oldRows,newRows]) {
    if (!Array.isArray(rows)) throw Error('월별 자료 형식을 확인하세요.')
    const seen=new Set()
    for (const row of rows) {
      const month=row?.month
      if (typeof month!=='string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month) ||
          Object.keys(row).length<2 ||
          Object.entries(row).some(([k,v])=>k!=='month' && (!KEYS.includes(k) || !Number.isFinite(v))))
        throw Error('기준월과 지표별 숫자를 확인하세요.')
      if (seen.has(month)) throw Error(month+' 자료가 중복됩니다.')
      seen.add(month)
      merged.set(month,{...merged.get(month),...row})
    }
  }
  return [...merged.keys()].sort().map(month=>merged.get(month))
}
