'use strict';

// Optional company-hosted bridge for the existing static Zimam page.
// One grant per process, one company, only the explicitly configured providers.
// The relay functions are called in process, never over a public proxy URL.
const http = require('node:http');
const { createHash, randomBytes, timingSafeEqual } = require('node:crypto');

const ORIGIN = 'https://abdulazizaljohani.github.io';
const MAX_LIFETIME = 12 * 60 * 60 * 1000;
const STATUS = '/api/connect/status';
const ROUTES = new Map([
  ['/api/qoyod/snapshot', 'qoyod'],
  ['/api/telematics/snapshot', 'tracking']
]);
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
    if (/^ZIMAM_(QOYOD|TRACKING)_/.test(key) && typeof value === 'string' && value) {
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

function createGateway(env, { fetchImpl = globalThis.fetch, now = Date.now } = {}) {
  const { companyId, origin, expires, expiresAt, digest } = validate(env, now());
  const services = { qoyod: false, tracking: false };
  const handlers = new Map();
  for (const [url, service] of ROUTES) {
    const prefix = 'ZIMAM_' + service.toUpperCase() + '_';
    const cfg = Object.fromEntries(Object.entries(env).filter(([k, v]) => k.startsWith(prefix) && v));
    if (!Object.keys(cfg).length) continue;
    setting(!cfg[prefix + 'COMPANY'] || cfg[prefix + 'COMPANY'] === companyId);
    cfg[prefix + 'COMPANY'] = companyId;
    const secret = randomBytes(32).toString('hex');
    cfg[prefix + 'PROXY_SECRET'] = secret;
    const module = service === 'tracking' ? require('./tracking.cjs') : require('./qoyod.cjs');
    const relay = module.createRelay(cfg, { fetchImpl, now });
    // None of the inbound headers, bearer grant or cookies reach the adapter.
    handlers.set(url, () => relay({ method: 'GET', url, headers: {
      'x-zimam-gateway': secret, 'x-zimam-company': companyId, 'x-zimam-authorized-company': companyId
    }}));
    services[service] = true;
  }
  setting(handlers.size > 0);
  Object.freeze(services);
  const preflight = perMinute(60), calls = perMinute(30), attempts = perMinute(60);
  return async ({ method, url, headers = {}, headersDistinct }) => {
    const out = { ...RESPONSE };
    const fail = (status, code) => ({ status, headers: out, body: { ok: false, code } });
    const throttled = () => fail(429, 'rate_limited');
    if (url !== STATUS && !ROUTES.has(url)) return fail(404, 'unavailable');
    if (headers.origin !== origin) return fail(403, 'forbidden');
    out['Access-Control-Allow-Origin'] = origin;
    if (headers.cookie != null || headers['transfer-encoding'] != null ||
        (headers['content-length'] != null && headers['content-length'] !== '0') ||
        ['origin', 'authorization', 'x-zimam-company'].some(k => (headersDistinct?.[k]?.length || 0) > 1)) {
      return fail(403, 'forbidden');
    }
    const time = now();
    if (method === 'OPTIONS') {
      if (!preflight(time)) return throttled();
      const names = (headers['access-control-request-headers'] || '').toLowerCase().split(',').map(s => s.trim());
      if (headers['access-control-request-method'] !== 'GET' ||
          !names.includes('authorization') || !names.includes('x-zimam-company') ||
          names.some(s => !['authorization', 'x-zimam-company', 'cache-control', 'pragma'].includes(s))) {
        return fail(403, 'forbidden');
      }
      out['Access-Control-Allow-Methods'] = 'GET';
      out['Access-Control-Allow-Headers'] = 'Authorization, X-Zimam-Company, Cache-Control, Pragma';
      out['Access-Control-Max-Age'] = '60';
      return { status: 204, headers: out, body: null };
    }
    if (method !== 'GET') return fail(405, 'method');
    const bearer = headers.authorization;
    if (typeof bearer !== 'string' || !/^Bearer zp1_[\w-]{43}$/.test(bearer) ||
        !timingSafeEqual(hash(bearer.slice(7)), digest) ||
        headers['x-zimam-company'] !== companyId || time >= expires) {
      return attempts(time) ? fail(403, 'forbidden') : throttled();
    }
    if (!calls(time)) return throttled();
    if (url === STATUS) {
      return { status: 200, headers: out, body: { ok: true, companyId, expiresAt, services } };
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
      const key = ROUTES.get(url) === 'tracking' ? 'vehicles' : 'invoices';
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
