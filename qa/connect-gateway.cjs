'use strict';
// Private bridge tests. Calls both real relay adapters using in-memory mocks.
// No port is opened and no request leaves this process.
const assert = require('node:assert/strict');
const test = require('node:test');
const { createHash, randomUUID } = require('node:crypto');
const { createGateway, issueGrant } = require('../server/connect.cjs');
const origin = 'https://abdulazizaljohani.github.io';
const start = Date.parse('2026-12-13T12:00:00.000Z');
const companyId = 'DEMO_ONLY';
const link = '/api/connect/status', gps = '/api/telematics/snapshot', ledger = '/api/qoyod/snapshot';
const feed = 'https://fleet.invalid/demo';
const pair = issueGrant(start);
const client = {
  origin, authorization: 'Bearer ' + pair.code,
  'x-zimam-company': companyId, 'sec-fetch-site': 'cross-site'
};
const grant = {
  ZIMAM_CONNECT_COMPANY: companyId, ZIMAM_CONNECT_HASH: pair.digest,
  ZIMAM_CONNECT_EXPIRES: pair.expiresAt
};
const tracking = { ZIMAM_TRACKING_FEED_URL: feed, ZIMAM_TRACKING_BEARER: randomUUID() };
const books = { ZIMAM_QOYOD_API_KEY: randomUUID() };
const whole = { ...grant, ...tracking, ...books };
const sample = {
  companyId, vehicles: [{ plate: 'DEMO 123', observedAt: new Date(start).toISOString(), fuelLiters: 42, privateId: randomUUID() }]
};
const invoice = {
  companyId, currency: 'SAR', invoices: [{
    id: 23, reference: 'TEST-23', issue_date: '2026-12-13', status: 'Paid',
    total: '18.25', paid_amount: '18.25', due_amount: '0.00', personal: randomUUID()
  }], meta: { current_page: 1, total_pages: 1, total_count: 1 }
};

