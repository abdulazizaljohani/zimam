'use strict';

// One read-only provider connection per company. Run only behind an
// authenticated, same-origin proxy which replaces both trusted headers.
const http = require('node:http');
const { timingSafeEqual } = require('node:crypto');

const ROUTE = '/api/telematics/snapshot';
const HTTP_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'private, no-store',
  'X-Content-Type-Options': 'nosniff',
  'Cross-Origin-Resource-Policy': 'same-origin'
};
const BOUNDS = {
  lat: [-90, 90], lng: [-180, 180], speedKph: [0, 300],
  distanceKm: [0, 5000], odometerKm: [0, 1e7],
  engineHrs: [0, 24], compressorHrs: [0, 24], idleHrs: [0, 24],
  fuelLiters: [0, 10000], consumedLiters: [0, 10000],
  tankCapacityLiters: [0, 10000], stationaryDropLiters: [0, 10000]
};
const FLAGS = ['engineOn', 'isLoaded'];
const COLUMNS = ['companyId', 'plate', 'observedAt', ...Object.keys(BOUNDS), ...FLAGS];
const STATUS = { forbidden: 403, not_found: 404, method: 405, bad_feed: 502,
  upstream_auth: 502, rate_limited: 503, upstream: 502, timeout: 504 };

class RelayError extends Error {}
const reject = code => { throw new RelayError(code); };
const check = ok => { if (!ok) reject('bad_feed'); };
const setting = ok => { if (!ok) throw new Error('Invalid tracking relay configuration'); };
const record = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const secret = s => typeof s === 'string' && /^[!-~]{1,4096}$/.test(s);
function matches(text, expected) {
  if (typeof text !== 'string') return false;
  const a = Buffer.from(text), b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

function endpoint(value) {
  let url;
  try { url = new URL(value); } catch { setting(false); }
  setting(url.protocol === 'https:' && !url.username && !url.password && !url.search && !url.hash);
  return url.href;
}

// Dot paths access own properties only. No executable expressions or
// transformations. A mapping names a field; it never changes its units.
function selector(path) {
  setting(typeof path === 'string' && path.length <= 160);
  const keys = path === '' ? [] : path.split('.');
  setting(keys.length <= 8 && keys.every(k => k && !['__proto__', 'prototype', 'constructor'].includes(k)));
  return data => keys.reduce((v, k) => record(v) && Object.hasOwn(v, k) ? v[k] : undefined, data);
}

function plateName(value) {
  check(typeof value === 'string' && value.length <= 80 && !/[\p{Cc}\p{Cf}]/u.test(value));
  const plate = value.normalize('NFC').trim().replace(/ +/g, ' ')
    .replace(/[٠-٩۰-۹]/g, digit => String(digit.charCodeAt(0) & 15));
  check(/^[\p{L}\p{N}][\p{L}\p{N} -]{0,39}$/u.test(plate));
  return plate;
}

// Same full-plate comparison as the dashboard. Preserve order and leading zeros.
function plateKey(plate) {
  const key = plate.toUpperCase().replace(/[ -]/g, '').replace(/[أإآٱ]/g, 'ا');
  check(!/^(?:عام|غيرمحدد|غيرمعروف|UNKNOWN|ALL|NULL|UNDEFINED)$/.test(key));
  return key;
}

function configuredPair(value) {
  if (value == null || value === '') return null;
  try {
    const plates = JSON.parse(value);
    setting(Array.isArray(plates) && plates.length === 2);
    const keys = plates.map(p => plateKey(plateName(p)));
    setting(keys[0] !== keys[1] && !keys.includes('NA'));
    return keys;
  } catch {
    // Never echo configuration fragments or plate numbers on startup errors.
    setting(false);
  }
}

function timestamp(value, now) {
  check(typeof value === 'string' &&
    /^\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,9})?(?:Z|[+-](?:(?:0\d|1[0-3]):[0-5]\d|14:00))$/.test(value));
  const ms = Date.parse(value), day = value.slice(0, 10);
  check(Number.isFinite(ms) && ms <= now + 300000 && new Date(day).toISOString().slice(0, 10) === day);
  return new Date(ms).toISOString();
}

