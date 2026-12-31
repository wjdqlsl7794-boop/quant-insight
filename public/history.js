// Local-only import: no requests, storage or HTML. Never substitute Adj Close for Close.
function rejectInput(reason, line) {
  throw new Error((line ? line + '행 · ' : '') + reason)
}

function fields(line, delimiter, number) {
  const result = []
  let quoted=false, closed=false, value=''
  for (let i=0; i<line.length; i++) {
    const c=line[i]
    if (quoted) {
      if (c!=='"') value+=c
      else if (line[i+1]==='"') { value+='"'; i++ }
      else { quoted=false; closed=true }
    } else if (c===delimiter) {
      result.push(value.trim())
      value=''; closed=false
    } else if (!closed && !value.trim() && c==='"') quoted=true
    else if (c==='"' || (closed && !/\s/.test(c))) rejectInput('따옴표와 구분자를 확인해 주세요.',number)
    else value+=c
  }
  if (quoted) rejectInput('닫히지 않은 따옴표가 있습니다.',number)
  result.push(value.trim())
  return result
}

const months='january february march april may june july august september october november december'.split(' ')
function tradeDate(input, line) {
  const value=input.replace(/\s*\([월화수목금토일](?:요일)?\)$/, '').trim()
  const numeric=/^(\d{4})\s*([./-])\s*(\d{1,2})\s*\2\s*(\d{1,2})\.?$/.exec(value)
  const korean=/^(\d{4})년\s*(\d{1,2})월\s*(\d{1,2})일$/.exec(value)
  const compact=/^(\d{4})(\d{2})(\d{2})$/.exec(value)
  const us=/^([A-Za-z]+)\.?\s+(\d{1,2}),?\s+(\d{4})$/.exec(value)
  const uk=/^(\d{1,2})[ -]([A-Za-z]+)\.?[ -](\d{4})$/.exec(value)
  let y,m,d
  if (numeric) [y,m,d]=[+numeric[1],+numeric[3],+numeric[4]]
  else if (korean || compact) [y,m,d]=(korean||compact).slice(1).map(Number)
  else if (us || uk) {
    const month=(us?us[1]:uk[2]).toLowerCase()
    m=months.findIndex(s=>s===month||s.slice(0,3)===month||(s==='september'&&month==='sept'))+1
    y=+(us||uk)[3]
    d=+(us?us[2]:uk[1])
  }
  const date=new Date(Date.UTC(y,m-1,d))
  if (y<1800 || date.getUTCFullYear()!==y || date.getUTCMonth()!==m-1 || date.getUTCDate()!==d)
    rejectInput('날짜를 확인해 주세요. 연도는 네 자리로 입력하세요.',line)
  return date.toISOString().slice(0,10)
}

function amount(input, volume, line) {
  if (volume && /^(?:-|—|–|null|N\/A)?$/i.test(input)) return null
  const value=input.replace(volume?/\s*주$/:/\s*원$/, '')
  const num=Number(value.replaceAll(',',''))
  const valid=/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/.test(value)
  if (!valid || !Number.isFinite(num) || (volume ? !Number.isSafeInteger(num) : num<=0))
    rejectInput(volume?'거래량은 주 단위 정수로 입력해 주세요.':'종가를 양수로 입력해 주세요.',line)
  return num
}

function columns(cells, yahoo, line) {
  const names=cells.map(s=>s.toLowerCase().replace(/[\s*⋆※]+/g,'').replace(/\((원|주)\)$/, ''))
  const index=keys=>{
    const matches=names.flatMap((s,i)=>keys.includes(s)?[i]:[])
    if (matches.length>1) rejectInput('중복된 열 제목을 확인해 주세요.',line)
    return matches[0]??-1
  }
  const date=index(yahoo?['date']:['날짜','일자','일시','거래일','기준일'])
  const close=index(yahoo?['close']:['종가'])
  const volume=index(yahoo?['volume']:['거래량'])
  if (date<0 || close<0)
    rejectInput(yahoo?'Date와 Close 열이 필요합니다. Adj Close는 사용하지 않습니다.':'날짜와 종가 열이 필요합니다.',line)
  return {date,close,volume,width:cells.length}
}

export function parsePrices(text, source) {
  const yahoo=source==='yahoo'
  if (!yahoo && source!=='naver') rejectInput('지원하지 않는 시세 출처입니다.')
  if (typeof text!=='string' || !text.trim()) rejectInput('일별 시세 표를 붙여넣어 주세요.')
  if (text.length>4_000_000) rejectInput('시세 표가 너무 큽니다. 기간을 줄여 주세요.')
  const lines=text.replace(/^\uFEFF/,'').split(/\r\n?|\n/), records=new Map()
  const delimiter=lines.find(s=>s.trim()).includes('\t')?'\t':','
  let map
  for (const [i,raw] of lines.entries()) {
    if (!raw.trim()) continue
    const line=i+1
    if (raw.length>4096) rejectInput('한 행에 하루씩 입력해 주세요.',line)
    const cells=fields(raw,delimiter,line)
    if (!map) {
      if (!/\d/.test(cells[0])) {
        map=columns(cells,yahoo,line)
        continue
      }
      // Headerless imports must follow the selected site's seven-column layout.
      map={date:0,close:yahoo?4:1,volume:6,width:7,standard:true}
    }
    // Yahoo places calendar events between trading rows, sometimes on the same date.
    if (yahoo && /\b(?:dividends?|stock split|capital gains?)\b/i.test(cells.slice(1).join(' '))) continue
    if (cells.length!==map.width)
      rejectInput('열 개수를 확인해 주세요. 쉼표가 들어간 값은 따옴표로 감싸거나 탭으로 구분해 주세요.',line)
    const date=tradeDate(cells[map.date],line)
    const close=amount(cells[map.close],false,line)
    const volume=map.volume<0?null:amount(cells[map.volume],true,line)
    if (map.standard) {
      const [open,high,low]=(yahoo?[1,2,3]:[3,4,5]).map(j=>amount(cells[j],false,line))
      if (high<Math.max(open,close) || low>Math.min(open,close))
        rejectInput('출처 또는 열 순서를 확인해 주세요. 열 제목을 함께 복사하면 정확합니다.',line)
    }
    const last=records.get(date)
    if (last && (last.close!==close || last.volume!==volume))
      rejectInput('같은 날짜에 서로 다른 값이 있습니다. 한 종목만 입력해 주세요.',line)
    records.set(date,{date,close,volume})
  }
  if (!records.size) rejectInput('유효한 일별 종가가 없습니다.')
  return [...records.values()].sort((a,b)=>a.date.localeCompare(b.date))
}
