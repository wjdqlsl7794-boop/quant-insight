import {referenceNote} from './session-basis.js'
import {dailyLab,quintiles,baskets,pairs,schedule,pathSeries,legacyWindows,legacyPath,correlation} from './factor-lab10.js'
import {factorsV9,definitionsV6} from './screen-v6.js'
import {weighting} from './basket-v8.js'
import {sectorGroups} from './sector-map.js'
import {buildTape} from './stock-engine.js'
import {loadPrices,loadHistory} from './price-cache.js'
import {initial} from './initial-edition.js'
import {koreaModel} from './kr-model.js'
import {revisedHistory,phases} from './backtest-engine.js'
import {safe,percent,tone} from './terminal-chart.js'

const root=document.querySelector('#lab10')
const ok=Number.isFinite,pct=x=>ok(x)?percent(x):'N/A',num=x=>ok(x)?x.toFixed(3):'N/A'
const avg=a=>a.length&&a.every(ok)?a.reduce((s,v)=>s+v,0)/a.length:null
const compound=a=>a.every(ok)?a.reduce((s,v)=>s*(1+v),1)-1:null
const select=(k,title,items,current)=>`<label>${title}<select name="${k}">${Object.entries(items).map(([v,t])=>`<option value="${safe(v)}" ${v===current?'selected':''}>${safe(t)}</option>`).join('')}</select></label>`
const field=(k,title,x,max=100)=>`<label>${title}<input name="${k}" type="number" min="0" max="${max}" required value="${x}" step="any" inputmode="decimal"></label>`
const note=s=>`<p>${s}</p>`
const details=(title,s)=>`<details><summary>${title}</summary>${s}</details>`
const heat=x=>`<span class="${tone(x)}" style="background:color-mix(in srgb,currentColor ${ok(x)?Math.min(22,Math.abs(x)*120):0}%,transparent)">${pct(x)}</span>`
const grid=(title,cols,data)=>`<div class="scroll reportGrid"><table aria-label="${safe(title)}" data-sortable><thead><tr>${cols.map(k=>`<th>${k}</th>`).join('')}</tr></thead><tbody>${data.map(a=>`<tr>${a.map(x=>`<td>${x}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`
const cards=data=>`<div class="labMetrics">${data.map(([k,v])=>`<div>${k}<b>${v}</b></div>`).join('')}</div>`
const panels=(...a)=>`<div class="labCharts">${a.join('')}</div>`
const hues=['var(--accent)','#21b596','#e0a43c','#bc83eb','#e06c86']
function chart(title,rows,series,fmt=pct){
  const lines=Object.entries(series).map(([name,values],i)=>({name,values,color:hues[i]})).filter(l=>l.values.some(ok))
  if(!lines.length)return ''
  const all=lines.flatMap(l=>l.values).filter(ok)
  const lo=Math.min(0,...all),hi=Math.max(0,...all)
  const x=i=>rows.length===1?290:74+444*i/(rows.length-1),y=v=>18+136*(hi-v)/(hi-lo||1)
  const svg=lines.map(({name,values,color})=>{
    let d='',dots=''
    values.forEach((v,i)=>{
      if(!ok(v))return
      d+=(ok(values[i-1])?'L':'M')+x(i)+','+y(v)
      dots+=`<circle cx="${x(i)}" cy="${y(v)}" r="${rows.length>42?1.7:3}" fill="${color}"><title>${safe(rows[i].date)} · ${name} ${fmt(v)}</title></circle>`
    })
    return `<path stroke="${color}" stroke-width="2" fill="none" d="${d}"/>${dots}`
  }).join('')
  return `<figure><figcaption>${title}</figcaption><div>${lines.map(l=>`<span style="--swatch:${l.color}">${l.name}</span>`).join('')}</div>
    <svg role="img" aria-label="${title}" viewBox="0 0 536 192">${[hi,(hi+lo)/2,lo].filter((v,i,a)=>i===a.indexOf(v)).map(v=>`<path stroke="var(--line)" d="M74 ${y(v)}h444"/><text x="68" y="${y(v)+4}" text-anchor="end">${fmt(v)}</text>`).join('')}
    <path stroke="var(--quiet)" stroke-dasharray="4 5" d="M74 ${y(0)}h444"/>${svg}
    <text x="74" y="181">${safe(rows[0].date)}</text><text x="518" y="181" text-anchor="end">${safe(rows.at(-1).date)}</text></svg></figure>`
}
function performance(path,pair,monthly){
  const {rows,stats:s}=path,pts=pathSeries(rows,monthly),prop=k=>pts.map(x=>x[k])
  const bm=pair?'중립 기준 0%':'KOSPI'
  return cards([['누적 '+(monthly?'비용 전':'비용 후'),pct(s.total)],['MDD',pct(s.mdd)],['상승 비율',pct(s.hit)],
    ...monthly?[['월평균',pct(avg(rows.map(r=>r.r)))],['월평균 초과',pct(avg(rows.map(r=>r.r-r.bm)))]]:[['비용 전',pct(s.grossReturn)],['비용 영향',pct(-s.costEffect)],['거래회전율 합',pct(s.turnover)]]])+
    panels(chart('누적 성과',rows,{'전략':prop('level'),[bm]:prop('bm')}),
      chart('위험과 상대 성과',rows,{'고점 대비 낙폭':prop('dd'),...(!pair?{'KOSPI 대비 누적 차이':prop('active')}:{})}),
      pair?chart('기간별 손익 분해',rows,{'롱':rows.map(r=>r.long),'숏 기여':rows.map(r=>r.short),'스프레드':rows.map(r=>r.gross)}):'',
      monthly?chart('최근 12개월',rows,{'수익률':prop('rolling')}):chart('회전율과 집중도',rows,{'거래회전율':rows.map(r=>r.turnover),'단일 최대 절대 비중':rows.map(r=>r.largest)}),
      monthly?chart('최근 12개월 위험조정 성과',rows,{Sharpe:prop('sharpe'),IR:prop('ir')},num):'')+
    grid('위험조정 성과',['관측','비교 기준','초과','CAGR','연 변동성','Sharpe','Sortino','IR','추적오차','Calmar','시장 베타'],
      [[s.n,bm,pct(s.excess),pct(s.cagr),pct(s.volatility),num(s.sharpe),num(s.sortino),num(s.ir),pct(s.te),num(s.calmar),num(s.beta)]])+
    note('연환산 지표와 베타는 '+(monthly?'12개월':'252거래일')+' 이상부터 표시합니다. '+(pair?'롱숏 비교 기준과 추가 조달금리는 0%로 가정합니다.':'비교 기준은 같은 기간의 KOSPI 가격수익률입니다.'))
}
function dayForm(tape){
  const days=Object.fromEntries(tape.slice(22).map(x=>[x.date,x.date]))
  const link=new URLSearchParams(location.search).get('factor')
  const factor=factorsV9.includes(link)?link:'finance9'
  return `<form class="labForm">
    ${select('factor','팩터',Object.fromEntries(factorsV9.map(k=>[k,definitionsV6[k].name])),factor)}
    ${select('basket','분석 포트폴리오',baskets,'LS')}
    ${select('from','첫 수익일',days)}${select('to','마지막 수익일',days,tape.at(-1).date)}
    ${select('market','시장',{ALL:'전체',KOSPI:'KOSPI',KOSDAQ:'KOSDAQ'})}
    ${select('sector','순위 산정 단위',{ALL:'시장 전체',...Object.fromEntries(Object.keys(sectorGroups).map(k=>[k,k+' 내부']))})}
    ${select('w','목표 비중',weighting,'ew')}${select('cadence','구성 변경',schedule)}
    ${field('minCap','최소 시총 · 억원',1000,1e8)}${field('minValue','일평균 거래대금 · 억원',10,1e8)}
    ${field('fee','거래비용 · bp',5)}${field('slip','슬리피지 · bp',2)}
    ${field('loan','연 대차료 · %',3)}${field('rf','연 무위험 가정 · %',0)}
    <label class="labConsent"><input type="checkbox" name="legacy">고정 200종목 선정 전 위험 신호 허용 · 생존편향</label>
    <button>다시 계산</button></form>`
}
function bars(title,items){
  const valid=items.filter(([,v])=>ok(v))
  if(!valid.length)return ''
  const max=Math.max(1e-8,...valid.map(([,v])=>Math.abs(v)))
  return '<figure class="labBars"><figcaption>'+title+'</figcaption>'+items.map(([k,v])=>{
    const width=ok(v)?Math.abs(v)/max*50:0
    return `<div><span>${safe(k)}</span><i><b style="width:${width}%;${v<0?'right:50%;background:var(--down)':'left:50%'}"></b></i><strong>${pct(v)}</strong></div>`
  }).join('')+'</figure>'
}
function portfolio(path){
  const positions=path.rows.at(-1).positions,group=new Map()
  for(const p of positions){
    const g=group.get(p.sector)||[0,0,0]
    g[p.weight>0?0:1]+=p.weight
    g[2]+=p.impact
    group.set(p.sector,g)
  }
  const exposure=[...group].map(([k,[l,s]])=>[k,l+s]).sort((a,b)=>Math.abs(b[1])-Math.abs(a[1]))
  return details('마지막 수익일 · 업종 노출과 편입 원장',bars('업종 순노출',exposure)+grid('업종 노출',['업종','롱 비중','숏 비중','순노출','기여도'],[...group].map(([k,[l,s,r]])=>[safe(k),pct(l),pct(s),heat(l+s),heat(r)]))+
    grid('편입 원장',['종목','업종','선정 점수','기초 비중','당일 수익','기여도'],positions.map(p=>[safe(p.name)+' · '+safe(p.code),safe(p.sector),num(p.score),pct(p.weight),pct(p.r),heat(p.impact)])))
}
function dailyView(z,key){
  const {paths,signals,cfg}=z,d=definitionsV6[cfg.factor],path=paths[key],pair=['LS','SN'].includes(key)
  const basis=path.rows.flatMap(r=>r.positions.map(p=>referenceNote(p.code,r.date)).filter(Boolean))
  const annual=signals.length>=252
  const has=quintiles.filter(k=>paths[k].stats)
  const qs=Object.fromEntries(has.map(k=>[k,pathSeries(paths[k].rows).map(p=>p.level)]))
  return `<h3>${safe(d.name)} · ${baskets[key]} · ${signals.length}거래일</h3>`+
    note(safe(d.formula)+'　/　'+safe(d.source)+'　/　'+safe(cfg.sector==='ALL'?cfg.market:cfg.sector))+
    (z.legacy?'<p class="caution">고정군 선정 이전의 사후 연구입니다. 생존편향이 있어 당시 거래 가능 성과로 사용할 수 없습니다.</p>':'')+
    note('D등급 · 단기 연구. 공시가 확인된 권리락·배당락은 거래소 기준가로 제공 등락률을 검산합니다. 실제 배당 수령·공매도 수익을 보장하지 않습니다.')+
    (basis.length?details('기준가 대조 · '+basis.length+'건',note(basis.map(safe).join(' / '))):'')+
    (path.stats?performance(path,pair,false)+portfolio(path)+
      details('일자별 체결과 비용',grid('일별 손익',['구성 신호일','기초 종가일','수익일','재선정','종목 수','롱','숏 기여','회전율','비용 합','대차료 포함분','순수익'],
        path.rows.map(r=>[r.signal,r.fill,r.date,r.rebalance?'예':'유지',r.positions.length,pct(r.long),pct(r.short),pct(r.turnover),pct(r.expense),pct(r.borrow),heat(r.r)]))):
      `<p class="caution">선택 전략 산출 보류 · ${safe(path.error)}. 아래에서 동일 기간의 다른 경로와 유효 관측을 확인하세요.</p>`)+
    '<h3>신호 검증 · 다음 거래일 종가 체결 후 하루</h3>'+
    cards([['평균 Pearson IC',num(z.ic)],['평균 Rank IC',num(z.rankIC)],['IC 양수 비율',pct(z.positive)],['ICIR',num(z.icir)],['분위 단조성',pct(z.monotonic)]])+
    panels(chart('일별 IC',signals,{Pearson:signals.map(x=>x.ic),Spearman:signals.map(x=>x.rankIC),'5일 평균':signals.map(x=>x.rolling)},num),
      chart('분위별 누적 순수익률',signals,qs),
      bars(annual?'분위별 CAGR':'분위별 기간 수익률 · 연환산 보류',quintiles.map(k=>[k,paths[k].stats?.[annual?'cagr':'total']])))+
    note('매일 전체 유효군의 선호점수와 후속 수익률을 비교합니다. 거래 미확인 종목은 IC 표본에서 빠지며, 편입 시 전략 경로 전체를 보류합니다. ICIR은 유효 21일 이상에서 평균 ÷ 표본 표준편차입니다. 단조성은 순수익률이 인접 하위 분위 이상인 구간 비율입니다.')+
    details('일별 신호 적격군과 IC',grid('일별 IC',['신호일','체결일','관측일','적격 수','유효 수','IC','Rank IC','5일 평균'],signals.map(x=>[x.signal,x.fill,x.date,x.n,x.observed,num(x.ic),num(x.rankIC),num(x.rolling)])))+
    '<h3>같은 기간 포트폴리오 비교</h3>'+
    grid('공통 기간',['전략','종목 수 · 마지막','비용 전','비용 후','MDD','비용 영향','회전율 합','경로 검증'],Object.entries(paths).map(([k,p])=>[baskets[k],p.rows.at(-1)?.positions.length??'N/A',pct(p.stats?.grossReturn),heat(p.stats?.total),pct(p.stats?.mdd),pct(-p.stats?.costEffect),pct(p.stats?.turnover),safe(p.error||'전체 관측')]))+
    details('재현 조건 및 한계',note('신호일 종가로 적격군과 순위를 확정합니다. 다음 거래일 종가에 체결하고 그 다음 수익일부터 반영합니다. 첫 선정 후 새 주·월·분기·반기 첫 신호일에 재선정합니다. 롱 100%, 롱숏은 매일 롱 100%와 숏 100%로 재조정하며 총노출 200%, 순노출 0%입니다. 비용은 최초 편입과 일일 노출 복원을 포함한 절대 매매비중 합계에 적용하고 대차료는 달력 일수 기준입니다. 최종 청산비용은 제외합니다. 보통주 후보 중 20일 유효 거래 비율 95% 이상인 종목을 사용합니다.')+
      note('업종 중립은 종목 10개 이상인 업종마다 시장 점수 상하위 20%를 정수 내림해 선택하고 업종마다 같은 예산을 배정합니다. 상한은 재선정 시 각 업종·방향 안에서 적용합니다. 재선정 사이 업종 비중은 변동합니다. 점수 가중은 Q5와 숏에서 선호 방향을 반전합니다.')+
      note('미확인 대차, 배당, 상장폐지 정산금, 공시 원본 빈티지와 기업행동 이력에 제약이 있습니다. 공시 기반 자료는 알려진 접수 시점 이후에만 허용하며, 확인되지 않은 추정치·배당 팩터는 제외합니다.'))
}


function historyView(data,selected,id,leg){
  const {windows,common}=data
  const intervals=windows[selected]
  if(!intervals?.length)return note('연속된 두 바스켓 수익률이 없습니다.')
  const path=legacyPath(intervals[id],initial.market.indexMonths,leg)
  const {rows}=path,keys=Object.keys(pairs),names=keys.map(k=>pairs[k][1])
  const labels=new Map(revisedHistory(koreaModel(initial.macro).series).map(r=>[r.month,r.kalman]))
  const calendar=new Map()
  for(const row of rows){
    const yr=row.date.slice(0,4)
    if(!calendar.has(yr))calendar.set(yr,Array(12).fill(null))
    calendar.get(yr)[+row.date.slice(5)-1]=row.r
  }
  const keysToValues=k=>common.map(r=>r[k])
  const title=k=>pairs[k][1]
  return `<form class="labForm">
    ${select('pair','고정군 가격 신호',Object.fromEntries(keys.map(k=>[k,title(k)])),selected)}
    ${select('leg','분석 바스켓',{spread:'상위 − 하위',long:'상위 20% 보유',bottom:'하위 20% 보유'},leg)}
    ${select('segment','연속 보유 구간',Object.fromEntries(intervals.map((w,i)=>[i,w[0].month+' – '+w.at(-1).month+' · '+w.length+'개월'])),String(id))}
    </form>`+
    note('신호는 두 달 전 말일, 편입은 전월 말일, 수익은 당월 말일까지의 동일가중 가격 성과입니다. 연속 관측만 복리로 누적합니다. 구성 원장이 없어 거래비용·대차료·IC·중간 분위는 미산출이며 무위험 가정은 0%입니다.')+
    performance(path,leg==='spread',true)+
    '<h3>월간 및 연간 수익률</h3>'+
    grid('해당 구간의 달력 수익률',['연도',...Array.from({length:12},(_,i)=>(i+1)+'월'),'전체 연도'],[...calendar].map(([year,a])=>[year,...a.map(heat),heat(compound(a))]))+
    '<h3>한국 국면별 월평균 · 같은 달 사후 분석</h3>'+
    grid('국면별 월간 분석',['국면','관측 수','절대수익','비교 기준 대비','상승 비율'],Object.entries(phases).map(([k,v])=>{
      const a=rows.filter(r=>labels.get(r.date)===k)
      return [v,a.length,heat(avg(a.map(x=>x.r))),heat(avg(a.map(x=>x.r-x.bm))),pct(avg(a.map(x=>+(x.r>0))))]
    }))+
    note('한국 칼만 모형의 개정치가 확인된 달만 집계합니다. 매매 신호에 사용하지 않습니다.')+
    details('월별 신호·체결·보유 성과',grid('월별 손익',['신호일','체결일','수익월','방향별 종목 수','상위','하위 보유','전략','KOSPI'],rows.map(x=>[safe(x.signal),safe(x.fill),safe(x.date),x.n,pct(x.long),pct(-x.short),heat(x.r),pct(x.market)])))+
    '<h3>다섯 롱숏 팩터의 상관계수 · 공통 '+common.length+'개월</h3>'+
    grid('공통 월간 상관관계',['가격 신호',...names],keys.map(k=>[title(k),...keys.map(j=>num(correlation(keysToValues(k),keysToValues(j))))]))+
    note('구간 선택과 별개로 모든 팩터의 양방향 수익이 있는 달을 사용합니다. 각 월 스프레드는 상위 보유 수익률에서 하위 보유 수익률을 뺀 값입니다.')+
    grid('전체 표본 범위',['가격 신호','최초','최종','유효 월','연속 구간 수','최장 개월'],keys.map(k=>{
      const all=windows[k].flat().map(x=>x.month).sort()
      return [title(k),safe(all[0]),safe(all.at(-1)),all.length,windows[k].length,windows[k][0]?.length??0]
    }))
}
let generation=0
root.innerHTML=`<section class="termCard"><div class="labHead"><div><h2>팩터 백테스트</h2>
  <p>일별 종목 신호와 월간 고정군 연구를 분리해 검증합니다.</p></div><div>
  <button type="button" data-lab="daily" aria-expanded="false">일별 팩터 검증</button>
  <button type="button" data-lab="months" aria-expanded="false">장기 가격 연구</button></div></div>
  <div id="lab10Body"></div></section>`
const body=root.querySelector('#lab10Body')
const tabs=[...root.querySelectorAll('[data-lab]')]
async function openPanel(tab){
  const token=++generation,open=tab.getAttribute('aria-expanded')==='false'
  tabs.forEach(b=>b.setAttribute('aria-expanded',String(b===tab&&open)))
  body.replaceChildren()
  if(!open)return
  body.innerHTML='<p role="status">공개 관측 자료와 기준일을 확인하고 있습니다.</p>'
  if(tab.dataset.lab==='months'){
    const {study,stale}=await loadHistory()
    if(token!==generation)return
    const data=legacyWindows(study)
    const render=(k,id,leg)=>{
      body.innerHTML=`<p class="caution">생존편향 포함 · ${safe(study.selectedOn)}에 선정한 ${safe(study.universe)}종목 고정군의 사후 연구입니다. ${stale?'저장된 관측본을 표시합니다.':''}</p>`+historyView(data,k,id,leg)
      const form=body.querySelector('form')
      if(form)form.onchange=e=>{
        const {pair,segment,leg}=form.elements
        render(pair.value,e.target===pair?0:Number(segment.value),leg.value)
      }
    }
    render('lowBeta',0,'spread')
    return
  }
  const [p,h,f]=await Promise.all([loadPrices(),loadHistory(),fetch('/api/history?financials=1',{credentials:'omit',signal:AbortSignal.timeout(25000)}).then(r=>r.ok?r.json():null).catch(()=>null)])
  if(token!==generation)return
  const tape=buildTape(p.days)
  if(tape.length<=22)throw Error('공개 가격 이력 부족')
  body.innerHTML=note('가격 '+safe(tape[0].date)+' – '+safe(tape.at(-1).date)+' · 첫 22거래일은 준비 기간 · 한국주식데이터 · 금융위원회 · Open DART'+(h.stale||p.stale?' · 저장된 관측본':'')+' · 대차 가능 여부 미확인 연구')+
    dayForm(tape)+'<div class="labOutput" aria-live="polite"></div>'
  const form=body.querySelector('form'),out=body.querySelector('.labOutput')
  function run(){
    const options=Object.fromEntries(new FormData(form))
    for(const k of ['fee','slip','loan','rf','minCap','minValue'])options[k]=Number(options[k])
    options.minCap*=1e8
    options.minValue*=1e8
    options.legacy=options.legacy==='on'
    try{out.innerHTML=dailyView(dailyLab(tape,f,options),options.basket)}
    catch(e){out.textContent=e.message}
  }
  form.onsubmit=e=>{e.preventDefault();run()}
  form.oninput=()=>{out.textContent='조건이 변경되었습니다. 다시 계산을 눌러 결과를 확인하세요.'}
  run()
}
for(const tab of tabs)tab.onclick=()=>openPanel(tab).catch(()=>{body.textContent='공개 표본을 확인할 수 없습니다. 잠시 후 다시 시도하세요.'})
