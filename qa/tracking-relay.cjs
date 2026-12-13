'use strict';

// No sockets, provider accounts, external requests, or persistent test secrets.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { createRelay, createServer } = require('../server/tracking.cjs');
const companyId = 'test-company';
const proxy = randomUUID(), bearer = randomUUID(), oauthSecret = randomUUID();
const url = '/api/telematics/snapshot';
const feed = 'https://fleet.invalid/snapshot';
const tokenURL = 'https://identity.invalid/token';
const at = '2026-12-13T12:00:00.000Z';
const now = () => Date.parse(at);
const unit = { plate: '۱۲٣  أ ب', observedAt: '2026-12-13T15:00:00+03:00' };
const doc = (row = {}) => ({ companyId, vehicles: [{ ...unit, ...row }] });
const config = changes => Object.fromEntries(Object.entries({
  COMPANY: companyId, PROXY_SECRET: proxy, FEED_URL: feed, BEARER: bearer, ...changes
}).map(([k, v]) => ['ZIMAM_TRACKING_' + k, v]));
const oauth = { BEARER: '', TOKEN_URL: tokenURL, CLIENT_ID: 'fleet+reader',
  CLIENT_SECRET: oauthSecret, SCOPE: 'snapshot.read' };
const request = (changes = {}) => ({ method: 'GET', url, headers: {
  'x-zimam-company': companyId, 'x-zimam-gateway': proxy, 'x-zimam-authorized-company': companyId,
  'sec-fetch-site': 'same-origin', ...changes
} });
const fixture = (payload, changes) => createRelay(config(changes), {
  now, fetchImpl: async () => Response.json(payload)
})(request());
const error = (status, code) => ({ status, body: { ok: false, code } });
const invalid = error(502, 'bad_feed');

test('defaults deny startup and reject ambiguous credentials, unsafe endpoints and invalid paths', () => {
  assert.throws(() => createRelay({}));
  for (const change of [
    { COMPANY: '' }, { PROXY_SECRET: '' }, { PROXY_SECRET: bearer }, { BEARER: '' },
    { API_KEY: randomUUID() }, { TOKEN_URL: tokenURL }, { ...oauth, CLIENT_SECRET: '' },
    { ...oauth, TOKEN_URL: 'http://identity.invalid/' }, { BEARER: 'a\nb' },
    { FEED_URL: 'http://fleet.invalid/' }, { FEED_URL: 'https://user@fleet.invalid/' },
    { FEED_URL: feed + '?key=private' }, { FEED_URL: feed + '#fragment' },
    { MAP: '{' }, { MAP: '{"rows":"__proto__.records"}' }, { MAP: '{"fields":{"driver":"name"}}' }
  ]) assert.throws(() => createRelay(config(change)), /configuration/);
});

test('only GET on the fixed route, with gateway and two agreeing company scopes', async () => {
  let hits = 0;
  const relay = createRelay(config(), { now, fetchImpl: async () => { hits++; } });
  for (const headers of [
    { 'x-zimam-gateway': undefined }, { 'x-zimam-gateway': randomUUID() },
    { 'x-zimam-authorized-company': 'another' }, { 'x-zimam-authorized-company': undefined },
    { 'x-zimam-company': 'another' }, { 'x-zimam-company': undefined },
    { 'sec-fetch-site': 'cross-site' }, { 'sec-fetch-site': 'same-site' }
  ]) assert.deepEqual(await relay(request(headers)), error(403, 'forbidden'));
  assert.deepEqual(await relay({ ...request(), method: 'POST' }), error(405, 'method'));
  for (const target of [url + '?url=https://example.invalid/', url + '/', '/api/telematics/sts-proxy'])
    assert.deepEqual(await relay({ ...request(), url: target }), error(404, 'not_found'));
  assert.equal(hits, 0);
});

test('snapshot response is private with no cookie, CORS grant or other provider metadata', async () => {
  const server = createServer(config(), { now, fetchImpl: async () => Response.json(doc()) });
  assert.equal(server.listening, false);
  let statusCode, headers;
  const body = await new Promise(resolve => {
    server.emit('request', request(), {
      writeHead(code, hdrs) { statusCode = code; headers = hdrs; }, end: resolve
    });
  });
  assert.equal(statusCode, 200);
  assert.match(headers['Cache-Control'], /no-store/);
  assert.equal(headers['Cross-Origin-Resource-Policy'], 'same-origin');
  assert.equal(headers['Access-Control-Allow-Origin'], undefined);
  assert.equal(headers['Set-Cookie'], undefined);
  assert.equal(JSON.parse(body).companyId, companyId);
});

