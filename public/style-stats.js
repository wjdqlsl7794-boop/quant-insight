export const etfs={IVE:'가치',IVW:'성장',IVV:'대형주',IJH:'중형주',IWM:'소형주',MTUM:'모멘텀',VYM:'고배당',SPLV:'저변동',QUAL:'퀄리티',PKW:'바이백',GURU:'구루',SPX:'S&P 500'}
export const styleKey='quantport.styles.ri_us.v1'
export function parseStyle(text){
  const columns=Object.keys(etfs),lines=text.replace(/^\uFEFF/,'').trim().split(/\r?\n/)
  if(lines.shift()!==['date',...columns].join(',')||!lines.length)throw Error('RI_US 변환 파일의 열 순서를 확인하세요.')
  let prev
  return lines.map((line,i)=>{
    const [date,...values]=line.split(','),stamp=Date.parse(date+'-01'),d=new Date(stamp)
    if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(date)||!Number.isFinite(stamp)||stamp>Date.now()+32400000||
        (prev && stamp!==Date.UTC(prev.getUTCFullYear(),prev.getUTCMonth()+1,1)))
      throw Error((i+2)+'행의 월 순서 또는 누락을 확인하세요.')
    if(values.length!==columns.length||values.some(x=>!/^[-+]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(x)||+x<=-1||+x>2))
      throw Error((i+2)+'행의 수익률을 소수로 확인하세요.')
    prev=d
    return {date,...Object.fromEntries(columns.map((code,j)=>[code,+values[j]]))}
  })
}
export function performance(rows,n) {
  return Object.fromEntries(Object.keys(etfs).map(c=>[c,rows.length<n?null:
    Math.expm1(rows.slice(-n).reduce((a,r)=>a+Math.log1p(r[c]),0))]))
}
export function sizeBuckets(stocks){
  const rows=stocks.filter(s=>s.cap>0&&Number.isFinite(s.cap)&&Number.isFinite(s.rate)&&s.rate>-100)
    .map(s=>({r:s.rate/100,base:s.cap/(1+s.rate/100)})).sort((a,b)=>b.base-a.base)
  if(rows.length<3)return []
  return ['대형','중형','소형','전체'].map((name,i)=>{
    const group=i===3?rows:rows.slice(Math.floor(rows.length*i/3),Math.floor(rows.length*(i+1)/3))
    return {name,n:group.length,ew:group.reduce((a,g)=>a+g.r,0)/group.length,
      vw:group.reduce((a,g)=>a+g.base*g.r,0)/group.reduce((a,g)=>a+g.base,0),
      breadth:group.filter(g=>g.r>0).length/group.length}
  })
}
