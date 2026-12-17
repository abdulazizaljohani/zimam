'use strict';

// Optional company-hosted bridge for the existing static Zimam page.
// One grant per process, one company, only the explicitly configured providers.
// The relay functions are called in process, never over a public proxy URL.
const http = require('node:http');
const { createHash, randomBytes, timingSafeEqual } = require('node:crypto');
const trackingDevice = require('./track-device.cjs');

const ORIGIN = 'https://abdulazizaljohani.github.io';
const MAX_LIFETIME = 12 * 60 * 60 * 1000;
const STATUS = '/api/connect/status';
const ROUTES = new Map([
  ['/api/qoyod/snapshot', 'qoyod'],
  ['/api/qoyod/customers', 'customers'],
  ['/api/telematics/snapshot', 'tracking']
]);
// Only explicitly enabled tools can be called. A bearer grant is a capability
// for the selected tools, independent of the editable browser role.
const ACTIONS = new Map([
  [trackingDevice.route, { name: 'trackdevice', bytes: 1024, perMinute: 4 }],
  ['/api/sheets', { name: 'sheets', bytes: 1000000, perMinute: 4, load: () => require('./sheets.cjs') }],
  ['/api/scan', { name: 'scan', bytes: 2200000, perMinute: 6, load: () => require('./scan.cjs') }],
  ['/api/copilot', { name: 'copilot', bytes: 3000000, perMinute: 18, load: () => require('./copilot.cjs') }],
  ['/api/assistant', { name: 'assistant', bytes: 32768, perMinute: 10, load: () => require('./assistant.cjs') }]
]);
const ACTION_ERRORS = {
  invalid: 400, forbidden: 403, pending_review: 409, limit: 413, rate_limited: 429,
  bad_feed: 502, upstream: 502, upstream_auth: 502, unavailable: 503, timeout: 504
};
const RESPONSE = {
  'Vary': 'Origin, Access-Control-Request-Method, Access-Control-Request-Headers',
  'Cache-Control': 'private, no-store',
  'Content-Type': 'application/json; charset=utf-8',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer'
};
const PUBLIC_ERRORS = new Set([
  'forbidden', 'upstream', 'upstream_auth', 'bad_feed', 'timeout', 'rate_limited', 'limit'
]);
const hash = s => createHash('sha256').update(s, 'utf8').digest();
const setting = ok => { if (!ok) throw new Error('Invalid company gateway configuration'); };

function issueGrant(now = Date.now()) {
  const code = 'zp1_' + randomBytes(32).toString('base64url');
  return { code, digest: hash(code).toString('hex'), expiresAt: new Date(now + MAX_LIFETIME).toISOString() };
}

function validate(env, started) {
  const companyId = env.ZIMAM_CONNECT_COMPANY;
  const raw = env.ZIMAM_CONNECT_HASH;
  const origin = env.ZIMAM_CONNECT_ORIGIN ?? ORIGIN;
  const until = env.ZIMAM_CONNECT_EXPIRES;
  setting(typeof companyId === 'string' && /^[a-zA-Z0-9_.-]{1,100}$/.test(companyId));
  setting(typeof raw === 'string' && /^[a-f0-9]{64}$/i.test(raw));
  setting(typeof origin === 'string' && URL.canParse(origin));
  const parsed = new URL(origin);
  setting(parsed.protocol === 'https:' && parsed.origin === origin && !origin.includes('*'));
  setting(typeof until === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(until));
  const expires = Date.parse(until);
  setting(expires > started && expires - started <= MAX_LIFETIME);
  const expiresAt = new Date(expires).toISOString();
  setting(until === expiresAt || until === expiresAt.replace('.000Z', 'Z'));
  const digest = Buffer.from(raw, 'hex');
  for (const [key, value] of Object.entries(env)) {
    if (/^ZIMAM_(QOYOD|TRACKING|SHEETS|SCAN|ASSISTANT|COPILOT)_/.test(key) && typeof value === 'string' && value) {
      setting(!timingSafeEqual(hash(value), digest));
    }
  }
  return { companyId, origin, expires, expiresAt, digest };
}

