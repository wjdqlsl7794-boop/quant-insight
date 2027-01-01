# QuantPort V4 연구 버전

[운영 사이트](https://quantport.vercel.app/) · [국면별 성과](https://quantport.vercel.app/regime.html#performance) · [종목](https://quantport.vercel.app/stocks.html) · [전략 검증](https://quantport.vercel.app/backtest.html)

## 주요 변화

- V3 30거래일의 시총 포함 시세를 유지하고, 200종목의 비수정 종가·거래량을 따로 수집했다. 2020년 4월~2026년 11월의 장기 연구 80개월 중 자료가 일치하는 월만 사용한다.
- 원지수 한국 국면과 미국 보조모형은 유지했다. 한국 연구용 칼만의 예측 검증과 전이행렬, 동월 성과 및 국면별 구간 비교를 추가했다.
- 종목의 기여도·순위·공시 분석을 확대하고 6개 전략의 비용·체결·보유 검증을 보강했다. 실시간 주문 기능은 없다.
- [파일 선택 경로 7개 제거](CSV_DEPENDENCY_REMOVAL.md) 및 공개 데이터와 시장 집계 자동 연결. 최초 내부 관측과 공식 빈티지를 구분한다.
- [방법론](https://quantport.vercel.app/methodology.html)과 [업데이트 일정](https://quantport.vercel.app/calendar.html)을 실제 모델과 예약 설정에 맞췄다.

## 운영과 복구

기준 커밋은 9e75a9c687dd53e61243d10efd14a77683b5e208이다. 신규 배포 커밋은 이 변경을 포함한 main 병합 기록에서 확인한다. Vercel은 기존 quantport 프로젝트에 검증한 코드의 공개 부분만 별도로 배포한다. 유료 플랜 변경과 추가 서비스 가입은 없다. 기존 서비스 이용량은 증가할 수 있다.

장애 시 Vercel의 직전 정상 배포 3k91gExom1ZHafzxhfJXjuT5VH28로 복원하고 GitHub에서 V4 병합을 되돌리는 새 변경을 검증 후 반영한다. Render는 기존 서비스의 직전 정상 배포를 사용한다. port-observations의 기존 latest.json 및 research-v4.json, 로컬 DB, 브라우저 저장소와 인증 설정은 삭제하지 않는다. 서버 간 정상본 대조 후 예약을 확인한다.

## 검증과 한계

[QA 결과](FINAL_QA_REPORT.md) · [공급원 점검](API_PROVIDER_AUDIT.md) · [이용 범위](DATA_LICENSE_STATUS.md) · [데이터 목록](DATA_INVENTORY.md) · [팩터 산식](FACTOR_METHODOLOGY.md) · [향후 확장](V4_IMPLEMENTATION_PLAN.md)

공식 KoreaFactors 재배포, 검증되지 않은 실제 공매도, 과거 종목군 복원 및 영리 목적 데이터 배포는 이번 범위에서 제외했다.
