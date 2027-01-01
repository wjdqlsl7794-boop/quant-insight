# QuantPort V5 구현과 출시 범위

기준은 [V4 0ce923e](https://github.com/wjdqlsl7794-boop/quant-insight/commit/0ce923eee8548302b20fd89bedbf2e2cbf8eb068)다. 로컬 저장소와 GitHub main, Render의 서비스 및 커밋을 대조했다. 기존 Vercel은 수동 업로드여서 커밋을 직접 증명할 수 없다. 프로그램과 데이터 변경을 분리해 검증한다.

| 단계 | 구현 | 검증·보류 |
|---|---|---|
| 0 | 기존 Node 앱, 정적 페이지, SQL, 서버, 백테스트와 261개 검사 보존 | 원지수 47개, 포트폴리오 저장 키·거래기록 보호 |
| 1 | 시점별 가격·시총·거래량·기업행동 경보·종목군 SQL, 월말 단면 | [이력](HISTORICAL_UNIVERSE_AUDIT.md), [편향](SURVIVORSHIP_BIAS_VALIDATION.md). 과거 거래소 자료는 로컬 격리 |
| 2~3 | 단기 21일, 위험 252일, 거래 적격성, 5분위·양단 20%·10개 전략 | [금양](GOLDYANG_CASE_AUDIT.md), [전체 위험군](LOW_VOLATILITY_AUDIT.md) |
| 4 | 누적 연결계정 차분, 공시일·정정 차단, 재무 5종과 합성 | [재무](FUNDAMENTAL_FACTOR_VALIDATION.md). 분기별 점수의 초판 시계열 생성 보류 |
| 5~6 | 4변수 동일가중 보존, 4개 반감기와 MAE, 6개 스타일의 동월·최근 비교 | [국면](REGIME_MODEL_VALIDATION_V5.md), [선택 전달](TOP_DOWN_DASHBOARD_VALIDATION.md) |
| 7 | 업종 분류와 수익률, 노출, 기여, 종목 연결 | [분류](SECTOR_CLASSIFICATION_METHODOLOGY.md), [독립 검산](SECTOR_STYLE_EXPOSURE_VALIDATION.md) |
| 8~10 | 홈부터 업종·종목·조건 재현까지 연결, 표 정렬·접근성 | 세션에는 허용한 연구 조건만 전달 |
| 11 | 기존 6개 전략 보존, 신호일별 종목 재선정과 비용 민감도 | [검산](BACKTEST_VALIDATION_V5.md). 완결된 업종 이력·실시간 국면 이전의 자동 로테이션은 보류 |
| 12 | 기존 Actions에서 이중 게시 방지 및 원장 동시 저장 | [운영](AUTOMATION_STATUS_V5.md). 20거래일 검증 필요 |
| 13~15 | 중앙 정의, 다크·라이트 화면 유지, 테스트와 3개 해상도 점검 | [사전](STYLE_FACTOR_DICTIONARY.md), [최종 점검](FINAL_QA_REPORT_V5.md), [출시 정보](V5_RELEASE_NOTES.md) |

## 기존 공급원과 추가 연결

공개 공급원별 정책은 [V4 경계](DATA_LICENSE_STATUS.md)를 유지한다. 금융위 직접 제공과 민간 가공물을 구분한다. 한국주식데이터는 비영리 공개 연구 범위로 제한한다. [공공데이터포털](https://www.data.go.kr/data/15094808/openapi.do) 직접 수집 전환 시에는 별도 공급원 ID, 이용 조건, 단위 및 최초 수신 시각을 기록한다. ECOS와 OECD·FRED의 정의가 달라지는 시점은 자동 접합하지 않는다. ALFRED와 KOSIS는 4변수 전체의 동일 정의 초판과 발표일을 확보하지 못했다. 해당 자료를 대체치로 사용하지 않는다.

추가 기관용 공급원은 내부 어댑터에서만 식별자를 대조한다. 유효일, 최초 공표일, 수신일, 정정 버전, 수치 단위와 이용 범위를 각각 보존해야 한다. 이번 공개 빌드에는 유료 공급원, 계약 원문, 거래소 전용 키, 실제 계좌 또는 주문 동작을 추가하지 않았다.
