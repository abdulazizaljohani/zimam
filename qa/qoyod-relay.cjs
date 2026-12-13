'use strict';

// In-memory synthetic responses only. No provider or network sockets.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { createRelay, createServer } = require('../server/qoyod.cjs');
const companyId = 'local-demo', remote = '245';
const apiKey = randomUUID(), gateway = randomUUID();
const url = '/api/qoyod/snapshot', api = 'https://api.qoyod.com/2.0/invoices?q%5Bs%5D=id+asc';
const fetchedAt = '2026-12-13T09:12:00.000Z', now = () => Date.parse(fetchedAt);
const config = extra => Object.fromEntries(Object.entries({
  COMPANY: companyId, REMOTE_COMPANY: remote, PROXY_SECRET: gateway, API_KEY: apiKey, ...extra
}).map(([k, v]) => ['ZIMAM_QOYOD_' + k, v]));
const request = overrides => ({ method: 'GET', url, headers: {
  'x-zimam-company': companyId, 'x-zimam-authorized-company': companyId,
  'x-zimam-gateway': gateway, 'sec-fetch-site': 'same-origin', ...overrides
} });
const row = extra => ({
  id: 12, reference: ' فاتورة-٠١٢ ', issue_date: '2024-02-29', due_date: '2024-03-05',
  total: '1100.20', paid_amount: '1000.00', due_amount: '100.2', status: 'Partially Paid', ...extra
});
const envelope = (invoice = row(), extra) => ({
  organization_id: 245, currency_code: 'SAR', total_pages: 1, invoices: [invoice], ...extra
});
const run = (fetchImpl, env, opts) => createRelay(config(env), { now, fetchImpl, ...opts })(request());
const check = (payload, env) => run(async () => Response.json(payload), env);
const error = (code = 'bad_feed', status = 502) => ({ status, body: { ok: false, code } });
const success = invoices => ({ status: 200, body: { ok: true, companyId, fetchedAt, invoices } });
const clean = {
  id: '12', reference: 'فاتورة-٠١٢', issueDate: '2024-02-29', dueDate: '2024-03-05',
  totalHalalas: 110020, paidHalalas: 100000, dueHalalas: 10020, status: 'partial'
};

test('missing configuration and mismatched credential types fail at startup', () => {
  assert.throws(() => createRelay({}));
  for (const extra of [
    { COMPANY: '' }, { COMPANY: 'A B' }, { API_KEY: '' }, { API_KEY: 'a\nb' }, { PROXY_SECRET: 'short' },
    { PROXY_SECRET: apiKey }, { SINGLE_COMPANY: 'true' }, { REMOTE_COMPANY: 'wrong?' }, { CURRENCY: 'USD' }
  ]) assert.throws(() => createRelay(config(extra)), /configuration/);
});

test('only the exact GET route behind a trusted gateway can access invoices', async () => {
  let requests = 0;
  const relay = createRelay(config(), { fetchImpl: async () => { requests++; } });
  for (const extra of [
    { 'x-zimam-company': undefined }, { 'x-zimam-company': remote },
    { 'x-zimam-gateway': '' }, { 'x-zimam-gateway': randomUUID() }, { 'x-zimam-gateway': [gateway] },
    { 'x-zimam-authorized-company': undefined }, { 'x-zimam-authorized-company': remote },
    { 'sec-fetch-site': 'cross-site' }, { 'sec-fetch-site': 'same-site' }
  ]) assert.deepEqual(await relay(request(extra)), error('forbidden', 403));
  for (const method of ['POST', 'PUT', 'PATCH', 'DELETE', 'HEAD'])
    assert.deepEqual(await relay({ ...request(), method }), error('method', 405));
  for (const path of ['/api/qoyod/proxy', url + '/', url + '?page=1'])
    assert.deepEqual(await relay({ ...request(), url: path }), error('not_found', 404));
  assert.equal(requests, 0);
});

