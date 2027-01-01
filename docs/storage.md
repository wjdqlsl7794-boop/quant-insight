# 공개 리서치 이력과 Mac mini 이전

## 범위

현재 설계는 기존 저장소의 `port-observations` 브랜치에서 검증된 `latest.json`을 버전별로 읽는다. Actions의 실제 커밋과 재시작 복원 로그가 있어야 영구 저장 성공을 확인할 수 있다. Render의 메모리만으로는 서버 재시작 시 기록이 남지 않는다. Git 기록은 브랜치 삭제나 강제 재작성에 취약하므로 별도로 보존한다.

`docs/postgres.sql`은 추후 독립된 Mac mini에 **선택적으로** 적용하는 첫 마이그레이션이다. 운영 데이터베이스나 계정을 만들지 않는다. 웹 서버 접근 권한도 부여하지 않는다. 이 단계에서는 공개 파생 통계만 이관한다. 원시 가격·계약 데이터·FRED 원문·비공개 입력·포트폴리오·개인 설정을 읽지 않는다. 필수 출처와 이용조건은 원본 커밋, 이 저장소의 `docs/macro.md` 및 `docs/market.md`와 함께 보관한다.

| 개체 | 의미 |
|---|---|
| qp_public.editions | 실행 구간, 조회 시각, 실제 적재 시각, 시장 기준일, 데이터 버전, 중복 검사용 지문 |
| market_breadth | 시장 기준일별 상승·하락·보합 수, 상승 비율, 상위 10종목 비중 |
| style_returns | 시장 기준일·스타일·VW/EW별 소수 단위 가격수익률. 1%는 0.01 |
| regime_signals | 모델 버전·관측월별 원지수, 수준, 전월차, 국면, 지연 표시, 산출 시각. 발표 시각은 미확인 시 NULL |
| regime_revisions | 같은 모델·관측월에서 이전 조회판과 달라진 수준·원지수·판정을 비교하는 뷰 |
| validation_logs | 자료판의 시장, 한국·미국 모델 검증 상태 |
| qp_private | 계정별 버전·성과를 위한 빈 구조. 행 수준 보안을 강제하고 허용 정책을 두지 않는다. 공개 입력 함수와 연결하지 않는다. |

## 마이그레이션과 재생

아래 명령은 미리 승인한 별도 로컬 PostgreSQL에만 적용한다. `qp_public`, `qp_private` 스키마가 없어야 한다. 서비스 연결은 로컬 libpq 설정에 두고 비밀번호를 명령이나 저장소에 쓰지 않는다. 서비스 소유자가 아닌 전용 마이그레이션 소유자로 실행한다. 기존 스키마를 지우거나 덮어쓰지 않는다.

```sh
psql -X --set ON_ERROR_STOP=1 'service=quantport_local' --file=docs/postgres.sql
```

신뢰하는 배포판의 `archive.mjs`에서 아래 검사를 거친다. 검토한 커밋 ID로 지정한 `port-observations` 이력의 JSON 파일만 과거 순서대로 읽는다. 임의 주소나 브라우저 업로드를 받아 처리하는 API에 연결하지 않는다. 애플리케이션 드라이버를 쓰는 예시는 이미 인증된 로컬 PostgreSQL client의 바인딩 인터페이스를 전제로 한다. 이 예시 자체는 배포 의존성을 추가하지 않는다.

```js
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {validateArchive, forLedger} from './archive.mjs'

export async function importApprovedEdition(client, localFile) {
  const bytes = await readFile(localFile)
  assert.ok(bytes.length < 1_000_000)
  const edition = JSON.parse(bytes.toString('utf8'))
  assert.ok(validateArchive(edition))
  assert.deepStrictEqual(edition, JSON.parse(JSON.stringify(forLedger(edition))))
  return (await client.query({
    name: 'quantport_import_public_v1',
    text: 'SELECT qp_public.import_edition($1::jsonb) AS edition',
    values: [JSON.stringify(edition)]
  })).rows[0].edition
}
```

하나의 SQL 호출 전체가 성공하거나 롤백된다. 동일 실행 ID·조회시각·지문의 중복 호출은 같은 edition 번호를 반환한다. 같은 ID와 시각에 다른 지문이 들어오면 충돌로 중단한다. 정정본은 새 조회시각으로만 적재한다. 역할은 기본 비공개이며 신뢰한 로컬 적재 역할에 한해 공개 스키마의 USAGE, 함수 EXECUTE, 관련 테이블 INSERT·SELECT 및 필요한 시퀀스 USAGE만 허용한다. DB 소유자·슈퍼유저는 별도로 통제해야 한다.

```sql
SELECT run_id, checked_at, imported_at, as_of
FROM qp_public.editions ORDER BY checked_at DESC LIMIT 5;

SELECT model_id, obs_month, previous_level, level_index, checked_at
FROM qp_public.regime_revisions ORDER BY checked_at DESC LIMIT 20;
```

과거 전략 재현 시 관측월은 자료 이용 가능일이 아니다. 입력별 실제 발표 이력이 없는 구간은 사후 분석으로 유지한다. 공개 이력 파일은 일부 기간과 지표만 포함하므로 이관 전에 원본 커밋별 날짜 범위·행 수와 SQL 결과를 대조하고 독립 백업 복원 검증을 실시한다.
