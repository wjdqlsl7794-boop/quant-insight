import {node,head,cell,grid,nameCell,group,link,pct} from './research.js'
import {study as bundled} from './study-snapshot.js'
import {loadHistory,loadPrices} from './price-cache.js'
import {knownFiling} from './stock-engine.js'

const pairs=[
  ['momentum','weak','20일 강세','20일 약세'],
  ['midTrend','midWeak','63일 강세','63일 약세'],
  ['longTrend','longWeak','12−1개월 강세','12−1개월 약세'],
  ['lowVol','highVol','저변동성','고변동성'],
  ['lowBeta','highBeta','저베타','고베타']
]
const keys=pairs.flatMap(([a,b])=>[a,b])
const finite=Number.isFinite
const avg=a=>a.length?a.reduce((s,v)=>s+v,0)/a.length:null
const median=a=>a.length?(a[Math.floor(a.length/2)]+a[Math.floor((a.length-1)/2)])/2:null
const note=t=>node('p',t,'fine pad')
const observation=(r,key,short)=>finite(r[key])&&(!short||finite(r[short]))?r[key]-(short?r[short]:0):null

export function summarize(rows,key,opposite){
  const valid=rows.filter(r=>finite(observation(r,key,opposite)))
  const a=valid.map(r=>observation(r,key,opposite)),n=a.length,mean=avg(a)
  const vol=n>1?Math.sqrt(12*a.reduce((s,v)=>s+(v-mean)**2,0)/(n-1)):null
  return {mean,n,vol,hit:avg(a.map(v=>Number(v>0))),last:valid.at(-1)?.month,ret:a.at(-1)}
}

export function acceptsStudy(x,base=bundled){
  if(x?.version!==base.version||x.universe!==base.universe||x.selectedOn!==base.selectedOn||
     !/^20\d\d-\d\d-\d\d$/.test(x.asOf)||x.asOf<base.asOf||x.through<base.through||
     !Array.isArray(x.rows)||x.rows.length<base.rows.length||x.rows.length>1500||
     x.from!==base.from||x.through!==x.rows.at(-1)?.month)return false
  return x.rows.every((r,i)=>/^20\d\d-(0[1-9]|1[0-2])$/.test(r?.month)&&
    (!i||r.month>x.rows[i-1].month)&&typeof r.exit==='string'&&r.month===r.exit.slice(0,7)&&
    r.signal<r.entry&&r.entry<r.exit&&r.exit<=x.asOf&&keys.every(k=>r[k]===null||finite(r[k])&&r[k]>=-1&&r[k]<=10))
}

// Plot each monthly return at its calendar position. Holes are visible, never
// linked or compounded across a break. One vertical scale for every row.
function bars(rows,values,scale){
  const td=node('td')
  const el=(name,attrs)=>{
    const item=document.createElementNS('http://www.w3.org/2000/svg',name)
    for(const [k,v] of Object.entries(attrs))item.setAttribute(k,v)
    return item
  }
  const svg=el('svg',{viewBox:'0 0 164 36',width:164,height:36,role:'img',
    'aria-label':'월별 가격수익률 · '+rows[0].month+' – '+rows.at(-1).month+' · 유효 '+values.filter(finite).length+'개월'})
  svg.style.cssText='display:block;width:164px;height:36px;margin-left:auto;stroke:none'
  svg.append(el('path',{d:'M0 18H164',stroke:'var(--quiet)','stroke-width':.6}))
  const width=164/values.length
  for(const [i,v] of values.entries()){
    const h=finite(v)?Math.max(1,16*Math.abs(v)/scale):4
    const mark=el('rect',{x:i*width+.25,y:!finite(v)?16:v>0?18-h:18,width:width-.5,height:h,
      fill:!finite(v)||!v?'var(--quiet)':v>0?'var(--up)':'var(--down)',opacity:finite(v)?.95:.5})
    const title=el('title',{})
    title.textContent=rows[i].month+' · '+pct(v)
    mark.append(title)
    svg.append(mark)
  }
  td.append(svg)
  return td
}