function makeParser(cfg) {
  const pair = configuredPair(cfg.PLATE_PAIR);
  let map;
  try { map = JSON.parse(cfg.MAP || '{}'); } catch { setting(false); }
  setting(record(map) && Object.keys(map).every(k => ['rows', 'companyId', 'fields'].includes(k)));
  const fields = map.fields ?? {};
  setting(record(fields) && Object.entries(fields).every(([k, v]) => COLUMNS.includes(k) && v));
  const column = Object.fromEntries(COLUMNS.map(k => [k, selector(fields[k] ?? k)]));
  const rows = selector(map.rows ?? 'vehicles');
  const tenant = selector(map.companyId ?? 'companyId');
  const expected = cfg.REMOTE_COMPANY || cfg.COMPANY;
  setting(!cfg.SINGLE_COMPANY || cfg.SINGLE_COMPANY === '1');
  function scope(obj, mappedId) {
    const ids = [mappedId, obj?.tenantId, obj?.tenant_id, obj?.companyId, obj?.company_id]
      .filter(v => v !== undefined);
    check(ids.every(v => (typeof v === 'string' || Number.isSafeInteger(v)) && String(v) === expected));
    return ids.length > 0;
  }
  return (payload, now) => {
    check(payload?.ok !== false && payload?.success !== false && !payload?.error);
    const list = rows(payload);
    check(Array.isArray(list) && list.length <= 1000);
    const scoped = scope(payload, tenant(payload)) || cfg.SINGLE_COMPANY === '1';
    check(scoped || list.length);
    const byPlate = new Map();
    for (const row of list) {
      check(record(row) && (scope(row, column.companyId(row)) || scoped));
      const plate = plateName(column.plate(row));
      const key = plateKey(plate);
      check(!byPlate.has(key));
      const out = { plate, observedAt: timestamp(column.observedAt(row), now) };
      for (const [name, [lo, hi]] of Object.entries(BOUNDS)) {
        let value = column[name](row);
        if (value == null) continue;
        if (typeof value === 'string' && /^-?\d{1,10}(?:\.\d{1,16})?$/.test(value)) value = Number(value);
        check(Number.isFinite(value) && value >= lo && value <= hi);
        out[name] = value;
      }
      for (const name of FLAGS) {
        const value = column[name](row);
        if (value == null) continue;
        check(typeof value === 'boolean');
        out[name] = value;
      }
      check((out.lat == null) === (out.lng == null));
      check(out.tankCapacityLiters !== 0 && !(out.fuelLiters > out.tankCapacityLiters));
      check(!(out.idleHrs > out.engineHrs) && !(out.compressorHrs > out.engineHrs));
      byPlate.set(key, out);
    }
    // Validate the entire tenant snapshot before restricting it. Missing,
    // duplicate or unlocated devices must never fall back to the full fleet.
    if (!pair) return [...byPlate.values()];
    return pair.map(key => {
      const vehicle = byPlate.get(key);
      check(vehicle && (vehicle.lat || vehicle.lng));
      return vehicle;
    });
  };
}

async function readJSON(response, limit, fault) {
  if (response.status !== 200 || !response.body ||
      !/^application\/(?:[\w.+-]+\+)?json(?:\s*;|$)/i.test(response.headers.get('content-type') || '') ||
      Number(response.headers.get('content-length')) > limit) {
    await response.body?.cancel().catch(() => {});
    if (response.status === 429) reject('rate_limited');
    if (response.status === 401 || response.status === 403 ||
        (fault === 'upstream_auth' && response.status === 400)) reject('upstream_auth');
    reject(response.ok ? fault : 'upstream');
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.byteLength;
    if (size > limit) reject(fault);
    chunks.push(chunk);
  }
  try {
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)));
  } catch { reject(fault); }
}

