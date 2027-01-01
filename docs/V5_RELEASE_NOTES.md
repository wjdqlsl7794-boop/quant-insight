# QuantPort V5 · 공개 연구 기능

## 바뀐 사용 흐름

1. [홈](https://quantport.vercel.app/)에서 한국 원지수의 관측월과 가격 기준일을 먼저 확인한다. 미국은 보조지표다.
2. [스타일](https://quantport.vercel.app/styles.html#confirmation)에서 같은 국면의 초과수익률과 최근 1개월 초과수익률을 비교한다. 초기 설정은 과거 표본 12개월 이상, 두 수익률 모두 0%p 초과다. 부족한 자료는 판단을 보류한다.
3. [자체 롱숏](https://quantport.vercel.app/styles.html#spreads)의 14개 신호에서 선별 기준과 편측 수를 확인한다. 공식 팩터의 기기 저장 영역은 외부 통신 제한을 유지한다.
4. [섹터](https://quantport.vercel.app/sectors.html)에서 전 시장 기준 선호 점수의 업종별 가중평균과 최근 성과를 비교한다. 표 제목을 한 번 누르면 내림차순, 다시 누르면 오름차순, 두 번 누르면 내림차순이다. 순위표와 차트 연동을 선택할 수 있다.
5. [종목](https://quantport.vercel.app/stocks.html)에서 전체 바스켓의 대표 10개와 실제 10개 전략을 구분한다. 종목명으로 근거와 노출·위험을 확인한다. 선택한 조건으로 백테스트를 열면 당시 신호일부터 종목을 다시 고른다.
6. [업데이트 일정](https://quantport.vercel.app/calendar.html)에서 예약·실행·신규 관측·게시 여부를 확인한다. [방법론](https://quantport.vercel.app/methodology.html#dictionary)에서는 산식과 데이터 요건을 볼 수 있다.

## 버전과 보호

- V4 기준은 0ce923eee8548302b20fd89bedbf2e2cbf8eb068이다. V5 애플리케이션과 시험 코드 커밋은 [382e69c](https://github.com/wjdqlsl7794-boop/quant-insight/commit/382e69cd9c5370ae3f55673074b2a70c5ad3f362)이다. 릴리스의 문서 반영 및 운영 병합 SHA는 GitHub 병합 이력에서 확인한다. 수동 프론트 배포는 별도 빌드이므로 리소스 해시와 실제 화면으로 대조한다.
- 신규 버전은 QP_SCREEN_V5, QP_RISK_1, QP_CONFIRM_EW_1, QP_DAILY_REPLAY_1이다. 한국 4변수 원지수, 기존 칼만 모형과 기존 6개 백테스트의 계산 엔진은 보존한다. 20일과 21일, 20일과 252일 성과를 이어 붙이지 않는다.
- 시세 지연, 판정 관측월 부족, 미분류, 가격 단절은 별도로 표시한다. 전체 상장 이력이나 공시 초판이 없으므로 장기 투자 가능성과 기관 사용 허가를 전제하지 않는다. 비영리 연구 시연용이다. [검증 및 제한](FINAL_QA_REPORT_V5.md)을 참조한다.
- 문제 발생 시 Vercel의 기존 배포 DjYgJaWUqNTvA4pR6fBYUjHSWGSX와 Render의 기존 배포 dep-dcrjdl3l550s73atjaf0가 복구 기준이다. V4 백엔드의 응답 길이 제한이 낮으므로 되돌리기 전에 새 원장을 보관하고 호환 여부를 대조한다. 사용자 설정, 로컬 저장소, 관측 브랜치를 초기화하거나 강제 덮어쓰지 않는다.
