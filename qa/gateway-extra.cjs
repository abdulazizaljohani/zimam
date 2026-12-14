'use strict';
// Synthetic inputs and stub provider responses. No listener, network or real credentials.
const test = require('node:test');
const assert = require('node:assert/strict');
const { Readable } = require('node:stream');
const { randomUUID } = require('node:crypto');
const { mkdtemp, rm } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { issueGrant, createGateway, createServer } = require('../server/connect.cjs');

const start = Date.parse('2026-12-14T01:00:00Z');
const companyId = 'DEMO_ONE', pair = issueGrant(start);
const auth = { origin: 'https://abdulazizaljohani.github.io', authorization: 'Bearer ' + pair.code, 'x-zimam-company': companyId };
const grant = { ZIMAM_CONNECT_COMPANY: companyId, ZIMAM_CONNECT_HASH: pair.digest, ZIMAM_CONNECT_EXPIRES: pair.expiresAt };
const books = { ...grant, ZIMAM_QOYOD_API_KEY: randomUUID(), ZIMAM_QOYOD_CUSTOMERS: '1' };
const get = url => ({ url, method: 'GET', headers: auth });
const customers = '/api/qoyod/customers', invoices = '/api/qoyod/snapshot', link = '/api/connect/status';
const operation = { companyId, operationId: 'test-' + randomUUID() };
const post = (url, payload = operation, extraHeaders = {}) => {
  const bytes = Buffer.from(typeof payload === 'string' ? payload : JSON.stringify(payload));
  return Object.assign(Readable.from([bytes.subarray(0, 7), bytes.subarray(7)]), {
    method: 'POST', url, headers: { ...auth, 'content-type': 'application/json', 'content-length': String(bytes.length), ...extraHeaders }
  });
};
const demo = (names, run, options = {}, extraEnv = {}) => createGateway(
  { ...grant, ZIMAM_CONNECT_TOOLS: names, ...extraEnv }, {
    now: () => start, fetchImpl: async () => { throw Error('unexpected request'); },
    actionFactories: Object.fromEntries(names.split(',').map(n => [n, () => run])), ...options
  });

test('one grant exposes only the selected roles and provider configuration', async () => {
  const scan = randomUUID();
  const gateway = demo('scan', null, { actionFactories: { scan(env, ctx) {
    assert.deepEqual(env, { ZIMAM_SCAN_TOKEN: scan, ZIMAM_SCAN_COMPANY: companyId });
    assert.equal(ctx.companyId, companyId);
    return async () => ({ ok: true, text: 'test' });
  }}}, { ZIMAM_SCAN_TOKEN: scan, ZIMAM_SHEETS_TOKEN: randomUUID() });
  assert.deepEqual((await gateway(get(link))).body.services, { tracking: false, qoyod: false, scan: true });
  assert.equal((await gateway(post('/api/sheets'))).status, 503);
  assert.equal((await gateway(post('/api/assistant'))).status, 503);
  assert.equal((await gateway(get(customers))).status, 503);
  assert.deepEqual((await gateway(post('/api/scan'))).body, { ok: true, text: 'test', companyId });
  assert.throws(() => demo('scan', () => {}, {}, { ZIMAM_SCAN_COMPANY: 'OTHER' }));
  assert.throws(() => demo('scan', () => {}, {}, { ZIMAM_SCAN_TOKEN: pair.code }));
  assert.throws(() => demo('scan,unknown', () => {}));
});

test('POST has a route-specific CORS preflight and rejects mismatched or duplicate headers before reading', async () => {
  let calls = 0;
  const gateway = demo('scan', () => { calls++; });
  const url = '/api/scan';
  const preflight = (path, overrides) => gateway({ method: 'OPTIONS', url: path, headers: {
    origin: auth.origin, 'access-control-request-method': 'POST',
    'access-control-request-headers': 'Authorization, X-Zimam-Company, Content-Type', ...overrides
  }});
  const ok = await preflight(url);
  assert.equal(ok.status, 204);
  assert.equal(ok.headers['Access-Control-Allow-Methods'], 'POST');
  assert.match(ok.headers['Access-Control-Allow-Headers'], /Content-Type/);
  assert.equal((await preflight(invoices)).status, 403);
  assert.equal((await preflight(url, { 'access-control-request-method': 'GET' })).status, 403);
  assert.equal((await gateway(get(url))).status, 405);
  for (const extra of [{ origin: 'https://wrong.invalid' }, { authorization: undefined }, { cookie: 'no' },
    { 'content-encoding': 'gzip' }, { 'transfer-encoding': 'chunked' }, { 'x-zimam-company': 'another' }]) {
    const req = post(url, operation, extra);
    assert.equal((await gateway(req)).status, 403);
    assert.equal(req.readableDidRead, false);
  }
  const req = post(url);
  req.headersDistinct = { 'content-type': ['application/json','text/plain'] };
  assert.equal((await gateway(req)).status, 403);
  assert.equal(calls, 0);
});

