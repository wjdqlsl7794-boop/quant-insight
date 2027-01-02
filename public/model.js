export const bands = ['−5%↓','−5~−3','−3~−1','−1~0','보합','0~1','1~3','3~5','+5%↑']
export const limits = ['−5% 이하','−5% 초과 ~ −3% 이하','−3% 초과 ~ −1% 이하','−1% 초과 ~ 0% 미만','보합','0% 초과 ~ 1% 미만','1% 이상 ~ 3% 미만','3% 이상 ~ 5% 미만','5% 이상']
export function bucket(r) {
  return r === 0 ? 4 : 4 + Math.sign(r) * (Math.abs(r)>=5 ? 4 : Math.abs(r)>=3 ? 3 : Math.abs(r)>=1 ? 2 : 1)
}
export function summarize(stocks, weights) {
  const prices = new Map(stocks.map(s=>[s.code,s]))
  let total = 0, missing = 0, pnl = 0
  for (const [code,weight] of Object.entries(weights)) {
    total += weight
    if (!prices.has(code)) missing += 1
    else pnl += prices.get(code).rate * weight / 1000
  }
  const bins = Array(9).fill(0)
  const rates = stocks.map(s=>s.rate).sort((a,b)=>a-b)
  for (const r of rates) bins[bucket(r)]++
  const middle = Math.floor(rates.length/2)
  const median = rates.length ? (rates[middle]+rates[Math.floor((rates.length-1)/2)])/2 : null
  const up = rates.filter(r=>r>0).length
  return {total,missing,pnl:missing ? null:pnl,bins,median,up,flat:bins[4],down:rates.length-up-bins[4],
    value:stocks.reduce((sum,s)=>sum+s.value,0), cap:stocks.reduce((sum,s)=>sum+s.cap,0)}
}
export function setWeight(weights, code, tenths) {
  if (!Number.isInteger(tenths) || tenths<0 || !/^[A-Z0-9]{6}$/.test(code)) throw new Error('비중은 0.1%p 단위로 입력해 주세요.')
  const next = {...weights, [code]:tenths}
  if (Object.values(next).reduce((a,b)=>a+b,0)>1000) throw new Error('총비중은 100% 이하여야 합니다.')
  if (tenths===0) delete next[code]
  return next
}
// An isolated, fictional universe for offline UI use. Never merge with live quotes.
export function sample() {
  const names = ['한빛전자','솔라반도체','누리모빌리티','미래전력','아라바이오','한울금융','그린로직스','이음테크','바른소재','푸른제약','도담산업','오름로봇']
  const starts = ['나래','루멘','새빛','파도','라임','별하','봄','유니온','리프','다온','시온','마루','나루','반디','세움','가온']
  const ends = ['에너지','홀딩스','케미칼','소프트','중공업','건설','메디컬','정밀','식품','네트웍스','전기','시스템즈']
  let seed = 23
  const rng=()=> (seed=seed*16807%2147483647)/2147483647
  return {source:'DEMO', stocks:Array.from({length:204},(_,i)=>{
    const j=i-names.length
    const name=names[i] || starts[j%starts.length]+ends[Math.floor(j/starts.length)]
    const market= i%5<=2 ? 'KOSPI':'KOSDAQ'
    const base=Math.round(50+rng()*2500)
    const change=i%16===10 ? 0 : Math.round(base*((rng()+rng()+rng()-1.5)*.044+.0035))*100
    const close=base*100+change
    const volume=Math.floor((.6+.4*rng())*1.4e12/((i+2)**.85)/close)
    return {name,market,code:'X'+String(10000+i),close,change,rate:Number((change/base).toFixed(2)),volume,value:volume*close,cap:Math.floor(1.9e14*(.55+.45*rng())/((i+1)**1.1)/close)*close}
  })}
}

// Descending weights. Split the longer edge near half the total area.
export function treemap(values,width,height) {
  if (![width,height].every(v=>Number.isFinite(v) && v>0)) return []
  const indices=values.map((_,i)=>i).filter(i=>Number.isFinite(values[i]) && values[i]>0)
  const cells=[]
  function layout(ids,x,y,w,h) {
    if (ids.length===1) {
      cells.push({index:ids[0],x,y,w,h})
      return
    }
    const scale=values[ids[0]]
    const sum=group=>group.reduce((s,i)=>s+values[i]/scale,0)
    const total=sum(ids)
    let cut=1, left=1
    while (cut<ids.length-1 && 2*left+values[ids[cut]]/scale<total) {
      left+=values[ids[cut++]]/scale
    }
    const a=ids.slice(0,cut), b=ids.slice(cut)
    // Sum the smaller tail directly so tiny weights survive floating-point rounding.
    const p=left/total, q=sum(b)/total
    if (w>=h) {
      layout(a,x,y,w*p,h)
      layout(b,x+w*p,y,w*q,h)
    } else {
      layout(a,x,y,w,h*p)
      layout(b,x,y+h*p,w,h*q)
    }
  }
  if (indices.length) layout(indices,0,0,width,height)
  return cells
}

// The route is a fixed local screen name. No market data or session is passed.
const rooms=[
  ['master','MasterDB','admin'],['factor','스타일 비교','styles'],['fnindex','FnIndex 매핑','directory11'],
  ['wiseindex','WiseIndex','index11'],['vendorETF','ETF 연구','etfs'],['earnings','어닝 분석','earn11'],
  ['revision','추정치 변화','revision11'],['surprise','실적 서프라이즈','surprise11'],
  ['factor','팩터 일별 손익','daily11'],['backtest','장기 표본 외 검증','walk11'],
  ['regime','국면별 분석','regime'],['master','업데이트 및 검증','updates']
]
export function researchRooms(access){
  return rooms.map(([id,label,tab])=>{
    const rules=access.filter(x=>x.id===id)
    const rule=rules.length===1?rules[0]:null
    const local=rule?.license==='LOCAL_ONLY'
    const approved=rule?.license==='PRIVATE_WEB_ALLOWED'&&rule.quality==='PASS'
    return {label,link:local?'http://127.0.0.1:3717/#'+tab:approved?'#approved-'+id:null,local}
  })
}
export function researchMarkets(data,feed){
  if(!['KRX','FSC'].includes(feed.id)||data.source!==feed.id||data.asOf!==feed.end||
    data.fetchedAt!==feed.receivedAt||feed.rows!==data.stocks.length)return []
  return ['KOSPI','KOSDAQ'].flatMap(market=>{
    const stocks=data.stocks.filter(s=>s.market===market&&Number.isFinite(s.rate))
    if(!stocks.length)return []
    const {up,median,down}=summarize(stocks,{})
    return [{market,up,median,down,count:stocks.length,share:up/stocks.length}]
  })
}
