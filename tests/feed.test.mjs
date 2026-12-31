import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMarket } from '../feed.mjs';

const now = new Date('2026-12-28T16:01:00Z'); // Tuesday 01:01 KST
const env = { KRX_API_KEY: 'krx-test-only' };
const both = { ...env, DATA_GO_KR_KEY: 'fsc-test%2B%2F%3D' };
const kospi = { ...env, MARKETS: 'KOSPI' };
const code = i => i === 0 ? '0000A0' : String(i).padStart(6, '0');

function krx(day, market) {
  const main = market === 'KOSPI';
  return Array.from({ length: main ? 800 : 1500 }, (_, i) => ({
    BAS_DD: day, MKT_NM: market, ISU_CD: code(i + (main ? 0 : 1000)), ISU_NM: '예시',
    TDD_CLSPRC: '10,000', CMPPREVDD_PRC: '-100', FLUC_RT: '-.99',
    ACC_TRDVOL: '1,050', ACC_TRDVAL: '10500000', MKTCAP: '987654321012345',
  }));
}

function fsc(day, page, total = 2301) {
  const start = (page - 1) * 1000;
  const item = Array.from({ length: Math.min(1000, total - start) }, (_, i) => ({
    basDt: day, mrktCtg: start + i < 800 ? 'KOSPI' : start + i < 2300 ? 'KOSDAQ' : 'KONEX',
    srtnCd: code(start + i), itmsNm: '예시', clpr: '10000', vs: '-100', fltRt: '-.99',
    trqu: '1050', trPrc: '10500000', mrktTotAmt: '987654321012345',
  }));
  return Response.json({ response: { header: { resultCode: '00' }, body: {
    items: { item }, pageNo: page, totalCount: String(total),
  } } });
}

test('KRX first, KST dates, no partial day across holiday/weekend', async () => {
  const calls = [];
  const result = await loadMarket({ now, env, fetchImpl: async (endpoint, options) => {
    const url = new URL(endpoint);
    assert.equal(url.origin, 'https://data-dbg.krx.co.kr');
    assert.equal(options.headers.AUTH_KEY, env.KRX_API_KEY);
    assert.equal(options.redirect, 'error');
    assert.ok(options.signal instanceof AbortSignal);
    const day = url.searchParams.get('basDd');
    const market = url.pathname.endsWith('stk_bydd_trd') ? 'KOSPI' : 'KOSDAQ';
    calls.push([day, market]);
    const empty = day === '20261225' || (day === '20261228' && market === 'KOSDAQ');
    return Response.json({ OutBlock_1: empty ? [] : krx(day, market) });
  } });
  assert.deepEqual(calls, [
    ['20261228', 'KOSPI'], ['20261228', 'KOSDAQ'], ['20261225', 'KOSPI'],
    ['20261224', 'KOSPI'], ['20261224', 'KOSDAQ'],
  ]);
  assert.equal(result.asOf, '2026-12-24');
  assert.equal(result.fetchedAt, now.toISOString());
  assert.equal(result.source, 'KRX');
  assert.equal(result.stocks.length, 2300);
  assert.deepEqual(result.stocks[0], {
    code: '0000A0', name: '예시', market: 'KOSPI', close: 10000, change: -100, rate: -0.99,
    volume: 1050, value: 10500000, cap: 987654321012345,
  });
});

test('KOSPI-only access is explicit; denial never silently narrows scope', async () => {
  const fetchImpl = async url => url.includes('stk_bydd_trd')
    ? Response.json({ OutBlock_1: krx('20261228', 'KOSPI') })
    : Response.json({ respCode: '403', respMsg: env.KRX_API_KEY });
  await assert.rejects(loadMarket({ env, now, fetchImpl }), { code: 'AUTH', message: 'AUTH' });
  const data = await loadMarket({ env: { ...both, MARKETS: 'KOSPI' }, now, fetchImpl });
  assert.equal(data.source, 'KRX');
  assert.equal(data.stocks.length, 800);
});

