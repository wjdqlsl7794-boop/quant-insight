# V6 공급원별 권한과 수신 검증

**공개 연구에 사용한 주식 가격은 한국주식데이터의 비영리 공개본이다.** KRX 지수는 관리자 전용이다. KRX ETF 관리자 조회는 신청 후 정상 수신을 확인했다. 금융위원회 공개 조회는 서버 설정 대기 상태다. 두 인증 체계의 승인과 공개 제공 권한을 각각 확인해야 한다.

2027-01-01 KST 배포 전 운영 응답과 V5 감사 원장을 기준으로 작성했다. 아래 일자는 실제 응답의 관측 범위다. 문서상 제공 시작일과 신청 상태는 구별했다. 미수신의 시작·종료일, 결측률, 수정주가, PIT는 확인 불가다. 호출 한도는 수치가 확인된 경우에만 기재했다. 나머지는 공급사·계정별 한도 미확인이다. 거시 통계와 공시에는 수정주가 구분이 적용되지 않는다. [결측률·표본 수](V6_DATA_COVERAGE_REPORT.md)와 [기존 라이선스 근거](DATA_LICENSE_STATUS.md)를 함께 읽는다.

## 서버에서 확인한 경로

| 공급원 · API 및 엔드포인트 | 접근과 실제 응답 | 최초~최신 · 빈도 · 범위 | 수정·PIT와 사용 제한 | 대체 경로 |
|---|---|---|---|---|
| [한국주식데이터](https://aikstockdata.com/downloads/history) /data/public/quotes.json 및 일별 공개 단면 | 무키, /api/public 및 /api/prices 성공 | 2026-11-17~12-29 일별, 코드 2,680개, 80,196행 | 미수정, 시점별 시장·시총 관측. [AIKSD 1.2](https://aikstockdata.com/licenses/aiksd-public-1.2.txt) 출처 표시·비영리 | 금융위 주식 직접 |
| 같은 경로 s/{code}_history.json 및 market_index_history.json | /api/history 및 /api/research 성공 | 2020-01-02~2026-12-29 일별 KOSPI 1,716일, 고정 200종목 | 미수정, 생존편향, 비영리. 장기 기업행동 미검증 | 금융위 주식·지수 직접 |
| 같은 경로 [earnings.json](https://aikstockdata.com/data/public/earnings.json) | /api/history?financials=1 성공 | 2026-09-02~12-31 접수별 2,232건 | 접수일·정정 대조, 최초 공표시각 미확인. 중계 이용 조건 적용 | Open DART 원문 |
| [Open DART](https://opendart.fss.or.kr/intro/terms.do) /api/list.json | 서버 키로 /api/insights?source=dart 성공 | 2026-12-31 최신 공시 10건, 수시 | 공시 링크와 메타데이터. 원문 대량 재게시 보류 | DART 공시 조회 |
| [dartlab 편집본](https://huggingface.co/datasets/eddmpython/dartlab-data) DART 연결 계정·기업개황 | 파생 재무 및 KSIC 검증 | 2026년 3분기 기준 2,098사, 분기. 12-25 업종본 2,469개 매핑 | 접수일·공표일 제한, 전체 빈티지 미확보. CC BY 4.0 가공 표시 및 원천 조건 적용 | DART 계정·개황 직접 |
| 같은 편집본 gov/prices/date 및 gov/indices/date | V5 로컬 검사만 유지 | 2010-01-04~2026-12-04 일별 3,711개 코드 | 수정·폐지·권리 미확인. KRX 혼재로 서버 반영 금지 | 권리 확인한 일별 원장 |
| [ECOS](https://ecos.bok.or.kr/) /api/StatisticSearch | 서버 키, 독립 조회 3건 및 리서치 4계열 정상 | 2001-01~2026-11 반도체 월별, 2016-01-04~2026-12-31 금리 일별, KOSPI 검산 12-30까지 | 개정치. 원자료 작성기관별 권리 적용, 지수 대조와 파생치 중심 | 금액 통계는 별도 비교 |
| [FRED](https://fred.stlouisfed.org/docs/api/terms_of_use.html) /fred/series/observations | 서버 키, 독립 조회 3건. 리서치 14계열 중 11 정상, 3 지연 | 한국 CLI 2001-01~2026-11 월별. 미국 일·주·월별 2015-01~2026-12-30 내 계열별 상이 | 최신 개정치. 제3자 원천별 권리, 원시 대량 재배포 보류 | OECD, 원 발표기관 |
| [OECD SDMX](https://sdmx.oecd.org/public/rest/data/) OECD.SDD.STES,DSD_STES@DF_CLI | 직접 UPSTREAM, FRED의 KORLOLITOAASTSAM 수신 | 직접 0, 경유 311개월 | [OECD 조건](https://www.oecd.org/en/about/terms-conditions.html) 및 경유 출처 표시. 빈티지 미확보 | FRED 동일 정의 전 기간 |
| [관세청](https://www.data.go.kr/data/15157908/openapi.do) /1220000/prlstMmUtPrviExpAcrs/getPrlstMmUtPrviExpAcrs | KEY_REQUIRED, 수신 0 | 품목별 순별·월 잠정치 | 사용 승인·부분월 마감 검증 전 제외 | 산업부 월간 보도자료 |

## KRX와 공공데이터포털

KRX 기준 URL은 https://data-dbg.krx.co.kr/svc/apis/ 이다. [약관](https://openapi.krx.co.kr/contents/OPP/INFO/OPPINFO002.jsp)과 [서비스 전환 안내](https://openapi.krx.co.kr/)를 따른다. 개인 키의 비상업 용도 및 제3자 제공 제한을 유지한다. 관리자 조회의 자체 안전 한도는 스타일 32회/배치·128회/일, 이력 48회/배치·600회/일이다. 공급사 한도와 구분한다.

| API | 권한·결과 | 일별 관측 및 데이터 제약 | 대체 |
|---|---|---|---|
| sto/stk_bydd_trd, sto/ksq_bydd_trd | 관리자 키, V4 수집 상태만 확인 | 2026-12-30 2,775종목. V6 원문·수정·장기 PIT 미검증 | 금융위 주식 |
| idx/kospi_dd_trd, idx/kosdaq_dd_trd, idx/krx_dd_trd | Render 상태 로그 5건, 소유자 전용 | 2026-12-30 각 53·39·40개, 합 132개. 과거 지수 편입 이력 미확인 | 금융위 지수 |
| etp/etf_bydd_trd | 관리자 키 실제 수신 확인 | 2026-12-30 종가·NAV 각각 1,205개. 1·3·6·12개월 수익률을 모두 구할 수 있는 종목 1,018개. 공개 전달 차단 | 금융위 증권상품 |

금융위원회 직접 API의 기준 URL은 https://apis.data.go.kr/1160100/ 이다. 아래 세 상품은 일별, 다음 영업일 13시 이후 갱신이며 포털의 직접 제공분은 **공공누리 제1유형 출처 표시** 조건이다. 다른 중계본에 동일 권한을 적용하지 않는다. 각 서비스의 활용 신청은 별도다.

| 신청 항목 · 엔드포인트 | 검증 결과와 한계 | 대체 |
|---|---|---|
| [주식시세정보 15094808](https://www.data.go.kr/data/15094808/openapi.do) GetStockSecuritiesInfoService_V3/getStockPriceInfo_V3 | 명세 확인, 직접 키 없음. 문서상 2020-01-02부터 미수정 가격. 과거 10년 미충족 | 한국주식데이터 |
| [지수시세정보 15094807](https://www.data.go.kr/data/15094807/openapi.do) GetMarketIndexInfoService_V3 | 명세 확인, 직접 키 없음. 2020-01-02 이후 지수 시세. 과거 구성 자료 별도 필요 | 한국주식데이터, ECOS 검산 |
| [증권상품시세정보 15094806](https://www.data.go.kr/data/15094806/openapi.do) GetSecuritiesProductInfoService_V3/getETFPriceInfo_V3 | 무키 호출 HTTP 401 SERVICE_KEY_IS_NULL, 개발계정 10,000건. 서버 DATA_GO_KR_KEY 미설정 시 SETUP. 공개 가격 0건 | [운용사 자료와 관리자 비교](V6_ETF_MAPPING.md) |

## 비활성 경로와 대조 자료

| 경로 | 접근 · 사용범위 · 공표 주기 | 대안 |
|---|---|---|
| [ALFRED](https://alfred.stlouisfed.org/) FRED observations 빈티지 | 최초 공표와 정정 전수 수집 미검증, 계열별 시점과 권리 확인 필요 | 개정치 분석을 별도 표시 |
| [KOSIS OpenAPI](https://kosis.kr/openapi/) · [무역협회 K-stat](https://stat.kita.net/) | 월별 품목 정의, 원표 ID, 집계·공표 시점 및 재배포 미확인, 자동 연결 보류 | ECOS 반도체 수출금액지수 |
| [산업통상부 수출입 동향](https://www.motir.go.kr/kor/article/ATCL3f49a5a8c/172476/view) | 2026-11 월간 보도자료 수기 대조. 달러 금액과 지수는 구분 | 관세청 완결월 |
| [KoreaFactors](https://www.koreafactors.com/downloads.html) | 일·월 파일 안내만 확인. 자동수집·외부 재배포 권한 미확인, 신규 서버 수신 0 | 독자 QP 지수 |
| [Yahoo Finance](https://finance.yahoo.com/) · [네이버 금융](https://finance.naver.com/) | 외부 조회 링크만 제공, API·자동수집·수정주가 이용권 미확인, 수신 0 | 공식 시세와 공시 |
| 상용 지수·벤더 | 공개 설명 및 ETF 기초지수 명칭 대조만 허용. 구성 데이터 및 라이선스 지수 시계열 수신 0 | QP 자체 산출 |

실제 공급원 장애 시 동일 출처의 검증된 마지막 정상본을 유지하거나 조회를 보류한다. 시리즈별 공급원 변경에는 단위·기간·조정·권리 확인이 필요하다. 승인 대기, 응답 지연, 관측치 부재, 사용권 미확인을 모두 수익률 0으로 대체하지 않는다.
