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

