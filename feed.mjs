// Daily closes only. Query complete sessions in descending KST order, never splice
// two trading dates (or two providers) together to complete a missing market.
const KRX = 'https://data-dbg.krx.co.kr/svc/apis/sto/';
const FSC = 'https://apis.data.go.kr/1160100/GetStockSecuritiesInfoService_V3/getStockPriceInfo_V3';
const ENDPOINT = { KOSPI: 'stk_bydd_trd', KOSDAQ: 'ksq_bydd_trd' };
// Conservative lower bounds catch truncated but syntactically valid full-market files.
export const MIN_ROWS = { KOSPI: 700, KOSDAQ: 1300 };

function failure(code = 'UPSTREAM') {
  return Object.assign(new Error(code), { code });
}

function check(condition) {
  if (!condition) throw failure();
}

async function readJSON(fetchImpl, url, headers = {}, signal, observeStatus) {
  // Neither the FSC query string nor a reflected KRX header may reach logs.
  // Fetch follows redirects by default, including the custom AUTH_KEY header.
  const response = await fetchImpl(url.toString(), {
    headers: { Accept: 'application/json', ...headers },
    redirect: 'error',
    signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(12_000)]) : AbortSignal.timeout(12_000),
  }).catch(() => { throw failure('NETWORK'); });
  observeStatus?.(response.status);
  if ([401, 403].includes(response.status)) {
    if (headers.AUTH_KEY) {
      const reason = await response.text().catch(() => '');
      const kind = /unauthorized\s+key/i.test(reason) ? 'KEY' :
        /unauthorized\s+api\s+call/i.test(reason) ? 'PERMISSION' :
        /^\s*</.test(reason) ? 'HTML' : 'OTHER';
      console.warn('krx_denied', new URL(url).pathname.endsWith('/ksq_bydd_trd') ? 'KOSDAQ' : 'KOSPI', response.status, kind);
    }
    throw failure('AUTH');
  }
  if (!response.ok) throw failure('HTTP_' + Number(response.status));
  const body = await response.text();
  if (/^\s*</.test(body) && /SERVICE_KEY_IS_NOT_REGISTERED|SERVICE_ACCESS_DENIED|EXPIRED_KEY|UNREGISTERED_IP|<returnReasonCode>(?:20|30|31|32)<\//i.test(body)) {
    throw failure('AUTH');
  }
  try { return JSON.parse(body); } catch { throw failure('FORMAT'); }
}