test('fixed provider, no cookies, redirects, cache, private raw fields or arbitrary URLs', async () => {
  const calls = [];
  const server = createServer(config({ BASE_URL: 'https://never.invalid' }), { now,
    fetchImpl: async (endpoint, options) => {
      calls.push([endpoint, options]);
      return Response.json(envelope(row({ notes: apiKey, contact: { name: gateway }, tax_number: 123 }),
        { next: 'https://never.invalid', customers: [{ name: apiKey }] }));
    } });
  assert.equal(server.listening, false);
  let status, headers;
  const body = await new Promise(resolve => server.emit('request', request({ cookie: gateway }), {
    writeHead(s, h) { status = s; headers = h; }, end: resolve
  }));
  assert.equal(calls.length, 1);
  const [[endpoint, opts]] = calls;
  assert.equal(endpoint, api);
  assert.equal(opts.method, 'GET');
  assert.equal(opts.redirect, 'error');
  assert.equal(opts.credentials, 'omit');
  assert.equal(opts.cache, 'no-store');
  assert.equal(opts.body, undefined);
  assert.deepEqual(opts.headers, { Accept: 'application/json', 'API-KEY': apiKey });
  assert.equal(headers['Cache-Control'], 'private, no-store');
  assert.equal(headers['Access-Control-Allow-Origin'], undefined);
  assert.equal(headers['Set-Cookie'], undefined);
  assert.deepEqual({ status, body: JSON.parse(body) }, success([clean]));
});

test('every page and row must match the remote organization or an explicitly scoped key', async () => {
  const bare = { invoices: [row()], total_pages: 1, currency: 'SAR' };
  assert.deepEqual(await check(bare), error());
  assert.deepEqual(await check(bare, { SINGLE_COMPANY: '1' }), success([clean]));
  assert.deepEqual(await check({ ...bare, invoices: [row({ company_id: remote })] }), success([clean]));
  for (const payload of [
    { ...bare, company_id: null }, envelope(row({ companyId: 'another' })),
    envelope(row({ organization_id: remote, tenantId: companyId })),
    envelope(row(), { organization: { id: 'another' } }),
    envelope(row(), { companyId: 'another' }), envelope(row(), { invoices: [], tenantId: 'another' })
  ]) assert.deepEqual(await check(payload, { SINGLE_COMPANY: '1' }), error());
});

test('SAR must be explicit or configured and a foreign currency always vetoes the snapshot', async () => {
  const bare = envelope(row(), { currency_code: undefined });
  assert.deepEqual(await check(bare), error());
  assert.deepEqual(await check(bare, { CURRENCY: 'SAR' }), success([clean]));
  assert.deepEqual(await check({ ...bare, invoices: [row({ currency: { code: 'sar' } })] }), success([clean]));
  for (const v of ['USD', 'SAR ', '', null, 1, { code: 'EUR' }])
    assert.deepEqual(await check(envelope(row({ currency: v })), { CURRENCY: 'SAR' }), error());
  assert.deepEqual(await check(envelope(row(), { currencyCode: 'USD' })), error());
});

test('preserves genuine zero, absent amounts, trailing zeroes and unconfirmed status', async () => {
  const extra = { total: undefined, total_amount: '0.000000', status: 'unrecognized', reference: '',
    paid_amount: 0, due_amount: null, due_date: null, issue_date: undefined, date: '2024-03-01' };
  assert.deepEqual(await check(envelope(row(extra))), success([{
    id: '12', issueDate: extra.date, reference: null, dueDate: null, totalHalalas: 0, paidHalalas: 0,
    dueHalalas: null, status: 'unknown'
  }]));
  const max = row({ total: '9999999999.99', paid_amount: null, due_amount: null, status: 'Approved' });
  assert.deepEqual(await check(envelope(max)), success([{
    ...clean, totalHalalas: 999999999999, paidHalalas: null, dueHalalas: null, status: 'approved'
  }]));
});

test('decimal precision, invalid arithmetic, oversize and contradictions never round into the ledger', async () => {
  for (const extra of [
    { total: null }, { total: -1 }, { total: true }, { total: '1e4' }, { total: '1000.005' },
    { total: '10000000000' }, { total: '1,100.20' }, { total_amount: 1 },
    { paid_amount: 1000.01 }, { due_amount: '100.201' }, { due_amount: 2000 },
    { status: 'Paid' }, { status: 'Unpaid' }, { paid_amount: 0 }
  ]) assert.deepEqual(await check(envelope(row(extra))), error());
  const doc = JSON.stringify(envelope()).replace('"1100.20"', '1100.20000000000001');
  assert.deepEqual(await run(async () => new Response(doc, { headers: { 'Content-Type': 'application/json' } })), error());
});

