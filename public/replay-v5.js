import {weighting} from './basket-v8.js'
import {loadPrices,loadHistory} from './price-cache.js'
import {buildTape} from './stock-engine.js'
import {readRoute,routeLink} from './route-v5.js'
import {definitionsV6 as definitions,financialV6} from './screen-v6.js'
import {financialCredit} from './definitions-v5.js'
import {safe,percent,signed} from './terminal-chart.js'
import {replay} from './replay-engine-v5.js'
const target=document.querySelector('#v5Replay')
const q=readRoute()
if(q.factor&&location.search.includes('factor=')&&!location.search.includes('mode=')){
 const title=definitions[q.factor].name+' · '+(!q.sector||q.sector==='ALL'?'전체 업종':q.sector)
 const p={...q,scope:q.scope||(q.sector&&q.sector!=='ALL'?'sector':'market'),w:q.w||'vw',cut:q.cut||'base'}
 const cuts={all:'전체 적격군 매수',top20:'상위 20개',top30:'상위 30개',top50:'상위 50개',bottom10:'하위 10개 매수',bottom20:'하위 20개 매수',long10:'매수 10개',long20:'상위 20% 매수',top10:'매수·매도 각 10개',base:'상하위 20%',quintiles:'5분위 Q1 − Q5'}
 target.innerHTML=`<div class="d5"><section class="d5panel"><div class="d5head"><div><small>SCREEN REPLAY　 /　조건 전달</small>
 <h2>${safe(title)}</h2></div><a href="${safe(routeLink('/stocks.html#v5-stock',p))}">종목 조건 변경 ↗</a></div>
 <p class="d5fine">${safe(p.date||'최근 종가')} · ${safe(p.market||'ALL')} · ${safe(weighting[p.w])} · ${cuts[p.cut]} · ${p.scope==='sector'&&p.sector&&p.sector!=='ALL'?'업종 내 재선정':'시장 전체 순위 · 업종은 표시 조건이며 검증은 전체 바스켓'} · 신호일마다 재선정 → 다음 거래일 종가 체결 → 그 다음 거래일부터 손익. 국면은 사후 설명에만 사용합니다.</p>
 <form class="d5filters" style="margin:14px 0"><label>최근 <select name="days"><option value="5">5일</option><option value="1">1일</option><option value="8">8일</option></select></label>
 <label>재조정 <select name="cadence"><option value="1">매일</option><option value="5">5거래일</option></select></label>
 ${[['cost','편도 bp',5],['slip','슬리피지 bp',2],['loan','연 대차료 %',3]].map(([k,label,v])=>`<label>${label}<input name="${k}" type="number" required min="0" max="${k==='cost'?95:100}" step="0.1" value="${v}"></label>`).join('')}
 <button>조건 재현</button></form><div id="replayResult" role="status"></div><p class="d5fine">현금 0% · 매수 전용은 코스피 대비, 롱숏은 매수·매도 각 100%로 현금 대비. 초기 매매와 리밸런싱 비용 포함, 종료일 청산·세금·배당 제외. 실제 대차·상장폐지 정산 미검증. 짧은 연구 표본이며 아래 기존 6개 전략과 별개입니다. ${financialCredit}</p></section></div>`
 const result=target.querySelector('#replayResult')
 const form=target.querySelector('form')
 async function run(event){
  event?.preventDefault()
  const s=Object.fromEntries([...new FormData(form)].map(([k,v])=>[k,Number(v)]))
  result.textContent='시점별 적격 종목과 체결 경로를 확인하고 있습니다.'
  try{
   const [prices,,f]=await Promise.all([loadPrices(),loadHistory(),fetch('/api/history?financials=1',{credentials:'omit',signal:AbortSignal.timeout(25000)}).then(r=>r.ok?r.json():null).catch(()=>null)])
   if(financialV6(q.factor)&&(!f?.rows||f.stale))throw Error('정정 공시 원장 확인 필요')
   const tape=buildTape(prices.days)
   const options={...p,financials:f?.rows||[]}
   const {summary:a,rows}=replay(tape,options,s)
   const higher=replay(tape,options,{...s,cost:Math.min(100,s.cost+5)}).summary
   result.innerHTML=`<h3>누적 ${percent(a.total)}　·　초과 ${signed(100*a.excess)}%p　·　MDD ${percent(a.mdd)}　·　편도 5bp 추가 시 ${percent(higher.total)}</h3>
   <div class="d5Scroll"><table aria-label="스크리닝 검증 결과"><thead><tr><th>신호일</th><th>체결 기준</th><th>손익일</th><th>보유 수</th><th>회전율</th><th>비용</th><th>비용 전</th><th>순수익률</th><th>기준</th></tr></thead><tbody>
   ${rows.map(r=>`<tr><td>${r.signal||'보유'}</td><td>${r.fill}</td><td>${r.date}</td><td>${r.positions.length}</td><td>${percent(r.turnover)}</td><td>${(r.expense*10000).toFixed(2)}bp</td><td>${percent(r.gross)}</td><td>${percent(r.r)}</td><td>${percent(r.bm)}</td></tr>`).join('')}</tbody></table></div>
   <details><summary>종목별 일일 비중과 기여도</summary><div class="d5Scroll"><table aria-label="종목별 기여도"><thead><tr><th>손익일</th><th>종목코드</th><th>선정 업종</th><th>점수</th><th>비중</th><th>기여도</th></tr></thead><tbody>${rows.flatMap(r=>r.positions.map(x=>`<tr><td>${r.date}</td><td>${safe(x.code)}</td><td>${safe(x.sector)}</td><td>${signed(x.score)}</td><td>${percent(x.weight)}</td><td>${signed(x.impact*1e4)}bp</td></tr>`)).join('')}</tbody></table></div></details>`
  }catch(e){result.textContent='산출 보류 · '+e.message+' · 결측을 0으로 대체하거나 종목을 교체하지 않습니다.'}
 }
 form.onsubmit=run
 run()
}
