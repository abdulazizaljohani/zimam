'use strict';

// Exercise both real server entry points against synthetic in-memory responses.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { createGateway, issueGrant } = require('../server/connect.cjs');
const { createRelay } = require('../server/tracking.cjs');

const observedAt = '2026-12-14T07:00:00.000Z';
const now = () => Date.parse(observedAt);
const companyId = 'test-fleet', remote = 'test-provider';
const url = '/api/telematics/snapshot';
const grant = issueGrant(now());
const company = {
  ZIMAM_CONNECT_COMPANY: companyId,
  ZIMAM_CONNECT_HASH: grant.digest,
  ZIMAM_CONNECT_EXPIRES: grant.expiresAt
};
const upstream = {
  ZIMAM_TRACKING_FEED_URL: 'https://fleet.invalid/positions',
  ZIMAM_TRACKING_REMOTE_COMPANY: remote,
  ZIMAM_TRACKING_BEARER: randomUUID(),
  ZIMAM_TRACKING_PLATE_PAIR: JSON.stringify(['۰۰۷-أ ب', 'TR 009'])
};
const a = { plate: '007 ا ب', lat: 26.31, lng: 43.51, observedAt, speedKph: 0 };
const b = { plate: 'tr-٠٠٩', lat: 26.32, lng: 43.52, observedAt, engineOn: false };
const c = { plate: 'TR 019', lat: 26.33, lng: 43.53, observedAt };
const payload = vehicles => ({ companyId: remote, vehicles });
const request = { method: 'GET', url, headers: {
  origin: 'https://abdulazizaljohani.github.io', 'x-zimam-company': companyId,
  authorization: 'Bearer ' + grant.code
} };
const options = read => ({ now, fetchImpl: async () => Response.json(read()) });
const gateway = (read, overrides) => createGateway({ ...company, ...upstream, ...overrides }, options(read));

test('restricted gateway delivers only both configured plates in stable order, with no provider details', async () => {
  let count = 0;
  const run = gateway(() => {
    count++;
    return payload([b, c, { ...a, notes: randomUUID(), lat: a.lat + count / 100 }]);
  });
  const status = await run({ ...request, url: '/api/connect/status' });
  assert.deepEqual(status.body.services, { tracking: true, qoyod: false });
  assert.equal(count, 0);
  assert.equal((await run({ ...request, url: url + '?plate=TR019' })).status, 404);
  assert.equal(count, 0);
  for (let i = 1; i <= 2; i++) {
    const res = await run(request);
    assert.equal(res.status, 200);
    assert.deepEqual(res.body, { ok: true, companyId, fetchedAt: observedAt,
      vehicles: [{ ...a, lat: a.lat + i / 100 }, { ...b, plate: 'tr-009' }] });
    assert.equal(count, i);
  }
});

test('invalid pair prevents startup without echoing input or relaxing scope', () => {
  for (const value of ['[private data', 'null', {}, [], ['A'], ['A','B','C'], [1,'B'],
    ['007 ا ب','٠٠۷-إب'], ['all','B'], ['N-A','B'], ['عام','B'], ['A',''], ['A','*']]) {
    const ZIMAM_TRACKING_PLATE_PAIR = typeof value === 'string' ? value : JSON.stringify(value);
    assert.throws(() => gateway(() => {}, { ZIMAM_TRACKING_PLATE_PAIR }), {
      message: 'Invalid tracking relay configuration'
    });
  }
});

test('an incomplete, ambiguous, unlocated or unscoped pair fails closed even after a successful fetch', async () => {
  let snapshot = payload([a, b]);
  const run = gateway(() => snapshot);
  assert.equal((await run(request)).status, 200);
  for (snapshot of [
    payload([]), payload([a, c]), payload([b, c]),
    payload([a, { ...b, plate: 'TR 9' }]), payload([{ ...a, plate: '007 ب ا' }, b]),
    payload([a, b, { ...b, plate: 'TR 009' }]), payload([a, b, { ...c, tenantId: 'other' }]),
    payload([a, { ...b, company_id: 'other' }]), { vehicles: [a, b] },
    payload([a, { ...b, lat: undefined, lng: undefined }]), payload([{ ...a, lat: 0, lng: 0 }, b])
  ]) {
    const res = await run(request);
    assert.equal(res.status, 502);
    assert.deepEqual(res.body, { ok: false, code: 'bad_feed' });
  }
});

test('standalone relay accepts mapped source fields, preserving full-fleet behavior without a pair', async () => {
  const proxy = randomUUID();
  const headers = { 'x-zimam-company': companyId, 'x-zimam-authorized-company': companyId,
    'x-zimam-gateway': proxy };
  const read = () => ({ data: { company: remote, devices: [c, a, b].map(gps => ({ gps })) } });
  const fields = { plate: 'gps.plate', lat: 'gps.lat', lng: 'gps.lng', observedAt: 'gps.observedAt' };
  const env = { ...upstream, ZIMAM_TRACKING_COMPANY: companyId, ZIMAM_TRACKING_PROXY_SECRET: proxy,
    ZIMAM_TRACKING_MAP: JSON.stringify({ companyId: 'data.company', rows: 'data.devices', fields }) };
  async function plates() {
    const run = createRelay(env, options(read));
    const res = await run({ method: 'GET', url, headers });
    assert.equal(res.status, 200);
    return res.body.vehicles.map(v => v.plate);
  }
  assert.deepEqual(await plates(), [a.plate, 'tr-009']);
  delete env.ZIMAM_TRACKING_PLATE_PAIR;
  assert.deepEqual(await plates(), [c.plate, a.plate, 'tr-009']);
});
