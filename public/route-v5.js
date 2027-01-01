// Only research controls cross pages. Never persist holdings, names, credentials or account state.
const key='quantport.v5.screen'
const enums={market:['ALL','KOSPI','KOSDAQ'],size:['ALL','small','mid','large'],type:['common','preferred','reit'],
  scope:['market','sector'],factor:['highVol','highBeta','aggressive','profitability','qualityValue','qualityMomentum','defensive','reversal','momentum','weak','midTrend','longTrend','lowVol','lowBeta','small','liquid','quality','growth','value','composite','strength','investment'],
  cut:['all','top20','top30','top50','bottom10','bottom20','base','top10','quintiles','long20','long10'],w:['ew','vw'],period:['1D','1W','1M','3M','6M','YTD','1Y'],
  regime:['Recovery','Expansion','Slowdown','Contraction'],side:['long','short','all','ALL']}
// Research-only signals do not enter V6-only scenario, index or replay views.
const signals9=['broad9','sector9','finance9','sales9','op9','margin9','improve9','leverage9']
const supported=path=>/^\/(?:stocks|sectors|etf)(?:\.html)?$/.test(path)
const basket=path=>/^\/(?:stocks|sectors|backtest)(?:\.html)?$/.test(path)
function clean(raw,path=globalThis.location?.pathname){
  const out={}
  for(const [k,v] of Object.entries(raw||{})){
    if(Object.hasOwn(enums,k)&&enums[k].includes(v))out[k]=v
    else if(k==='factor'&&supported(path)&&signals9.includes(v))out[k]=v
    else if(k==='w'&&basket(path)&&['cap10','cap5','score'].includes(v))out[k]=v
    else if(k==='sectorW'&&/^\/sectors(?:\.html)?$/.test(path)&&['ew','vw'].includes(v))out[k]=v
    else if(k==='weights'){
      const keys=['value','growth','quality','momentum']
      const weights=typeof v==='string'?v.split(',').map(Number):keys.map(x=>v?.[x])
      if(weights.length===4&&weights.every(x=>Number.isFinite(x)&&x>=0)&&Math.abs(weights.reduce((a,b)=>a+b,0)-100)<1e-7)
        out.weights=Object.fromEntries(keys.map((x,i)=>[x,weights[i]]))
    }
    else if(k==='date'&&/^20\d\d-\d\d-\d\d$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v)out[k]=v
    else if(k==='sector'&&typeof v==='string'&&/^[가-힣A-Za-z0-9· ()&,./_–-]{1,85}$/.test(v))out[k]=v
    else if(['minCap','minValue','maxCap','maxValue','minRatio'].includes(k)&&v!==null&&v!==''&&Number.isFinite(+v)&&+v>=0&&+v<=(k==='minRatio'?1:1e17))out[k]=+v
  }
  return out
}
function stored(){try{return clean(JSON.parse(sessionStorage.getItem(key)))}catch{return {}}}
const query=()=>clean(Object.fromEntries(new URLSearchParams(globalThis.location?.search)))
export function readRoute(){return {...stored(),...query()}}
export function saveRoute(change){
  const values=clean({...readRoute(),...change})
  try{sessionStorage.setItem(key,JSON.stringify(values))}catch{}
  if(typeof window!=='undefined'&&location.search){
    const url=new URL(location.href)
    for(const k of Object.keys(query()))url.searchParams.delete(k)
    history.replaceState(history.state,'',url)
  }
  return values
}
export function routeLink(path,change={}){
  const url=new URL(path,'https://quantport.vercel.app')
  for(const [k,v] of Object.entries(clean({...readRoute(),...change},url.pathname)))url.searchParams.set(k,k==='weights'?Object.values(v).join(','):v)
  return url.pathname+url.search+url.hash
}
export function resetRoute(){try{sessionStorage.removeItem(key)}catch{};return saveRoute(Object.fromEntries(Object.keys(query()).map(k=>[k,null])))}
