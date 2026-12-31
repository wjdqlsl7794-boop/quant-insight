// Local-only KoreaFactors monthly portfolio and one-way quintile archives.
// All inputs and outputs are decimal returns. No network or persistence here.
const header='eom,factor,bucket,ret_vw,ret_ew,n_stocks,frequency'
const cells=['S1','S2','S3','B1','B2','B3']
const fifths=['Q1','Q2','Q3','Q4','Q5']
const market=['rm','rf']
const start={MKT:'1980-01',MOM:'1981-01',SMB:'1982-07',HML:'1982-07',RMW:'1982-07',CMA:'1983-07'}
const codes=Object.keys(start)
const weights=['vw','ew']
const decimal=/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/
const validDate=date=>typeof date==='string' && /^\d{4}-\d{2}-\d{2}$/.test(date) &&
  Number.isFinite(Date.parse(date)) && new Date(date).toISOString().slice(0,10)===date
const invalid=(at,reason)=>{throw Error(at+' · '+reason)}
const buckets=(kind,code)=>code==='MKT'?market:kind==='quintile'?fifths:cells

function readReturn(raw,bucket,line) {
  const value=Number(raw)
  // Individual buckets have exceeded +100% in the source. Flag exceptionally
  // large readings for review rather than guessing a percentage conversion.
  if (!decimal.test(raw) || !Number.isFinite(value) || value < -1 || value>2 ||
      (bucket==='rf' && Math.abs(value)>.05) || (value===0 && /[1-9]/.test(raw.split(/[eE]/)[0])))
    invalid(line,'수익률 누락, 소수 단위 또는 이상치를 확인하세요.')
  return value
}

export function parseLegs(text) {
  if (typeof text!=='string' || !text.length || text.length>24*1024*1024)
    throw Error('24MB 이하의 KoreaFactors 월별 CSV 원본을 확인하세요.')
  const lines=text.replace(/^\uFEFF/,'').split(/\r?\n/)
  if (lines[0]!==header) throw Error('월별 포트폴리오 또는 5분위 수익률 원본이 필요합니다.')
  const months=new Map()
  let kind
  for (let i=1;i<lines.length;i++) {
    const line=lines[i],at=(i+1)+'행'
    if (!line) continue
    if (line.length>160) invalid(at,'열 길이를 확인하세요.')
    const fields=line.split(',')
    const [date,code,bucket,vw,ew,n,frequency]=fields
    if (fields.length!==7 || frequency!=='monthly' || !Object.hasOwn(start,code))
      invalid(at,'월별 주기, 팩터 또는 열 구성이 잘못되었습니다.')
    const type=fifths.includes(bucket)?'quintile':'portfolio'
    if (kind && type!==kind) invalid(at,'포트폴리오와 5분위 파일을 구분하세요.')
    kind=type
    if (!buckets(kind,code).includes(bucket)) invalid(at,'팩터와 포트폴리오 구간을 확인하세요.')
    const month=date.slice(0,7)
    if (!validDate(date)) invalid(at,'유효한 거래일이 아닙니다.')
    const row=months.get(month)??{date}
    if (date!==row.date) invalid(at,'같은 달에 서로 다른 기준일이 있습니다.')
    if (row[code]?.[bucket]) invalid(at,'기준월, 팩터 및 구간이 중복됩니다.')
    if (!(code==='MKT' && n==='') && (!/^[1-9]\d*$/.test(n) || !Number.isSafeInteger(Number(n))))
      invalid(at,'편입 종목 수를 확인하세요.')
    row[code]??={}
    row[code][bucket]={vw:readReturn(vw,bucket,at),ew:readReturn(ew,bucket,at),n:n===''?null:Number(n)}
    months.set(month,row)
  }
  if (!months.size) throw Error('가져올 월별 관측값이 없습니다.')
  const rows=[]
  let previous
  for (const month of [...months.keys()].sort()) {
    const serial=Number(month.slice(0,4))*12+Number(month.slice(5))
    if (previous!==undefined && serial!==previous+1) invalid(month,'직전 월이 누락되었습니다.')
    previous=serial
    const row=months.get(month)
    for (const code of codes) {
      if (kind==='quintile' && code==='MKT') continue
      const first=kind==='quintile' && code==='SMB'?'1980-07':start[code]
      if (month<first) {
        if (row[code]) invalid(month,code+' 공표 시작 전 자료입니다.')
        continue
      }
      for (const key of buckets(kind,code)) {
        if (!row[code]?.[key]) invalid(month,code+' '+key+' 구간이 없습니다.')
      }
    }
    rows.push(row)
  }
  return {kind,rows}
}

// Only the two-way sorts reconstruct published spreads. The one-way quintile
// files describe a different sort and must not be substituted for these legs.
export function legs(row,code,w) {
  if (!weights.includes(w)) return null
  const key=code==='MKT-RF'?'MKT':code
  const p=row?.[key]
  if (!p || !Object.hasOwn(start,key)) return null
  const average=keys=>keys.reduce((sum,k)=>sum+p[k][w],0)/keys.length
  const sides=key==='MKT'?[['rm'],['rf']]:
    key==='SMB'?[['S1','S2','S3'],['B1','B2','B3']]:
    key==='CMA'?[['S1','B1'],['S3','B3']]:[['S3','B3'],['S1','B1']]
  if (sides.some(keys=>keys.some(k=>!Number.isFinite(p[k]?.[w])))) return null
  return {long:average(sides[0]),short:average(sides[1])}
}

export function verifyLegs(rows,pair) {
  if (!Array.isArray(rows) || !rows.length || !weights.every(w=>Array.isArray(pair?.[w]) && pair[w].length===rows.length))
    throw Error('월별 팩터와 포트폴리오의 관측월 수가 다릅니다. 같은 기간의 원본을 선택하세요.')
  let count=0,maxError=0,last=''
  for (const [i,row] of rows.entries()) {
    const date=row?.date
    if (!validDate(date) || date.slice(0,7)<=last || weights.some(w=>pair[w][i]?.date!==date))
      invalid((i+1)+'번째 관측월','월별 팩터와 포트폴리오의 기준일 또는 순서가 일치하지 않습니다.')
    last=date.slice(0,7)
    for (const w of weights) {
      const source=pair[w][i]
      for (const key of codes) {
        const code=key==='MKT'?'MKT-RF':key
        const value=source[code],spread=legs(row,code,w)
        if (last<start[key] && value==null && !spread) continue
        const at=date+' '+code+' '+w.toUpperCase()
        if (!spread || !Number.isFinite(value)) invalid(at,'팩터 또는 포트폴리오가 누락되었습니다.')
        if (key==='MKT' && (!Number.isFinite(source.RF) || Math.abs(source.RF-spread.short)>1e-10))
          invalid(at,'무위험수익률이 일치하지 않습니다.')
        const error=Math.abs(spread.long-spread.short-value)
        if (error>1e-10) invalid(at,'롱 − 숏 수익률과 월별 팩터가 일치하지 않습니다.')
        maxError=Math.max(maxError,error)
        count++
      }
    }
  }
  return {count,maxError}
}
