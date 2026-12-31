// KoreaFactors FF long CSV. The two weightings must never share a series.
// Dates before the first published value of a spread have no observation.
const inception={
  RM:'1980-01', RF:'1980-01', RMRF:'1980-01', MOM:'1981-01',
  HML:'1982-07', RMW:'1982-07', SMB:'1982-07', CMA:'1983-07'
}
const codes=Object.keys(inception)
const decimal=/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/
const error=(line,reason)=>{throw Error(line+'행 · '+reason)}

export function parseWeights(text,frequency,{legacy=false}={}) {
  if (frequency!=='daily' && frequency!=='monthly') throw Error('일별 또는 월별을 선택하세요.')
  if (typeof text!=='string' || !text || text.length>24*1024*1024)
    throw Error('비어 있거나 너무 큰 파일입니다. 공식 CSV를 확인하세요.')
  const daily=frequency==='daily'
  const lines=text.replace(/^\uFEFF/,'').split(/\r?\n/)
  if (lines[0]!== (daily?'date':'eom')+',factor,weight,ret,frequency')
    throw Error('선택한 주기의 KoreaFactors 팩터 수익률 CSV 원본이 필요합니다.')
  const groups=new Map()
  // Safety limits for manual review, not winsorization or automatic rescaling.
  const bound=daily?0.35:0.95, rfBound=daily?0.003:0.05
  for (let i=1;i<lines.length;i++) {
    const line=lines[i]
    if (!line) continue
    if (line.length>128) error(i+1,'열 길이를 확인하세요.')
    const fields=line.split(',')
    const [date,code,weight,ret,period]=fields
    if (fields.length!==5 || period!==frequency || !Object.hasOwn(inception,code) ||
        (weight!=='vw' && weight!=='ew')) error(i+1,'팩터, 가중 방식, 주기 또는 열 구성이 잘못되었습니다.')
    const month=date.slice(0,7)
    const id=daily?date:month
    let group=groups.get(id)
    if (!group) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date)) ||
          new Date(date).toISOString().slice(0,10)!==date) error(i+1,'유효한 거래일이 아닙니다.')
      group={date,vw:{},ew:{}}
      groups.set(id,group)
    }
    if (group.date!==date) error(i+1,'한 달에 서로 다른 월별 기준일이 있습니다.')
    if (month<inception[code]) error(i+1,'공표 시작 전 팩터가 있습니다. 원천 버전을 확인하세요.')
    const values=group[weight]
    if (Object.hasOwn(values,code)) error(i+1,'같은 기준일, 가중 방식, 팩터가 중복됩니다.')
    const value=Number(ret)
    if (!decimal.test(ret) || !Number.isFinite(value) || Math.abs(value)>(code==='RF'?rfBound:bound) ||
        (value===0 && /[1-9]/.test(ret.split(/[eE]/)[0])))
      error(i+1,'수익률 누락, 소수 단위 또는 이상치를 확인하세요.')
    values[code]=value
  }
  if (!groups.size) throw Error('가져올 팩터가 없습니다.')
  const rows={vw:[],ew:[]}
  for (const id of [...groups.keys()].sort()) {
    const group=groups.get(id)
    const {date}=group
    for (const weight of ['vw','ew']) {
      const values=group[weight]
      // A legacy VW-only date has no EW observation. Never clone VW into EW.
      if (weight==='ew' && !Object.keys(values).length) continue
      const label=weight==='vw'?'시가총액가중':'동일가중'
      const missing=codes.find(code=>id.slice(0,7)>=inception[code] && !Object.hasOwn(values,code))
      const {RM,RMRF,...other}=values
      const mismatch=Math.abs(RM-values.RF-RMRF)>1e-10
      // Older versions validated only VW completeness and RM − RF. Ignore
      // an unusable legacy EW date without preventing access to validated VW.
      if (legacy && weight==='ew' && (missing || mismatch)) continue
      if (missing) throw Error(date+' · '+label+' '+missing+' 값이 없습니다.')
      if (mismatch)
        throw Error(date+' · '+label+' 시장수익률과 무위험수익률의 차이가 RMRF와 일치하지 않습니다.')
      rows[weight].push({date,'MKT-RF':RMRF,...other})
    }
  }
  return rows
}

export function parseFactors(text,frequency) {
  return parseWeights(text,frequency,{legacy:true}).vw
}

export function makeBatch(text,frequency,raw,now=new Date()) {
  const {vw:rows,ew}=parseWeights(text,frequency)
  const today=new Date(now.getTime()+9*3600000).toISOString().slice(0,10)
  if (rows.at(-1).date>today) throw Error('한국시간 기준 미래의 거래일이 포함되어 있습니다.')
  return {
    source:'KoreaFactors',market:'KR',methodology_version:'ff-vw-2026-12',
    source_url:'https://data.koreafactors.com/ff/returns_'+frequency+'.csv',
    frequency,rows,ew,raw,collected_at:now.toISOString()
  }
}
