import {koreaModel,KR_MODEL_ID} from './kr-model.js'
import {initial} from './initial-edition.js'
import {kalmanParameters,kalmanDiagnostics,KR_KALMAN_ID,TRAIN_MONTHS,sensitivitySteps} from './kalman.js'
import {stockPairs} from './stock-engine.js'
import {version,defaults,studyLegs,studyWindows} from './backtest-engine.js'
import {slots} from './calendar-engine.js'
import {study as snapshot} from './study-snapshot.js'
import {loadHistory} from './price-cache.js'
import {safe} from './terminal-chart.js'

const $=s=>document.querySelector(s)
import {definitionsV6 as registry} from './screen-v6.js'
import {indexFamily,indexVersion} from './index-v6.js'
import {financialCredit} from './definitions-v5.js'
const topics={dictionary:'V6 정의',regime:'경기국면',style:'스타일·종목',factor:'팩터',metrics:'성과 측정',backtest:'백테스트',version:'버전과 자료',schedule:'자동화'}
const table=(cols,rows)=>'<div class="guideScroll"><table><thead><tr>'+cols.map(s=>'<th>'+safe(s)+'</th>').join('')+'</tr></thead><tbody>'+rows.map(r=>'<tr>'+r.map(x=>'<td>'+safe(x)+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>'
const section=(name,title,note,content)=>'<section class="guideCard" id="'+name+'"><h2>'+title+'</h2><p>'+note+'</p>'+content+'</section>'
const flow=a=>'<div class="guideFlow">'+a.map((x,i)=>'<div><small>0'+(i+1)+'</small>'+x+'</div>').join('')+'</div>'
const fold=(title,body)=>'<details style="margin:14px 0"><summary style="cursor:pointer;font-size:14px"><b>'+title+'</b></summary>'+body+'</details>'
const fmt=n=>Number.isFinite(n)?n.toFixed(3):'N/A'
const params=kalmanParameters()
function methodRegime(kr){
  const latest=kr.series.at(-1),audit=kalmanDiagnostics(kr.series),k=audit.filtered.at(-1)
  const {rmse,rows}=audit.study
  return section('regime','한국 경기국면 산출','원지수 '+KR_MODEL_ID+' · 공개 자료로 구성한 독립 4변수 모형입니다. 선행 EPS는 제외하며 네 변수 중 하나라도 빠지면 가중치를 재배분하지 않습니다.',
    flow(['월별 자료 정렬','36개월 표준화','동일가중 원지수','단방향 칼만 비교','수준과 전월차'])+
    table(['월간 입력','경제적 의미','원천','비중','최근 Z','원지수 기여'],[
      ['한국 OECD CLI','선행 경기 방향','OECD · FRED'],
      ['코스피 월간 수익률','주식시장의 기대 변화','한국주식데이터'],
      ['반도체 수출금액지수 전년비','수출 주기 · 지수 기준','ECOS 403Y001 · 3091AA'],
      ['국고채 3년 − CD 91일','장단기 금리차 (%p)','ECOS']
    ].map((r,i)=>[...r,'25%',fmt(latest?.z[i]),fmt(latest?.contributions[i])]))+
    '<p>관측월을 포함한 36개월 평균을 뺀 뒤 모집단 표준편차로 나눕니다. 각 Z의 ¼을 합친 원지수는 <b>'+fmt(latest?.level)+'</b>입니다. 기여도는 원지수만 설명합니다. 반도체 지수의 전년비와 통관 수출액 증가율은 집계 기준이 다를 수 있습니다.</p>'+
    table(['판정','회복','확장','후퇴','수축'],[['수준','음수','양수','양수','음수'],['전월차','양수','양수','음수','음수']])+
    '<p>동일 모델의 전월 수준을 현재 수준에서 뺍니다. 첫 월·결측 직후 또는 수준이나 전월차가 0인 경우 미분류합니다. 최신 금융시장 관측만으로 월간 판정을 바꾸지 않습니다.</p>'+
    '<h3>한국 칼만 · V6 기본 화면 · '+KR_KALMAN_ID+'</h3><p>현재 필터 수준 <b>'+fmt(k?.level)+'</b> · 전월차 <b>'+fmt(k?.delta)+'</b> · 원지수와 '+audit.common+'개월 중 '+audit.matched+'개월 일치. 공표 당시 자료가 부족해 실전 운용 우위는 확인되지 않았습니다. 원지수는 비교용으로 유지합니다.</p>'+
    fold('필터 산식과 순차 검증 결과',
      '<p>상태는 직전 수준과 상태 오차의 합이고 원지수는 상태와 관측 오차의 합입니다. 연속 구간마다 원지수로 초기화합니다. 반감기 h = '+params.halfLife+'개월, K = 1 − 0.5^(1/h), R = 1, P₀ = K, Q/R = K² ÷ (1 − K) = '+params.Q.toFixed(5)+'입니다. P′ = P + Q, K = P′ ÷ (P′ + R), 새 수준 = 직전 수준 + K × (원지수 − 직전 수준), P = (1 − K)P′입니다.</p>'+
      '<p>평가 전에 확인한 원지수만 사용해 '+sensitivitySteps.join('·')+'개월 반감기를 비교합니다. 연속 '+TRAIN_MONTHS+'개월부터 다음 달 원지수를 예측합니다. 최초 학습, 누적, 최근 '+TRAIN_MONTHS+'개월 방식은 과거 제곱오차 합이 가장 작은 반감기를 선택합니다. 최근 창의 '+(TRAIN_MONTHS-1)+'개 오차는 파라미터 선택에만 쓰고 필터 상태는 이어갑니다.</p>'+
      table(['개정치 예측 '+rows.length+'개월','직전 원지수','고정','최초 학습','누적','최근 창'],[['RMSE',...['raw','fixed','initial','expanding','rolling'].map(k=>fmt(rmse[k]))],['MAE',...Object.keys(rmse).map(k=>fmt(audit.study.mae[k]))]])+
      '<p>오차가 작을수록 다음 원지수에 가깝습니다. 자산 수익률은 최적화에 사용하지 않습니다. 자료 개정으로 과거 판정이 달라질 수 있습니다.</p>')+
    fold('미국 보조지표 · US_PUBLIC_KALMAN_V1','<p>FRED 월별 36개월 Z를 5개 블록에 20%씩 배분합니다. 산업생산·비농업고용 전년비의 Z 평균, 10년−2년 금리차, 5년 기대인플레이션, 10년 실질금리와 NFCI의 역방향입니다. 누적 모집단 분산으로 R = max(차분 분산, 원지수 분산 × 0.1, 10⁻⁶), Q = max(0.05R, 10⁻⁷), P₀ = R을 씁니다. 한국 종목과 전략은 한국 국면을 사용합니다.</p>')+
    '<a href="/regime.html">국면 비교와 개정 이력 보기 →</a>')
}
function methodStocks(data,study){
  const definitions={small:'전일 시가총액',momentum:'20일 등락률 복리',weak:'20일 등락률 복리 하위 20% 매수 − 상위 20% 매도',lowVol:'20일 일간 모집단 표준편차',lowBeta:'동일가중 시장 대비 20일 기울기',liquid:'일별 거래대금 ÷ 시총의 20일 평균'}
  const coverage=Object.entries(studyLegs).map(([studyLeg,name])=>{
    const runs=studyWindows(data.market.indexMonths,{mode:'index',method:'study',studyLeg},study.rows)
    const best=runs[0]
    return [name,runs.flat().length+'개월',runs.length+'개',best?best[0]+' ~ '+best.at(-1)+' · '+best.length+'개월':'공통 표본 부족']
  })
  return section('style','V4 비교용 · 가격 스타일과 편입군','한국주식데이터 · 금융위원회 공공데이터포털. 전일 확정군마다 동일가중 또는 전일 시총가중을 적용하고 매일 다시 산출합니다.',
    table(['스타일','점수 정의','기본 선정','페어 매수','페어 매도'],Object.entries(stockPairs).map(([k,x])=>[x.name,definitions[k],k==='small'?'상·중·하 3분위':'양끝 20%',x.long,x.short]))+
    '<p>전체·코스피·코스닥별로 점수와 순위를 다시 계산합니다. V6에서는 5분위와 상·하위 10종목 전략을 구분합니다. 양쪽 각각 최대 10개 종목은 점수 순위 기준 발췌입니다. 전체 비중을 유지하며 누락 시 나머지 종목에 재배분하지 않습니다.</p>'+
    fold('순위·집중도·공시와 보조 시세','<p>원점수 백분위는 동점 구간의 중간값입니다. 전일 및 5거래일 전 순위와 비교해 상승을 양수로 표시합니다. 종목별 당일 초과수익률은 코스피를 차감합니다. 비중 상위 10개 집중도는 큰 비중의 합이며 유효 종목 수는 1 ÷ Σ비중²입니다.</p><p>5·21·63거래일 복리 등락률은 온전한 표본만 집계합니다. 상세 보조 종가는 기준 변경, 비정상 가격 또는 14일 초과 공백 후 구간에서만 63·126·252일 수익률을 구합니다. 비수정 가격입니다. DART 공시는 접수일이 신호일보다 앞선 자료 중 최근 결산기와 최근 접수를 우선합니다. 보조 시세와 재무는 편입 신호에 쓰지 않습니다.</p>')+
    '<h3>고정 표본 연구 · '+safe(study.version)+'</h3><p>'+safe(study.selectedOn)+' 시총 상위 '+safe(study.universe)+'개를 과거에 고정한 연구로 생존편향이 있습니다. 신호 시점의 종목군을 복원한 장기 운용 성과로 해석할 수 없습니다. 집계 기간은 '+safe(study.from)+' ~ '+safe(study.through)+'이며 연속 구간은 바스켓마다 다릅니다.</p>'+
    fold('월별 바스켓 산식과 실제 연속 표본','<p>t−2 월말 신호로 상·하위 20%를 선정해 t−1 월말 동일가중으로 편입하고 t 월말까지 보유합니다. 20일 강세·변동성·코스피 대비 베타와 63일 강세, 최근 21일을 제외한 252일 강세를 사용합니다. 미확인 가격 단절·누락이 있으면 해당 바스켓의 월수익률을 제외합니다. 월별 비수정 종가 기준이며 종목 교체 비용은 제외합니다.</p>'+
      table(['바스켓','유효 표본','연속 구간','최장 구간'],coverage))+
    '<a href="/stocks.html">구성 종목 확인 →</a>')
}
function methodFactors(){
  return section('factor','자체 롱숏과 공식 팩터','자체 페어는 각 방향 100%씩의 연구용 스프레드입니다. 동월 분석에는 거래비용·대차료·담보 이자를 적용하지 않습니다.',
    table(['비교군','수익률 정의','관측 조건'],[
      ['일별 종목 페어','매수군 수익률 − 매도군 수익률을 일별 복리 연결','실제 시총 또는 동일가중 · 단기 반전은 강세의 반대 방향'],
      ['고정 표본 페어','양쪽 바스켓의 월수익률 차이','같은 달 양쪽 모두 유효 · 동일가중만 사용'],
      ['시장지수 페어','코스닥 − 코스피 또는 선택 시장 − 반대 시장','직전 6개월 복리 강세 또는 12개월 저변동 · 동률은 차이 0']
    ])+
    '<p>공개 지수의 국면별 실현 성과는 전월까지의 관측으로 선택한 시장을 비교합니다. 백테스트에는 신호와 체결 사이에 한 관측 기간을 추가로 둡니다. 재무지표는 공시 시점별 이력과 구성 검증을 마치기 전까지 참고 자료로만 사용합니다.</p>'+
    fold('KoreaFactors · 기기 보관 자료의 방향과 접근 범위',
      table(['계열','매수','매도·차감'],[
        ['MKT-RF · 시장 초과','시장','무위험수익률'],['SMB · 규모','소형','대형'],
        ['HML · 가치','높은 장부가/시가','낮은 장부가/시가'],['RMW · 수익성','높은 수익성','낮은 수익성'],
        ['CMA · 투자','보수적 투자','공격적 투자'],['MOM · 모멘텀','과거 강세','과거 약세']
      ])+'<p>공식 계열은 이 기기에 이미 저장된 자료만 읽습니다. 자동 수집과 공개 배포는 보류했습니다. 자체 가격 바스켓은 공식 팩터와 분리합니다.</p><a href="https://www.koreafactors.com/methodology.html" rel="noreferrer">공식 방법론 ↗</a>')+
    '<a href="/factors.html">롱숏 수익률 비교 →</a>')
}
function methodMetrics(){
  return section('metrics','성과 측정','월간은 연 12회, 일간 백테스트는 252회로 환산합니다. 아래 표의 σ는 표본 표준편차, A는 연간 관측 수입니다.',
    table(['지표','산식','적용 기준'],[
      ['절대수익률','같은 국면 월수익률의 산술평균','한 구간의 누적은 ∏(1 + r) − 1'],
      ['초과수익률','평균(r − BM)','같은 달 벤치마크 · 누적은 각 복리 성과의 차이'],
      ['샤프','평균(r − RF) ÷ σ(r − RF) × √A','동월 스타일은 RF 공통월 · 자기금융 스프레드는 0 기준'],
      ['IR','평균(r − BM) ÷ σ(r − BM) × √A','동월 스프레드는 시장 차감과 IR 제외'],
      ['최대낙폭','최솟값(자산 ÷ 전고점 − 1)','초기 1 포함 · 연속 국면별 최악과 평균 분리'],
      ['상승·초과 확률','양수 관측 수 ÷ 유효 관측 수','절대 또는 초과 수익률이 0이면 미달'],
      ['평균 표준오차','σ(r) ÷ √n','관측 간 자기상관 미조정']
    ])+
    '<p>국면별 성과표는 최신 개정 국면과 같은 달 실현 수익률을 연결합니다. 1개월짜리 국면이나 결측이 있는 구간은 낙폭 집계에서 제외합니다. V6에서 표본 12개월 미만은 표본 부족, 12~35개월은 제한적 연구, 36개월 이상은 상대적으로 충분으로 구분합니다. 표본 수는 통계적 유의성을 보장하지 않습니다.</p>'+
    fold('백테스트의 연율 지표와 기여도',
      table(['지표','산식'],[
        ['CAGR','최종 자산배수 ^ (A ÷ n) − 1'],['변동성 · 추적오차','σ(r) × √A · σ(r − BM) × √A'],
        ['소르티노','평균(r − RF) × √A ÷ √평균[min(0, r − RF)²]'],
        ['칼마','CAGR ÷ |최대낙폭|'],['회전율','거래 절댓값 합 ÷ 거래 전 자산 · 초기 진입과 양 방향 합산'],
        ['종목 기여도','누적 시 각 기초 자산배수 × 보유 비중 × 수익률을 합산 · 매도 비중은 음수']
      ])+'<p>백테스트는 1년 미만의 연율 지표를 생략합니다. 분모가 0인 비율도 계산하지 않습니다. 합성 전략의 사후 분해는 신호일 후보군의 점수에 당일 수익률을 회귀하고 보유 노출을 곱해 상수·특성·잔차로 나눕니다. 결측이나 선형 종속이 있으면 해당 분해를 보류합니다.</p>'))
}
function methodBacktest(){
  return section('backtest','전략 검증 · '+version,'종목 모드는 한 거래일, 지수·국면 모드는 한 달이 한 단계입니다. 당일 손익을 설명하는 종목 탭과 매매 시점이 다릅니다.',
    flow(['t−2 신호 확정','t−1 종가 체결','비용 차감','t 손익 반영','비중 변동 반영'])+
    table(['전략','편입 규칙'],[
      ['지수 배분','고정 비중 · 6개월 강세 · 12개월 저변동 · 코스피 70%와 강세 시장 30% · 순차 검증 · 고정 표본'],
      ['종목 포트폴리오','선택 종목 동일·시총·직접 가중 · 직접 입력은 합계 100%'],
      ['스타일','신호일 거래대금 한도 초과 종목 중 선택 지표 상위군'],
      ['멀티팩터','완전 관측 종목의 횡단면 Z 가중합 · ±3 절단 후 재표준화와 로그 시총 중립화 선택'],
      ['한국 국면 배분','코스피·코스닥, 강세·저변동 시장 또는 고정 표본의 강세·저변동 바스켓 배합'],
      ['롱숏 페어','동일 점수 양끝 매수·매도 · 기본 총 노출 200%, 순 노출 0% · 차입 가정']
    ])+
    '<h3>신호가 사용 가능한 시점</h3><p>개정치 연구는 관측월 m의 한국 국면을 m+2월 말에 선택해 m+3월 말에 체결하고 m+4월 수익률을 반영합니다. 임의 지연을 둔 사후 실험이므로 실제 공표 당시 성과로 해석할 수 없습니다.</p>'+
    '<p>최초 관측 방식은 신호월 직전 두 달 안에 시스템이 처음 확인한 판정 중 가장 최근 월만 사용합니다. 공식 최초 발표일과 다를 수 있으며, 확인 이력과 후속 수익률이 없으면 실행하지 않습니다.</p>'+
    fold('매매 규칙 · 거래비용 · 벤치마크',
      '<p>기본 비교 기준은 코스피이며 롱숏은 현금입니다. 기본 편도 비용 '+defaults.fee+'bp에 매수 '+defaults.buy+'bp, 매도 '+defaults.sell+'bp의 슬리피지를 더합니다. 거래 후 목표 비중을 맞추기 위해 비용 차감 후 자산을 반복 계산합니다. 대차료는 매도 노출 × 연 '+(defaults.borrow*100)+'% × 경과일 ÷ 365이며 현금 이자는 잔여 매수 여력에만 적용합니다. 기본 현금·무위험 이율은 연 '+defaults.rf*100+'%입니다.</p>'+
      '<p>종목 전략의 기본 재조정은 매주, 월간 자료는 매월입니다. 최초 체결 뒤 주기가 바뀌는 첫 관측 종가에 거래합니다. 스타일·합성·페어는 기본 거래대금 '+defaults.liquidity+'억 원 초과, 한쪽 상위 또는 하위 '+(defaults.quantile*100)+'% 안에서 최대 '+defaults.count+'종목을 선택합니다. 상한을 넘는 비중은 잔여 종목에 비례 재배분하며 직접 가중이 상한을 넘으면 중단합니다.</p>'+
      '<p>낙폭 한도에 도달하면 다음 관측 종가의 손익과 청산 비용을 반영해 현금화합니다. 종료일 강제 청산은 없습니다. 보유 수익률이나 거래 가능 시세가 누락되면 중단합니다. 배당과 세금, 업종 제약, 실제 대차 가능성, 지수 추적 비용과 상장폐지 정산은 검증 범위 밖입니다.</p>')+
    fold('순차 검증 · 결과 재현','<p>24개월 학습에서 50 대 50·강세·저변동 중 비용 차감 후 누적 1위를 선정합니다. 다음 12개월 검증에서 동일가중보다 낮으면 동일가중으로 복귀합니다. 이후 한 달 뒤 체결하고 6개월씩 평가하며 마지막 구간은 더 짧을 수 있습니다. 분석 결과에는 실행 ID, 설정, 주문·보유 기록과 수익률 경로가 포함됩니다. 재현에는 같은 데이터 판본이 필요합니다.</p>')+
    '<a href="/backtest.html">전략 검증 실행 →</a>')
}
function methodVersion(data,study,ledger){
  return section('version','버전과 자료 접근','미공표 월은 보간하지 않습니다. 개인 보유 자료는 기기에 두고 공개 집계와 분리합니다.',
    table(['버전','상태','정의'],[
      ['KR_PUBLIC_REGIME_V1','보관','종전 수출 통계 기준'],[KR_MODEL_ID,'비교 · 산식 고정','ECOS 반도체 수출금액지수 적용'],
      [KR_KALMAN_ID,'V6 기본 · 연구','한국 원지수의 단방향 필터'],['US_PUBLIC_KALMAN_V1','보조','미국 5개 블록'],
      [study.version,'연구','현재 시총 기준 고정 표본 · 동일가중'],[version,'연구','현금·비용·국면 시점 분리 및 실행 이력'],
      ['QP_BACKTEST_V1','보관','이전 계산기']
    ])+
    '<p>공개 시세 '+safe(data.market.asOf)+' · 한국주식데이터와 금융위원회 공공데이터포털. 장기 가격 연구는 별도 SQLite에 저장하고 월별 집계만 제공합니다. 공개 집계와 최초 관측 기록은 별도 원장에서 관리합니다. 내부 최초 확인 기록 '+(ledger?.stale||!ledger?'조회 지연':ledger.releases.length+'개월')+' · 외부 판매와 기관 배포에는 공급원별 허가 확인이 필요합니다.</p>'+
    '<a href="/data.html">데이터 공급원 보기 →</a>')+
    section('schedule','자동화 일정','한국시간 기준 예약입니다. 실행 성공, 게시 성공, 신규 관측은 별도로 확인합니다.',
      table(['예정 KST','작업','범위'],slots)+'<p>평일 기준이며 비공개 KRX 오전 수집은 토요일에도 예약합니다. 휴장·공표 지연 시 시세 기준일은 유지될 수 있습니다.</p><a href="/calendar.html">실행 기록 확인 →</a>')
}
function paint(data,study,ledger,fallback){
  const kr=koreaModel(data.macro)
  if(!kr?.series?.length)throw Error('NO_MODEL')
  const view=$('#methodology')
  const open=[...view.querySelectorAll('details')].map(d=>d.open)
  const body='<div class="guideTabs" role="navigation" aria-label="방법론 항목">'+Object.entries(topics).map(([k,v])=>'<a href="#'+k+'">'+v+'</a>').join('')+'</div>'+
    dictionary(data)+methodRegime(kr)+methodStocks(data,study)+methodFactors()+methodMetrics()+methodBacktest()+methodVersion(data,study,ledger)
  view.innerHTML=body
  view.querySelectorAll('details').forEach((d,i)=>{d.open=!!open[i]})
  $('#progress').textContent=(fallback?'보관본':'공개본')+' · 한국 '+kr.series.at(-1).month+' · 시세 '+data.market.asOf
}
let refreshing=false
async function refresh(){
  if(refreshing)return
  refreshing=true
  try{
    const [data,ledger]=await Promise.all([
      fetch('/api/research',{credentials:'omit',signal:AbortSignal.timeout(20000)}).then(r=>r.ok?r.json():null).catch(()=>null),
      loadHistory().catch(()=>null)
    ])
    const current=koreaModel(data?.macro)?.series.at(-1)?.month>=koreaModel(initial.macro).series.at(-1).month&&data.market?.asOf>=initial.market.asOf
    paint(current?data:initial,ledger?.study||snapshot,ledger,!current)
  }catch{paint(initial,snapshot,null,true)}
  finally{refreshing=false}
}
$('#refresh').onclick=refresh
paint(initial,snapshot,null,true)
refresh()
function dictionary(data){
  return section('dictionary','스타일과 팩터 사전','QP_SCREEN_V6  ·  '+data.market.asOf+' 종가 기준. 스타일은 조건별 매수군이고 팩터는 동일 기준의 매수군과 매도군 수익률 차이입니다.',
    flow(['전일 기준 적격성','원지표 산출','선호 Z와 백분위','그룹별 비중','다음 날 기여도'])+
    table(['항목','경제적 의미','산식','측정기간','우수 방향','선정 기준','출처'],Object.values(registry).map(d=>[d.name+' · '+d.en,d.meaning,d.formula,d.window,d.direction,d.rule,d.source]))+
    fold(indexVersion+' · 독자 지수 '+indexFamily.length+'종 정의',
      '<p>기준 1,000 · 기본 월간 · 시장군은 적격 시총 순, 규모군은 종목 수 3등분, 스타일은 Q1입니다. 신호 다음 거래일 종가 체결 후 보유 수익률로 연결합니다. 기준일 시총 비례 또는 동일가중을 선택하며 다음 조정까지 비중은 가격에 따라 변합니다. 공시로 확인된 권리락·주식배당락 당일은 거래소 기준가를 적용하며 현금배당은 제외합니다. 공식 지수·ETF와 구성이 다릅니다.</p>'+
      table(['지수','계열','선정 신호'],indexFamily.map(x=>[x.name,x.group,registry[x.factor]?.name||(x.factor==='dividend'?'확정 배당 보류':'적격 시가총액')]))+
      '<p>ETF의 가격과 NAV를 각각 비교합니다. 기초지수·분배금·공식 편입 원장을 확보하지 못한 경우 총수익과 추적오차는 산출하지 않습니다. <a href="/indices.html">산출 상태</a>　<a href="/etf.html">ETF 출처</a></p>')+
    '<h3>종목 선정과 가중</h3><p>초기 기준은 시가총액 1,000억 원, 20일 평균 거래대금 10억 원, 거래일 비율 95% 이상입니다. 거래대금 0인 신호일, 20일 가격 불변, 기준가격 이상은 제외합니다. 거래소 관리종목 전체 이력과 실제 대차 가능성은 확인되지 않았습니다. 동일가중은 각 1/N, 시총가중은 신호일 시총 비례입니다.</p>'+
    '<p>선호 순위 i(1부터)의 분위는 1 + ⌊5 × (i − 0.5) ÷ N⌋입니다. 시장 모드에서는 순위를 먼저 확정하고 업종으로 필터링합니다. 섹터 모드에서만 업종 내 점수를 다시 계산합니다. 대표 10개는 원래 바스켓 비중을 유지합니다. Top 10 전략은 선택한 10개만 한쪽 합계 100%로 구성합니다. 약세 바스켓만 보유하는 경우와 강세를 동시에 매도하는 반전은 손익이 다릅니다.</p>'+
    '<p>시장 집중도 백분위는 당일 제외 후 (하위 관측 수 + 동점 수 ÷ 2) ÷ 실제 관측 수입니다. 60거래일 미만은 보류합니다. 미래 이익·컨센서스·예상 배당은 별도 권한 확보 전까지 제공하지 않습니다.</p>'+
    '<h3>공시와 가치 평가</h3><p>저PBR은 자기자본, 저PER은 후행 이익 대비 저렴함을 뜻합니다. 성장률은 전년 동기 대비 변화입니다. 연결계정은 누적액 차분으로 독립 분기를 만든 뒤 최근 4분기를 합산합니다. 분기보고서별 원자료, 지배주주 귀속 범위, 정정 접수일, 원화 단위와 재무상태표 등식을 대조합니다. 구성 지표별 하위·상위 1% 경계로 극단값을 제한하고 모집단 Z로 합성합니다. V6는 거래 조건과 필수 지표를 충족한 비금융 적격군에서 성분별 Z를 산출합니다. 가치는 B/P와 E/P를 각 50% 반영합니다. FCF 수익률과 ROA는 참고용이며 EV/EBITDA는 검증 전입니다. 자산과 지분 평균은 전년 동기말과 당기말 평균입니다.</p>'+
    '<p>기간별 누적 공시와 4분기 수치를 구분합니다. 모든 의존 공시가 접수된 다음 날부터 사용하고 최신판에 누락된 정정이 확인되면 보류합니다. 2026년 3분기 파생본은 분기말 5개월 뒤 만료합니다. 당시 원문 이력이 완전하지 않아 시점별로 확정된 매매 신호로 사용하지 않습니다. '+financialCredit+'</p>'+
    '<h3>섹터와 국면 비교</h3><p>섹터는 Open DART 업종코드의 QuantPort 자체 묶음입니다. 각 신호일보다 먼저 관측한 분류를 적용하며 최근 관측 45일 이후에는 사용하지 않습니다. 섹터 익스포저는 시장 전체에서 산출한 선호 Z의 업종별 가중평균입니다. 업종 안에서 고른 상하위 종목의 순위와 구분됩니다.</p>'+
    '<p>홈의 비교 표는 2026년 12월 29일 선정 고정 200개 중 보통주 코드 후보의 월별 탐색 분석으로 생존편향이 있습니다. 전월 마지막 거래일 하루 전 신호를 관측하고 월말 종가에 각 상위 20%를 동일가중 편입합니다. 미수정 종가로 배당·비용 차감 전 가격 성과를 계산하며 가격 단절 이후 구간은 제외합니다. 과거 유동성·시총 자료가 없어 일별 종목 스크리너의 금액 하한은 적용하지 않습니다. 동일 국면 과거 평균은 사후 분석용입니다. 당월 시장과 대조할 때는 월간 확정 국면을 새로 판정하지 않습니다.</p>'+
    '<p>조건 재현은 신호일의 전 종목 시세로 매번 다시 선별한 뒤 다음 거래일 종가에 진입합니다. V4 백테스트와 분리한 단기 연구로 대차·정지·상장폐지 및 체결 가능성을 보장하지 않습니다. 과거 시점에 공개된 국면과 월별 섹터 이력이 부족하여 자동 국면·섹터 전략은 가동하지 않습니다.</p>')
}