// Budgets per process. The edge proxy should also enforce per-client throttling.
// Separate budgets stop malformed requests from spending the provider quota.
function perMinute(max) {
  let since = -Infinity, used = 0;
  return time => {
    if (time - since >= 60000) { since = time; used = 0; }
    return ++used <= max;
  };
}

// Authenticate and check the declared size before consuming any bytes.
// A company-bound JSON object is the only accepted request body.
async function readPayload(req, bytes) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.byteLength;
    if (size > bytes) throw Error();
    chunks.push(chunk);
  }
  if (size !== bytes) throw Error();
  const raw = new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks));
  const data = JSON.parse(raw);
  if (!data || typeof data !== 'object' || Array.isArray(data) ||
      typeof data.operationId !== 'string' || !/^[\w-]{8,120}$/.test(data.operationId)) throw Error();
  return { data, signature: hash(raw).toString('hex') };
}

function createGateway(env, { fetchImpl = globalThis.fetch, now = Date.now, actionFactories = {} } = {}) {
  const { companyId, origin, expires, expiresAt, digest } = validate(env, now());
  const services = { qoyod: false, tracking: false };
  const handlers = new Map();
  const configuration = prefix => {
    const cfg = Object.fromEntries(Object.entries(env).filter(([k, v]) => k.startsWith(prefix) && v));
    if (!Object.keys(cfg).length) return null;
    setting(!cfg[prefix + 'COMPANY'] || cfg[prefix + 'COMPANY'] === companyId);
    cfg[prefix + 'COMPANY'] = companyId;
    return cfg;
  };
  for (const [url, service] of ROUTES) {
    if (service === 'customers') continue;
    const prefix = 'ZIMAM_' + service.toUpperCase() + '_';
    const cfg = configuration(prefix);
    if (!cfg) continue;
    const secret = randomBytes(32).toString('hex');
    cfg[prefix + 'PROXY_SECRET'] = secret;
    const module = service === 'tracking' ? require('./tracking.cjs') : require('./qoyod.cjs');
    const relay = module.createRelay(cfg, { fetchImpl, now });
    // None of the inbound headers, bearer grant or cookies reach the adapter.
    const attach = path => handlers.set(path, () => relay({ method: 'GET', url: path, headers: {
      'x-zimam-gateway': secret, 'x-zimam-company': companyId, 'x-zimam-authorized-company': companyId
    }}));
    attach(url);
    services[service] = true;
    if (service === 'qoyod' && cfg.ZIMAM_QOYOD_CUSTOMERS === '1') {
      attach('/api/qoyod/customers');
      services.customers = true;
    }
  }

  const enabled = new Set(env.ZIMAM_CONNECT_TOOLS ? env.ZIMAM_CONNECT_TOOLS.split(',').map(s => s.trim()) : []);
  const devices=enabled.has('trackdevice') && trackingDevice.createRegistry({companyId,origin,expiresAt,now});
  setting(!devices || services.tracking);
  const actions = new Map();
  for (const [url, spec] of ACTIONS) {
    const { name } = spec;
    if (!enabled.has(name)) continue;
    const prefix = 'ZIMAM_' + name.toUpperCase() + '_';
    const cfg = configuration(prefix) ?? { [prefix + 'COMPANY']: companyId };
    const run = name==='trackdevice' ? devices.enroll :
      (actionFactories[name] ?? spec.load().createAction)(cfg, { fetchImpl, now, companyId });
    setting(typeof run === 'function');
    actions.set(url, { run, budget: perMinute(spec.perMinute), pending: new Map() });
    services[name] = true;
  }
  setting(enabled.size === actions.size && handlers.size + actions.size > 0);
  Object.freeze(services);
  const preflight = perMinute(60), calls = perMinute(30), attempts = perMinute(60);
  const audit = env.ZIMAM_CONNECT_AUDIT === '1';
  return async req => {
    const { method, url, headers = {}, headersDistinct } = req;
    const spec = ACTIONS.get(url);
    const revoke=!!devices && url===trackingDevice.route &&
      (method==='DELETE'||method==='OPTIONS'&&headers['access-control-request-method']==='DELETE');
    const verb = revoke ? 'DELETE' : spec ? 'POST' : 'GET';
    const out = { ...RESPONSE };
    const fail = (status, code) => ({ status, headers: out, body: { ok: false, code } });
    const throttled = () => fail(429, 'rate_limited');
    if (url !== STATUS && !ROUTES.has(url) && !spec) return fail(404, 'unavailable');
    if (headers.origin !== origin) return fail(403, 'forbidden');
    out['Access-Control-Allow-Origin'] = origin;
    if (headers.cookie != null || headers['transfer-encoding'] != null ||
        headers['content-encoding'] != null ||
        (method !== 'POST' && headers['content-length'] != null && headers['content-length'] !== '0') ||
        ['origin', 'authorization', 'x-zimam-company', 'content-length', 'content-type'].some(k => (headersDistinct?.[k]?.length || 0) > 1)) {
      return fail(403, 'forbidden');
    }
    const time = now();
    if (method === 'OPTIONS') {
      if (!preflight(time)) return throttled();
      const names = (headers['access-control-request-headers'] || '').toLowerCase().split(',').map(s => s.trim());
      const allowed = ['authorization', 'x-zimam-company', 'cache-control', 'pragma'];
      if (spec) allowed.push('content-type');
      if (headers['access-control-request-method'] !== verb ||
          !names.includes('authorization') || !names.includes('x-zimam-company') ||
          names.some(s => !allowed.includes(s))) {
        return fail(403, 'forbidden');
      }
      out['Access-Control-Allow-Methods'] = verb;
      out['Access-Control-Allow-Headers'] = 'Authorization, X-Zimam-Company, Cache-Control, Pragma' +
        (spec ? ', Content-Type' : '');
      out['Access-Control-Max-Age'] = '60';
      return { status: 204, headers: out, body: null };
    }
    if (method !== verb) return fail(405, 'method');
    const bearer = headers.authorization;
    if (typeof bearer !== 'string' || headers['x-zimam-company'] !== companyId || time >= expires) {
      return attempts(time) ? fail(403, 'forbidden') : throttled();
    }
    const fromDevice=!!devices && bearer.startsWith('ZDevice ');
    if (fromDevice ? !devices.authorize(bearer,verb,url) :
        revoke || !/^Bearer zp1_[\w-]{43}$/.test(bearer) || !timingSafeEqual(hash(bearer.slice(7)),digest)) {
      return attempts(time) ? fail(403, 'forbidden') : throttled();
    }
    if (revoke) return {status:200,headers:out,body:{ok:true,companyId}};
    if (!calls(time)) return throttled();
    if (url === STATUS) {
      const visible=fromDevice?{qoyod:false,tracking:true}:services;
      return { status: 200, headers: out, body: { ok: true, companyId, expiresAt, services:visible } };
    }
    if (spec) {
      const action = actions.get(url);
      if (!action) return fail(503, 'unavailable');
      if (!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(headers['content-type'] || '') ||
          !/^[1-9]\d{0,8}$/.test(headers['content-length'] || '')) return fail(400, 'invalid');
      const length = Number(headers['content-length']);
      if (length > spec.bytes) return fail(413, 'limit');
      let payload;
      try { payload = await readPayload(req, length); }
      catch { return fail(400, 'invalid'); }
      const { data, signature } = payload;
      if (spec.name==='copilot' && typeof data.key==='string' && timingSafeEqual(hash(data.key.trim()), digest))
        return fail(400, 'invalid');
      if (data.companyId !== companyId || now() >= expires) return fail(403, 'forbidden');
      // Merge concurrent retries only. The Sheets adapter owns durable
      // replay protection for ambiguous or completed external writes.
      const id = data.operationId;
      let record = action.pending.get(id);
      if (record && record.signature !== signature) return fail(400, 'invalid');
      if (!record) {
        if (action.pending.size >= 3 || !action.budget(now())) return throttled();
        const promise = Promise.resolve().then(() => action.run(data))
          .catch(() => ({ ok:false, code:'upstream' }))
          .then(result => {
            if (audit) {
              // No customer, location, credentials, user text, file or original operation ID.
              const status = result?.ok === true ? 'ok' :
                typeof result?.code === 'string' && Object.hasOwn(ACTION_ERRORS, result.code) ? result.code : 'upstream';
              process.stdout.write(JSON.stringify({
                time: new Date(time).toISOString(), action: spec.name, id: hash(id).toString('hex').slice(0,24),
                durationMs: Math.max(0, now()-time), bytes:length, status,
                reused: result?.reused === true || result?.cached === true
              }) + '\n');
            }
            return result;
          })
          .finally(() => action.pending.delete(id));
        record = { signature, promise };
        action.pending.set(id, record);
      }
      let result;
      try { result = await record.promise; }
      catch { return fail(502, 'upstream'); }
      if (now() >= expires) return fail(403, 'forbidden');
      if (result?.ok !== true) {
        const code = typeof result?.code === 'string' && Object.hasOwn(ACTION_ERRORS, result.code) ? result.code : 'upstream';
        return fail(ACTION_ERRORS[code], code);
      }
      if (result.companyId != null && result.companyId !== companyId) return fail(502, 'bad_feed');
      return { status: 200, headers: out, body: { ...result, companyId } };
    }
    const read = handlers.get(url);
    if (!read) return fail(503, 'unavailable');
    try {
      const { status, body } = await read();
      if (now() >= expires) return fail(403, 'forbidden');
      if (status !== 200 || body?.ok !== true) {
        return fail([403, 429, 502, 503, 504].includes(status) ? status : 502,
          PUBLIC_ERRORS.has(body?.code) ? body.code : 'upstream');
      }
      const key = { tracking: 'vehicles', qoyod: 'invoices', customers: 'customers' }[ROUTES.get(url)];
      if (body.companyId !== companyId || !Array.isArray(body[key])) return fail(502, 'bad_feed');
      return { status, headers: out, body: { ok: true, companyId, fetchedAt: body.fetchedAt, [key]: body[key] } };
    } catch { return fail(502, 'upstream'); }
  };
}

