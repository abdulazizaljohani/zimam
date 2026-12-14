'use strict';

// Fixed, read-only Qoyod invoice and optional customer sources per authenticated company.
// The gateway MUST authorize the role and replace the two trusted headers.
const { timingSafeEqual } = require('node:crypto');
const ROUTE = '/api/qoyod/snapshot';
const CUSTOMERS = '/api/qoyod/customers';
const BASE = 'https://api.qoyod.com/2.0/';
const TYPES = {
  forbidden: 403, not_found: 404, method: 405, bad_feed: 502, limit: 502,
  upstream_auth: 502, upstream: 502, rate_limited: 503, timeout: 504
};
const HTTP_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'private, no-store',
  'X-Content-Type-Options': 'nosniff',
  'Cross-Origin-Resource-Policy': 'same-origin'
};
class Fault extends Error {}
function fail(code) { throw new Fault(code); }
function check(ok) { if (!ok) fail('bad_feed'); }
function setting(ok) { if (!ok) throw new Error('Invalid Qoyod relay configuration'); }
const record = val => val !== null && typeof val === 'object' && !Array.isArray(val);
const companyKey = val => typeof val === 'string' && /^[a-zA-Z0-9_.-]{1,100}$/.test(val);
const secret = val => typeof val === 'string' && /^[!-~]{1,4096}$/.test(val);

function scope(obj, expected) {
  const fields = ['organization_id', 'organizationId', 'organisation_id', 'tenant_id', 'tenantId',
    'company_id', 'companyId'];
  const ids = fields.filter(k => Object.hasOwn(obj, k)).map(k => obj[k]);
  if (record(obj.organization) && Object.hasOwn(obj.organization, 'id')) ids.push(obj.organization.id);
  check(ids.every(id => (typeof id === 'string' || Number.isSafeInteger(id)) && String(id) === expected));
  return ids.length > 0;
}

function sar(obj) {
  const codes = ['currency', 'currency_code', 'currencyCode'].filter(k => Object.hasOwn(obj, k));
  for (const key of codes) {
    const value = obj[key];
    const code = record(value) ? value.code : value;
    check(typeof code === 'string' && /^SAR$/i.test(code));
  }
  return codes.length > 0;
}

// Parse exact decimal strings into integer halalas. No rounding, credit or
// payment inference. The per-invoice limit also keeps a sum of 1000 safe.
function amount(value) {
  if (value == null) return null;
  check(typeof value === 'string' || typeof value === 'number');
  const match = /^(\d{1,10})(?:\.(\d{1,2})0{0,10})?$/.exec(String(value));
  check(match);
  return Number(match[1]) * 100 + Number((match[2] || '').padEnd(2, '0'));
}

function day(value) {
  check(typeof value === 'string' && /^(19|20|21)\d\d-\d\d-\d\d$/.test(value));
  const dt = new Date(value);
  check(Number.isFinite(dt.valueOf()) && dt.toISOString().slice(0, 10) === value);
  return value;
}

function state(value) {
  if (value == null) return 'unknown';
  check(typeof value === 'string' && value.length <= 80);
  switch (value.trim().toLowerCase().replace(/[ _-]+/g, ' ')) {
    case 'paid': case 'fully paid': return 'paid';
    case 'partial': case 'partially paid': return 'partial';
    case 'unpaid': case 'not paid': return 'unpaid';
    case 'draft': return 'draft';
    case 'void': case 'voided': case 'canceled': case 'cancelled': return 'void';
    case 'approved': return 'approved';
    default: return 'unknown';
  }
}

function providerID(value) {
  check(typeof value === 'string' || Number.isSafeInteger(value));
  const id = String(value);
  check(/^[1-9]\d{0,17}$/.test(id));
  return id;
}

