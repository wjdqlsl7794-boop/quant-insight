// Price-only strategies between TWO broad indices. Never a stock characteristic or a sector portfolio.
const monthPattern=/^20\d\d-(0[1-9]|1[0-2])$/
export const serial=s=>Number(s.slice(0,4))*12+Number(s.slice(5,7))
const validReturn=x=>Number.isFinite(x)&&x>-1&&x<3
const compound=xs=>Math.expm1(xs.reduce((acc,v)=>acc+Math.log1p(v),0))
const variance=xs=>{
  const mean=xs.reduce((a,b)=>a+b)/xs.length
  return xs.reduce((a,b)=>a+(b-mean)**2,0)/(xs.length-1)
}
export function validateIndexMonths(rows){
  return Array.isArray(rows)&&rows.length>0&&rows.length<1000&&rows.every((x,i)=>
    monthPattern.test(x?.month)&&(!i||serial(x.month)===serial(rows[i-1].month)+1)&&
    validReturn(x.kospi)&&validReturn(x.kosdaq)&&
    [x.momentum,x.lowVol].every(v=>v===null||v===x.kospi||v===x.kosdaq||v===(x.kospi+x.kosdaq)/2))
}
export function indexMonths(data,today){
  const a=data?.series?.['코스피'],b=data?.series?.['코스닥']
  if(!/^aiksd-public-1\.[12]$/.test(data?.license?.id)||!a?.rows?.length||!b?.rows?.length||
    ![a,b].every(x=>x.n===x.rows.length&&x.first===x.rows[0][0]&&x.last===x.rows.at(-1)[0])||a.n!==b.n)return []
  const ends=[]
  let date=''
  for(let i=0;i<a.n;i++){
    const [d,p]=a.rows[i],[e,q]=b.rows[i]
    const iso=String(d).replace(/^(\d{4})(\d\d)(\d\d)$/,'$1-$2-$3')
    if(d!==e||iso<=date||iso>today||!Number.isFinite(Date.parse(iso))||new Date(iso).toISOString().slice(0,10)!==iso||
       ![p,q].every(x=>Number.isFinite(x)&&x>0))return []
    date=iso
    const month=iso.slice(0,7)
    if(ends.at(-1)?.month===month)ends.pop()
    ends.push({month,p,q,date})
  }
  // Only close a month once the following trading month has actually started in both feeds.
  ends.pop()
  const rows=[]
  for(let i=1;i<ends.length;i++){
    const prev=ends[i-1],cur=ends[i]
    if(serial(cur.month)!==serial(prev.month)+1||[prev,cur].some(x=>+x.date.slice(-2)<22))return []
    const kospi=cur.p/prev.p-1,kosdaq=cur.q/prev.q-1
    const choose=(n,score)=>{
      if(rows.length<n)return null
      const prior=rows.slice(-n)
      const diff=score(prior.map(x=>x.kospi))-score(prior.map(x=>x.kosdaq))
      return Math.abs(diff)<1e-12?(kospi+kosdaq)/2:diff>0?kospi:kosdaq
    }
    rows.push({month:cur.month,kospi,kosdaq,momentum:choose(6,compound),lowVol:choose(12,x=>-variance(x))})
  }
  return validateIndexMonths(rows)?rows:[]
}