function createServer(env, options) {
  const gateway = createGateway(env, options);
  return http.createServer({ maxHeaderSize: 8192, requestTimeout: 12000, headersTimeout: 7000 }, async (req, res) => {
    try {
      const { status, headers, body } = await gateway(req);
      if (!req.complete) headers.Connection = 'close';
      res.writeHead(status, headers);
      res.end(body == null ? undefined : JSON.stringify(body));
    } catch {
      if (!res.headersSent) res.writeHead(502, RESPONSE);
      res.end();
    }
  });
}

if (require.main === module) {
  try {
    if (process.argv[2] === '--pair') {
      // Avoid printing a grant to a service log or shell pipeline.
      setting(process.stdout.isTTY && process.argv.length === 3);
      const { code, digest, expiresAt } = issueGrant();
      process.stdout.write('ZIMAM_CONNECT_HASH=' + digest + '\nZIMAM_CONNECT_EXPIRES=' + expiresAt +
        '\nTemporary Zimam pairing code (private, keep out of logs)\n' + code + '\n');
    } else {
      const port = Number(process.env.ZIMAM_CONNECT_PORT || 8790);
      setting(process.argv.length === 2 && Number.isInteger(port) && port >= 1 && port <= 65535);
      createServer(process.env).listen(port, '127.0.0.1');
    }
  } catch {
    process.stderr.write('Gateway disabled. Check configuration or use --pair in a private terminal.\n');
    process.exitCode = 1;
  }
}
module.exports = { createGateway, createServer, issueGrant };