// The company grant is never a reason to send phone numbers, email,
// tax IDs, addresses or the other fields on a customer record.
function customer(raw) {
  const id = providerID(raw.id);
  check(typeof raw.name === 'string');
  const name = raw.name.trim().normalize('NFC');
  check(name.length > 0 && name.length <= 180 && !/[<>\p{Cc}\p{Cf}]/u.test(name));
  check(raw.reference == null || typeof raw.reference === 'string' || Number.isSafeInteger(raw.reference));
  const reference = String(raw.reference ?? '').trim().normalize('NFC') || null;
  check(!reference || /^[\p{L}\p{N} .\/_#-]{1,80}$/u.test(reference));
  return { id, name, reference };
}

function invoice(raw) {
  const id = providerID(raw.id);
  check(raw.reference == null || (typeof raw.reference === 'string' && raw.reference.length <= 160));
  const reference = raw.reference?.trim().normalize('NFC') || null;
  check(!reference || /^[\p{L}\p{N} .\/_#-]{1,80}$/u.test(reference));
  const issueDate = day(raw.issue_date ?? raw.date);
  const dueDate = raw.due_date == null ? null : day(raw.due_date);
  check(!dueDate || dueDate >= issueDate);
  const totalHalalas = amount(raw.total ?? raw.total_amount);
  const paidHalalas = amount(raw.paid_amount);
  const dueHalalas = amount(raw.due_amount);
  const status = state(raw.status);
  check(totalHalalas !== null && (paidHalalas ?? 0) + (dueHalalas ?? 0) <= totalHalalas);
  if (raw.total != null && raw.total_amount != null) check(amount(raw.total_amount) === totalHalalas);
  check(!(status === 'paid' && dueHalalas > 0));
  check(!(status === 'unpaid' && paidHalalas > 0));
  check(!(status === 'partial' && (paidHalalas === 0 || dueHalalas === 0)));
  return { id, reference, issueDate, dueDate, status, totalHalalas, paidHalalas, dueHalalas };
}

function count(value) {
  check(Number.isSafeInteger(value) || (typeof value === 'string' && /^\d{1,8}$/.test(value)));
  const n = Number(value);
  check(n >= 0);
  return n;
}

// Qoyod v2 documents Ransack search and sorting for index endpoints. The
// public invoice example has no pagination envelope. In that case advance by
// strictly increasing id, never a service-supplied link or a short-page guess.
function pagination(doc, response, page, limits) {
  for (const meta of [doc, doc.meta, doc.pagination, doc.meta?.pagination, {
    current_page: response.headers.get('x-current-page'),
    total_pages: response.headers.get('x-total-pages'),
    total_count: response.headers.get('x-total-count')
  }]) {
    if (!record(meta)) continue;
    for (const current of [meta.current_page, meta.currentPage])
      if (current != null) check(count(current) === page);
    for (const [k, nRaw] of [
      ['total_pages', meta.total_pages], ['total_pages', meta.totalPages],
      ['total_count', meta.total_count], ['total_count', meta.totalCount],
      ['total_count', meta === doc.pagination ? meta.total : null]
    ]) {
      if (nRaw == null) continue;
      const n = count(nRaw);
      if (n > (k === 'total_pages' ? 50 : 1000)) fail('limit');
      if (limits[k] !== undefined) check(limits[k] === n);
      limits[k] = n;
    }
  }
}

const decimalKeys = new Set(['total', 'total_amount', 'paid_amount', 'due_amount']);
async function readPage(res, limits) {
  if (res.status !== 200 || !res.body ||
      !/^application\/(?:[\w.+-]+\+)?json(?:\s*;|$)/i.test(res.headers.get('content-type') || '') ||
      Number(res.headers.get('content-length')) > 2097152) {
    await res.body?.cancel().catch(() => {});
    if (res.status === 401 || res.status === 403) fail('upstream_auth');
    if (res.status === 429) fail('rate_limited');
    fail(res.ok ? 'bad_feed' : 'upstream');
  }
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let size = 0, text = '';
  for await (const chunk of res.body) {
    size += chunk.byteLength;
    limits.bytes += chunk.byteLength;
    if (size > 2097152 || limits.bytes > 8388608) fail('limit');
    try { text += decoder.decode(chunk, { stream: true }); } catch { fail('bad_feed'); }
  }
  try {
    return JSON.parse(text + decoder.decode(), (key, val, ctx) =>
      decimalKeys.has(key) && typeof val === 'number' && ctx?.source ? ctx.source : val);
  } catch { fail('bad_feed'); }
}

function createRelay(env, { fetchImpl = globalThis.fetch, now = Date.now, timeoutMs = 8000 } = {}) {
  const company = env.ZIMAM_QOYOD_COMPANY;
  const remote = env.ZIMAM_QOYOD_REMOTE_COMPANY || company;
  const apiKey = env.ZIMAM_QOYOD_API_KEY;
  const gateway = env.ZIMAM_QOYOD_PROXY_SECRET;
  const single = env.ZIMAM_QOYOD_SINGLE_COMPANY;
  const currency = env.ZIMAM_QOYOD_CURRENCY;
  const customers = env.ZIMAM_QOYOD_CUSTOMERS === '1';
  setting(!env.ZIMAM_QOYOD_CUSTOMERS || customers || env.ZIMAM_QOYOD_CUSTOMERS === '0');
  setting(companyKey(company) && companyKey(remote) && secret(apiKey));
  setting(secret(gateway) && gateway.length >= 32 && gateway !== apiKey);
  setting((!single || single === '1') && (!currency || currency === 'SAR'));
  setting(Number.isInteger(timeoutMs) && timeoutMs >= 1 && timeoutMs <= 8000);
  const expected = new TextEncoder().encode(gateway);

  async function snapshot(url) {
    const contacts = url === CUSTOMERS;
    const resource = contacts ? 'customers' : 'invoices';
    const signal = AbortSignal.timeout(timeoutMs);
    const limits = { bytes: 0 };
    const items = [];
    let last = 0n, paging;
    try {
      for (let page = 1; page <= 50; page++) {
        const params = new URLSearchParams({ 'q[s]': 'id asc' });
        if (page > 1) {
          if (paging) params.set('page', page);
          else params.set('q[id_gt]', last.toString());
        }
        const res = await fetchImpl(BASE + resource + '?' + params, {
          method: 'GET', credentials: 'omit', redirect: 'error', cache: 'no-store', signal,
          headers: { Accept: 'application/json', 'API-KEY': apiKey }
        });
        const doc = await readPage(res, limits);
        check(Array.isArray(doc) || (record(doc) && doc.ok !== false && doc.success !== false &&
          !doc.error && (!doc.errors || (Array.isArray(doc.errors) && !doc.errors.length))));
        const rows = Array.isArray(doc) ? doc : doc[resource];
        check(Array.isArray(rows));
        pagination(doc, res, page, limits);
        if (page === 1) paging = limits.total_pages != null || limits.total_count != null;
        else if (!paging) check(limits.total_pages == null && limits.total_count == null);
        if (rows.length + items.length > 1000) fail('limit');
        const scoped = scope(doc, remote) || single === '1';
        const inSar = contacts || sar(doc) || currency === 'SAR';
        check(scoped || rows.length || page > 1);
        for (const row of rows) {
          check(record(row) && (scope(row, remote) || scoped) && (contacts || sar(row) || inSar));
          const item = contacts ? customer(row) : invoice(row);
          if (!contacts && customers && row.contact_id != null) item.contactId = providerID(row.contact_id);
          const next = BigInt(item.id);
          check(next > last);
          last = next;
          items.push(item);
        }
        if (signal.aborted) fail('timeout');
        const pages = limits.total_pages, total = limits.total_count;
        if (pages != null) check(page <= pages || (pages === 0 && page === 1 && !rows.length));
        if (total != null) check(items.length <= total);
        if (!rows.length || page === pages || items.length === total) {
          if (pages != null) check(page === Math.max(1, pages) && (page === 1 || rows.length > 0));
          if (total != null) check(items.length === total);
          return { ok: true, companyId: company, fetchedAt: new Date(now()).toISOString(), [resource]: items };
        }
      }
      fail('limit');
    } catch (error) {
      if (signal.aborted || error?.name === 'TimeoutError') fail('timeout');
      throw error;
    }
  }

  const pending = new Map();
  return async function relay({ method, url, headers = {} }) {
    try {
      if (url !== ROUTE && !(url === CUSTOMERS && customers)) fail('not_found');
      if (method !== 'GET') fail('method');
      const supplied = headers['x-zimam-gateway'];
      if (typeof supplied !== 'string' || supplied.length !== gateway.length ||
          !/^[!-~]+$/.test(supplied) || !timingSafeEqual(expected, new TextEncoder().encode(supplied)) ||
          headers['x-zimam-authorized-company'] !== company || headers['x-zimam-company'] !== company ||
          (headers['sec-fetch-site'] && headers['sec-fetch-site'] !== 'same-origin')) fail('forbidden');
      if (!pending.has(url)) pending.set(url, snapshot(url).finally(() => pending.delete(url)));
      return { status: 200, body: await pending.get(url) };
    } catch (error) {
      const code = error instanceof Fault ? error.message : 'upstream';
      return { status: TYPES[code], body: { ok: false, code } };
    }
  };
}

function createServer(env, options) {
  const relay = createRelay(env, options);
  return require('node:http').createServer(async function handle(req, res) {
    const { status, body } = await relay(req);
    res.writeHead(status, HTTP_HEADERS);
    res.end(JSON.stringify(body));
  });
}

if (require.main === module) {
  try {
    const port = Number(process.env.ZIMAM_QOYOD_PORT || 8789);
    setting(Number.isInteger(port) && port > 0 && port <= 65535);
    createServer(process.env).listen(port, '127.0.0.1');
  } catch {
    process.stderr.write('Qoyod relay disabled. Check private server configuration.\n');
    process.exitCode = 1;
  }
}
module.exports = { createRelay, createServer };