function number(value, min = 0, isRate = false) {
  check(typeof value === 'string' || typeof value === 'number');
  const raw = String(value).trim();
  check(/^[+-]?(?:(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?|\.\d+)$/.test(raw));
  const n = Number(raw.replaceAll(',', ''));
  check((isRate ? Number.isFinite(n) : Number.isSafeInteger(n)) && n >= min);
  return n;
}

function quote(row, source, day, market, key) {
  const isKrx = source === 'KRX';
  const code = isKrx ? row.ISU_CD : row.srtnCd;
  const name = isKrx ? row.ISU_NM : row.itmsNm;
  check((isKrx ? row.BAS_DD : row.basDt) === day);
  check(typeof code === 'string' && /^[0-9A-Z]{6}$/.test(code));
  check(typeof name === 'string' && name.trim() && name.length <= 200 && !/[<>\u0000-\u001f]/.test(name));
  check(!name.includes(key) && !code.includes(key));
  return {
    code, name: name.trim(), market,
    close: number(isKrx ? row.TDD_CLSPRC : row.clpr, 1),
    change: number(isKrx ? row.CMPPREVDD_PRC : row.vs, -Infinity),
    rate: number(isKrx ? row.FLUC_RT : row.fltRt, -100, true),
    volume: number(isKrx ? row.ACC_TRDVOL : row.trqu),
    value: number(isKrx ? row.ACC_TRDVAL : row.trPrc),
    cap: number(isKrx ? row.MKTCAP : row.mrktTotAmt, 1),
  };
}

export async function readKrxRows(fetchImpl, key, day, endpoint, {fullTable = false, observeStatus} = {}) {
  if (!Object.values(ENDPOINT).includes(endpoint) && endpoint !== 'stk_isu_base_info') throw failure('SETUP');
  if (!/^\d{8}$/.test(day)) throw failure('SETUP');
  const url = KRX + endpoint + '?basDd=' + day;
  const data = await readJSON(fetchImpl, url, { AUTH_KEY: key }, undefined, observeStatus);
  if (['401', '403'].includes(String(data?.respCode))) throw failure('AUTH');
  if (!Array.isArray(data?.OutBlock_1)) throw failure('SCHEMA');
  // KRX full-table stock statistics expose one OutBlock_1, with basDd as the selector.
  // Reject a new pagination or partial-response envelope instead of consuming its first page.
  if (fullTable && Object.keys(data).some(k => !['OutBlock_1','respCode','respMsg'].includes(k))) throw failure('SCHEMA');
  if (fullTable && data.respCode != null && !['0','00','0000','200'].includes(String(data.respCode))) throw failure('SCHEMA');
  return data.OutBlock_1;
}

async function fromKrx(fetchImpl, key, day, markets) {
  const stocks = [];
  for (const market of markets) {
    const rows = await readKrxRows(fetchImpl, key, day, ENDPOINT[market]);
    if (!rows.length) return [];
    for (const row of rows) {
      if (row.MKT_NM !== market) throw failure('MARKET_' + market);
      try { stocks.push(quote(row, 'KRX', day, market, key)); }
      catch { throw failure('QUOTE_' + market); }
    }
  }
  return stocks;
}

export async function fromFsc(fetchImpl, key, day, markets, onComplete, {codesOnly = false, benchmarkRows = false, signal, observeResult} = {}) {
  const strictTable = codesOnly || benchmarkRows;
  const url = new URL(FSC);
  // The portal displays both encoded and decoded versions of a key.
  const decoded = decodeURIComponent(key);
  url.search = new URLSearchParams({
    serviceKey: decoded, basDt: day, resultType: 'json', numOfRows: '1000',
  });
  const stocks = [];
  const seen = new Set();
  let total, received = 0;
  let kospiPrices = 0;
  const marketRows = {KOSPI:0, KOSDAQ:0, KONEX:0};
  let resultMessage = null;
  const safeMessages = new Set(['NORMAL SERVICE.', 'NORMAL SERVICE', 'NORMAL_SERVICE', 'NORMAL_CODE', '정상', '정상처리', '정상 처리', 'OK', 'SUCCESS']);
  let httpStatus;
  for (let page = 1; page <= 20; page++) {
    url.searchParams.set('pageNo', page);
    const { response } = await readJSON(fetchImpl, url, {}, signal, http => {
      httpStatus = http;
      observeResult?.({http_status:http});
    });
    const status = String(response.header.resultCode);
    resultMessage = safeMessages.has(response.header.resultMsg) ? response.header.resultMsg : null;
    if (/^[0-9]{1,3}$/.test(status)) observeResult?.({http_status:httpStatus,result_code:status,result_message:resultMessage});
    if (['20', '30', '31', '32', '401', '403'].includes(status)) throw failure('AUTH');
    if (benchmarkRows) check(status === '00' && httpStatus === 200);
    if (status === '03' && page === 1) return [];
    check(status === '00' || status === '0');
    const { body } = response;
    total ??= number(body.totalCount);
    check(total === number(body.totalCount) && total <= 10000);
    if (strictTable || body.pageNo != null) check(number(body.pageNo) === page);
    if (!total) {
      const items = body.items?.item;
      check(page === 1 && (items == null || (Array.isArray(items) && items.length === 0)));
      if (strictTable) onComplete?.({source:'FSC_TOTAL_COUNT',day,total:0,pages:1,kospi:0,marketRows,unique:0,received_rows:0});
      return [];
    }
    const items = body.items.item;
    const rows = Array.isArray(items) ? items : [items];
    check(rows.length > 0);
    if (benchmarkRows) check(rows.length === Math.min(1000, total - received));
    for (const row of rows) {
      const market = row.mrktCtg ?? row.mrktCls;
      check(row.basDt === day && typeof market === 'string');
      check(typeof row.srtnCd === 'string' && /^[0-9A-Z]{6}$/.test(row.srtnCd) && !seen.has(row.srtnCd));
      seen.add(row.srtnCd);
      if (strictTable) check(['KOSPI','KOSDAQ','KONEX'].includes(market) && row.srtnCd !== '000000');
      if (strictTable) marketRows[market]++;
      if (codesOnly && market === 'KOSPI' && [row.clpr,row.lstgStCnt,row.mrktTotAmt].every(
        value => value != null && /^\d+$/.test(String(value)) && BigInt(value) > 0n)) kospiPrices++;
      if (!markets.includes(market)) continue;
      if (benchmarkRows) {
        check(!row.srtnCd.includes(decoded));
        if (market === 'KOSPI') {
          check(typeof row.itmsNm === 'string' && row.itmsNm.trim().length > 0 &&
            row.itmsNm.length <= 160 && !/[<>\u0000-\u001f]/.test(row.itmsNm) && !row.itmsNm.includes(decoded) && !row.itmsNm.includes(key));
          stocks.push({code:row.srtnCd, name:row.itmsNm.trim(), market, close:row.clpr, shares:row.lstgStCnt, cap:row.mrktTotAmt});
        } else stocks.push({code:row.srtnCd,market});
      } else stocks.push(codesOnly ? {code:row.srtnCd,market} : quote(row, 'FSC', day, market, decoded));
    }
    received += rows.length;
    check(received <= total);
    if (received === total) {
      if (onComplete) onComplete({source:'FSC_TOTAL_COUNT', day, total, pages:page, kospi:stocks.filter(r=>r.market === 'KOSPI').length,
        ...(strictTable ? {marketRows,unique:seen.size,http_status:httpStatus,result_code:status,result_message:resultMessage,received_rows:received,
          kospi_rows_with_close_shares_cap:kospiPrices} : {})});
      return stocks;
    }
  }
  throw failure();
}

function* priorSessions(now) {
  const kst = new Date(now.getTime() + 9 * 3600_000);
  for (let i = 0; i < 14; i++) {
    kst.setUTCDate(kst.getUTCDate() - 1);
    if (kst.getUTCDay() % 6 !== 0) yield kst.toISOString().slice(0, 10);
  }
}

export async function loadMarket({ env = process.env, fetchImpl = globalThis.fetch, now = new Date() } = {}) {
  const selection = (env.MARKETS || 'KOSPI,KOSDAQ').replaceAll(/\s/g, '').toUpperCase();
  if (!['KOSPI', 'KOSPI,KOSDAQ'].includes(selection)) throw failure('SETUP');
  const markets = selection.split(',');
  const providers = [
    { source: 'KRX', key: env.KRX_API_KEY?.trim(), load: fromKrx },
    { source: 'FSC', key: env.DATA_GO_KR_KEY?.trim(), load: fromFsc },
  ].filter(provider => provider.key);
  if (!providers.length) throw failure('SETUP');

  for (const asOf of priorSessions(now)) {
    for (const provider of providers) {
      if (provider.failed) continue;
      const { source, key, load } = provider;
      try {
        let populationControl;
        const stocks = await load(fetchImpl, key, asOf.replaceAll('-', ''), markets, proof=>{populationControl=proof;});
        if (!stocks.length) continue;
        if (new Set(stocks.map(s => s.code)).size !== stocks.length) throw failure('DUPLICATE');
        for (const market of markets) {
          if (stocks.filter(s => s.market === market).length < MIN_ROWS[market]) throw failure('PARTIAL');
        }
        return { asOf, source, fetchedAt: now.toISOString(), stocks, ...(populationControl ? {populationControl} : {}) };
      } catch (error) {
        // Only controlled categories. Never log upstream bodies, URLs, quotes, or exception text.
        const why = error?.code
        if (typeof why === 'string' && /^(?:AUTH|NETWORK|HTTP_\d{3}|FORMAT|SCHEMA|(?:MARKET|QUOTE)_KOS(?:PI|DAQ)|DUPLICATE|PARTIAL)$/.test(why))
          console.warn('feed_check_failed', source, why)
        // Do not retry a rejected key for every day, or log upstream exception text.
        provider.failed = error?.code === 'AUTH' ? 'AUTH' : 'UPSTREAM';
      }
    }
    if (providers.every(p => p.failed)) break;
  }
  throw failure(providers.find(p => p.failed)?.failed || 'EMPTY');
}
