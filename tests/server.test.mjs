import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { app } from '../server.mjs';
import { marketStore, slot } from '../market-store.mjs';

const env = { PORT_PASSWORD: 'local-test-password', KRX_API_KEY: 'test-only-key', RENDER: 'true' };
const kst = str => new Date(str + '+09:00');
const snapshot = (now, asOf = '2026-12-24') => ({
  asOf, source: 'KRX', fetchedAt: now.toISOString(),
  stocks: [{ code: '0000A1', name: '비공개 예시', market: 'KOSPI', close: 12340 }],
});

test('KST slots match 08:20 Mon–Sat, 13:35 Mon–Fri, no Sunday fetch', () => {
  const cases = [
    ['2026-12-26T08:19:59', '2026-12-25T13:35'],
    ['2026-12-26T08:20:00', '2026-12-26T08:20'],
    ['2026-12-26T13:35:00', '2026-12-26T08:20'],
    ['2026-12-27T22:00:00', '2026-12-26T08:20'],
    ['2026-12-28T08:19:59', '2026-12-26T08:20'],
    ['2026-12-28T08:20:00', '2026-12-28T08:20'],
    ['2026-12-28T13:34:59', '2026-12-28T08:20'],
    ['2026-12-28T13:35:00', '2026-12-28T13:35'],
    ['2026-12-29T00:00:00', '2026-12-28T13:35'],
  ];
  for (const [now, expected] of cases) assert.equal(slot(kst(now)), kst(expected).getTime(), now);
});

test('concurrent checks share one load, manual cooldown and next slot are respected', async () => {
  const gate = Promise.withResolvers();
  let calls = 0, now = kst('2026-12-28T13:33:30');
  const store = await marketStore({
    clock: () => now,
    load: async time => { calls++; await gate.promise; return snapshot(time); },
  });
  const concurrent = [store.get(), store.get(true), store.get()];
  assert.equal(calls, 1);
  gate.resolve();
  const results = await Promise.all(concurrent);
  assert.ok(results.every(r => r.snapshot === results[0].snapshot && !r.error));
  now = kst('2026-12-28T13:34:29');
  await store.get(true);
  assert.equal(calls, 1);
  now = kst('2026-12-28T13:34:30');
  await store.get(true);
  assert.equal(calls, 2);
  now = kst('2026-12-28T13:35:00');
  await store.get();
  assert.equal(calls, 3);
  now = kst('2026-12-28T23:00:00');
  await store.get();
  assert.equal(calls, 3);
});

test('failed updates, empty snapshots and older dates keep the last validated file', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'port-store-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  let now = kst('2026-12-28T08:20:00'), calls = 0;
  const config = {
    directory, clock: () => now,
    load: async time => {
      calls++;
      if (calls === 2) throw new Error(env.KRX_API_KEY);
      if (calls === 3) return { ...snapshot(time), stocks: [] };
      if (calls === 4) return snapshot(time, '2026-12-23');
      return snapshot(time, calls === 1 ? '2026-12-24' : '2026-12-28');
    },
  };
  const store = await marketStore(config);
  const first = await store.get();
  assert.deepEqual(first.snapshot, snapshot(now));
  const restarted = await marketStore(config);
  assert.deepEqual((await restarted.get()).snapshot, first.snapshot);
  assert.equal(calls, 1);
  for (const [when, error, count] of [
    ['13:35:00', 'UPDATE', 2], ['13:44:59', 'UPDATE', 2],
    ['13:45:00', 'EMPTY', 3], ['13:55:00', 'EMPTY', 4],
  ]) {
    now = kst('2026-12-28T' + when);
    const result = await restarted.get();
    assert.equal(calls, count);
    assert.equal(result.error, error);
    assert.deepEqual(result.snapshot, first.snapshot);
    assert.deepEqual(JSON.parse(await readFile(join(directory, 'market.json'), 'utf8')), first.snapshot);
  }
  now = kst('2026-12-29T08:20:00');
  const updated = await restarted.get();
  assert.equal(updated.error, null);
  assert.equal(updated.snapshot.asOf, '2026-12-28');
});