function mountPanel(box,spreads){
  let study=bundled,limit=0,common=false
  function draw(){
    const rows=limit?study.rows.slice(-limit):study.rows
    const commonRows=rows.filter(r=>keys.every(key=>finite(r[key])))
    const sample=common?commonRows:rows
    const data=pairs.flatMap(([l,s,a,b])=>spreads?[[a,'매도 '+b,l,s]]:[[a,'매수군',l],[b,'매도군',s]])
      .map(([name,detail,l,s])=>({name,detail,stats:summarize(sample,l,s),
        values:rows.map(r=>!common||commonRows.includes(r)?observation(r,l,s):null)}))
      .sort((a,b)=>(b.stats.mean??-Infinity)-(a.stats.mean??-Infinity))
    const scale=Math.max(.00001,...data.flatMap(d=>d.values.filter(finite).map(Math.abs)))
    const h=head(spreads?'장기 롱숏 비교':'장기 스타일 비교',
      group([[false,'개별 표본'],[true,'공통 표본']],common,v=>{common=v;draw()},'월별 표본 기준'),
      group([[12,'12개월'],[36,'36개월'],[0,'전체']],limit,v=>{limit=v;draw()},'장기 분석 구간'))
    const source=note('한국주식데이터 · 금융위원회 공공데이터포털　시세 '+study.asOf+'　비영리 연구용　')
    source.append(link('/backtest.html','연속 구간 검증 →'))
    box.replaceChildren(h,note(rows[0].month+' – '+study.through+' · 월간 가격수익률 · 동일가중 · 10개 바스켓 공통 '+commonRows.length+' / '+rows.length+'개월'),
      sample.length?grid('고정 표본 월간 비교',[spreads?'매수 / 매도':'스타일','월평균','월별 수익률','연 변동성','상승 비율','유효 월','최근 관측','최근 수익률'],
        data.map(({name,detail,stats:v,values})=>[nameCell(name,detail),cell(v.mean,'%',5),bars(rows,values,scale),
          pct(v.vol,'%',false),cell(v.hit,'%',.6,.5),v.n+' / '+rows.length,v.last,cell(v.ret)]),1):
        note('모든 바스켓의 수익률을 함께 관측한 월이 없습니다. 개별 표본에서 유효 기간을 확인하세요.'),
      note('빨강은 상승, 파랑은 하락, 회색은 결측 또는 보합입니다. '+(spreads?'매수 수익률에서 매도 종목군의 수익률을 뺍니다.':'매도군은 해당 종목을 보유한 수익률입니다.')+' 월평균은 유효 월의 산술평균입니다.'),
      note(study.selectedOn+' 시총 상위 200개를 고정해 생존편향이 있습니다. 2개월 전 월말 신호로 전월 말에 양쪽 20%씩 편입합니다. 가격 단절·거래 불가 구간은 제외하며 배당·비용·대차료는 반영하지 않습니다.'),source)
  }
  draw()
  return x=>{if(acceptsStudy(x,study)&&x!==study){study=x;draw()}}
}

export function disclosurePanel(rows,stocks,date,threshold=100){
  const byCode=new Map()
  for(const row of rows){
    if(row.basis!=='연결'||row.period?.replace('.','-')>=row.filed?.slice(0,7))continue
    if(!byCode.has(row.code))byCode.set(row.code,[])
    byCode.get(row.code).push(row)
  }
  const obs=[...new Set(stocks.map(s=>s.code))].map(code=>knownFiling(byCode.get(code),code,date)).filter(Boolean)
  const periods=[...new Set(obs.map(x=>x.period))].sort().reverse()
  const sample=periods.map(p=>obs.filter(x=>x.period===p)).find(a=>a.length>=threshold)||[]
  const metrics=[['매출 성장률','growth'],['영업이익 증가율','opGrowth'],['영업이익률','margin']]
  const stats=metrics.map(([name,key])=>{
    const a=sample.map(x=>x[key]).filter(finite).sort((a,b)=>a-b),n=Math.floor(.2*a.length)
    return {name,low:n?median(a.slice(0,n)):null,mid:median(a),high:n?median(a.slice(-n)):null,n:a.length}
  })
  return {count:obs.length,period:sample[0]?.period,n:sample.length,stats}
}

async function finance(box){
  try{
    const [prices,response]=await Promise.all([loadPrices(),fetch('/api/history?financials=1',{credentials:'omit',signal:AbortSignal.timeout(30000)})])
    if(!response.ok)throw Error()
    const {rows,asOf,stale}=await response.json()
    const {date,stocks}=prices.days.at(-1)
    const view=disclosurePanel(rows,stocks,date)
    if(!view.n){
      box.replaceChildren(head('공시로 본 성장과 수익성'),note('공시 '+asOf+' · 관측 '+view.count+'종목 중 동일 결산기 연결 기준 100개 미만으로 비교를 보류했습니다.'))
      return
    }
    box.replaceChildren(head('공시로 본 성장과 수익성'),note(view.period+' 누적 연결 · 시세 '+date+' 전일까지 접수 · '+view.n+'종목 · 공급원 최종 접수 '+asOf+(stale||prices.stale?' · 직전 정상본':'')),
      grid('공시 횡단면',['연결재무 지표','하위 20% 중앙값','전체 중앙값','상위 20% 중앙값','유효 종목'],
        view.stats.map(({name,low,mid,high,n})=>[name,cell(low),cell(mid),cell(high),n+'개'])),
      note('한국주식데이터 · DART 정기보고서. 성장률은 전년 동기 누적 대비로, 전년 분모가 0 이하이면 제외합니다. 업종 조정 전 지표의 분포입니다. 투자수익률이나 종목 선정 기준으로 쓰지 않습니다.'))
  }catch{box.replaceChildren(head('공시로 본 성장과 수익성'),note('공시와 시세의 공통 표본을 확인할 수 없어 비교를 보류했습니다.'))}
}

// The isolated factors page forbids networking. Reuse a validated, public
// summary from CacheStorage when available, otherwise keep the bundled study.
async function cachedStudy(){
  if(!globalThis.caches)return
  const cache=await globalThis.caches.open('qp-public-v4')
  const result=await cache.match('/api/history')
  return result?.json()
}
export function mountStudy(root,spreads=false){
  const holder=node('section','','panel')
  root.replaceChildren(holder)
  const update=mountPanel(holder,spreads)
  let live=false
  cachedStudy().then(d=>{if(!live)update(d?.study)}).catch(()=>{})
  if(spreads)return
  loadHistory().then(d=>{update(d.study);live=!d.stale}).catch(()=>{})
  const reports=node('section','','panel')
  reports.append(note('공시일과 결산기 대조 중…'))
  root.append(reports)
  finance(reports)
}
