import {closed} from './quant-stats.js'
import {legs} from './leg-data.js'
export const dgNames={'FI00.WLT.MMT':['모멘텀','FnGuide 모멘텀'],'I.001':['코스피','코스피']}
export const indexNames={
  WMS30:['가치','WMI500 순수가치'],WMS40:['성장','WMI500 순수성장'],
  IKS200:['코스피200','코스피 200'],IKQ001:['코스닥','코스닥 종합'],
  WSI0201:['저변동성','WISE 로우볼'],WSI0601:['퀄리티','WISE 스마트베타 Quality'],
  IKS225:['고배당','코스피 200 고배당'],IKS500:['동일가중','코스피 200 동일가중'],
  IKS001:['코스피','코스피 종합']
}
export const sideNames={
  SMB:['소형주','대형주'],HML:['가치주','성장주'],RMW:['고수익성','저수익성'],
  MOM:['과거 강세주','과거 약세주'],CMA:['보수적 투자','공격적 투자'],'MKT-RF':['시장','무위험']
}
export const buckets={SMB:['소형주','대형주'],HML:['성장주','가치주'],RMW:['저수익성','고수익성'],MOM:['약세주','강세주'],CMA:['투자 축소','투자 확대']}
export const regimeKeys=['Recovery','Expansion','Slowdown','Contraction']
const finite=Number.isFinite
export const monthId=date=>Number(date.slice(0,4))*12+Number(date.slice(5,7))
const mean=a=>a.length?a.reduce((s,v)=>s+v,0)/a.length:null
const sd=a=>{
  if(a.length<2)return null
  const m=mean(a)
  return Math.sqrt(a.reduce((s,v)=>s+(v-m)**2,0)/(a.length-1))
}
export function parseIndices(text,names=indexNames,benchmark='IKS001'){
  const lines=text.replace(/^\uFEFF/,'').trim().split(/\r?\n/)
  const [header,...codes]=lines.shift().split(',')
  if(header!=='date'||codes.length<2||!codes.includes(benchmark)||!codes.every(c=>Object.hasOwn(names,c))||codes.length!==new Set(codes).size||!lines.length)throw Error('지수 파일의 열 이름과 벤치마크를 확인하세요.')
  let prev
  const rows=lines.map((line,i)=>{
    const [date,...cells]=line.split(','),d=Date.parse(date)
    if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!finite(d)||new Date(d).toISOString().slice(0,10)!==date||d>Date.now()+32400000||
      new Date(Date.UTC(+date.slice(0,4),+date.slice(5,7),0)).getTime()-d>7*86400000||
      (prev&&monthId(date)!==monthId(prev)+1)||cells.length!==codes.length)throw Error((i+2)+'행의 월말 날짜·순서·열 수를 확인하세요.')
    prev=date
    const row={date}
    cells.forEach((s,j)=>{
      if(!s){row[codes[j]]=null;return}
      if(!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(s)||+s<=-1||+s>2)throw Error((i+2)+'행의 수익률은 소수 단위로 입력하세요.')
      row[codes[j]]=Number(s)
    })
    if(!finite(row[benchmark]))throw Error('시장 수익률 누락 · '+date)
    return row
  })
  return {rows,benchmark,list:codes.filter(c=>c!==benchmark).map(id=>({id,name:names[id][0],detail:names[id][1]}))}
}
export function sidePanel(portfolio,w){
  const codes=Object.keys(sideNames).filter(c=>c!=='MKT-RF')
  const list=codes.flatMap(c=>sideNames[c].map((name,i)=>({id:c+i,name,detail:c==='SMB'?'규모 구간':c==='HML'?'장부가치 / 시가':'규모 중립 조합'})))
  const rows=portfolio.map((row,i)=>{
    const out={date:row.date,complete:closed(row,i===portfolio.length-1),rm:row.MKT?.rm?.[w]}
    for(const c of codes){
      const v=legs(row,c,w)
      out[c+'0']=v?.long??null
      out[c+'1']=v?.short??null
    }
    return out
  })
  return {list,rows,benchmark:'rm'}
}
export function krxPanel(months){
  const indices=new Map()
  const rows=months.map(m=>{
    const row={date:m.asOf}
    for(const x of m.items){
      if(x.market==='KOSPI' && /^(코스피|KOSPI)(지수)?$/i.test(x.name.replace(/\s/g,''))){
        row.bm=x.return
      }else if(x.style!=='시장대표'){
        row[x.code]=x.return
        indices.set(x.code,{id:x.code,name:x.name,detail:x.market+' · '+x.style})
      }
    }
    return row
  })
  return {rows,list:[...indices.values()].filter(x=>finite(rows.at(-1)?.[x.id])),benchmark:'bm'}
}
export function cumulative(rows,id,n){
  if(!Number.isSafeInteger(n)||n<1||rows.length<n||monthId(rows.at(-1).date)-monthId(rows.at(-n).date)!==n-1)return null
  const slice=rows.slice(-n)
  if(!slice.every(r=>finite(r[id])&&r[id]>-1))return null
  return Math.expm1(slice.reduce((sum,r)=>sum+Math.log1p(r[id]),0))
}
export function spread(rows,id,bm,n){
  const a=cumulative(rows,id,n),b=cumulative(rows,bm,n)
  return finite(a)&&finite(b)?a-b:null
}
export function breakdown(rows,key,w,n){
  const wide=rows.slice(-n).map(row=>{
    const v=legs(row,key,w)
    return {date:row.date,...v,ls:v?v.long-v.short:null}
  })
  return Object.fromEntries(['long','short','ls'].map(k=>[k,cumulative(wide,k,n)]))
}
export function summary(values){
  return {n:values.length,avg:mean(values),hit:mean(values.map(v=>+(v>0))),sd:sd(values)}
}
// Exact calendar-month join. Do not carry a phase across missing observations.
export function conditional(panel,series,lag=1,relative=true){
  if(![0,1].includes(lag))throw Error('성과월을 확인하세요.')
  const byMonth=new Map(series.map(p=>[monthId(p.month)+lag,p.regime]))
  const {list,rows,benchmark}=panel
  const cells=Object.fromEntries(regimeKeys.map(k=>[k,Object.fromEntries(list.map(x=>[x.id,[]]))]))
  for(const r of rows){
    const key=byMonth.get(monthId(r.date))
    if(!regimeKeys.includes(key)||!finite(r[benchmark])||r.complete===false)continue
    for(const {id} of list)if(finite(r[id]))cells[key][id].push(r[id]-(relative?r[benchmark]:0))
  }
  return Object.fromEntries(regimeKeys.map(k=>[k,Object.fromEntries(list.map(x=>[x.id,summary(cells[k][x.id])]))]))
}
export function leaders(panel,cells,key,min=12){
  return panel.list.filter(x=>cells[key]?.[x.id]?.n>=min).sort((a,b)=>cells[key][b.id].avg-cells[key][a.id].avg)
}
export function trailingRank(panel,period,relative=true){
  return panel.list.map(x=>({...x,value:relative?spread(panel.rows,x.id,panel.benchmark,period):cumulative(panel.rows,x.id,period)}))
    .sort((a,b)=>(b.value??-Infinity)-(a.value??-Infinity))
}
