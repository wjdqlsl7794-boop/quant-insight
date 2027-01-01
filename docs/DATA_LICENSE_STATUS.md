# 공급원별 사용권 검토

2027-01-01 KST 기준 개발용 운영 판단이다. 권한이 불명확한 데이터는 신규 공개 범위에서 제외한다. 개인 비영리 연구, 증권사 내부 업무, 기관 세미나 자료 및 제3자 제공은 용도가 다르다. 공개 사이트에서 접근 가능한 데이터도 업무 이용과 재배포를 별도로 확인한다.

| 공급원 | 공개·저장 범위 | 확인 근거와 다음 조치 |
|---|---|---|
| 한국주식데이터 | 공개 경로에서 얻은 자료에 출처·기준일을 표시하는 비영리 연구. 영리 재배포 금지 | [공개 라이선스 1.2](https://aikstockdata.com/licenses/aiksd-public-1.2.txt)와 [약관](https://aikstockdata.com/terms). 사내 업무 전환, 유료화 및 기관 배포 전 권한 확인 |
| 금융위원회 공공데이터포털 | 직접 취득 시 공공누리 제1유형 출처 표시 조건으로 변경·가공 및 상업적 이용 가능 | [주식시세](https://www.data.go.kr/data/15094808/openapi.do) 및 [지수시세](https://www.data.go.kr/data/15094807/openapi.do). 직접 취득 데이터와 중계 가공본의 사용 조건을 구분 |
| KRX OPEN API | 관리 경로 격리, 제3자 원문 제공 보류 | [약관](https://openapi.krx.co.kr/contents/OPP/INFO/OPPINFO002.jsp) 제6·10·11조. 비상업적 이용, 귀속 표시 및 제3자 제공 제한 검토. 기존 개인 키로 공개 권한 확대 불가 |
| 한국은행 ECOS | 작성기관·항목별 권리 확인. 원시 코스피는 검산 전용, 금리 차와 수출지수 증가율은 출처 표시 | [ECOS](https://ecos.bok.or.kr/)와 [계열 설명](macro.md). 금융투자협회 등 타 기관 계열의 원문 배포 권한은 미확인 |
| FRED·ALFRED | 원 작성기관별 이용 조건에 따라 출처를 표시. 인증키와 원시 대량 응답은 공개 원장에 저장하지 않음 | [API 약관](https://fred.stlouisfed.org/docs/api/terms_of_use.html). 제3자 저작권과 계열별 인용 조건, 서비스 고지 확인 |
| OECD | 한국 CLI 변환 지표에 OECD와 FRED 경유 사실 표시 | [OECD 이용 조건](https://www.oecd.org/en/about/terms-conditions.html) 및 [한국 CLI 인용문](https://fred.stlouisfed.org/series/KORLOLITOAASTSAM) |
| DART | 접수번호·보고기간·연결 구분을 이용한 비율 및 공시 원문 연결. 정정 공시는 별도 접수일 기준 | [Open DART 약관](https://opendart.fss.or.kr/intro/terms.do) 및 [공시정보 사용 유의사항](https://dart.fss.or.kr/introduction/content5.do). 중계 데이터에는 해당 경로의 조건도 적용 |
| KoreaFactors | 신규 자동 수집·웹 재배포·공개 파생 통계 모두 보류. 기존 이용자 기기 보관분만 분리 | [자료실](https://www.koreafactors.com/downloads.html)과 [방법론](https://www.koreafactors.com/methodology.html). 정기 수집, 공개 파생 통계 및 영리 사용의 명시적 허용 범위 필요 |
| Yahoo Finance·네이버금융 | 외부 사이트 이동 | 자동 수집 및 데이터 재배포 권한 미확인 |
| FnGuide·QuantiWise·LSEG 등 | 신규 계약 자료 미사용 | 향후 권한이 있는 내부 어댑터와 공개 서버를 분리해야 함 |

## 운영 검토 순서

1. 업무에 사용할 데이터의 직접 취득 경로, 원 작성기관, 품목, 수신일, 이용 목적, 이용자 범위와 약관 버전을 기록한다.
2. 가격 단면을 업무용으로 확장할 때는 금융위원회 직접 취득본을 검토하고 중계 원본과 구분해 수집한다. 출처 문구만 변경해 중계본을 직접 취득본으로 표시하지 않는다.
3. 공식 FF5+MOM, 독점 지수, 컨센서스와 고객 포트폴리오의 서버 저장 및 외부 게시 범위는 별도 확인한다. 계약상 범위가 확인되기 전에는 배포본에 추가하지 않는다.
4. 라이선스 ID 변경, 응답 형식 오류 및 접근 제한이 있으면 신규 공개를 일시 중지하고 직전 허용 범위와 노출 여부를 재검토한다.
