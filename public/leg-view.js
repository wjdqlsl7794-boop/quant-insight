import {verifyLegs} from './leg-data.js'
import {buckets,sideNames,breakdown,cumulative} from './rotation.js'
import {node,head,group,grid,nameCell,pct,cell,tint,factor,link} from './research.js'
const spreads=['SMB','HML','RMW','CMA','MOM']
const num=Number.isFinite
function quantile(row,code,q,w){return row[code]?.['Q'+q]?.[w]}
export function drilldown(root,source,pair,w,n){
  const p=source?.portfolio?.rows,q=source?.quintile?.rows
  const original=pair?.[w]?.at(-1)?.date
  if(!p||!original){
    const note=node('p','구성 파일을 가져오면 매수·매도 수익률과 5분위 성과를 비교할 수 있습니다.　','fine pad')
    note.append(link('/styles.html#files','국내 분석 자료 가져오기 →'))
    root.replaceChildren(note)
    return
  }
  let audit
  try{audit=verifyLegs(p,pair)}
  catch{root.replaceChildren(node('p','구성 포트폴리오와 월별 팩터의 기준일 또는 값이 다릅니다. 같은 시점의 파일로 갱신하세요.','pad fine'));return}
  if(p.at(-1).date!==original){
    root.replaceChildren(node('p','구성 '+p.at(-1).date+' · 팩터 '+original+'  /  기준일이 일치할 때만 분해합니다.','pad fine'))
    return
  }
  const records=spreads.map(c=>({c,...breakdown(p,c,w,n)}))
  const panel=node('section','','panel'),detail=node('section','','panel')
  const rows=records.sort((a,b)=>(b.ls??-Infinity)-(a.ls??-Infinity)).map(v=>{
    const [l,s]=sideNames[v.c]
    let reason='표본 부족'
    if(num(v.ls))reason=v.long>v.short?v.short<0&&v.long<0?'매도군 하락폭 우위':v.short<0?'매수 상승 · 매도 하락':'매수군 강세':
      v.long===v.short?'동률':v.short>0&&v.long>0?'매도군 강세':v.short>0?'매수 하락 · 매도 상승':'매수군 하락폭 우위'
    return [nameCell(factor[v.c],v.c),l,cell(v.long),s,cell(v.short),cell(v.ls,'%',2.6),reason]
  })
  panel.append(head('롱숏 수익의 원천',node('span',n+'M  ·  '+(w==='vw'?'시가총액가중':'동일가중')+'  /  '+original,'fine')),
    grid('매수 및 매도 포트폴리오',['팩터','매수군','매수군 수익','매도군','매도군 수익','롱숏 복리','두 집단 비교'],rows,5),
    node('p','매도군도 보유했을 때의 수익률입니다. 롱숏은 매월 매수군 수익에서 매도군 수익을 뺀 뒤 복리로 연결합니다. 양쪽의 누적 수익률 차이와 다를 수 있습니다. 월별 원본 '+audit.count.toLocaleString('ko-KR')+'건 대조 완료.','fine pad'))
  root.replaceChildren(panel,detail)
  if(!q||q.at(-1).date!==original){
    detail.append(node('p','월별 5분위 원본을 같은 기준일로 가져오면 분위별 수익률을 볼 수 있습니다.','fine pad'));return
  }
  let key='HML'
  function draw(){
    const control=group(spreads.map(k=>[k,factor[k]]),key,k=>{key=k;draw()},'분석할 팩터')
    const [low,high]=buckets[key]
    const obs=q.slice(-n).map(r=>({date:r.date,...Object.fromEntries([1,2,3,4,5].map(i=>[i,quantile(r,key,i,w)]))}))
    const ret=[1,2,3,4,5].map(i=>cumulative(obs,i,n))
    const scale=Math.max(...ret.filter(num).map(Math.abs),.001)
    const bars=node('div','','quintiles')
    ret.forEach((v,i)=>{
      const box=node('div'),track=node('div','','qtrack'),bar=node('i')
      const text=i===0?low:i===4?high:''
      const count=q.at(-1)[key]?.['Q'+(i+1)]?.n
      const height=num(v)?Math.abs(v)/scale*47:0
      bar.style.height=height+'%'
      bar.style.bottom=(v<0?50-height:50)+'%'
      bar.style.background=v<0?'var(--down)':'var(--up)'
      track.append(bar)
      box.append(node('b',pct(v),tint(v)),track,node('strong','Q'+(i+1)+' '+text),
        node('small',num(count)?count.toLocaleString('ko-KR')+'종목' :'집계 전'))
      bars.append(box)
    })
    const reverse=['SMB','CMA'].includes(key)
    const series=obs.map(r=>({date:r.date,ls:num(r[1])&&num(r[5])?(r[5]-r[1])*(reverse?-1:1):null}))
    const delta=cumulative(series,'ls',n)
    const strata=[['B','대형주'],['S','소형주']].map(([size,name])=>[name,...[1,2,3].map(i=>{
      const id=size+i,values=p.slice(-n).map(r=>({date:r.date,ret:r[key]?.[id]?.[w]}))
      const td=cell(cumulative(values,'ret',n),'%',1.9)
      const count=p.at(-1)[key]?.[id]?.n
      if(num(count))td.append(node('small',count+'종목'))
      return td
    })])
    const signals=key==='SMB'?['성장주','중립','가치주']:[low,'중립',high]
    const tab=node('div','','bucketTables')
    const right=node('div')
    right.append(node('h3','규모별 구성 수익률'),grid('규모와 특성별 수익률',['규모',...signals],strata))
    const left=node('div')
    left.append(node('h3','5분위  ·  '+(reverse?'Q1 − Q5':'Q5 − Q1')+'  '+pct(delta)),bars)
    tab.append(left,right)
    detail.replaceChildren(head('분위별 성과  ·  '+n+'M',control),tab,
      node('p','5분위는 코스피의 20·40·60·80분위로 나눈 구간입니다. 종목 수는 마지막 관측월 기준입니다. 규모별 표는 대형·소형과 세 신호 구간을 교차합니다. 양 끝 분위의 롱숏과 공식 6팩터의 구성은 다릅니다.','fine pad'))
  }
  draw()
}