// Exercise the actual HTTP handler without opening a socket, even in restricted CI.
async function client(t, config = {}) {
  const server = await app({ env, load: async now => snapshot(now), ...config });
  t.after(() => server.emit('close'));
  return async (url = '/api/market', { method = 'GET', headers = {}, body } = {}) => {
    const content = typeof body === 'string' ? body : JSON.stringify(body);
    const req = Object.assign(Readable.from(content ? [Buffer.from(content)] : []), {
      method, url, socket: { remoteAddress: '127.0.0.1' },
      headers: { 'content-type': 'application/json', ...headers },
    });
    const reply = { headers: {} };
    await server.listeners('request')[0](req, {
      setHeader(name, value) { reply.headers[name.toLowerCase()] = value; },
      writeHead(status, fields) {
        reply.status = status;
        for (const [name, value] of Object.entries(fields)) this.setHeader(name, value);
      },
      end(raw) { reply.body = JSON.parse(raw); },
    });
    assert.match(reply.headers['cache-control'], /no-store/);
    assert.doesNotMatch(JSON.stringify(reply), /local-test-password|test-only-key/);
    return reply;
  };
}

test('missing API keys fail closed, health still works', async t => {
  for (const incomplete of [{}, { PORT_PASSWORD: env.PORT_PASSWORD }, { ...env, KRX_API_KEY: ' ' }]) {
    let calls = 0;
    const request = await client(t, { env: incomplete, load: async () => { calls++; } });
    assert.deepEqual((await request('/healthz')).body, { ok: true });
    for (const path of ['/api/market', '/api/refresh']) {
      const result = await request(path);
      assert.equal(result.status, 503);
      assert.deepEqual(result.body, { error: 'SETUP' });
    }
    assert.equal(calls, 0);
  }
});

test('collection runs with a valid feed but cannot disclose quotes before access is configured', async t => {
  for (const password of ['', 'short', '                    ', 'dummy-test-only-key']) {
    let calls = 0;
    const request = await client(t, { env: { PORT_PASSWORD: password, KRX_API_KEY: 'dummy-test-only-key' },
      load: async now => { calls++; return snapshot(now); } });
    for (const method of ['GET','POST','DELETE']) {
      const result = await request('/api/market', {method, body:{password}});
      assert.equal(result.status, 503);
      assert.deepEqual(result.body, {error:'ACCESS_SETUP'});
    }
    const result = await request('/api/refresh');
    assert.equal(result.status, 200);
    assert.deepEqual(result.body, {ok:true,source:'KRX',asOf:'2026-12-24',count:1,fetchedAt:result.body.fetchedAt});
    assert.ok(Number.isFinite(Date.parse(result.body.fetchedAt)));
    assert.equal((await request('/api/refresh')).status,200);
    assert.equal(calls,1);
  }
});

test('admin access rejects eight characters, padding and a reused nine-character API key', async t => {
  for (const password of ['01234567', ' 01234567 ', '1234567🔒', 'key123456']) {
    const request = await client(t, { env: { ...env, PORT_PASSWORD: password, KRX_API_KEY: 'key123456' } });
    const result = await request('/api/market', { method: 'POST', body: { password } });
    assert.equal(result.status, 503);
    assert.deepEqual(result.body, { error: 'ACCESS_SETUP' });
    assert.equal(result.headers['set-cookie'], undefined);
  }
});

test('nine characters enable the login form but only the exact password creates a session', async t => {
  for (const password of ['012345678', 'test!가123', 'a-longer-test']) {
    const request = await client(t, { env: { ...env, PORT_PASSWORD: password } });
    const anonymous = await request();
    assert.equal(anonymous.status, 401);
    assert.deepEqual(anonymous.body, { error: 'LOGIN' });
    const post = value => request('/api/market', { method: 'POST', body: { password: value } });
    const wrong = await post(password.slice(1));
    assert.equal(wrong.status, 401);
    assert.equal(wrong.headers['set-cookie'], undefined);
    const login = await post(password);
    assert.equal(login.status, 200);
    const cookie = login.headers['set-cookie'].split(';')[0];
    assert.equal((await request('/api/market', { headers: { cookie } })).status, 200);
    assert.equal((await request('/api/market', { method: 'DELETE', headers: { cookie } })).status, 200);
    assert.equal((await request('/api/market', { headers: { cookie } })).status, 401);
  }
});

