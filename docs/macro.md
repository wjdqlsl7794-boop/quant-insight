# 공개 거시 모델 V1

기존 국면 모델의 입력·산식·저장소는 별도로 유지한다. 두 공개 모델은 관측월 순으로만 계산한다. 지표별 과거 발표 당시 값과 발표시각을 모두 복원하지 못해 결과는 **최신 개정 자료 기반 사후 분석**이다. 산출시각과 최근 조회시각을 구분한다. 원천 발표시각 미확인 시 releasedAt은 null이다. 국면의 최초 관측값이나 0 경계에서는 방향을 판정하지 않는다.

## 한국

KR_PUBLIC_REGIME_V1은 아래 4변수 각각의 당월 포함 최근 36개월 모집단 Z를 25%씩 합산한다. 지수의 전월차를 모멘텀으로 사용한다. EPS나 대체 EPS는 없다. 지표가 하나라도 없거나 표준편차가 0이면 해당 월을 산출하지 않는다. 날짜 누락 뒤에는 다시 36개월을 채워야 한다.

| 항목 | 데이터와 변환 |
|---|---|
| 경기 | [OECD](https://data-explorer.oecd.org/) DSD_STES@DF_CLI · KOR.M.LI...AA...H 진폭 조정 월별 수준. 2016년부터 조회한다. SDMX 미수신 시 같은 OECD 정의의 [KORLOLITOAASTSAM](https://fred.stlouisfed.org/series/KORLOLITOAASTSAM)을 FRED에서 조회한다. 두 빈티지를 이어 붙이지 않는다. |
| 주식 | 금융위원회 공공데이터를 제공하는 [한국주식데이터](https://aikstockdata.com/index-history) 코스피 월말 종가의 1개월 가격수익률(%). 2020년부터 확보 가능하다. [ECOS](https://ecos.bok.or.kr/api/) 802Y001/0001000 KOSPI지수와 양쪽 모두 확보된 월의 최종 거래일과 종가를 검산한다. 불일치 월과 해당 월을 분모로 쓰는 다음 달을 제외한다. ECOS 원시 지수는 배포하지 않는다. |
| 수출 | [관세청 15157908](https://www.data.go.kr/data/15157908/openapi.do) 성질별 '반도체' itemUsdAmt01, 천 달러. 월 1일~말일 누계만 사용해 전년 동월비(%) 계산. 10일·20일 누계는 합산하지 않는다. [확정 공표 일정](https://www.customs.go.kr/kcs/na/ntt/selectNttInfo.do?bbsId=2280&mi=10600&nttSn=10141577)에 따라 익월 15일 경과 후부터 반영한다. 개정 가능하며 응답에는 개별 공표·확정 플래그가 없다. MTI 및 HS 합계와 동일하다는 전제를 두지 않는다. 2016년 이후, 데이터포털 활용 신청 후 CUSTOMS_API_KEY 또는 DATA_GO_KR_KEY 필요. |
| 금융 | 한국은행 ECOS·금융투자협회 817Y002/010200000 국고채(3년) − 817Y002/010502000 CD(91일). 연%에서 %p 차감. 두 계열 월말 관측일이 정확히 일치해야 한다. 원천 개별 금리를 저장용 결과에 포함하지 않는다. |

**KR_ECOS_VALUE_INDEX_V1**은 3번째 블록만 한국은행 ECOS 403Y001/3091AA 반도체 수출금액지수(2020=100) 전년비로 바꾼 독립적인 참고 모델이다. 통관 수출액과 정의가 달라 정식 판정으로 대체하지 않는다. 2020년 기준 개편이나 항목명 변경 시 검증을 중단한다.

## 미국

US_PUBLIC_KALMAN_V1은 미국 동부 달력이 끝난 월까지 입력한다. 2015년 이후 자료에서 36개월 후행 모집단 Z를 계산한다. 미국 주가지수의 재배포 권한 확인 전에는 주식 블록을 제외한 아래 5개 블록을 고정 20%씩 사용한다. 원천 6개 입력을 전부 갖춘 달만 계산한다. VIX와 기업채 벤더 지수도 제외한다.

| 블록 | 입력 |
|---|---|
| 실물 | INDPRO 산업생산, PAYEMS 비농업고용 전년비(%)의 개별 Z 평균 |
| 수익률곡선 | DGS10 − DGS2 동일 월말의 미 국채 장단기금리차(%p) |
| 기대인플레이션 | DGS5 − DFII5 동일 월말 5년 BEI(%p). 동일 개념의 10년물을 중복 반영하지 않는다. |
| 실질금리 | DFII10 월말 10년 물가연동 국채금리(%)의 Z에 −1을 곱한다. |
| 금융 여건 | NFCI 주간 지수의 월내 금요일 전체 평균의 Z에 −1을 곱한다. |

원지수 y에서 현재 시점까지의 누적 표본만 사용한다. R은 차분의 모집단분산과 원지수 모집단분산의 10%, 10⁻⁶ 중 최댓값이다. 첫 차분이 없는 시점의 차분 분산은 0을 사용한다. Q는 0.05R과 10⁻⁷ 중 최댓값이다. 초기 상태는 첫 y, 초기 공분산은 첫 R이다. 첫 관측부터 매월 예측 공분산 P* = P + Q, 이득 K = P*/(P* + R), 새 수준 L = 이전 L + K(y − 이전 L), P = (1 − K)P* 순으로 계산한다. 누락 뒤에는 새 연속 구간을 독립적으로 시작한다. 사후 평활은 적용하지 않는다. 마지막 정상 결과에 포함되던 월이 누락되면 정상본을 유지하고 지연으로 표시한다. 수정된 판정과 수준은 최대 최근 500개 변경 기록을 둔다.

한국과 미국 모두 수준·전월차 부호가 각각 (−,+) 회복, (+,+) 확장, (+,−) 후퇴, (−,−) 수축이다. 지표 충족 수는 최근 3개 완료 월 중 관측된 입력 수다. 별도로 실제 공통월 수를 기록한다. 충족 수는 성공 확률을 나타내지 않는다.

## 일간 관측과 이용 조건

월간 모델과 별도로 미국 국채 2·10년, 실질금리 10년, 미 연준 무역가중 달러 DTWEXBGS, 뉴욕 정오 기준 원/달러 DEXKOUS, WTI 현물 DCOILWTICO, 장단기금리차, BEI5 및 DCPF3M − DTB3(3개월 AA 금융 CP와 재정증권 할인금리 차)를 확인한다. 변화는 직전 유효 관측 대비 차이, 1개월은 전월 같은 날(말일 보정) 또는 직전 7일 내 마지막 값 대비 차이다. Z는 최근 유효 252개 수준을 모두 갖췄을 때만 계산한다. 기준일 이후 7일을 초과하면 오래된 관측으로 표시한다. 자료 부족 시 미표시한다.

자료는 OECD, Composite Leading Indicators, [OECD Data Explorer](https://data-explorer.oecd.org/) (조회일은 각 실행의 checkedAt), 한국은행 경제통계시스템, 금융투자협회, 관세청, 금융위원회, 한국주식데이터에서 제공한다. [OECD 이용약관](https://www.oecd.org/en/about/terms-conditions.html)과 [한국주식데이터 비영리 이용조건](https://aikstockdata.com/terms)을 준수한다.

FRED 자료의 원천은 Board of Governors of the Federal Reserve System (US), U.S. Bureau of Labor Statistics, U.S. Energy Information Administration, Federal Reserve Bank of Chicago (NFCI), OECD이다. 출처는 FRED®, Federal Reserve Bank of St. Louis이다. This product uses the FRED® API but is not endorsed or certified by the Federal Reserve Bank of St. Louis. 서비스 이용 시 [FRED® API 이용약관](https://fred.stlouisfed.org/legal/terms/)에 동의한다. FRED 원자료의 캐시·영구 저장을 금지한다. 별도 API 인증키가 없을 때만 FRED의 공식 CSV를 사용한다. 인증 거절이나 호출 제한을 우회하지 않는다.

검증은 `node --test tests/public-macro.test.mjs`로 수행한다.
