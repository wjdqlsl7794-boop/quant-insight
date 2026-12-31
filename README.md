# QuantPort

[공개 홈페이지](https://quantport.vercel.app)는 로그인 없이 종목을 검색하고, 관심 목록과 가상 포트폴리오를 편집할 수 있는 비영리 시제품입니다. 실제 매매나 계좌 연결은 지원하지 않습니다.

## 데이터와 권한

- `/`의 공개 시세는 [한국주식데이터](https://aikstockdata.com/data/public/quotes.json)에서 제공합니다. 원천은 금융감독원 DART와 금융위원회 공공데이터포털입니다. 종가 기준일과 수집 시각은 다릅니다. 시세는 원본 값 그대로 표시하고, 종목별 비중과 기여도는 브라우저에서 계산합니다. [비영리 이용 조건](https://aikstockdata.com/licenses/aiksd-public-1.1.txt)을 따르며 공개 CSV 다운로드는 제외했습니다.
- `/api/public`은 GET 전용입니다. 공개 자료는 요청 시 불러오며 정상 응답은 서버 메모리에 30분간 보관합니다. 실패하면 2분 이후 재시도합니다. 직전 정상본이 있다면 지연 안내와 함께 유지합니다. 제공자나 라이선스가 바뀌면 재검토합니다.
- `/admin`은 소유자 전용입니다. Render에 원천 키와 별도의 `PORT_PASSWORD`를 앞뒤 공백 제외 16자 이상으로 설정해야 합니다. 미설정 시에도 공개 화면과 서버 자동 수집은 동작합니다. KRX 시세를 공개 응답에 포함하거나 공개 시세의 대체 경로로 사용하지 않습니다. 세션은 12시간 후 만료됩니다.
- 개인의 관심 목록과 가중치는 해당 브라우저의 로컬 저장소에만 남습니다. 공개 화면·관리자 화면·오프라인 예시별 저장소 키가 구분됩니다. 관리자는 공유 기기로 접속하지 마세요. 종목이나 가중치는 서버에 동기화되지 않습니다.

## 배포와 점검

- Node 24에서 `node --test`로 테스트하고 `node --env-file-if-exists=.env server.mjs`로 로컬 실행합니다. `node preview.mjs`로 만든 오프라인 HTML에만 가상 종목을 표시합니다.
- GitHub 저장소는 `wjdqlsl7794-boop/quant-insight`입니다. 인증키, 실제 원천 시세, 비밀번호, 보유 비중은 커밋하지 않습니다. Render에서 빌드 `node --test`, 시작 `node server.mjs`, 상태 확인 `/healthz`를 사용합니다. 운영 커밋이 자동 배포되지 않으면 최신 커밋으로 배포합니다.
- Vercel은 public/ 및 api/와 open-feed.mjs, proxy.mjs, vercel.json, package.json을 배포합니다. Vercel 프로젝트의 Production 환경변수 `RENDER_ORIGIN`에는 Render의 HTTPS 주소만 넣습니다. KRX 인증키와 접속 비밀번호는 Render에서만 관리합니다. 파일 직접 배포 시 GitHub 푸시만으로 Vercel이 갱신되지는 않습니다.
- GitHub Actions의 Port daily refresh가 Render의 `/api/refresh`를 월~토 08:20, 월~금 13:35(한국시간)에 호출합니다. 서버는 동일 시각대의 중복 요청을 합칩니다. 응답은 성공 여부·원천·기준일·수집 시각·종목 수만 제공합니다. 공개 시세는 별도 경로를 사용합니다.
- 무료 Render의 메모리 캐시는 서비스 재시작 시 다시 수집됩니다. 장기 보관 기능은 없습니다. `DATA_DIR`을 영구 볼륨에 연결한 경우 관리자의 정상본 한 건만 보존합니다. 두 시장은 같은 거래일이어야 하며 최소 코스피 700개, 코스닥 1,300개를 요구합니다.

## 원천과 사용 범위

- [한국거래소 통계정보](https://openapi.krx.co.kr/)의 `stk_bydd_trd`와 `ksq_bydd_trd`를 사용합니다. [이용약관](https://openapi.krx.co.kr/contents/OPP/INFO/OPPINFO002.jsp)에 따라 개인 비상업적 용도로만 이용하고 원자료나 CSV를 제3자에게 제공하지 않습니다. 신규 인증키 발급은 2026년 12월 24일 중단됐으며 서비스 종료는 2027년 1분기로 예고됐습니다. 종료 시 기존 KRX 키를 제거하고 더 이상 허용되지 않는 기존 캐시를 폐기합니다.
- [금융위원회 주식시세정보 V3](https://www.data.go.kr/data/15094808/openapi.do)는 `DATA_GO_KR_KEY`를 설정하면 활성화됩니다. 기준일 다음 영업일 오후 1시 이후 갱신되는 비수정 종가입니다. 출처를 표시합니다.


## 데이터 탭

`/data.html`은 종목 목록을 열지 않아도 이용 가능합니다. Vercel의 `/api/insights?source=fred`, `ecos`, `dart`는 각 출처를 별도로 Render로 요청합니다. GET 전용이며 관리자의 쿠키를 전달하지 않습니다. 인증키는 Render 환경변수로만 추가하고 저장 후 재배포하세요. 페이지를 보고 있으면 15분마다 다시 확인합니다.

- `FRED_API_KEY`가 있으면 [FRED](https://fred.stlouisfed.org/) 관측값 API로 DGS10, DGS2, DFF를 조회합니다. 키가 없으면 FRED 공개 CSV를 요청하고 다운로드 장애 시 [미국 재무부](https://home.treasury.gov/treasury-daily-interest-rate-xml-feed)의 국채 2개만 실제 출처로 표시합니다. FRED 데이터는 조회 시점에만 불러오며 저장하지 않습니다. 서비스를 이용하면 [FRED API 이용약관](https://fred.stlouisfed.org/docs/api/terms_of_use.html)에 동의하게 됩니다.
- `ECOS_API_KEY`는 [한국은행 ECOS](https://ecos.bok.or.kr/api/)의 StatisticSearch에 사용합니다. 기준금리, 국고채 3년, 원/달러 매매기준율을 최대 1시간 간격으로 확인합니다. 비교 기준은 각 시계열의 직전 유효 관측값입니다.
- `DART_API_KEY`가 있으면 [OpenDART](https://opendart.fss.or.kr/)에서 최근 7일 전체 공시 중 최신 100건을 조회해 코스피·코스닥 최대 10건을 표시합니다. 미설정 시 [한국주식데이터의 비영리 공개 자료](https://aikstockdata.com/downloads/disclosures)에서 주요 공시를 가져옵니다. 15분마다 확인합니다. 제목을 누르면 금융감독원 DART 원문으로 이동합니다.
- 한국 자료는 Render 시작 시, 서비스 실행 중, 예약 호출 및 화면 조회 시 유효기간을 확인합니다. 일시적 장애 시 마지막 성공 후 24시간까지만 이전 값을 지연 표시와 함께 제공합니다. 인증 오류 시에는 숨깁니다.
- Yahoo Finance와 네이버 증권은 종목별 원문 링크 및 본인이 사용할 권한을 가진 시세표의 브라우저 분석을 지원합니다. 공개 서버의 자동 수집·재배포는 포함하지 않습니다. CSV 또는 탭 구분 표에서 날짜와 종가 열이 필요합니다. Yahoo는 Date와 Close, 네이버는 날짜와 종가를 선택하며 연도는 네 자리여야 합니다. 기간 변동률은 양 끝 종가로 계산합니다.

## KoreaFactors 팩터 모니터

[팩터 모니터](https://quantport.vercel.app/factors.html)는 [이현열의 Kimchi Data Library](https://www.koreafactors.com/)에서 직접 받은 [일별](https://data.koreafactors.com/ff/returns_daily.csv) 및 [월별](https://data.koreafactors.com/ff/returns_monthly.csv) CSV를 가져옵니다. [자료실](https://www.koreafactors.com/downloads.html)과 [공식 방법론](https://www.koreafactors.com/methodology.html)을 기준으로 합니다. 공식 사이트에서 출처 표시를 요청하며 매일 갱신합니다. 갱신 시각과 자동 수집·외부 제공 허용 여부는 확인되지 않았습니다.

- 데이터 메뉴에서 팩터 모니터를 열고 원본 CSV 한 개 또는 두 개를 선택합니다. 자료가 브라우저의 해당 사이트 IndexedDB에만 저장됩니다. 서로 다른 브라우저와 도메인은 자료를 공유하지 않습니다. 사이트 저장소를 지우면 다시 가져와야 합니다. 내려받은 파일은 별도로 보관하세요. 원자료와 분석 수치는 공개 저장소, 빌드 결과물, API에 포함하지 않습니다.
- 표준화 대상은 시가총액가중(vw)입니다. 원본에 동일가중(ew)도 보존합니다. RM은 검산에 사용하고 RMRF를 MKT-RF로 변환합니다. RF와 다섯 롱숏 팩터 SMB, HML, RMW, CMA, MOM을 함께 기록합니다. 일별 date와 월별 eom은 원문 거래일을 유지합니다. ret은 소수 단위이고 화면에서만 백분율로 변환합니다.
- 원본 Blob과 표준화 자료를 분리합니다. 신규 또는 수정 시 해당 연도와 원본을 한 트랜잭션으로 갱신하고 최초 수집 시각을 바뀌지 않은 레코드에 유지합니다. 일별 키는 거래일, 월별 키는 연월입니다. 진행 중인 같은 달의 기준일이 앞당겨지는 덮어쓰기는 거부합니다. 최근 처리 기록 50건을 보존합니다. 공급원 공표값이 없는 초기 팩터를 0으로 채우지 않습니다. 전체 거래일 누락 여부는 공식 거래일 달력 없이는 보장할 수 없습니다.
- 원본 내부의 중복, 잘못된 주기·날짜, 필수 팩터 누락, RM − RF 검산 오류, 유효하지 않은 숫자는 가져오지 않습니다. 운영자가 검토할 이상치 기준으로 일별 절댓값 35%, 월별 95%, RF는 각각 0.3%, 5% 초과 시 가져오기를 중단합니다. 임의 보정은 없습니다.
- 표준 레코드는 date, frequency, market, factor_code, factor_return, return_unit, source, source_url, collected_at, methodology_version, validation_status를 포함합니다. ff-vw-2026-12는 PORT의 매핑 버전입니다. records(snapshot)은 이식용 행을 제공합니다. joinRegimes는 별도 모델에서 제공하는 날짜별 국면을 정확히 일치하는 날짜에만 결합합니다. 발표 시점 정렬은 상위 모델이 책임지며 임의의 국면 판정은 하지 않습니다.
- 분석은 여섯 팩터가 모두 존재하는 구간에서 합니다. 일별 실제 경과연수와 월별 12회 기준으로 복리 연환산하고 샤프지수는 공급원 정의를 따릅니다. 누적 차트는 시작 자산 1 기준 복리 수익률입니다. 일별 누적과 독립적으로 계산된 월별 공표값은 같은 말일끼리 대조하고 1bp 초과 차이를 별도 집계합니다. 차이를 원천 오류로 간주하지 않습니다.
- `node verify-factors.mjs /path/returns_daily.csv /path/returns_monthly.csv`는 인터넷 연결 없이 원본 일치, 중복, 재입력, 구간별 누적값 및 월간 차이를 점검합니다. 실파일은 Git에 추가하지 마세요.
- factor-provider.mjs의 09시 KST 슬롯과 3회 한도 재시도는 격리된 테스트에서만 작동합니다. 실제 서버 호출, 예약 트리거, 외부 표시를 연결하지 않았습니다. 추후 자동 수집 권한을 확인하면 데이터베이스의 원자적 저장 구현과 승인된 전송 경로를 연결하고 기존 Render 호출용 워크플로에 00시 UTC 트리거를 추가해야 합니다. 공개 제공 권한은 별도입니다. KRX 예약, 비밀번호, 기존 데이터 디렉터리에는 영향이 없습니다.
- JKP·Open Source Asset Pricing은 공급원 자료실에서 준비 중입니다. 데이터 종류별 키와 마이그레이션을 위한 인터페이스만 정의했습니다. 종목 특성, PIT 재무, 자체 팩터, 경기국면 모델은 제공하지 않습니다.

## 경기국면 모니터 · Model B Equal Kalman

데이터 메뉴에서 `/regime.html`을 연다. 월별 입력 파일은 브라우저의 별도 저장 키에만 보관한다. 원본 통합문서, CSV, API 키를 Git에 넣거나 사이트에 배포하지 않는다. 다른 기기에서는 다시 가져와야 한다.

- Excel에서 수식을 계산한 뒤 저장한 7개 시트 통합문서 또는 비교 통합문서의 raw_input_data / model_b_raw_input을 사용한다. Python 3.10 이상에서 `python3 convert-regime.py "/path/Macro Regime.xlsx" ~/Downloads/regime.csv`를 실행한다. 출력은 저장소 밖의 새 파일만 허용한다. 브라우저로 가져올 때는 표시 자릿수로 반올림된 값보다 원시 수치를 사용한다.
- CSV 양식에서 date와 필요한 지표 열을 입력한다. 수준은 원값, 금리와 EPS 전년비는 %, 스프레드는 %p이다. EPS 수준만 제공하면 같은 파일의 전년 동월이 필요하다. 새 값은 월과 열 기준으로 병합한다. 빈칸은 이전 값을 지우지 않는다. 개정치가 섞이지 않도록 다른 빈티지로 교체할 때는 기존 자료를 먼저 삭제한다.
- 기존 Render의 FRED_API_KEY만 사용한다. 화면 진입 및 새로고침 시 `/api/insights?source=regime`으로 미국 동부 기준 전월까지 조회한다. FII10은 연준 H.15 월간 실질금리다. 직접 입력 우선, 나머지 10개가 채워진 달의 결측만 메모리에서 보완한다. T10Y2Y, T5YIE, T10YIE는 Bloomberg와 값이 달라 월말 대조용으로만 사용한다. ECOS의 국내 금리는 대체하지 않는다. FRED 원자료는 저장하지 않는다.
- 거시지표 각각의 전체 표본 모집단 Z를 사용한다. 마지막 불완전 월의 공개된 셀도 표준화에 포함한다. 중간 누락은 거부하고 확정 지수는 연속된 완전월로 제한한다. 경기 활동과 기대인플레이션은 각각 세 Z의 산술평균, 나머지는 단일 Z다. 실질금리, 신용, 금융 스트레스는 부호를 반전한다. 7개 블록을 동일가중한 원지수 y에 순방향 국소수준 칼만 필터를 적용한다.
- R = max(Var(Δy), 0.1 Var(y), 1e-6), Q = max(0.05 R, 1e-7). 초기 x = y[0], P = R. 첫 관측부터 P + Q로 예측하고 갱신한다. 국면 지수와 전월차의 부호로 4국면을 구분한다. 첫 달과 영점 경계는 미판정이다. 신뢰도는 사용자가 입력하는 동월 CLI 국면과 S&P 500 3개월 수익률을 이용한 보조 확인으로 지수와 분리한다.
- 전 표본 재추정과 개정치가 포함되므로 실시간 당시 이용 가능 자료를 재현하는 백테스트가 아니다. 한국 팩터 연결, 자동 배분 및 외부 기관 데이터 재배포는 포함하지 않는다.