function mock(env = whole, fetch) {
  const requests = [];
  let time = start;
  const fetchImpl = async (url, opts) => {
    requests.push({ url, opts });
    if (fetch) return fetch(url, opts);
    if (url === feed) return Response.json(sample);
    const target = new URL(url);
    if (target.origin === 'https://api.qoyod.com' && target.pathname === '/2.0/invoices') return Response.json(invoice);
    throw Error();
  };
  const run = createGateway(env, { fetchImpl, now: () => time });
  const get = (url, headers = {}, more = {}) => run({ method: 'GET', url, headers: { ...client, ...headers }, ...more });
  return { run, get, requests, tick(ms) { time += ms; } };
}
test('pairing produces distinct high-entropy grants with SHA-256 verifier and bounded UTC expiry', () => {
  assert.match(pair.code, /^zp1_[A-Za-z0-9_-]{43}$/);
  assert.notEqual(pair.code, issueGrant(start).code);
  assert.equal(createHash('sha256').update(pair.code).digest('hex'), pair.digest);
  assert.equal(Date.parse(pair.expiresAt) - start, 12 * 3600000);
});
test('gateway rejects ambiguous origins, invalid grants, excessive lifetime and provider credential reuse', () => {
  for (const invalid of [
    { ZIMAM_CONNECT_COMPANY: '' }, { ZIMAM_CONNECT_HASH: pair.code }, { ZIMAM_CONNECT_HASH: '' },
    { ZIMAM_CONNECT_EXPIRES: '' }, { ZIMAM_CONNECT_EXPIRES: '2026-12-14' },
    { ZIMAM_CONNECT_EXPIRES: '2026-12-13T12:00:00Z' }, { ZIMAM_CONNECT_EXPIRES: '2026-12-14T00:00:01Z' },
    { ZIMAM_CONNECT_EXPIRES: '2026-12-13T24:00:00Z' },
    { ZIMAM_CONNECT_ORIGIN: 'https://*.github.io' }, { ZIMAM_CONNECT_ORIGIN: origin + '/zimam/' },
    { ZIMAM_CONNECT_ORIGIN: 'https://name@invalid.example' }, { ZIMAM_CONNECT_ORIGIN: 'http://example.invalid' },
    { ZIMAM_TRACKING_COMPANY: 'foreign' }, { ZIMAM_QOYOD_COMPANY: 'foreign' },
    { ZIMAM_QOYOD_API_KEY: pair.code }, { ZIMAM_TRACKING_BEARER: pair.code }
  ]) assert.throws(() => mock({ ...whole, ...invalid }));
  assert.throws(() => mock(grant));
  assert.doesNotThrow(() => mock({ ...whole, ZIMAM_CONNECT_EXPIRES: '2026-12-13T12:30:00Z' }));
});
test('status advertises only configured services without touching either provider', async () => {
  for (const [config, flags] of [[whole, [true,true]], [{ ...grant, ...books }, [true,false]], [{ ...grant, ...tracking }, [false,true]]]) {
    const { get, requests } = mock(config);
    const [qoyod, fleet] = flags;
    const res = await get(link);
    assert.deepEqual(res.body, { ok: true, companyId, expiresAt: pair.expiresAt, services: { qoyod, tracking: fleet } });
    assert.equal(res.status, 200);
    if (!qoyod || !fleet) assert.equal((await get(qoyod ? gps : ledger)).body.code, 'unavailable');
    assert.equal(requests.length, 0);
  }
});
test('CORS preflight is limited to exact browser origin, routes, GET and authorized headers', async () => {
  const { run, requests } = mock();
  const preflight = (url, extra = {}) => run({ method: 'OPTIONS', url, headers: {
    origin, 'access-control-request-method': 'GET',
    'access-control-request-headers': 'Authorization, X-Zimam-Company', ...extra
  }});
  for (const url of [link,gps,ledger]) {
    const { status, headers, body } = await preflight(url);
    assert.equal(status, 204); assert.equal(body,null);
    assert.equal(headers['Access-Control-Allow-Origin'], origin);
    assert.equal(headers['Access-Control-Allow-Methods'], 'GET');
    assert.equal(headers['Access-Control-Allow-Credentials'], undefined);
    assert.match(headers.Vary, /Origin/);
  }
  for (const mismatch of [origin+'/', origin+'.invalid', 'null', undefined]) {
    const result = await preflight(link, { origin: mismatch });
    assert.equal(result.headers['Access-Control-Allow-Origin'], undefined);
    assert.equal(result.status,403);
  }
  assert.equal((await preflight(gps, { 'access-control-request-method':'POST' })).status,403);
  assert.equal((await preflight(link, { 'access-control-request-headers':'x-zimam-company, authorization, x-zimam-gateway' })).status,403);
  assert.equal((await preflight('/api/voice/transcribe')).status,404);
  assert.equal(requests.length,0);
});
test('missing, malformed, duplicate, expired and wrong-tenant authorizations never reach a provider', async () => {
  const { get, requests, tick } = mock();
  for (const change of [{ origin: 'https://unknown.invalid' }, { authorization: undefined },
    { authorization: client.authorization + 'x' }, { authorization: 'Bearer ' + issueGrant().code },
    { 'x-zimam-company': 'foreign' }, { cookie:'untrusted' }, { 'transfer-encoding':'chunked' },
    { 'content-length':'100' }]) {
    const res = await get(gps,change);
    assert.equal(res.status,403); assert.deepEqual(res.body, { ok:false,code:'forbidden' });
  }
  assert.equal((await get(ledger, {}, { headersDistinct: { authorization:['wrong',client.authorization] } })).status,403);
  assert.equal((await get(gps,{}, { method:'POST' })).status,405);
  assert.equal((await get(gps+'?companyId=other')).status,404);
  tick(12 * 3600000);
  assert.equal((await get(link)).status,403);
  assert.equal((await get(ledger)).status,403);
  assert.equal(requests.length,0);
});
test('both adapters preserve the company and send only their own provider credentials', async () => {
  const { get, requests } = mock();
  for (const url of [gps,ledger]) {
    const result = await get(url, { 'x-zimam-authorized-company':'untrusted','x-zimam-gateway':'untrusted' });
    assert.equal(result.status,200); assert.equal(result.body.companyId,companyId);
    assert.equal(result.headers['Cache-Control'],'private, no-store');
    assert.equal(result.headers['Access-Control-Allow-Origin'], origin);
    assert.equal(result.headers['Set-Cookie'],undefined);
    if (url===gps) assert.equal(result.body.vehicles[0].fuelLiters,42);
    else assert.equal(result.body.invoices[0].totalHalalas,1825);
    const serialized = JSON.stringify(result);
    for (const v of [pair.code,pair.digest,books.ZIMAM_QOYOD_API_KEY,tracking.ZIMAM_TRACKING_BEARER,
      sample.vehicles[0].privateId, invoice.invoices[0].personal]) assert(!serialized.includes(v));
  }
  assert.equal(requests.length,2);
  assert.deepEqual(requests[0].opts.headers,{ Accept:'application/json',Authorization:'Bearer '+tracking.ZIMAM_TRACKING_BEARER });
  assert.deepEqual(requests[1].opts.headers,{ Accept:'application/json','API-KEY':books.ZIMAM_QOYOD_API_KEY });
  assert(!JSON.stringify(requests).includes(pair.code));
});
test('expiry while a response is pending suppresses the data', async () => {
  const { get, tick } = mock(whole, async () => {
    tick(12 * 3600000);
    return Response.json(sample);
  });
  const result = await get(gps);
  assert.equal(result.status,403);
  assert.deepEqual(result.body,{ok:false,code:'forbidden'});
});
test('errors do not leak upstream data or grant material', async () => {
  const { get } = mock(whole, async () => new Response(pair.code, {status:401}));
  for (const url of [ledger,gps]) {
    const res = await get(url);
    assert.equal(res.status,502);
    assert.deepEqual(res.body,{ok:false,code:'upstream_auth'});
  }
});
test('invalid attempts and provider requests have separate bounded per-minute quotas', async () => {
  const { get, tick, requests } = mock();
  for(let i=0;i<60;i++) assert.equal((await get(gps,{authorization:''})).status,403);
  assert.equal((await get(link,{authorization:''})).status,429);
  for(let i=0;i<30;i++) assert.equal((await get(link)).status,200);
  assert.equal((await get(ledger)).status,429);
  assert.equal(requests.length,0);
  tick(60000);
  assert.equal((await get(ledger)).status,200);
  assert.equal(requests.length,1);
});