test('bearer and API key stay in upstream headers only and browser cookies are never forwarded', async () => {
  const api = randomUUID();
  for (const [change, auth] of [[{}, { Authorization: 'Bearer ' + bearer }],
    [{ API_KEY: api, BEARER: '' }, { 'X-API-Key': api }]]) {
    const calls = [];
    const relay = createRelay(config(change), { now, fetchImpl: async (...args) => {
      calls.push(args);
      return Response.json({ ...doc({ password: proxy, driverName: 'test', serial: api }), secret: bearer });
    } });
    const result = await relay(request({ cookie: randomUUID(), authorization: randomUUID(), url: tokenURL }));
    assert.deepEqual(result, { status: 200, body: { ok: true, fetchedAt: at, companyId,
      vehicles: [{ plate: '123 أ ب', observedAt: at }] } });
    assert.equal(calls.length, 1);
    const [[address, options]] = calls;
    assert.equal(address, feed);
    assert.deepEqual(options.headers, { Accept: 'application/json', ...auth });
    assert.equal(options.redirect, 'error');
    assert.equal(options.credentials, 'omit');
    assert.equal(options.cache, 'no-store');
    assert.equal(options.method, 'GET');
    assert(options.signal instanceof AbortSignal);
  }
});

test('mapped nested arrays use explicit provider scope, UTC and units without losing zero or false', async () => {
  const MAP = JSON.stringify({ rows: 'data.units', companyId: 'data.fleet', fields: {
    plate: 'truck.id', observedAt: 'gps.timestamp', lat: 'gps.lat', lng: 'gps.lon',
    engineOn: 'ignition', fuelLiters: 'diesel.level'
  } });
  const entry = { gps: { timestamp: at, lat: '0', lon: '-2.55' }, truck: { id: unit.plate },
    ignition: false, diesel: { level: 0 }, engineHrs: 2.5, idleHrs: 1, speedKph: 0, distanceKm: '0.5',
    odometerKm: 400, tankCapacityLiters: 600, consumedLiters: 0.75, isLoaded: true,
    compressorHrs: 0.32, stationaryDropLiters: 0 };
  const result = await fixture({ data: { fleet: 8, units: [entry] } }, { MAP, REMOTE_COMPANY: '8' });
  assert.deepEqual(result.body.vehicles, [{
    plate: '123 أ ب', observedAt: at, lat: 0, lng: -2.55, engineOn: false, fuelLiters: 0,
    engineHrs: 2.5, idleHrs: 1, speedKph: 0, distanceKm: 0.5, odometerKm: 400,
    tankCapacityLiters: 600, consumedLiters: 0.75, isLoaded: true, compressorHrs: 0.32, stationaryDropLiters: 0
  }]);
  assert.equal(result.body.companyId, companyId);
  assert.deepEqual(await fixture({ data: { fleet: 9, units: [entry] } }, { MAP, REMOTE_COMPANY: '8' }), invalid);
});

test('an unscoped array requires explicit single-company confirmation and cannot override conflicting IDs', async () => {
  const mapped = { MAP: '{"rows":""}' };
  assert.deepEqual(await fixture([unit], mapped), invalid);
  assert.equal((await fixture([{ ...unit, companyId }], mapped)).status, 200);
  assert.equal((await fixture([unit], { ...mapped, SINGLE_COMPANY: '1' })).status, 200);
  for (const conflict of [{ tenantId: 'other' }, { company_id: 'other' }, { companyId: null }])
    assert.deepEqual(await fixture(doc(conflict), { SINGLE_COMPANY: '1' }), invalid);
  assert.deepEqual(await fixture({ vehicles: [unit, { ...unit, plate: '2', companyId }] }), invalid);
  assert.deepEqual(await fixture({ companyId: 'wrong', vehicles: [] }), invalid);
  assert.deepEqual((await fixture({ companyId, vehicles: [] })).body.vehicles, []);
});

test('bad identities, ambiguous snapshots, provider errors and oversized fleets fail as a whole', async () => {
  for (const plate of ['', '\n1', 'a'.repeat(41), 'ت\u202e١', '<img>', '+12', {}, '١/٢', 'عام', 'Unknown'])
    assert.deepEqual(await fixture(doc({ plate })), invalid);
  for (const v of [
    { companyId, vehicles: [{ ...unit, plate: '٠۱۲-a' }, { ...unit, plate: '012 A' }] },
    { companyId, vehicles: [unit, { ...unit, plate: '123 اب' }] },
    { companyId, vehicles: [unit, null] }, { companyId, vehicles: {} },
    { ...doc(), ok: false }, { ...doc(), error: proxy },
    { companyId, vehicles: Array.from({ length: 1001 }, (_, i) => ({ ...unit, plate: String(i) })) }
  ]) assert.deepEqual(await fixture(v), invalid);
});

test('clock, timezone and calendar are checked before conversion, stale observations keep their time', async () => {
  for (const observedAt of [null, 10, '2026-12-13', '2026-12-13T12:00:00',
    '2026-12-13T12:05:01Z', '2026-02-29T06:00:00Z', '2026-10-12T12:00:00+22:59'])
    assert.deepEqual(await fixture(doc({ observedAt })), invalid);
  const stale = '2026-01-01T00:00:00.000Z';
  assert.equal((await fixture(doc({ observedAt: stale }))).body.vehicles[0].observedAt, stale);
});

