import test from 'node:test'
import assert from 'node:assert/strict'
import {styleName,styleGroup} from '../public/style-names.js'

function check(group,mapping) {
  for (const [label,inputs] of Object.entries(mapping)) for (const item of inputs) {
    const args=Array.isArray(item)?item:[item]
    assert.equal(styleName(...args),label,args.join(' / '))
    assert.equal(styleGroup(label),group)
  }
}

test('market benchmarks and explicit market cap segments remain distinct',()=>{
  check('시장대표',{'시장대표':['코스피','KOSPI 200 TR','코스닥 150','KRX 300','KODEX 200','TIGER 코스닥150','MKF500']})
  check('규모',{
    '대형주':['코스피 대형주','코스닥 대형주','MKF 대형','KOSDAQ Large Cap'],
    '중형주':['KRX 중형 TMI','코스피 중형주','코스닥 중형주'],
    '소형주':['코스피 소형주','코스닥 소형주','KOSPI Small Cap'],
    '중소형주':['코스피 200 중소형주','FnGuide 중소형']
  })
})

test('KRX factor weighting and FnGuide style families use whole labels',()=>{
  check('순수스타일',{
    '가치':['코스피 200 밸류가중','KRX 300 가치','MKF 중형가치','KOSPI 200 Value'],
    '성장':['MKF 대형성장','MKF 순수성장','KOSPI 200 Growth'],
    '모멘텀':['코스피 200 모멘텀가중','FnGuide 모멘텀 Plus','FnGuide KS 모멘텀 가중 지수'],
    '퀄리티':['코스피 200 퀄리티가중','FnGuide 퀄리티 Plus','퀄리티 ETF'],
    '저변동성':['코스피 200 저변동성가중','KOSPI 200 Low Volatility','FnGuide 최소변동성']
  })
})

test('compound strategies, dividend growth and value-up stay out of the single-style bucket',()=>{
  check('전략',{
    '밸류업':['코리아 밸류업 지수','Korea Value-Up Index','TIGER 코리아밸류업'],
    '배당':['코스피 배당성장 50','KRX 고배당 50','FnGuide K고배당 지수','FnGuide 배당성향탑픽'],
    '동일가중':['코스피 200 동일가중','KOSPI 200 Equal Weight','KRX 동일가중'],
    '멀티팩터':['FnGuide 퀄리티 밸류 지수','FnGuide Multi Factor','코스피 200 멀티팩터'],
    'ESG':['KRX ESG Leaders 150','KRX Governance Leaders 100','KRX Eco Leaders 100'],
    '기타전략':['코스피 200 초대형제외','KODEX 200 레버리지','TIGER 미국배당다우존스타겟커버드콜']
  })
})

test('sector universes, growth themes, company names and listing tiers are not pure factors',()=>{
  check('산업·테마',{'산업·테마':[
    '코스피 200 건설','코스피 전기·전자','코스닥 150 정보기술','코스닥 오락·문화','KRX 300 산업재',
    'KRX 은행 고배당 TOP 10','KRX 반도체','KRX BBIG K-뉴딜','KRX 2차전지','FnGuide SK하이닉스밸류체인',
    '코스닥 기술성장산업','혁신성장','TIGER 글로벌AI반도체성장','FnGuide 플랫폼','KODEX 삼성그룹'
  ]})
  check('기타',{'기타':[
    null,undefined,'','삼성전자','SK하이닉스','밸류에이션','가치투자연구소','성장기술','모멘텀홀딩스',
    '코스닥 우량기업부','코스닥 기술성장기업부','코스닥 중견기업부','KODEX 배당채권혼합','성장기업인수목적',
    'NEWVALUE','QUALITYHOLDINGS','__proto__'
  ]})
  assert.equal(styleGroup('미분류'),'기타')
})

test('ETF underlying resolves generic names without masking overlays, sectors or conflicting styles',()=>{
  assert.equal(styleName('ETF A','FnGuide 퀄리티 밸류 지수'),'멀티팩터')
  assert.equal(styleName('KODEX 200','코스피 200 저변동성'),'저변동성')
  assert.equal(styleName('코스피 200 가치',null),'가치')
  assert.equal(styleName('코스피 200 가치','코스피 200 성장'),'기타')
  assert.equal(styleName('ETF 인버스','코스피 200'),'기타전략')
  assert.equal(styleName('고배당','KRX 은행'),'산업·테마')
  assert.equal(styleName('코스피 200 반도체','KRX 300'),'산업·테마')
})
