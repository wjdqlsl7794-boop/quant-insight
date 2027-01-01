# ETF 비교 및 공급원 상태

**14개 운용사 상품 자료를 12개 전략 유형에 연결했다.** 상품의 전략 설명과 상장일·연 총보수를 비교할 수 있다. 공개 시세 검증은 보류했다. 자료 확인 시각은 2027-01-01 KST 기준이다. 개별 총보수는 각 행에 기록한 자료 시점의 공시값으로, 기타 비용·매매 비용과 구분한다.

## 조회 결과와 필요한 승인

| 경로 | V5 감사 시점 | V6 조치 |
|---|---|---|
| [KRX 증권상품 ETF 일별매매정보](https://openapi.krx.co.kr/contents/OPP/USES/service/OPPUSES003_S2.cmd?BO_ID=nrEpCLaZpoLCTzPUMxuF) | 2026-12-30 기준 Render 로그 5건에서 KOSPI 53, KOSDAQ 39, KRX 40, ETF 0-AUTH | 6c99ed0 운영본에서 종가와 NAV 각각 1,205개, 4개 기간 모두 유효한 가격수익률 및 NAV 수익률 각각 1,018개. 기존 소유자 세션에서만 /api/styles 조회. 개별 상품의 거래량·순자산·기초지수 종가 전수 검증은 미완이다. |
| [금융위원회 증권상품시세정보](https://www.data.go.kr/data/15094806/openapi.do) | 공식 Swagger 명세 확인. 키 없는 실제 호출은 HTTP 401, SERVICE_KEY_IS_NULL, 코드 20 | 공개 재사용을 위한 독립 어댑터를 추가했다. 개인 KRX 키와 분리한다. 승인 키로 정상 데이터 수신·검산 전까지 공개 실측 수익률 수는 0개다. |
| 운용사 상품 안내 | 기존 이름 추정 분류 | 상품 코드·기초지수·선정 개념을 대조한 관리 목록이다. 구성 종목, 가격, 지수 수준, 분배금 이력의 일괄 전재는 하지 않는다. |

### 관리자 수집 복구

10f077c의 ETF=0-UPSTREAM은 61b45c5에서 기초지수명 IDX_IND_NM 검증 단계로 좁혀졌다. 원문과 키는 기록하지 않아 정확한 거부 문자열은 확인 불가다. 6c99ed0은 이 조건을 어긴 해당 일자·종목만 격리한다. 2025-12-30, 2026-06-30, 09-30, 11-30, 12-30 각 1행이 격리됐다. 같은 상품 1개가 반복됐는지, 서로 다른 5개인지는 집계만으로 확인할 수 없다. 중복·코드·가격 검증과 전체 행 거부 시 실패 처리를 유지한다.

[ETF 화면](https://quantport.vercel.app/etf.html)의 관리자 비교는 로그인 후 선택한 상품의 코드·이름이 일치하고 상장일 이후인 경우에만 계산한다. 공개 단면에서 이동한 경우 12월 29일 선택일과 30일 관리자 기준일이 달라 비교를 보류한다. 직접 진입 시 관리자용 최신일을 사용하도록 설계했다. 설정 반영 후에도 관리자 조회는 ACCESS_SETUP으로 차단돼 로그인 이후 화면은 검증하지 못했다. 서버 전체 수신 수와 상품목록 14개의 일치 여부는 별개다. 관리자 원자료를 공개 연구나 장기 국면 성과로 전환하지 않았다.

### 별도 공개 경로

공개 가격을 연결하려면 공공데이터포털의 **금융위원회_증권상품시세정보** 데이터셋 15094806에서 ETF시세 작업 `getETFPriceInfo_V3`의 활용 승인을 확인해야 한다. 기존 Render에 동일 포털 키가 있으면 그 계정에 이 API의 승인 여부부터 확인한다. 별도 권한이 없을 때만 해당 항목을 신청하고, 소유자가 포털 키를 서버 환경변수 `DATA_GO_KR_KEY`에 설정한다. 일반 주식시세·지수시세·KRX ETF 승인과 구별한다. 포털 안내는 개발계정 10,000건, 일 1회 갱신, 다음 영업일 13시 이후 공개, 공공누리 제1유형 출처표시 조건이다. 장마감일 당일 데이터로 간주하지 않는다. [KRX의 이관 공지](https://openapi.krx.co.kr/)도 함께 확인한다.

기존 KRX 조회는 [관리자 로그인](https://quantport.vercel.app/admin) 후 [스타일의 KRX·ETF](https://quantport.vercel.app/styles.html#kr) 또는 [ETF 비교](https://quantport.vercel.app/etf.html)의 관리자 비교에서 수행한다. 키 발급·이용 신청만으로 [제3자 제공 범위](https://openapi.krx.co.kr/contents/OPP/INFO/OPPINFO002.jsp)를 넓히지 않는다. 개인 계정의 KRX 시세는 공개 응답, 공개 캐시, 원장 및 브라우저 저장소에 기록하지 않는다.

## 상품별 판정

각 상품 링크에서 코드와 상장일, 기초지수 및 설명을 대조했다. TIGER 세 후보는 2026년 12월 운용사 페이지에서 확인했다. KODEX 두 후보는 2026년 [월 분배 공지](https://m.samsungfund.com/etf/lounge/notice-view.do?no=81497), [2025년 명칭 변경](https://m.samsungfund.com/etf/lounge/notice-view.do?no=67734), [2026년 고배당주 산출기준 변경](https://www.samsungfund.com/etf/lounge/notice-view.do?no=75473)과 각 상품 자료를 사용했다. 오늘의 거래 가능 여부와 최종 상장 유지 상태는 거래소 원장으로 추가 대조해야 한다. 동일한 지수로 간주하거나 매매 가능하다고 확정하지 않는다.

| 운용사 자료 | 종목코드 | 분류 | 상장일 | 기초지수 | 연 총보수 | 자료 기준월 |
|---|---|---|---|---|---:|---|
| [TIGER 우량가치](https://investments.miraeasset.com/tigeretf/ko/product/search/detail/index.do?ksdFund=KR7227570009) | 227570 | 멀티팩터 | 2015-09-23 | FnGuide 퀄리티밸류 | 0.40% | 2026-12 |
| [TIGER 모멘텀](https://investments.miraeasset.com/tigeretf/ko/product/search/detail/index.do?ksdFund=KR7147970008) | 147970 | 모멘텀 | 2011-10-26 | FnGuide 모멘텀 | 0.29% | 2026-12 |
| [TIGER 로우볼](https://investments.miraeasset.com/tigeretf/ko/product/search/detail/index.do?ksdFund=KR7174350009) | 174350 | 저변동성 | 2013-06-20 | FnGuide Low Vol | 0.40% | 2026-12 |
| [KODEX 고배당주](https://www.samsungfund.com/etf/product/view.do?id=2ETF96) | 279530 | 고배당 | 2017-10-17 | FnGuide 고배당 Plus | 0.30% | 2026-12 |
| [KODEX 가치주](https://www.samsungfund.com/etf/product/view.do?id=2ETF87) | 275290 | 가치 | 2017-07-11 | MSCI Korea IMI Enhanced Value Capped | 0.30% | 2026-12 |
| [TIGER 200](https://investments.miraeasset.com/tigeretf/ko/product/search/detail/index.do?ksdFund=KR7102110004) | 102110 | 시장 대표 | 2008-04-03 | 코스피 200 | 0.05% | 2026-12 |
| [TIGER 코리아TOP10](https://investments.miraeasset.com/tigeretf/ko/product/search/detail/index.do?ksdFund=KR7292150000) | 292150 | 대형주 | 2018-03-30 | FnGuide TOP10 | 0.15% | 2026-12 |
| [TIGER 코스피중형주](https://investments.miraeasset.com/tigeretf/ko/product/search/detail/index.do?ksdFund=KR7277650008) | 277650 | 중소형주 | 2017-08-31 | 코스피 중형주 | 0.29% | 2026-12 |
| [KODEX 성장주](https://www.samsungfund.com/etf/product/view.do?id=2ETFB8) | 325010 | 성장 | 2019-05-31 | FnGuide 성장 | 0.30% | 2026-12 |
| [KODEX 우량주](https://www.samsungfund.com/etf/product/view.do?id=2ETF86) | 275300 | 퀄리티 | 2017-07-11 | MSCI Korea IMI Quality Capped | 0.30% | 2026-12 |
| [TIGER 반도체](https://investments.miraeasset.com/tigeretf/ko/product/search/detail/index.do?ksdFund=KR7091230003) | 091230 | 섹터 | 2006-06-27 | KRX 반도체 | 0.46% | 2026-12 |
| [TIGER 헬스케어](https://investments.miraeasset.com/tigeretf/ko/product/search/detail/index.do?ksdFund=KR7143860005) | 143860 | 섹터 | 2011-07-18 | KRX 헬스케어 | 0.40% | 2026-12 |
| [TIGER 미디어컨텐츠](https://investments.miraeasset.com/tigeretf/ko/product/search/detail/index.do?ksdFund=KR7228810008) | 228810 | 테마 | 2015-10-07 | WISE 미디어컨텐츠 | 0.50% | 2026-12 |
| [TIGER K방산&우주](https://investments.miraeasset.com/tigeretf/ko/product/search/detail/index.do?ksdFund=KR7463250001) | 463250 | 테마 | 2023-07-25 | iSelect K방산&우주 | 0.45% | 2026-12 |

275300은 [과거 공시](https://m.samsungfund.com/sheet/20260206/2ETF86_20260131.pdf)에서 투자목적과 기초지수 표의 Enhanced 표기가 달라 2026-12-30 운용사 상품 페이지의 기준명을 채택했다. 전체 상품의 외부 벤치마크명은 운용사 공시를 식별하기 위한 명칭이다. 해당 벤더의 API, 수익률 또는 종목 구성을 별도로 취득하지 않았다.

- 227570은 가치와 안정성의 복합, 275290은 재무가격 관련 지표형이다. 147970은 가격 외 실적과 거래량을 포함하며 QP의 가격 모멘텀과 차이가 있다.
- 174350은 변동성이 낮은 40개 종목에 변동성 역수로 배분한다. 저베타로 분류하지 않는다. 279530은 시장 예상 배당을 활용하는 외부 상품으로 후행 배당을 사용하려는 QP 지수와 구분한다.
- 스타일 또는 업종 연관성을 허용한 목록에서 최대 5개를 선택한다. 제약·의약품에 연결된 헬스케어는 인접 영역까지 포함한다. 업종 일치가 팩터 일치까지 보장하지 않는다. 매핑이 없으면 빈 결과를 보여준다.

## 수집과 성과 검증 범위

1. [공개 서버](../etf-feed.mjs)는 `https://apis.data.go.kr/1160100/GetSecuritiesProductInfoService_V3/getETFPriceInfo_V3`를 사용한다. 14개 코드만 요청하고 첫 건의 인증을 확인한 뒤 최대 2개씩 처리한다. 초기 450일력일, 이후 14일력일 중첩 갱신이다. 정상 재조회 간격은 1시간, 실패는 5분부터 최대 1시간, 인증·한도는 6시간 대기한다. 종목코드·상품명·ISIN·날짜·상장일·중복·누락을 대조한다. 모든 상품의 최신일 일치 후 메모리의 정상본을 교체한다. 일시 장애 시 이전 정상본을 지연 표시하고 권한 거절 시 폐기한다. 프로세스 재시작 후 재조회하며 장기 저장소는 구축 전이다.
2. [시장가격과 NAV](../public/etf-v6.js)는 독립적으로 복리 계산한다. 거래가 없거나 종가와 공시 등락률의 차이가 0.1%p를 넘는 경우 또는 하루 변동 폭이 30.5%를 넘는 경우 경로를 중단한다. 가격이 검증되지 않은 날 NAV로 매매 수익률을 대체하지 않는다. 가격 단절 검사는 분할·합병 원장 전체를 대체할 수 없다. 순자산은 시가총액과 별도다.
3. 공개 일별 자료는 1·5·21·63·126·252거래일로 집계한다. KRX 관리자 표는 거래소 지수와 같은 달력 월 기준이다. 괴리율은 종가/NAV − 1, 초과수익률은 같은 시작일과 종료일의 KOSPI 누적수익률 차이다. 공통 단면은 최대 30거래일이다. IR과 변동성·Sharpe는 일별 표본 60개부터 계산한다. IR의 실제 KOSPI 일별 표본은 현재 부족하다. Sharpe는 사용자가 연간 무위험금리 가정을 지정한 때만 등가 일간 금리로 변환해 계산한다.
4. 국면별 평균은 한국 공개 원지수의 해당 월과 전월 말·당월 말의 관측값을 대조한다. 다음 달 첫 거래가 확인된 월만 사용한다. QP와의 단순 상관은 같은 기준일·종료일의 5개 이상 연속 수익률로 계산한다. 기초지수 공식 추적오차, 분배금 재투자 성과, ETF 순환 전략, 3·5년 성과는 자료 부족으로 보류한다.
5. [ETF 점검](../tests/etf-v6.test.mjs) 10건과 기존 [KRX 회귀검사](../tests/style-feed.test.mjs) 18건을 함께 실행해 모두 통과했다. 시험용 입력은 공개 화면에 들어가지 않는다. 테스트 통과는 계정 승인이나 실측 성과 검증의 증거로 사용하지 않는다.
