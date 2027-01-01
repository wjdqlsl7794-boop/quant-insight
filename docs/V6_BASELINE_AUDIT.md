# QuantPort V6 변경 전 운영 감사

기준 시점은 2027-01-01 KST다. 전환 기준은 GitHub main 20d3ed4766616807e0b720dbe554e0a13b4750b2이며 실행 코드는 48d090993290048bd216ef7228864dd78c039295다. 이후 차이는 V5 검증 문서 3건이다. [운영 화면](https://quantport.vercel.app/)과 Render 기존 무료 웹 서비스 port-kr-market을 유지한다.

## 보존한 대상

- Port 작업 트리의 기존 변경 없음 확인 후 main에서 quantport-v6을 분기했다. 이전 main과 관측 원장 2d85728518ecaa6ab0a496546eedfb57ceeb2d94를 로컬 Git bundle로 백업했다. 작업용 시세와 가격·공시 응답, SQL 원장은 Git에 포함하지 않았다.
- 공개본·관측 이력은 GitHub port-observations 브랜치에 있다. Render의 기존 서비스, 포트폴리오 저장소, 로그인 처리, 환경변수, 사용자 가중치와 원장을 유지했다. 별도 서비스, 결제, 주문, 계좌 연결을 추가하지 않았다.
- 브라우저는 기존 화면과 정적 파일을 사용하고 공개 API는 Vercel과 Render로 공급한다. 지수 보관용 로컬 SQLite는 별도 검증 경로다. 서버에서 영구 보관한다고 해석할 수 없다.
- 이전 [운영 기록](AUTOMATION_STATUS_V5.md), [자료 범위](HISTORICAL_UNIVERSE_AUDIT.md), [라이선스](DATA_LICENSE_STATUS.md)를 대조했다.

## V5 재측정

| 항목 | 관측 결과 | 해석 |
|---|---|---|
| 기존 Node 검사 | 308건 통과 | V6 회귀 기준 |
| Vercel 및 Render | 각각 정상 요청 10건 HTTP 200, 유효하지 않은 코드 1건 HTTP 400 | Render 첫 검사 5건은 502, 재호출 성공. 무중단 증거는 아님 |
| 최근 공개 시세 | 2026-12-29, 2,672행 | 연구 응답 STALE. 기존 정상본 보존 |
| 일별 시장 단면 | 2026-11-17~12-29, 30일 80,196행 | 장기 시총·폐지·정지·수정계수 원장 부족 |
| 보관 연구 | 80개월, 최초 관측 국면 공개본 1개 | 첫 공표 당시 전 계열을 재구성할 수 없음 |
| 한국 국면 | 2023-01~2026-11, 수준 47회·판정 46회 | 원지수 30구간, 칼만 19구간 |
| 연결 정정 대조용 공시 | 2026-12-31까지 2,232건 | 전 기업의 재무 관측치를 뜻하지 않음 |
| 업종 | 직전 거래 대상 중 2,469개 매핑, 자체 30개 업종 | 12월 25일 분류본 |
| 관리자 KRX | 12월 30일 KOSPI 53·KOSDAQ 39·KRX 40 | ETF는 변경 전 5회 모두 0-AUTH. 추가 신청과 승인·수신을 분리 |
| 운영 원장 | 53101178660, published=true, changed=false, partial | 지연 자료를 그대로 유지했다. 새로운 가격을 받았다는 뜻은 아님 |

정상 요청은 history 기본·개별·재무, research, edition 실행, prices, public, insights의 ECOS·DART·FRED였다. 가격 및 이력 응답의 출처와 사용 제약은 [공급원 점검표](V6_DATA_PROVIDER_MATRIX.md)를 참조한다.