test('malformed identities, references, calendar dates and duplicate invoice IDs fail atomically', async () => {
  for (const extra of [
    { id: Number.MAX_SAFE_INTEGER + 1 }, { id: '0' }, { id: '12.2' }, { id: null }, { reference: 1 },
    { reference: 'x'.repeat(81) }, { reference: '<bad>' }, { reference: 'INV\u202e321' },
    { issue_date: '2023-02-29' }, { issue_date: '29/02/2024' }, { issue_date: '2024-02-29T01:00:00Z' },
    { due_date: '2024-02-28' }, { due_date: '2024-02-30' }
  ]) assert.deepEqual(await check(envelope(row(extra))), error());
  assert.deepEqual(await check(envelope(row(), { invoices: [row(), row({ id: '12' })] })), error());
});

test('bounded page requests honour metadata, terminal empty pages, and no arbitrary next links', async () => {
  const calls = [];
  const a = await run(async (target, opts) => {
    calls.push([target, opts.signal]);
    const n = calls.length;
    return Response.json({ organization_id: 245, currency: 'SAR', next: 'https://other.invalid',
      invoices: [row({ id: n })], meta: { current_page: n, total_pages: '2', total_count: 2 } });
  });
  assert.deepEqual(calls.map(c => c[0]), [api, api + '&page=2']);
  assert.equal(calls[0][1], calls[1][1]);
  assert.deepEqual(a, success([{ ...clean, id: '1' }, { ...clean, id: '2' }]));
  const payloads = [[row({ currency: 'SAR', company_id: 245 })], []];
  assert.deepEqual(await run(async () => Response.json(payloads.shift())), success([clean]));
  assert.equal(payloads.length, 0);
  assert.deepEqual(await check({ organization_id: 245, invoices: [], total_pages: 0 }), success([]));
});

test('Qoyod public All invoices schema with synthetic values, no organization or pagination fields', async () => {
  // Fixed synthetic values. No copied identifiers, credentials or saved provider record.
  const source = { invoices: [{
    id: 81401, description: 'test-only', issue_date: '2025-01-18', due_date: '2025-02-18',
    due_amount: '111.11', paid_amount: '0.0', total: '111.11', contact_id: 81502, status: 'Approved',
    inclusive_cd_discount: false, discount_account_id: null, discount_tax_id: null, reference: 'QA-81401',
    notes: 'omit', terms_conditions: 'omit', line_items: [{ quantity: 2 }], payments: []
  }, {
    id: 81402, description: '', issue_date: '2025-01-18', due_date: '2025-02-18',
    due_amount: '0.11', paid_amount: '111.00', total: '111.11', contact_id: 81502, status: 'Partially Paid',
    inclusive_cd_discount: false, discount_account_id: null, discount_tax_id: null, reference: 'QA-81402',
    notes: 'omit', terms_conditions: 'omit', line_items: [], payments: [{ amount: '111.00' }]
  }] };
  const calls = [];
  const result = await run(async target => {
    calls.push(target);
    return Response.json(calls.length === 1 ? source : { invoices: [] });
  }, { SINGLE_COMPANY: '1', CURRENCY: 'SAR' });
  const fields = { issueDate: '2025-01-18', dueDate: '2025-02-18', totalHalalas: 11111 };
  assert.deepEqual(result, success([
    { ...fields, id: '81401', reference: 'QA-81401', status: 'approved', dueHalalas: 11111, paidHalalas: 0 },
    { ...fields, id: '81402', reference: 'QA-81402', status: 'partial', dueHalalas: 11, paidHalalas: 11100 }
  ]));
  assert.deepEqual(calls, [api, api + '&q%5Bid_gt%5D=81402']);
  assert.deepEqual(await check(source), error());
  assert.deepEqual(await check({ invoices: source.invoices.reverse() },
    { SINGLE_COMPANY: '1', CURRENCY: 'SAR' }), error());
});

