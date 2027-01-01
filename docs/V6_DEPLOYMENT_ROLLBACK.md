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

로컬 코드 8bc8ea1, Node 347건 통과. 로컬 Preview와 원격 운영은 별도 검증 대상이다. 아래에 확인된 배포만 기록한다.
