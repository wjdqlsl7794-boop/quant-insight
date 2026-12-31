// Convenience labels inferred from names, not official factor assignments or
// assertions about a fund's actual holdings. Keep unrecognised instruments.
const groups = [
  ['동일가중', /동일가중|EQUALWEIGHT/],
  ['멀티팩터', /멀티(?:팩터|펙터)|MULTIFACTOR/],
  ['저변동성', /저변동|최소변동|로우볼|LOWVOL|MIN(?:IMUM)?VOL/],
  ['퀄리티', /퀄리티|우량주|QUALITY/],
  ['모멘텀', /모멘텀|MOMENTUM/],
  ['배당', /배당|DIVIDEND/],
  ['밸류업', /밸류업|VALUEUP/],
  ['가치', /가치|밸류|VALUE/],
  ['성장', /성장|GROWTH/],
  ['중소형주', /중소형|SMALLMIDCAP/],
  ['소형주', /소형|스몰캡|SMALLCAP/],
  ['중형주', /중형|미드캡|MIDCAP/],
  ['대형주', /대형|라지캡|LARGECAP/],
  ['ESG', /ESG|사회책임|지속가능/],
  ['시장대표', /^(?:(?:코스피|KOSPI)(?:지수|50|100|200)?|(?:코스닥|KOSDAQ)(?:지수|150)?|KRX(?:100|300))(?:TR|총수익)?$/],
]

export function styleName(name) {
  const label = String(name).toUpperCase().replaceAll(/[\s_-]/g, '')
  return groups.find(([, pattern]) => pattern.test(label))?.[0] || '기타'
}