test('reject oversize before consuming the body, incomplete JSON, wrong scope and missing operation id', async () => {
  let calls = 0;
  const gateway = demo('scan,sheets,assistant', () => { calls++; });
  for (const [tool, limit] of [['scan', 2200000], ['sheets', 1000000], ['assistant', 32768]]) {
    const url = '/api/' + tool;
    const huge = post(url, operation, { 'content-length': String(limit + 1) });
    assert.equal((await gateway(huge)).status, 413);
    assert.equal(huge.readableDidRead, false);
    for (const req of [post(url, '{'), post(url, []), post(url, { companyId }),
      post(url, operation, { 'content-type': 'text/plain' }), post(url, operation, { 'content-length': '1' }),
      post(url, operation, { 'content-length': '1900' })]) assert.equal((await gateway(req)).status, 400);
    assert.equal((await gateway(post(url, { ...operation, companyId: 'another' }))).status, 403);
  }
  assert.equal(calls, 0);
});

test('join identical concurrent requests but reject an operation ID reused for other content', async () => {
  let release, started, calls = 0;
  const ready = new Promise(resolve => { started = resolve; });
  const wait = new Promise(resolve => { release = resolve; });
  const gateway = demo('sheets', async () => { calls++; started(); await wait; return { ok:true, rows:2 }; });
  const url = '/api/sheets';
  const first = gateway(post(url));
  await ready;
  const second = gateway(post(url));
  assert.equal((await gateway(post(url, { ...operation, rows: [] }))).status, 400);
  release();
  assert.deepEqual(await first, await second);
  assert.equal(calls, 1);
});

test('tool quotas, redacted failures and expiry do not disclose payloads or credentials', async () => {
  let time = start;
  const url = '/api/sheets';
  const gateway = demo('sheets', async () => ({ ok:false, code:'pending_review', secret: pair.code }));
  for (let i = 0; i < 4; i++) {
    const result = await gateway(post(url));
    assert.equal(result.status, 409);
    assert.deepEqual(result.body, { ok:false, code:'pending_review' });
  }
  assert.equal((await gateway(post(url))).status, 429);
  for (const run of [() => { throw Error(pair.code); }, () => ({ok:false,code:pair.code}),
    () => ({ok:true,companyId:'OTHER',data:pair.code})]) {
    const result = await demo('sheets',run)(post(url));
    assert.equal(result.status, 502);
    assert(!JSON.stringify(result).includes(pair.code));
  }
  const expired = demo('sheets', () => { time += 12*3600000; return {ok:true}; }, {now:() => time});
  assert.equal((await expired(post(url))).status,403);
});

test('optional customer reader uses fixed origin, cursor, narrow fields and distinct in-flight reads', async () => {
  const calls = [];
  const gateway = createGateway(books, { now: () => start, fetchImpl: async (target, options) => {
    const url = new URL(target);
    calls.push(target);
    assert.equal(options.method, 'GET');
    assert.equal(options.redirect, 'error');
    assert.equal(options.headers['API-KEY'], books.ZIMAM_QOYOD_API_KEY);
    assert.equal(url.origin, 'https://api.qoyod.com');
    if (url.pathname === '/2.0/invoices') return Response.json({companyId,currency:'SAR',total_pages:1,
      invoices:[{id:12,contact_id:4,total:'2.10',issue_date:'2026-12-14'}]});
    assert.equal(url.pathname, '/2.0/customers');
    const after = url.searchParams.get('q[id_gt]');
    if (after) assert.equal(after,'4');
    return Response.json({ companyId, customers: after ? [] : [{
      id:4, name:' شركة اختبار ', reference:'0007', email:'private', phone_number:'private', tax_number:'private'
    }], next:'https://untrusted.invalid' });
  }});
  assert.equal((await gateway(get(link))).body.services.customers, true);
  const [a, b] = await Promise.all([gateway(get(customers)),gateway(get(invoices))]);
  assert.deepEqual(a.body.customers,[{id:'4',name:'شركة اختبار',reference:'0007'}]);
  assert.equal(b.body.invoices[0].contactId, '4');
  assert.equal(calls.length, 3);
  const disabled = createGateway({...books,ZIMAM_QOYOD_CUSTOMERS:'0'}, {now:() => start});
  assert.equal((await disabled(get(customers))).status,503);
});

test('customer reader never returns partial rows, foreign organizations or repeated IDs', async () => {
  for (const bad of [{companyId:'OTHER'}, {id:1}, {name:'<tag>'}, {name:''}, {id:0}, {reference:'x\u202ey'}]) {
    let page = 0;
    const gateway = createGateway(books, { now: () => start, fetchImpl: async () => Response.json({
      companyId, current_page: ++page, total_pages: 2, total_count: 2,
      customers: [{ id:page, name:'اختبار', ...(page===2 ? bad : {}) }]
    }) });
    assert.deepEqual((await gateway(get(customers))).body, {ok:false,code:'bad_feed'});
  }
});

