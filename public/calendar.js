import {loadHistory} from './price-cache.js'
const issueName={risk:'장기 위험 지표 보류',sector:'업종 분류 보류',source:'공급원 오류',fred:'FRED 미확인',ecos:'ECOS 미확인',basket:'바스켓 대조 실패',delayed:'시세 지연',publish:'게시 불가',validation:'검증 실패',study:'장기 표본 보류',filings:'공시 갱신 실패'}
function auditTable(runs,events,now){
  const records=runs.filter(r=>r.published&&r.v6)
  const seen=runs.find(r=>r.status==='ok'&&r.published&&r.event==='schedule')
  const next=events.find(r=>r.when>kst(now)&&['07:00','16:15','17:00','18:00','18:45'].includes(r.when.slice(-5)))
  const reason={DATE:'기준일 불일치·기간 부족',UPSTREAM:'공급원 미확인',INVALID:'검증 보류',SETUP:'공공데이터 설정 필요',
    AUTH:'승인 확인 필요',EMPTY:'관측 없음',LIMIT:'조회 한도 도달',STALE:'지연'}
  const caption='최근 정상 예약 게시 '+(seen?kst(seen.finish):'확인 전')+' · 다음 검증 '+(next?.when||'확인 중')+' KST'
  return card('QP 지수와 ETF 대조',safe(caption),records.length?
    table(['작업 종료 KST','예약','시세일','지수 경로','신호 → 진입','Korea 200 EW / VW','ETF 대조','작업 재실행','실행 ID'],
      records.slice(0,12).map(r=>{
        const v=r.v6
        const checked=['CHECKED','PRICE_ONLY'].includes(v.index)
        return [kst(r.finish),r.slot==='manual'?'수동':r.slot,r.asOf,
          checked?Number(v.complete)+' / '+Number(v.count)+(v.index==='PRICE_ONLY'?' · 가격만':''):reason[v.index]||'미확인',
          checked?v.signal+' → '+v.fill:'미확인',
          Array.isArray(v.k200)&&v.k200.length===2&&v.k200.every(Number.isFinite)?v.k200.map(n=>n.toFixed(3)).join(' / '):'보류',
          v.etf==='MATCH'?Number(v.funds)+'개 기준일 일치':reason[v.etf]||'미확인',
          Number.isInteger(+r.attempt)&&+r.attempt>0?(+r.attempt-1)+'회':'미기록',r.id]
      }))+'<p>같은 시세일의 완결된 가격 경로만 셉니다. 지수 기준값은 진입일마다 1,000으로 시작합니다. ETF 대조와 정상본 게시 여부는 별도 판정입니다.</p>'
    :'아직 게시 원장에서 확인된 지수 대조 기록이 없습니다.')
}
function journalTable(book,events,now){
  const {runs,releases,revisions,stale}=book
  const last=releases.at(-1),next=events.find(e=>e.when>kst(now)&&['07:00','16:15','17:00','18:00','18:45'].includes(e.when.slice(-5)))
  const message=(stale?'직전 저장본 또는 이력 조회 지연 · ':'')+
    '내부 최초 확인 '+releases.length+'개월'+(last?' · 최근 '+last.month+' ('+last.released+')':'')+' · 개정 '+(revisions?.length||0)+'건 · 원천의 초판 공표일과 구분합니다.'
  return auditTable(runs,events,now)+card('검증과 게시 이력',safe(message),runs.length?table(
    ['예약 KST','작업 시작','검증 종료','판정','시세 기준일','신규 관측','계산 · 섹터','분류 대조','위험 기준일','게시','문제 수','원인·검증','업종 신규 건수','실행 ID'],
    runs.slice(0,20).map(r=>[r.slot==='manual'?'수동 실행':r.slot,kst(r.start).slice(5),kst(r.finish).slice(5),
      {ok:'검증 통과',partial:'일부 지연',failed:'실패'}[r.status],r.asOf||'독립 점검',
      r.changed==null?'비교 전':r.changed?'갱신':'동일',r.calculated?(r.sectors?Number(r.sectors)+'개 업종 · '+Number(r.mapped)+'종목':'계산 확인'):'기록 없음',
      r.profilePublished?'신규 '+Number(r.profileAdded)+'회 · '+r.profileDate:r.profileCheck==='unchanged'?'변동 없음 · '+r.profileDate:r.profileCheck||'대상 외',r.riskAsOf||'추가 기록 없음',r.published?r.newEdition?'게시':'기존본 확인':'미게시',
      r.issues.length,r.issues.map(i=>issueName[i]||'기록 확인').join(' · ')||(r.pairs?r.pairs+' 조합 확인':'이상 미검출'),Number.isInteger(r.profileAdded)?r.profileAdded:'미기록',r.id]))
    :'아직 확인된 검증 이력이 없습니다.')+
    '<p class="fine">다음 게시 재확인 '+safe(next?.when||'일정 확인 중')+' KST · 신규는 직전 게시 대비 시세일 또는 국면월의 진전입니다. 안정성 평가는 예약 운용 20거래일 이후 별도 실시합니다.</p>'
}
import {kst,schedule,marketDay} from './calendar-engine.js'
import {safe} from './terminal-chart.js'
const $=s=>document.querySelector(s)
const card=(h,s,body)=>'<section class="guideCard"><h2>'+h+'</h2><p>'+s+'</p>'+body+'</section>'
const table=(cols,rows)=>'<div class="guideScroll"><table><thead><tr>'+cols.map(s=>'<th>'+s+'</th>').join('')+'</tr></thead><tbody>'+rows.map(r=>'<tr>'+r.map(x=>'<td>'+safe(x)+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>'
const states={success:'실행 성공',failure:'실패',in_progress:'실행 중',queued:'대기',cancelled:'취소',skipped:'건너뜀',timed_out:'시간 초과',waiting:'승인 대기'}
const market={STALE:'공급 지연',OK:'정상',UPSTREAM:'공급원 응답 오류',MISSING:'자료 누락'}
const metric=(k,v,s)=>'<div><span>'+safe(k)+'</span><strong>'+safe(v)+'</strong><small>'+safe(s)+'</small></div>'
function render(){
  const now=new Date(),{next,today,week,events}=schedule(now),log=logs[0],runs=edition?.runs||[],pub=edition?.published
  const same=pub&&log&&pub.id===log.id&&pub.checkedAt===log.checkedAt&&pub.asOf===log.asOf
  const active=runs.filter(x=>['in_progress','queued','waiting'].includes(x.status))
  $('#progress').textContent=kst(now)+' KST · '+(pending?'기록 조회 중':pub&&log?'실행 기록 조회':'일부 기록 확인 불가')
  const work=events.filter(x=>x.when.startsWith(today))
  $('#calendar').innerHTML='<div class="guideTiles">'+
    metric('다음 예약 · KST',next.when.slice(5),next.name)+
    metric('자동화 기록',active.length?active.length+'건 진행·대기':states[runs[0]?.status]||'기록 미확인',runs.length?'ID '+runs[0].id:'GitHub Actions')+
    metric('공개 시세',pub?.asOf||'확인 중',same?'게시 기록 일치 · '+(market[log.market]||log.market):'게시 기록 대조 필요')+
    metric('한국 국면',log?.krMonth||'확인 중',log?'관측원 '+log.sourceOk+' / '+log.sourceTotal+' 정상':'최근 정상본 조회')+'</div>'+
    '<div class="guideWeek">'+week.map(({date,day,count})=>'<div><b>'+date.slice(5)+' '+day+'</b><span>한국　'+marketDay(date,'KR')+'</span><span>미국　'+marketDay(date,'US')+'</span><em>'+count+'회 예약</em></div>').join('')+'</div>'+
    '<div class="guideSplit">'+card('오늘의 일정','거래소 현지 날짜 기준 · 예약은 휴장일에도 유지',work.length?work.map(({when,name,note})=>'<div class="guideTime '+(when===next.when?'upcoming':'')+'"><b>'+when.slice(-5)+'</b><div>'+name+'<small>'+note+'</small></div><span>'+(when===next.when?'다음':when>kst(now)?'예정':'시각 경과')+'</span></div>').join(''):'오늘은 예약이 없습니다.')+
    '<div>'+card('실제 실행 이력','GitHub Actions · '+(active.length?'진행 또는 대기 '+active.length+'건':'조회 범위에서 진행 중인 작업 '+(runs.length?'없음':'확인 불가')),runs.length?table(['실행 시각 KST','구분','상태','실행 ID'],runs.map(r=>[kst(r.at).slice(5),r.event==='schedule'?'예약':r.event==='workflow_dispatch'?'수동':r.event,states[r.status]||r.status,r.id])):'실행 서버 응답 대기')+
    card('최근 게시 대조',same?'공개본과 검증 기록의 ID·확인 시각·시세 기준일 일치':'각 기록을 별도로 확인하세요.',pub?table(['게시 슬롯','검증 시각 KST','시세 기준일'],[[pub.id,kst(pub.checkedAt),pub.asOf]]):'공개본 확인 불가')+'</div></div>'+
    (journal?journalTable(journal,events,now):'')+
    card('수집 품질과 지연 원인','실행 성공은 신규 자료 수신을 보장하지 않습니다. 공표 전에는 기존 확정 월을 유지합니다.',logs.length?table(['확인 KST','슬롯','시세','기준일','한국 / 미국','정상 공급원','관측 상태'],logs.slice(0,12).map(l=>[kst(l.checkedAt),l.id,market[l.market]||l.market,l.asOf,l.krMonth+' / '+l.usMonth,l.sourceOk+' / '+l.sourceTotal,l.errors?.map(([n,s])=>n+' '+(market[s]||s)).join(' · ')||'기록된 오류 없음'])):'수집 이력 확인 불가')+
    card('운영 범위','한국·미국 월간 자료는 공표 후 검증합니다. 종목 상하위 10개는 화면을 열 때 공개 가격에서 다시 계산합니다.',table(['주기','업무','실행 구분'],[['평일','거시 자료와 한국·미국 국면 확인, 공개 시장 집계','예약 · 규칙 기반'],['주간','스타일 순환과 전략 리밸런싱 검토','연구자 점검'],['월간','새 공통 관측월 및 구간별 성과','자료 반영 후 화면 계산'],['분기','DART 공시 시점·재무 원본 대조','추가 검증 필요'],['주간 예정','FnGuide 컨센서스','권한 확인 후 내부 환경 한정']])+
    '<p>확인된 휴장·개장 변경일과 주말을 표시합니다. 그 외 평일은 거래소 공지를 확인하세요. <a href="https://kind.krx.co.kr/external/2026/12/17/000119/20261216003059/99303.htm">KRX 공지</a> · <a href="https://www.nyse.com/trade/hours-calendars">NYSE 일정</a></p>')
}
let pending=false,edition,logs=[],journal
async function load(){
  if(pending)return
  pending=true
  render()
  const get=url=>fetch(url,{cache:'no-store',signal:AbortSignal.timeout(30000)}).then(r=>r.ok?r.json():null).catch(()=>null)
  const [j,e,d]=await Promise.all([loadHistory().catch(()=>null),get('/api/edition?runs=1'),get('/api/research')])
  pending=false
  journal=j
  edition=e
  logs=d?.logs||[]
  render()
}
$('#refresh').onclick=load
load()
setInterval(()=>{if(!document.hidden)load()},120000)
