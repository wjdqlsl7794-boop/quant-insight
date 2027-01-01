# V6 배포와 원복 절차

[기존 운영 서비스](https://quantport.vercel.app/) · [GitHub](https://github.com/wjdqlsl7794-boop/quant-insight) · [Render](https://dashboard.render.com/web/srv-dcqqbeflot8c7394kd8g)

전환 전 main은 20d3ed4766616807e0b720dbe554e0a13b4750b2, 실행 코드는 48d090993290048bd216ef7228864dd78c039295다. Render dep-dcrkgtvb9u1s73arq5jg와 Vercel 5fENzxs7p4eqrHHoSHyF9LJCejGE를 이전 정상본으로 기록했다. 기존 원장 브랜치는 전환 대상에서 제외했다.

## 전환 조건

1. 전체 Node 검사, 독립 계산, 로컬 Preview를 확인하고 GitHub 작업 브랜치의 파일 트리를 검증한 로컬 트리와 비교한다. 일부분만 업로드된 브랜치는 배포하지 않는다.
2. main 머지 후 Render 배포 커밋과 상태를 대조한다. Vercel 기존 프로젝트에 공개 경로만 포함한 동일 소스를 적용한다. 환경변수와 플랜은 변경하지 않는다.
3. 정적 바이트, 공개 API 성공·거부 사례, ETF 권한 상태, 국면과 종목 화면, 운영 원장 갱신을 분리해서 기록한다.

## 복구

- 공개 핵심 화면 오류, 시점 역전, 지수 재현 차이, 인증 범위 위반 시 신규 게시를 중단한다. Vercel 기존 프로젝트의 Deployments에서 이전 검증본으로 되돌리고 실제 도메인과 API를 확인한다.
- Render에서 위 정상 배포로 Rollback하고 이후 자동 배포 상태를 확인한다. GitHub는 해당 병합의 변경만 취소하는 새 PR을 사용한다. main과 관측 브랜치에 강제 푸시하지 않는다.
- 관측과 정정 이력은 읽기 전용으로 비교한다. 단순 코드 복구를 이유로 최신 원장, 사용자 포트폴리오, 비공개 DB를 이전 시점으로 덮어쓰지 않는다. 독립 지수 SQL은 새 정정 사유와 개정 번호를 사용한다.

## 확인 이력

[PR 8](https://github.com/wjdqlsl7794-boop/quant-insight/pull/8)의 로컬 검증본과 원격 파일 트리가 일치했다. V6 베이스 10f077c944b4c1beffd250d9138d47711d97486b에서 Node 347건, 서버 보완 이후 [349건](V6_REGRESSION_TEST_REPORT.md)을 통과했다. 기존 포트폴리오와 비밀값을 읽어 대조하지 않았다. 원장·인증·포트폴리오 저장소를 초기화하거나 이관하지 않았다.

| 구분 | 검증한 배포 | 결과 |
|---|---|---|
| V6 첫 전환 | [Render 10f077c](https://dashboard.render.com/web/srv-dcqqbeflot8c7394kd8g/deploys/dep-dcrlujbl550s73b6de2g) · [Vercel EeK6capY](https://vercel.com/quant-team/quantport/EeK6capYqT7Hgq3SthaDQUCErpGx) | Live / Ready. 공개 106개 파일 바이트 일치. [실행 원장](V6_AUTOMATION_RUNBOOK.md) 확인 |
| ETF 진단 | [Render 61b45c5](https://dashboard.render.com/web/srv-dcqqbeflot8c7394kd8g/deploys/dep-dcrm3clckfvc73db8nq0) | 기초지수명 검증 단계 확인 |
| ETF 격리 | [6c99ed009334b4fae8541d7eadf08cc6bc91e468](https://github.com/wjdqlsl7794-boop/quant-insight/commit/6c99ed009334b4fae8541d7eadf08cc6bc91e468) · [Render](https://dashboard.render.com/web/srv-dcqqbeflot8c7394kd8g/deploys/dep-dcrm4jnb9u1s73b1d9t0) | 관리자 종가 1,205개. [설정 반영 배포](https://dashboard.render.com/web/srv-dcqqbeflot8c7394kd8g/deploys/dep-dcrm7sajnfac739ak3p0)에서 같은 수 재확인 |
| 화면 보완 | [a1d49193e4e56b6a04da1a944d6e76d0255c2376](https://github.com/wjdqlsl7794-boop/quant-insight/commit/a1d49193e4e56b6a04da1a944d6e76d0255c2376) · [Vercel 92iJcNmE](https://vercel.com/quant-team/quantport/92iJcNmEE2K9QZTtoHNpasvn1gsc) | Ready. 6c99ed0 대비 public/sectors.js와 public/etf.js만 변경. API 코드 동일 |

기존 Vercel 프로젝트의 Drop 방식이므로 Git 커밋은 소스 대조 기준이다. 첫 ZIP SHA-256은 8dd712686dbcf38f5198a03e4abd1a3ebb3da15e97f8d4f83a600f407f9f94e6, 화면 보완 ZIP은 1915089adce3f3127d3fbae561ac72747ce7ce00e83b0e39e28da2691acdc889다. 두 파일 모두 공개 배포용 124개 경로만 담았다. API 키, 원시 데이터, SQL 파일과 연구 문서는 포함하지 않았다. 로컬 Preview를 사용했고 별도 Vercel Preview 환경을 제작하지 않았다. 마지막 빌드의 경고 1건은 npm이 cache-dir 환경 설정을 인식하지 못한다는 내용이다. 빌드와 배포는 성공했다. 최종 Vercel 정적 106개 중 106개가 일치했다. 단계별 결과는 [화면 검사](V6_UI_QA.md)와 [공급원 대조](V6_DATA_PROVIDER_MATRIX.md)를 참조한다.