function makeProvider(cfg, fetchImpl, now) {
  const feed = endpoint(cfg.FEED_URL);
  const parse = makeParser(cfg);
  const oauth = Boolean(cfg.TOKEN_URL || cfg.CLIENT_ID || cfg.CLIENT_SECRET || cfg.SCOPE);
  const login = Boolean(cfg.LOGIN_URL || cfg.LOGIN_USER || cfg.LOGIN_PASSWORD);
  const basic = Boolean(cfg.BASIC_USER || cfg.BASIC_PASSWORD);
  setting([oauth, cfg.API_KEY, cfg.BEARER, login, basic].filter(Boolean).length === 1);
  let fixed, tokenUrl, credentials;
  // These are contracts for documented, read-only service accounts only.
  // No scraping, form submission to the tracking website, or guessed URLs.
  const validUser = s => typeof s==='string' && /^[^\s:\p{Cc}\p{Cf}]{1,250}$/u.test(s);
  const validPassword = s => typeof s==='string' && !!s.trim() && s.length<=2048 && !/[\p{Cc}\p{Cf}]/u.test(s);
  if (oauth) {
    tokenUrl = endpoint(cfg.TOKEN_URL);
    setting(tokenUrl !== feed && secret(cfg.CLIENT_ID) && secret(cfg.CLIENT_SECRET));
    const escape = val => new URLSearchParams({ v: val }).toString().slice(2);
    credentials = Buffer.from(escape(cfg.CLIENT_ID) + ':' + escape(cfg.CLIENT_SECRET)).toString('base64');
  } else if (basic) {
    setting(validUser(cfg.BASIC_USER) && validPassword(cfg.BASIC_PASSWORD));
    fixed = {Authorization:'Basic '+Buffer.from(cfg.BASIC_USER+':'+cfg.BASIC_PASSWORD).toString('base64')};
  } else if (login) {
    tokenUrl = endpoint(cfg.LOGIN_URL);
    setting(tokenUrl !== feed && validUser(cfg.LOGIN_USER) && validPassword(cfg.LOGIN_PASSWORD));
  } else {
    setting(secret(cfg.API_KEY || cfg.BEARER));
    fixed = cfg.API_KEY ? { 'X-API-Key': cfg.API_KEY } : { Authorization: 'Bearer ' + cfg.BEARER };
  }
  let token, validUntil = 0;
  const get = (url, signal, headers, options) => fetchImpl(url, {
    method: 'GET', redirect: 'error', credentials: 'omit', cache: 'no-store',
    signal, headers: { Accept: 'application/json', ...headers }, ...options
  });
  async function authorization(signal) {
    if (fixed) return fixed;
    if (!token || validUntil <= now()) {
      const start = now();
      if (login) {
        const response = await get(tokenUrl,signal,{'Content-Type':'application/json'},{
          method:'POST',body:JSON.stringify({username:cfg.LOGIN_USER,password:cfg.LOGIN_PASSWORD})
        });
        const result = await readJSON(response,65536,'upstream_auth');
        if (!secret(result?.access_token) || !/^Bearer$/i.test(result.token_type) ||
            !Number.isSafeInteger(result.expires_in) || result.expires_in<=30 || result.error)
          reject('upstream_auth');
        token=result.access_token;
        validUntil=start+(Math.min(result.expires_in,86400)-30)*1000;
        return {Authorization:'Bearer '+token};
      }
      const form = new URLSearchParams({ grant_type: 'client_credentials' });
      if (cfg.SCOPE) form.set('scope', cfg.SCOPE);
      const response = await get(tokenUrl, signal, {
        Authorization: 'Basic ' + credentials, 'Content-Type': 'application/x-www-form-urlencoded'
      }, { method: 'POST', body: form });
      const data = await readJSON(response, 65536, 'upstream_auth');
      if (!secret(data?.access_token) || !/^Bearer$/i.test(data.token_type) || data.error) reject('upstream_auth');
      token = data.access_token;
      const ttl = Number(data.expires_in);
      validUntil = Number.isFinite(ttl) ? start + (Math.min(ttl, 86400) - 30) * 1000 : 0;
    }
    return { Authorization: 'Bearer ' + token };
  }
  return async () => {
    const signal = AbortSignal.timeout(8000);
    try {
      let response = await get(feed, signal, await authorization(signal));
      if (oauth && response.status === 401) {
        await response.body?.cancel();
        token = undefined;
        response = await get(feed, signal, await authorization(signal));
      }
      const payload = await readJSON(response, 2 * 1024 * 1024, 'bad_feed');
      const fetched = now();
      return { ok: true, companyId: cfg.COMPANY, fetchedAt: new Date(fetched).toISOString(),
        vehicles: parse(payload, fetched) };
    } catch (error) {
      if (error instanceof RelayError && error.message === 'upstream_auth') token = undefined;
      if (signal.aborted || error?.name === 'TimeoutError') reject('timeout');
      throw error;
    }
  };
}

function createRelay(env, { fetchImpl = globalThis.fetch, now = Date.now } = {}) {
  const prefix = 'ZIMAM_TRACKING_';
  const cfg = Object.fromEntries(Object.entries(env).filter(([k]) => k.startsWith(prefix))
    .map(([k, v]) => [k.slice(prefix.length), v]));
  setting(typeof cfg.COMPANY === 'string' && /^[A-Za-z0-9_.-]{1,100}$/.test(cfg.COMPANY));
  setting(secret(cfg.PROXY_SECRET) && cfg.PROXY_SECRET.length >= 32);
  setting(![cfg.BEARER, cfg.API_KEY, cfg.CLIENT_SECRET, cfg.BASIC_PASSWORD, cfg.LOGIN_PASSWORD].includes(cfg.PROXY_SECRET));
  const snapshot = makeProvider(cfg, fetchImpl, now);
  let pending;
  return async function relay({ method, url, headers }) {
    try {
      if (url !== ROUTE) reject('not_found');
      if (method !== 'GET') reject('method');
      if (!matches(headers['x-zimam-gateway'], cfg.PROXY_SECRET) ||
          headers['x-zimam-authorized-company'] !== cfg.COMPANY ||
          headers['x-zimam-company'] !== cfg.COMPANY ||
          (headers['sec-fetch-site'] && headers['sec-fetch-site'] !== 'same-origin')) reject('forbidden');
      // One in-flight fetch per company. Never serve a cached snapshot after an error.
      if (!pending) pending = snapshot().finally(() => { pending = undefined; });
      return { status: 200, body: await pending };
    } catch (error) {
      const code = error instanceof RelayError ? error.message : 'upstream';
      return { status: STATUS[code], body: { ok: false, code } };
    }
  };
}

function createServer(env, options) {
  const relay = createRelay(env, options);
  return http.createServer(async (req, res) => {
    const { status, body } = await relay(req);
    res.writeHead(status, HTTP_HEADERS);
    res.end(JSON.stringify(body));
  });
}

if (require.main === module) {
  try {
    const port = Number(process.env.ZIMAM_TRACKING_PORT || 8787);
    setting(Number.isInteger(port) && port > 0 && port < 65536);
    createServer(process.env).listen(port, '127.0.0.1');
  } catch {
    process.stderr.write('Tracking relay disabled. Check the private server configuration.\n');
    process.exitCode = 1;
  }
}

module.exports = { createRelay, createServer };
