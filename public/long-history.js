// Retained for compatibility tests only. No user input or storage operations.
import {serial} from './index-strategies.js'
import {phase} from './regime-model.js'

export const LONG_HEADER='month,cli,kospi,semi_value_index,curve_pp'
const MAX_FILE=1024*1024
const headers=LONG_HEADER.split(',')
const issue=(n,msg)=>{throw Error(n+'행 · '+msg)}
const mean=a=>a.reduce((s,x)=>s+x,0)/a.length

// Same population window and near-constant threshold as fitPublicRegime.
// The licensed input series are only needed to compute the private view.
function standardize(a){
  const avg=mean(a)
  const sd=Math.sqrt(mean(a.map(x=>(x-avg)**2)))
  return Number.isFinite(sd)&&sd>1e-10?(a.at(-1)-avg)/sd:null
}
function split(line,n){
  const cells=line.split(',').map(s=>{
    const raw=s.trim()
    if(!raw.includes('"'))return raw
    if(!/^"[^"]*"$/.test(raw))issue(n,'따옴표를 확인하세요.')
    return raw.slice(1,-1).trim()
  })
  if(cells.length!==headers.length)issue(n,'쉼표로 나눈 다섯 열이 필요합니다. 천 단위 구분 기호를 지워 주세요.')
  return cells
}
function number(s,index,n){
  const value=Number(s)
  if(!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[Ee][+-]?\d+)?$/.test(s)||!Number.isFinite(value)||
    (value===0&&/[1-9]/.test(s.split(/[Ee]/)[0]))||(index<3&&value<=0))
    issue(n,headers[index+1]+(index<3?' 열에는 양수 지수를 입력하세요.':' 열에 금리 차를 %p 단위 숫자로 입력하세요.'))
  return value
}
export function parseLongHistory(text,{now=new Date()}={}){
  if(typeof text!=='string'||!text.length||text.length>MAX_FILE)throw Error('자료가 없거나 허용 크기 1MB를 초과했습니다.')
  const currentMonth=new Date(now.getTime()+9*3600000).toISOString().slice(0,7)
  const lines=text.replace(/^\uFEFF/,'').trimEnd().split(/\r\n?|\n/)
  if(split(lines[0],1).join(',')!==LONG_HEADER)throw Error('첫 행을 내려받은 양식의 열 이름과 순서에 맞춰 주세요.')
  const data=[]
  for(let i=1;i<lines.length;i++){
    const n=i+1
    if(lines[i].length>320)issue(n,'행 길이와 숫자 형식을 확인하세요.')
    const [month,...cells]=split(lines[i],n)
    if(!/^(19|20)\d\d-(0[1-9]|1[0-2])$/.test(month))issue(n,'월을 YYYY-MM 형식으로 입력하세요.')
    if(month>=currentMonth)issue(n,'한국시간 기준 종료한 달만 분석합니다.')
    if(data.length&&serial(month)!==serial(data.at(-1).month)+1)issue(n,'월 순서, 누락 또는 중복을 확인하세요.')
    const [cli,kospi,semi,curve]=cells.map((s,j)=>number(s,j,n))
    data.push({month,cli,kospi,semi,curve})
  }
  if(data.length<48)throw Error('반도체 전년비와 36개월 표준화에는 원자료 48개월 이상이 필요합니다.')
  const win=[],series=[]
  let excluded=0
  for(let i=12;i<data.length;i++){
    const {month,cli,kospi,semi,curve}=data[i]
    const values=[cli,100*(kospi/data[i-1].kospi-1),100*(semi/data[i-12].semi-1),curve]
    if(!values.every(Number.isFinite))issue(i+2,'지수 수준과 단위를 확인하세요.')
    win.push(values)
    if(win.length>36)win.shift()
    if(win.length<36||month<'2005-01')continue
    const z=values.map((_,j)=>standardize(win.map(a=>a[j])))
    if(!z.every(Number.isFinite)){excluded++;continue}
    const level=mean(z)
    const prev=series.at(-1)
    const delta=prev&&serial(month)===serial(prev.month)+1?level-prev.level:null
    series.push({month,level,raw:level,delta,regime:phase(level,delta),z,
      contributions:z.map(v=>v/4),benchmark:kospi})
  }
  if(!series.length)throw Error('2005년 이후의 유효한 지수가 없습니다. 기간과 36개월 내 변수별 표준편차를 확인하세요.')
  return {id:'KR_LOCAL_HISTORY_V1',inputMonths:data.length,excluded,series}
}