test('inconsistent telemetry, missing coordinate pairs and string flags never become valid readings', async () => {
  for (const row of [
    { lat: 0 }, { lng: 0 }, { lat: 91, lng: 0 }, { lat: 30, lng: -181 }, { speedKph: 301 },
    { distanceKm: -1 }, { distanceKm: '20 miles' }, { odometerKm: '4e99' }, { idleHrs: false },
    { idleHrs: 25 }, { engineHrs: 2, idleHrs: 3 }, { engineHrs: 1, compressorHrs: 4 },
    { fuelLiters: -1 }, { tankCapacityLiters: 0 }, { fuelLiters: 20, tankCapacityLiters: 10 },
    { consumedLiters: '' }, { stationaryDropLiters: -12 }, { engineOn: 'false' }, { isLoaded: 0 }
  ]) assert.deepEqual(await fixture(doc(row)), invalid);
});

test('OAuth client credentials are isolated, cached until refresh margin, then automatically renewed', async () => {
  const calls = [], tokens = [randomUUID(), randomUUID()];
  let time = now(), issued = 0;
  const relay = createRelay(config(oauth), { now: () => time, fetchImpl: async (address, options) => {
    calls.push({ address, options });
    return address === tokenURL ? Response.json({ access_token: tokens[issued++], token_type: 'Bearer',
      expires_in: 300 }) : Response.json(doc());
  } });
  for (const elapsed of [0, 250, 271]) {
    time = now() + elapsed * 1000;
    assert.equal((await relay(request())).status, 200);
  }
  assert.deepEqual(calls.map(c => c.address), [tokenURL, feed, feed, tokenURL, feed]);
  assert.equal(calls[0].options.method, 'POST');
  assert.equal(calls[0].options.headers.Authorization, 'Basic ' +
    Buffer.from('fleet%2Breader:' + oauthSecret).toString('base64'));
  assert.deepEqual(Object.fromEntries(calls[0].options.body), { grant_type: 'client_credentials', scope: oauth.SCOPE });
  assert.equal(calls[1].options.headers.Authorization, 'Bearer ' + tokens[0]);
  assert.equal(calls[4].options.headers.Authorization, 'Bearer ' + tokens[1]);
});

test('OAuth retries a revoked token once only and does not echo a provider error', async () => {
  for (const recover of [false, true]) {
    let issues = 0, hits = 0;
    const relay = createRelay(config(oauth), { now, fetchImpl: async address => {
      if (address === tokenURL) {
        issues++;
        return Response.json({ access_token: randomUUID(), token_type: 'bearer', expires_in: 100 });
      }
      hits++;
      return hits === 2 && recover ? Response.json(doc()) : new Response(proxy, { status: 401 });
    } });
    const result = await relay(request());
    if (recover) assert.equal(result.status, 200);
    else assert.deepEqual(result, error(502, 'upstream_auth'));
    assert.equal(issues, 2);
    assert.equal(hits, 2);
  }
});

test('OAuth rejects invalid token JSON, missing type and oversized token responses without a data request', async () => {
  for (const token of [{ access_token: 'a' }, { token_type: 'basic', access_token: 'b' },
    { token_type: 'bearer', access_token: 'bad token' }, { token_type: 'bearer', access_token: 'x'.repeat(66000) }]) {
    const urls = [];
    const relay = createRelay(config(oauth), { now, fetchImpl: async address => {
      urls.push(address); return Response.json(token);
    } });
    assert.deepEqual(await relay(request()), error(502, 'upstream_auth'));
    assert.deepEqual(urls, [tokenURL]);
  }
});

test('parallel requests share one provider operation, never a previous result or a denied session', async () => {
  let calls = 0;
  const relay = createRelay(config(), { now, fetchImpl: async () => {
    if (++calls === 1) return Response.json(doc());
    throw new Error('private provider message: ' + proxy);
  } });
  const replies = await Promise.all([relay(request()), relay(request()),
    relay(request({ 'x-zimam-authorized-company': 'other' }))]);
  assert.deepEqual(replies.map(r => r.status), [200, 200, 403]);
  assert.equal(calls, 1);
  assert.deepEqual(await relay(request()), error(502, 'upstream'));
  assert.equal(calls, 2);
});

test('timeouts, provider throttling, oversized payloads and non-JSON responses have bounded public errors', async () => {
  const mime = { 'Content-Type': 'application/json' };
  for (const [fetchImpl, expected] of [
    [async () => { throw new DOMException(proxy, 'TimeoutError'); }, error(504, 'timeout')],
    [async () => new Response(bearer, { status: 403 }), error(502, 'upstream_auth')],
    [async () => new Response(proxy, { status: 429 }), error(503, 'rate_limited')],
    [async () => new Response(proxy, { status: 503 }), error(502, 'upstream')],
    [async () => new Response('not JSON', { headers: mime }), invalid],
    [async () => new Response(JSON.stringify(doc())), invalid],
    [async () => new Response(Buffer.from([255]), { headers: mime }), invalid],
    [async () => Response.json(doc(), { headers: { 'Content-Length': '2097153' } }), invalid],
    [async () => Response.json({ ...doc(), filler: 'a'.repeat(2097153) }), invalid]
  ]) assert.deepEqual(await createRelay(config(), { now, fetchImpl })(request()), expected);
});
