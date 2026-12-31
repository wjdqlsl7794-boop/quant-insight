// Search filters for KR index / ETF names. A label is neither a holding-level
// exposure estimate nor an official assignment by KRX or FnGuide.
const groups=new Map([
  ['시장대표','시장대표'],['산업·테마','산업·테마'],
  ...['대형주','중형주','소형주','중소형주'].map(k=>[k,'규모']),
  ...['가치','성장','모멘텀','퀄리티','저변동성'].map(k=>[k,'순수스타일']),
  ...['배당','동일가중','밸류업','멀티팩터','ESG','기타전략'].map(k=>[k,'전략'])
])
export function styleGroup(style) {
  return groups.get(style)??'기타'
}

const brand=/^(?:KODEX|TIGER|RISE|PLUS|ACE|SOL|HANARO|KIWOOM|ARIRANG|KOSEF|KINDEX|KBSTAR|TIMEFOLIO|FOCUS|WOORI|TREX|1Q|ITF|VITA|TRUSTON|파워|히어로즈)/
const family=/^(?:FNGUIDE|FNINDEX|에프앤가이드|MKF(?:500|200|100)?|WISEFN|WISE|WICS|에프엔가이드)/
const benchmark=/^(?:(?:코스피|KOSPI)(?:50|100|200)?|(?:코스닥|KOSDAQ)(?:150)?|KRX(?:100|300|TMI)|MKF500)$/
const parent=/^(?:(?:코스피|KOSPI)(?:50|100|200)?|(?:코스닥|KOSDAQ)(?:150)?|KRX(?:100|300)?|MKF(?:500|200|100)?|KOREA|코리아|KS|국내|한국)/
const sizes=[
  ['중소형주',/^(?:중소형주?|중소형주식|SMALLMIDCAP|SMIDCAP)/],
  ['대형주',/^(?:대형주?|라지캡|LARGECAP)/],
  ['중형주',/^(?:중형주?|미드캡|MIDCAP)/],
  ['소형주',/^(?:소형주?|스몰캡|SMALLCAP)/]
]
const factors=[
  ['저변동성',/^(?:저변동성?|최소변동성?|로우볼|LOWVOL(?:ATILITY)?|MIN(?:IMUM)?VOL(?:ATILITY)?|MINVARIANCE)/],
  ['퀄리티',/^(?:퀄리티|QUALITY)/],
  ['모멘텀',/^(?:모멘텀|MOMENTUM)/],
  ['가치',/^(?:가치주?|밸류|VALUE)/],
  ['성장',/^(?:성장주?|GROWTH)/]
]
const strategies=[
  ['밸류업',/^(?:밸류업|VALUEUP)$/],
  ['배당',/^(?:K?고배당주?|배당(?:주|성장주?|귀족|수익률|성향탑픽|가중)?|주주환원고배당|(?:HIGH)?DIVIDEND(?:GROWTH|YIELD)?|미국배당다우존스)$/],
  ['동일가중',/^(?:동일가중|EQUALWEIGHT(?:ED)?)$/],
  ['멀티팩터',/^(?:멀티[팩펙]터|MULTIFACTOR)$/],
  ['ESG',/^(?:ESG(?:LEADERS|리더스|사회책임경영|지배구조|환경)?|GOVERNANCELEADERS|ECOLEADERS|사회책임(?:투자|경영)?|지속가능(?:경영)?|SRI)$/],
  ['기타전략',/^(?:스마트베타|주주환원|우선주|고변동성|고베타|저베타|초대형주?제외|TR제외)$/]
]