test('nine-character admin configuration keeps the login attempt limit', async t => {
  const request = await client(t, { env: { ...env, PORT_PASSWORD: 'test!가123' } });
  const attempt = () => request('/api/market', { method: 'POST', body: { password: 'wrong' } });
  for (let i = 0; i < 8; i++) assert.equal((await attempt()).status, 401);
  const blocked = await attempt();
  assert.equal(blocked.status, 429);
  assert.equal(blocked.headers['set-cookie'], undefined);
});

test('public health and refresh expose no market data; no private files served', async t => {
  const request = await client(t);
  assert.deepEqual((await request('/healthz')).body,{ok:true});
  const refreshed=await request('/api/refresh');
  assert.equal(refreshed.status,200);
  assert.deepEqual(Object.keys(refreshed.body).sort(),['asOf','count','fetchedAt','ok','source']);
  for (const path of ['/.env', '/server.mjs', '/market.json', '/data/market.json', '/feed.mjs']) {
    assert.equal((await request(path)).status, 404);
  }
  const anon = await request();
  assert.equal(anon.status, 401);
  assert.deepEqual(anon.body, { error: 'LOGIN' });
  const manual = await request('/api/market', { method: 'POST', body: { refresh: true } });
  assert.equal(manual.status, 401);
});

test('login issues a private HTTP-only cookie and logout clears it', async t => {
  const request = await client(t);
  const login = await request('/api/market', { method: 'POST', body: { password: env.PORT_PASSWORD } });
  assert.equal(login.status, 200);
  const header = login.headers['set-cookie'];
  for (const attr of ['HttpOnly', 'Path=/', 'SameSite=Strict', 'Max-Age=43200', 'Secure']) {
    assert.ok(header.split('; ').includes(attr));
  }
  const cookie = header.split(';')[0];
  const result = await request('/api/market', { headers: { cookie } });
  assert.equal(result.status, 200);
  assert.equal(result.body.stocks[0].name, '비공개 예시');
  assert.equal(result.body.warning, null);
  const invalid = await request('/api/market', { headers: { cookie: 'port_sid=invalid' } });
  assert.equal(invalid.status, 401);
  const logout = await request('/api/market', { method: 'DELETE', headers: { cookie } });
  assert.equal(logout.status, 200);
  assert.match(logout.headers['set-cookie'], /^port_sid=;.*Max-Age=0/);
});

test('bad login, cross-site submissions and invalid request formats are rejected', async t => {
  const request = await client(t);
  const post = (body, headers = {}) => request('/api/market', { method: 'POST', headers, body });
  const valid = { password: env.PORT_PASSWORD };
  assert.equal((await post(valid, { 'sec-fetch-site': 'cross-site' })).status, 403);
  assert.equal((await post(valid, { 'content-type': 'text/plain' })).status, 403);
  assert.equal((await post('{')).status, 400);
  assert.equal((await post('x'.repeat(1025))).status, 413);
  const wrong = await post({ password: 'incorrect' });
  assert.equal(wrong.status, 401);
  assert.equal(wrong.headers['set-cookie'], undefined);
  assert.deepEqual(wrong.body, { error: 'PASSWORD' });
});

test('a failed initial load reports only a safe status', async t => {
  const request = await client(t, { load: async () => { throw new Error(env.KRX_API_KEY); } });
  const health = await request('/api/refresh');
  assert.equal(health.status, 503);
  assert.deepEqual(health.body, { ok: false, error:'UPDATE' });
  const login = await request('/api/market', { method: 'POST', body: { password: env.PORT_PASSWORD } });
  assert.equal(login.status, 503);
  assert.deepEqual(login.body, { error: 'UPDATE' });
});

test('Render serves the shared session validation dependency used by screens and indices', async t => {
  const server = await app({ env, load: async now => snapshot(now) });
  t.after(() => server.emit('close'));
  const req = { method: 'GET', url: '/session-basis.js', headers: {}, socket: {remoteAddress:'127.0.0.1'} };
  const res = {
    setHeader() {},
    writeHead(status, headers) { this.status = status; this.type = headers['Content-Type']; },
    end(bytes) { this.bytes = bytes; }
  };
  await server.listeners('request')[0](req, res);
  assert.equal(res.status, 200);
  assert.match(res.type, /javascript/);
  assert.deepEqual(res.bytes, await readFile(new URL('../public/session-basis.js', import.meta.url)));
});