test('FSC recovers from KRX denial, decodes the key once and paginates V3', async () => {
  let count = 0;
  const result = await loadMarket({ env: both, now, fetchImpl: async (endpoint, options) => {
    const url = new URL(endpoint);
    if (url.hostname === 'data-dbg.krx.co.kr') return new Response(null, { status: 403 });
    assert.equal(url.origin + url.pathname, 'https://apis.data.go.kr/1160100/GetStockSecuritiesInfoService_V3/getStockPriceInfo_V3');
    assert.equal(url.searchParams.get('serviceKey'), 'fsc-test+/=');
    assert.equal(options.headers.AUTH_KEY, undefined);
    assert.equal(url.searchParams.get('resultType'), 'json');
    assert.equal(url.searchParams.get('basDt'), '20261228');
    assert.equal(url.searchParams.get('pageNo'), String(++count));
    return fsc('20261228', count);
  } });
  assert.equal(count, 3);
  assert.equal(result.source, 'FSC');
  assert.equal(result.stocks.length, 2300);
  assert.equal(result.stocks[0].rate, -0.99);
  assert.equal(result.stocks.at(-1).market, 'KOSDAQ');
});

test('discard malformed, wrong-session, duplicate, tiny or incomplete KRX snapshots', async () => {
  for (const mutate of [
    rows => { rows[0].BAS_DD = '20261231'; },
    rows => { rows[0].MKT_NM = 'KONEX'; },
    rows => { rows[0].ISU_CD = rows[1].ISU_CD; },
    rows => { rows[0].ISU_NM = env.KRX_API_KEY; },
    rows => { rows[0].ACC_TRDVAL = ''; },
    rows => { rows[0].MKTCAP = '909999999999999999'; },
    rows => { rows[0].FLUC_RT = 'N/A'; },
    rows => { rows.length = 100; },
  ]) {
    const rows = krx('20261228', 'KOSPI');
    mutate(rows);
    const fetchImpl = async () => Response.json({ OutBlock_1: rows });
    await assert.rejects(loadMarket({ env: kospi, now, fetchImpl }), { code: 'UPSTREAM' });
  }
});

test('do not accept inconsistent FSC page counts', async () => {
  const fetchImpl = async url => {
    const page = Number(new URL(url).searchParams.get('pageNo'));
    return fsc('20261228', page, 2300 + page);
  };
  await assert.rejects(loadMarket({ env: { DATA_GO_KR_KEY: 'fsc-test' }, now, fetchImpl }), { code: 'UPSTREAM' });
});

test('fail closed and never attach request or credentials to errors', async () => {
  await assert.rejects(loadMarket({ env: {}, now }), { code: 'SETUP' });
  await assert.rejects(loadMarket({ env: { ...env, MARKETS: 'KONEX' }, now }), { code: 'SETUP' });
  const fetchImpl = async (url, options) => { throw new Error(url + JSON.stringify(options)); };
  await assert.rejects(loadMarket({ env: both, now, fetchImpl }), error => {
    assert.equal(error.code, 'UPSTREAM');
    assert.doesNotMatch(error.stack + JSON.stringify(error), /krx-test|fsc-test|https:/);
    return true;
  });
  const denied = async () => new Response('<error>SERVICE_KEY_IS_NOT_REGISTERED_ERROR</error>');
  await assert.rejects(loadMarket({ env: { DATA_GO_KR_KEY: 'fsc-test' }, now, fetchImpl: denied }), { code: 'AUTH' });
});

test('no data searches at most 14 days, skipping weekends', async () => {
  let calls = 0;
  const fetchImpl = async () => { calls++; return Response.json({ OutBlock_1: [] }); };
  await assert.rejects(loadMarket({ env, now, fetchImpl }), { code: 'EMPTY' });
  assert.equal(calls, 10);
});
