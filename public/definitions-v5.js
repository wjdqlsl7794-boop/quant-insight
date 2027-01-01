const prices='한국주식데이터 · 금융위원회 공공데이터포털'
const disclosures='Open DART 연결재무제표 · dartlab 가공 · 2026년 3분기'
const basic='일별 적격군 상하위 20% 또는 선택 방식 · 원지표 누락 제외'
const long='고정 200종목 연구 · 252일 중 유효 수익률 95% 이상 · 가격 단절 제외'
const finance='종목별 최종 필요 접수일 다음 날부터 · 금융·보험, 부동산, 미분류 제외 · 필수 지표 완전 관측'
const def=(name,en,meaning,formula,window,direction,rule=basic,source=prices)=>({name,en,meaning,formula,window,direction,rule,source})
export const definitions=Object.freeze({
 momentum:def('단기 강세','1M Momentum','최근 한 달의 상대적 상승 지속','∏(1 + 일간 등락률) − 1','21거래일','높을수록 강세'),
 weak:def('단기 약세','1M Weakness','한 달간 상대적으로 부진한 종목군. 시장 전체가 오르면 이 군도 양수일 수 있음','21일 일간 등락률 복리의 하위군. 약세 자체는 매수군 수익률','21거래일','낮은 수익률에 높은 선호 점수'),
 reversal:def('단기 반전','Short-term Reversal','최근 부진 종목의 반등을 측정','약세군 수익률 − 강세군 수익률','21거래일','약세 매수 · 강세 매도'),
 midTrend:def('중기 모멘텀','6−1M Momentum','최근 한 달의 반전을 제외한 중기 방향','P(t−21) ÷ P(t−126) − 1','105거래일','높은 쪽',long),
 longTrend:def('장기 모멘텀','12−1M Momentum','직전 한 달을 제외한 장기 방향','P(t−21) ÷ P(t−252) − 1','231거래일','높은 쪽',long),
 lowVol:def('저변동성','Low Volatility','개별 종목의 전체 가격 위험','일간 수익률 표본 표준편차 × √252. 63·126일은 보조','252거래일','낮은 쪽',long),
 lowBeta:def('저베타','Low Beta','시장 움직임에 대한 민감도','동일 관측일 종목·KOSPI 공분산 ÷ KOSPI 분산','252거래일','낮은 쪽',long),
 liquid:def('고유동성','Liquidity','거래 규모를 감안한 주식 회전','일별 거래대금 ÷ 당일 시총의 산술평균','20거래일','높은 쪽'),
 small:def('소형주','Size','시가총액에 따른 규모 차이','신호일 시가총액. 시장 규모군 필터는 유형별 시총 3등분','신호일','작은 쪽'),
 value:def('가치','Value','시장가격 대비 지분과 순이익','[Z(지배주주지분/시총) + Z(지배순익/시총)] ÷ 2','최근 분기 · 순익 4분기','높은 쪽',finance+' · 적자와 우선주 병존 추정 발행사 제외',disclosures+' · '+prices),
 growth:def('성장','Growth','매출과 본업 이익의 동반 증가','[Z(매출 YoY) + Z(영업이익 YoY)] ÷ 2','최근 4분기 vs 전년 4분기','높은 쪽',finance+' · 전기·당기 영업흑자',disclosures),
 quality:def('퀄리티','Quality','자본 효율·영업 채산성·현금 창출력','평균 Z(지배순익/평균 지배지분, 영업이익률, 영업현금흐름/평균 자산)','최근 4분기','높은 쪽',finance,disclosures),
 investment:def('보수적 투자','Conservative Investment','자산 확장 속도','−(총자산 ÷ 전년 동기 총자산 − 1)','전년 동기 대비','자산 증가율이 낮은 쪽',finance,disclosures),
 strength:def('재무건전성','Financial Strength','자기자본 대비 부채 부담','−(부채총계 ÷ 자본총계)','최근 분기','부채비율이 낮은 쪽',finance,disclosures),
 composite:def('멀티팩터','Composite','가치·성장·퀄리티·강세 결합','4개 선호 Z 가중합. 초기 각 25%, 합계 100%','최근 4분기 · 21거래일','높은 쪽',finance+' · 네 신호 동시 유효',disclosures+' · '+prices),
 dividend:def('고배당','High Dividend','후행 현금배당 대비 가격','연간 주당배당금 ÷ 가격','최근 12개월','높은 쪽','검증된 후행 배당 이력 부족 · 미가동','공시 및 배당락 대조 필요')
})
export const financialCredit='<a href="https://huggingface.co/datasets/eddmpython/dartlab-data">dartlab · 금융감독원 Open DART</a> / <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a> · QuantPort 연결계정 가공'
