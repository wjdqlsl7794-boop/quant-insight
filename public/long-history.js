// Private monthly research preview. This module has no feed, account,
// persistence or publishing path. It never extends the public sample.
import {serial} from './index-strategies.js'
import {phase} from './regime-model.js'
import {renderKalman} from './kalman-view.js'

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
  if(typeof text!=='string'||!text.length||text.length>MAX_FILE)throw Error('1MB 이하의 UTF-8 CSV를 선택하세요.')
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

export function attachLongHistory(root){
  if(!root||root.querySelector('[data-longpreview]'))return
  const shell=document.createElement('details')
  shell.className='termCard'
  shell.dataset.longpreview=''
  shell.style.marginBlock='14px'
  shell.innerHTML='<summary style="cursor:pointer;font-weight:650">한국 장기 국면 검산 · 기기 내 CSV</summary>'+
    '<p class="labCaption" style="margin:12px 0">이용 권한이 있는 월별 자료로 2005년 이후의 원지수와 칼만지수를 별도로 계산합니다. 이 탭의 메모리에서만 처리하며 공개 국면과 성과 표에 합치지 않습니다.</p>'+
    '<div class="kfTools" style="display:flex;flex-wrap:wrap;gap:8px"><button type="button" data-template>CSV 양식</button><button type="button" data-select>월별 자료 선택</button>'+
    '<input type="file" accept=".csv,text/csv" hidden aria-label="한국 장기 국면 CSV"><button type="button" data-clear hidden>미리보기 지우기</button></div>'+
    '<details style="margin:14px 0"><summary style="cursor:pointer;font-size:13px">입력 열과 기간 확인</summary>'+
    '<p class="labCaption"><code style="overflow-wrap:anywhere">'+LONG_HEADER+'</code></p>'+
    '<p class="labCaption">월(YYYY-MM), OECD 한국 CLI, 코스피 월말 종가, 한국은행 반도체 수출금액지수(403Y001 / 3091AA), 동일 월말 국고채 3년과 CD 91일의 금리 차(%p)를 순서대로 입력하세요. 첫 세 지표는 양수 수준값, 금리 차는 음수와 0도 허용합니다.</p>'+
    '<p class="labCaption">UTF-8 CSV, 최대 1MB. 종료한 달만 누락 없이 오름차순으로 정렬합니다. 반도체 전년비 12개월과 모집단 Z 36개월을 계산해 48번째 달부터 산출합니다. 2005년 1월부터 보려면 2001년 2월부터 준비하세요. 첫 표시 월과 누락 다음 달은 미판정입니다.</p></details>'+
    '<p role="status" class="labCaption"></p><div data-private></div>'
  root.append(shell)
  const get=q=>shell.querySelector(q)
  const input=get('input'),msg=get('[role=status]'),clear=get('[data-clear]'),host=get('[data-private]')
  let ticket=0
  function reset(){
    ticket++
    input.value=''
    if(host.firstElementChild)renderKalman(host.firstElementChild,[],[])
    host.replaceChildren()
    msg.textContent=''
    clear.hidden=true
  }
  clear.onclick=reset
  window.addEventListener('pagehide',reset)
  get('[data-template]').onclick=()=>{
    const a=document.createElement('a')
    a.href=URL.createObjectURL(new Blob(['\uFEFF'+LONG_HEADER+'\r\n'],{type:'text/csv;charset=utf-8'}))
    a.download='QuantPort-Korea-monthly.csv'
    a.click()
    setTimeout(()=>URL.revokeObjectURL(a.href),2000)
  }
  get('[data-select]').onclick=()=>input.click()
  input.onchange=async()=>{
    const file=input.files?.[0]
    if(!file)return
    input.value=''
    const id=++ticket
    msg.textContent='월별 관측을 검증하고 있습니다.'
    try{
      if(!file.size||file.size>MAX_FILE)throw Error('1MB 이하의 UTF-8 CSV를 선택하세요.')
      const text=await file.text()
      if(id!==ticket)return
      const {series,excluded,inputMonths}=parseLongHistory(text)
      const next=document.createElement('div')
      // Validate before replacing a previous successful private preview.
      if(host.firstElementChild)renderKalman(host.firstElementChild,[],[])
      host.replaceChildren(next)
      renderKalman(next,series,[])
      next.querySelectorAll('[data-kfsave]').forEach(button=>{button.hidden=true})
      next.querySelector('[data-model]').dataset.model='KR_LOCAL_HISTORY_V1'
      clear.hidden=false
      msg.textContent='비공개 검산 · '+series[0].month+' ~ '+series.at(-1).month+
        ' · 입력 '+inputMonths+'개월 · 지수 '+series.length+'개월 · 원지수 판정 '+series.filter(x=>x.regime).length+'개월'+
        (excluded?' · 표준편차 부족 '+excluded+'개월 제외':'')+' · 공표 이력 미검증'
    }catch(error){
      if(id===ticket)msg.textContent=(host.firstElementChild?'기존 검산 유지 · ':'')+(error.message||'자료 형식을 확인하세요.')
    }
  }
}
