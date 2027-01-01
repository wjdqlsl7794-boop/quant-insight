import {accounts} from './financial-snapshot.js'
const finite=Number.isFinite
const keys=['value','growth','quality','momentum']
const mean=a=>a.reduce((s,x)=>s+x,0)/a.length
const average=a=>a.every(finite)?mean(a):null
const pct=x=>finite(x)?(100*x).toFixed(1)+'%':'미확인'
const multiple=x=>finite(x)&&x>0?(1/x).toFixed(2)+'배':'제외'
const fmt=x=>finite(x)?x.toFixed(2):'미산출'
const date=d=>d.slice(0,4)+'-'+d.slice(4,6)+'-'+d.slice(6,8)
export function standardize(rows,key){
  const values=rows.map(x=>x[key]).filter(finite).sort((a,b)=>a-b)
  if(values.length<5)return
  const cut=Math.floor(values.length*.01)
  const winsor=v=>Math.min(values.at(-1-cut),Math.max(values[cut],v))
  const xs=values.map(winsor),mu=mean(xs),sd=Math.sqrt(mean(xs.map(v=>(v-mu)**2)))
  if(sd>1e-12)for(const r of rows)if(finite(r[key]))r[key+'Z']=(winsor(r[key])-mu)/sd
}
export function financialMap(financials,signal,stocks,sectors={},options={}){
  const {weights={value:25,growth:25,quality:25,momentum:25},momentumByCode=new Map(),snapshot=accounts}=options
  if(!keys.every(k=>finite(weights[k])&&weights[k]>=0)||Math.abs(keys.reduce((s,k)=>s+weights[k],0)-100)>1e-7)
    throw Error('합성 비중 합계는 100%여야 합니다.')
  const rows=[],updates=new Map(),period=snapshot.period.slice(0,4)+'.'+String(+snapshot.period.at(-1)*3).padStart(2,'0')
  const expiry=new Date(Date.UTC(+period.slice(0,4),Number(period.slice(-2))+5,0)).toISOString().slice(0,10)
  if(financials===null||signal>expiry||signal<=period.replace('.','-')+'-01')return new Map()
  for(const x of financials||[]){
    if(x.period===period&&x.basis==='연결'&&x.filed<signal&&x.revision)updates.set(x.code,[x.receipt,updates.get(x.code)||''].sort().at(-1))
  }
  const classes=new Set(stocks.filter(s=>/우[BC]?$|우선주|전환우/.test(s.name)&&!s.code.endsWith('0')).map(s=>s.code.slice(0,5)))
  for(const s of stocks){
    const sector=sectors instanceof Map?sectors.get(s.code):sectors[s.code]
    const raw=snapshot.rows[s.code]
    if(!sector||sector==='부동산'||(sector==='금융·보험'&&!options.includeFinance)||!raw||s.cap<=0||!finite(s.cap)||!s.code.endsWith('0')||/스팩|인수목적|리츠|ETF|ETN/.test(s.name))continue
    const [filed,receipt,equity,net,sales,op,roe,margin,cash,assets,debt,status]=raw
    if(!/^20\d{6}$/.test(filed)||date(filed)>=signal||date(receipt)>=signal||updates.get(s.code)>receipt)continue
    const good=net>0&&equity>0&&!classes.has(s.code.slice(0,5))
    rows.push({code:s.code,receipt,filed:date(filed),period,sector,status,
      bp:good?equity/s.cap:null,ep:good?net/s.cap:null,sales,op,roe,margin,cash,assets,debt,
      momentum:momentumByCode.get(s.code),investment:finite(assets)?-assets:null,strength:finite(debt)?-debt:null})
  }
  for(const k of ['bp','ep','sales','op','roe','margin','cash','momentum'])standardize(rows,k)
  for(const r of rows){
    r.value=average([r.bpZ,r.epZ])
    r.growth=average([r.salesZ,r.opZ])
    r.quality=average([r.roeZ,r.marginZ,r.cashZ])
  }
  for(const k of keys.slice(0,3))standardize(rows,k)
  for(const r of rows){
    r.composite=keys.every(k=>finite(r[k+'Z']))?keys.reduce((s,k)=>s+r[k+'Z']*weights[k]/100,0):null
    r.detail=[period+' 연결 · 최종 의존 접수 '+r.filed,'PBR '+multiple(r.bp),'후행 PER '+multiple(r.ep),
      '매출 '+pct(r.sales),'영업이익 '+(r.status||'상태 미확인')+(finite(r.op)?' '+pct(r.op):''),
      'ROE '+pct(r.roe),'영업이익률 '+pct(r.margin),'영업현금흐름/자산 '+pct(r.cash),
      '자산 성장 '+pct(r.assets),'부채비율 '+pct(r.debt),
      '가치·성장·퀄리티·강세 Z '+keys.map(k=>fmt(r[k+'Z'])).join(' / ')].join(' · ')
  }
  return new Map(rows.map(r=>[r.code,r]))
}