// Explicit sector universes stay separate from broad factor strategies. In
// particular a value chain is a theme and a technology listing tier is not growth.
const sectors=[
  /음식료|식음료|식품|담배|섬유|의복|의류|종이|목재|출판|인쇄|매체복제|화학|제약|의약품|의료|정밀|비금속|철강|금속|기계|장비|전기전자|전자부품|운송|운수|창고|유통|건설|전기가스|가스업|통신|방송|금융|은행|증권|보험|제조|서비스|부동산|오락|문화|농림|광업/,
  /소재|산업재|자본재|중공업|소비재|소비자|유틸리티|정보기술|커뮤니케이션|자유소비|필수소비|경기소비|헬스케어|반도체|자동차|전기차|방산|우주|조선|해운|기술주|기술성장산업|테크|게임|미디어|콘텐츠|컨텐츠|엔터테인먼트|바이오|인터넷|소프트웨어|에너지|신재생|원자력|원전|태양광|리츠|인프라|기후변화/,
  /밸류체인|VALUECHAIN|혁신성장|미래성장|신성장|녹색성장|성장동력|로봇|인공지능|플랫폼|배터리|[이2]차전지|탄소|뉴딜|메타버스|화장품|관광|그룹주?|BBIG|팹리스|전력|수소|^IT$|^AI$/
]
const overlay=/레버리지|인버스|커버드콜|COVEREDCALL|LEVERAGE|INVERSE|리스크컨트롤|리스크콘트롤|타겟변동성|콜매도|풋매수|롱숏|롱쇼트|선물스프레드/
const excluded=/기술성장기업부|중견기업부|우량기업부|벤처기업부|성장기업부|기업인수목적|채권|회사채|국채|국고채|단기채|금리|원유|혼합|채혼합|선물|BOND/
const strip=name=>String(name??'').normalize('NFKC').toUpperCase()
  .replace(/[\s_.,·ㆍ/()&+\-]/g,'')
  .replace(/(?:ETF|지수|INDEX)$/,'')
  .replace(/(?:순총수익|총수익|TOTALRETURN|NTR|TR|PR)$/,'')
  .replace(/(?:지수|INDEX|액티브)$/,'')

function infer(name) {
  const label=strip(name)
  if (!label) return '기타'
  if (overlay.test(label)) return '기타전략'
  if (excluded.test(label)) return null
  const etf=brand.test(label)
  const unbranded=label.replace(brand,'')
  if (benchmark.test(unbranded) || (etf && unbranded==='200')) return '시장대표'
  const base=unbranded.replace(family,'').replace(parent,'')
  if (sectors.some(pattern=>pattern.test(base))) return '산업·테마'
  // Require a complete style expression after the provider and index family.
  // Simple substring matching mislabels themes, companies and market tiers.
  let rest=(etf?base.replace(/^200/,''):base).replace(/(?:TMI|PLUS|플러스|\d{1,3})$/,'')
  const size=sizes.find(([,token])=>token.test(rest))
  if (size) {
    rest=rest.replace(size[1],'')
    if (!rest) return size[0]
  }
  const strategy=strategies.find(([,pattern])=>pattern.test(rest))
  if (strategy) return strategy[0]
  rest=rest.replace(/^(?:순수|PURE|스타일|STYLE)/,'').replace(/(?:팩터)?(?:가중|WEIGHTED|FACTOR)$/,'')
  const first=factors.find(([,token])=>token.test(rest))
  if (!first) return '기타'
  rest=rest.replace(first[1],'')
  if (!rest) return first[0]
  return factors.some(([key,token])=>key!==first[0] && token.test(rest) && !rest.replace(token,''))?'멀티팩터':'기타'
}

export function styleName(name,underlying='') {
  const a=infer(name), b=infer(underlying)
  if (a==='기타전략' || b==='기타전략') return '기타전략'
  if (a===null || b===null) return '기타'
  if (a==='산업·테마' || b==='산업·테마') return '산업·테마'
  if (a==='기타' || a==='시장대표') return b==='기타'?a:b
  if (b==='기타' || b==='시장대표' || a===b) return a
  if (styleGroup(a)==='규모' && styleGroup(b)!=='규모') return b
  if (styleGroup(b)==='규모' && styleGroup(a)!=='규모') return a
  // Different explicit signals in a fund name and its benchmark need review.
  return '기타'
}
