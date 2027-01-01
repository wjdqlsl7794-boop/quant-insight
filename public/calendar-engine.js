// KST wall-clock requests. A scheduled run is not a publication receipt.
export const slots=[
  ['06:00','해외·거시 자료 확인','FRED · ECOS · 미국 보조 국면'],
  ['06:30','해외·거시와 한국 국면 검증','FRED · ECOS · 4개 입력과 종목 바스켓 확인'],
  ['06:50','장전 브리핑 · 섹터 점검','수치 기반 규칙 · 원천 기준일 대조'],
  ['07:00','장전 브리핑 게시','시장·거시 검증 후 게시'],
  ['08:20','KRX 비공개 수집','월~토 · 관리자 전용'],
  ['13:35','KRX 비공개 재조회','평일 · 관리자 전용'],
  ['15:45','국내 종가 수집','공개 시세 지연 시 직전 관측 유지'],
  ['16:00','스타일 · 섹터 · 종목 기여도','매수·매도 바스켓 검산'],
  ['16:15','국내 마감 검증·게시','거래일과 이력 검증 후 게시'],
  ['17:00','마감 자료 재검증','원천·시세 기준일 및 종목 경로 대조'],
  ['18:00','지연 자료 재확인','정정 및 장기 표본 점검'],
  ['18:45','종가 최종 확인','시세일 및 국면월 검증 · 지연 시 기존 관측 유지']
]
export const kst=x=>Number.isFinite(+new Date(x))&&x!=null?new Date(+new Date(x)+32400000).toISOString().slice(0,16).replace('T',' '):''
export function schedule(now){
  const today=kst(now).slice(0,10),week=[],events=[]
  for(let i=0;i<7;i++){
    const day=new Date(Date.parse(today)+86400000*i),d=day.getUTCDay(),date=day.toISOString().slice(0,10)
    const rows=slots.filter(([t])=>d>0&&(d<6||t==='08:20'))
    week.push({date,day:'일월화수목금토'[d],count:rows.length})
    for(const [time,name,note] of rows)events.push({when:date+' '+time,name,note})
  }
  return {week,today,next:events.find(e=>e.when>kst(now)),events}
}
const closures={
  KR:{'2026-12-25':'성탄 휴장','2026-12-31':'연말 휴장','2027-01-01':'신정 휴장','2027-01-04':'10시 개장'},
  US:{'2026-12-25':'성탄 휴장','2027-01-01':'신정 휴장','2027-01-18':'휴장'}
}
export function marketDay(date,market){
  return closures[market]?.[date]||([0,6].includes(new Date(date).getUTCDay())?'주말':'평일 · 휴장 확인')
}