test('real scan handler and HTTP server wrapper use only synthetic image and private adapter token', async () => {
  const token = randomUUID();
  const bytes = Buffer.alloc(72);
  bytes.writeUIntBE(0xffd8ff,0,3); bytes.writeUInt16BE(0xffd9,70);
  const image = bytes.toString('base64');
  let calls = 0;
  const server = createServer({ ...grant,ZIMAM_CONNECT_TOOLS:'scan', ZIMAM_SCAN_TOKEN:token }, {
    now:() => start, fetchImpl: async (url,opts) => {
      calls++;
      assert.equal(url,'https://vision.googleapis.com/v1/images:annotate');
      assert.equal(opts.headers.Authorization,'Bearer ' + token);
      assert.equal(JSON.parse(opts.body).requests[0].image.content,image);
      return Response.json({responses:[{fullTextAnnotation:{text:'رقم السند 00071'}}]});
    }
  });
  const req = post('/api/scan',{...operation,image});
  let status;
  const data = await new Promise(resolve => server.emit('request',req,{
    writeHead(s) {status=s;},end:resolve
  }));
  assert.equal(status,200);
  assert.deepEqual(JSON.parse(data),{ok:true,companyId,text:'رقم السند 00071'});
  assert.equal(calls,1);
});

test('real Sheets adapter routes through private grant and suppresses duplicate writes after restart', async t => {
  const journal = await mkdtemp(join(tmpdir(),'zimam-gateway-'));
  t.after(() => rm(journal,{recursive:true,force:true}));
  const key = randomUUID();
  const id = 'private_demo_1234';
  const env = {...grant,ZIMAM_CONNECT_TOOLS:'sheets', ZIMAM_SHEETS_TOKEN:key, ZIMAM_SHEETS_JOURNAL:journal};
  let creates = 0, writes = 0;
  const opts = {now: () => start, fetchImpl:async (url,options) => {
    assert.equal(options.headers.Authorization, 'Bearer ' + key);
    if (url === 'https://sheets.googleapis.com/v4/spreadsheets') {
      creates++; return Response.json({spreadsheetId:id});
    }
    if (url.endsWith(':batchUpdate')) {
      writes++; return Response.json({spreadsheetId:id,replies:[{},{},{}]});
    }
    return Response.json({id,ownedByMe:true,shared:false,trashed:false,mimeType:'application/vnd.google-apps.spreadsheet'});
  }};
  const payload = {...operation,columns:['driver','tons','date','doc','ref','review'],
    rows:[['Test',28000,'2026-12-14','00071','TR1','مراجع']],start:'2026-12-13',end:'2026-12-14'};
  for(const reused of [false,true]) {
    const result = await createGateway(env,opts)(post('/api/sheets',payload));
    assert.equal(result.status,200);
    assert.equal(result.body.reused,reused);
    assert.equal(result.body.companyId,companyId);
    assert.equal(result.body.rows,1);
  }
  assert.equal(creates,1); assert.equal(writes,1);
});

test('real intent classifier receives no company identifier or ledger and cannot respond with an action', async t => {
  const dir = await mkdtemp(join(tmpdir(),'zimam-intent-'));
  t.after(() => rm(dir,{recursive:true,force:true}));
  const token = randomUUID();
  let calls=0;
  const gateway = createGateway({...grant,ZIMAM_CONNECT_TOOLS:'assistant',
    ZIMAM_ASSISTANT_STATE_DIR:dir,ZIMAM_ASSISTANT_TOKEN:token,
    ZIMAM_ASSISTANT_DAILY_MICROS:'500',ZIMAM_ASSISTANT_MODELS:'[{"id":"test","maxMicros":100}]',
    ZIMAM_ASSISTANT_ENDPOINT:'https://example.invalid/intent'
  }, {now:() => start, fetchImpl:async (url,options) => {
    assert.equal(url,'https://example.invalid/intent');
    assert.equal(options.headers.authorization,'Bearer '+token);
    assert(!options.body.includes(companyId) && !options.body.includes(pair.code));
    const content = ++calls === 1 ? 'priorities' : 'delete';
    return Response.json({choices:[{finish_reason:'stop',message:{content}}]});
  }});
  const ask = question => gateway(post('/api/assistant',{...operation,question}));
  assert.deepEqual((await ask('وش أهم مشاكل تحتاج تدخلي اليوم')).body,{ok:true,companyId,intent:'priorities'});
  assert.deepEqual((await ask('مين طول في الوقوف والمحرك شغال')).body,{ok:false,code:'bad_feed'});
  assert.equal(calls,2);
});