test('camelCase pagination metadata and cursor traversal never skip, repeat or return a partial set', async () => {
  const pages = [1, 2].map(n => ({ currentPage: n, totalPages: 2, total: 2, count: 1, perPage: 1 }));
  const requests = [];
  const result = await run(async target => {
    requests.push(target);
    return Response.json({ organization_id: 245, currency: 'SAR',
      invoices: [row({ id: requests.length })], pagination: pages.shift() });
  });
  assert.deepEqual(requests, [api, api + '&page=2']);
  assert.deepEqual(result, success([{ ...clean, id: '1' }, { ...clean, id: '2' }]));
  const ids = ['90071992547409931', '90071992547409932'];
  const cursor = [];
  const fresh = await run(async target => {
    cursor.push(target);
    const id = ids[cursor.length - 1];
    return Response.json({ organization_id: 245, currency: 'SAR', invoices: id ? [row({ id })] : [] });
  });
  assert.deepEqual(cursor, [api, ...ids.map(id => api + '&q%5Bid_gt%5D=' + id)]);
  assert.deepEqual(fresh, success(ids.map(id => ({ ...clean, id }))));
  const ignored = { organization_id: 245, currency: 'SAR', invoices: [row()] };
  assert.deepEqual(await check(ignored), error());
});

test('never report success for incomplete pages, repeated IDs, tenant changes or missing rows', async () => {
  const first = envelope(row(), { total_pages: 2, total_count: 2 });
  for (const last of [
    first, { ...first, invoices: [] }, { ...first, invoices: [row({ id: 33 })], total_count: 3 },
    { ...first, invoices: [row({ id: 33 })], tenant_id: 'other' }, { ...first, success: false },
    { ...first, current_page: 1 }, { ...first, errors: ['provider detail'] }, { unrelated: [] }
  ]) {
    const items = [first, last];
    assert.deepEqual(await run(async () => Response.json(items.shift())), error());
  }
  const pages = [Response.json(first), new Response('private', { status: 403 })];
  assert.deepEqual(await run(async () => pages.shift()), error('upstream_auth'));
});

test('rate limits, unauthorized access, non-JSON, over-limit responses and transport errors are redacted', async () => {
  for (const [status, expected] of [[401, error('upstream_auth')], [403, error('upstream_auth')],
    [429, error('rate_limited', 503)], [500, error('upstream')], [302, error('upstream')], [200, error()]])
    assert.deepEqual(await run(async () => new Response(apiKey, { status })), expected);
  assert.deepEqual(await run(async () => { throw Error(apiKey); }), error('upstream'));
  assert.deepEqual(await run(async () => Response.json({ payload: 'x'.repeat(2097152) })), error('limit'));
  assert.deepEqual(await check(envelope(row(), { total_pages: 51 })), error('limit'));
  assert.deepEqual(await check(envelope(row(), { invoices: Array(1001).fill(row()) })), error('limit'));
  assert.deepEqual(await check(envelope(row(), { total_count: 1001 })), error('limit'));
});

test('parallel authorized requests share one in-flight read, but not later or denied requests', async () => {
  let release, calls = 0;
  const relay = createRelay(config(), { now, fetchImpl: async () => {
    if (++calls === 1) await new Promise(resolve => { release = resolve; });
    return Response.json(envelope());
  } });
  const batch = [relay(request()), relay(request())];
  assert.equal(calls, 1);
  assert.deepEqual(await relay(request({ 'x-zimam-company': remote })), error('forbidden', 403));
  release();
  assert.deepEqual(await Promise.all(batch), [success([clean]), success([clean])]);
  assert.deepEqual(await relay(request()), success([clean]));
  assert.equal(calls, 2);
});

test('total upstream timeout aborts a stalled second page without returning the first', async () => {
  let calls = 0;
  const result = await run(async (_url, { signal }) => {
    if (++calls === 1) return Response.json(envelope(row(), { total_pages: 2 }));
    await new Promise((resolve, reject) => {
      const guard = setTimeout(resolve, 1000);
      signal.addEventListener('abort', () => { clearTimeout(guard); reject(signal.reason); }, { once: true });
    });
  }, {}, { timeoutMs: 200 });
  assert.deepEqual(result, error('timeout', 504));
  assert.equal(calls, 2);
});
