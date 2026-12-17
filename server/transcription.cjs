'use strict';
// Optional private service, outside GitHub Pages. The only outbound payload is
// one audio clip and fixed transcription settings. No app database or dialogue.
const http = require('node:http');
const { timingSafeEqual } = require('node:crypto');

const ENDPOINT = 'https://api.openai.com/v1/audio/transcriptions';
const LIMIT = 4 * 1024 * 1024;
const FORMATS = new Map(Object.entries({
  'audio/webm': 'webm',
  'audio/mp4': 'mp4', 'audio/x-m4a': 'm4a', 'audio/m4a': 'm4a',
  'audio/mpeg': 'mp3', 'audio/mp3': 'mp3',
  'audio/wav': 'wav', 'audio/x-wav': 'wav',
  'audio/ogg': 'ogg', 'audio/flac': 'flac'
}));

// Cheap format check before upload. Full codec validation is done by the provider.
function audioHeader(bytes, ext) {
  const tag = (start, length) => bytes.toString('latin1', start, start + length);
  if (bytes.length < 12) return false;
  switch (ext) {
    case 'webm': return bytes.readUInt32BE() === 0x1a45dfa3;
    case 'mp4': case 'm4a': return tag(4, 4) === 'ftyp';
    case 'wav': return tag(0, 4) === 'RIFF' && tag(8, 4) === 'WAVE';
    case 'ogg': return tag(0, 4) === 'OggS';
    case 'flac': return tag(0, 4) === 'fLaC';
    case 'mp3': return tag(0, 3) === 'ID3' || (bytes[0] === 255 && (bytes[1] & 0xe0) === 0xe0);
    default: return false;
  }
}

function createVoiceHandler({ env = process.env, fetchImpl = fetch, timeoutMs = 15000 } = {}) {
  const company = env.ZIMAM_VOICE_COMPANY || '';
  const token = env.OPENAI_API_KEY || '';
  const proxyKey = env.ZIMAM_VOICE_PROXY_SECRET || '';
  if (!/^[a-z0-9_.-]{1,100}$/i.test(company) ||
      !/^[!-~]{32,256}$/.test(proxyKey) || !/^[!-~]{1,4096}$/.test(token) || token === proxyKey) {
    throw new Error('Voice service configuration is missing or invalid.');
  }
  const gatewayBytes = Buffer.from(proxyKey);
  function authorized(h) {
    const sent = Buffer.from(h['x-zimam-gateway'] || '');
    return sent.length === gatewayBytes.length && timingSafeEqual(sent, gatewayBytes) &&
      h['x-zimam-company'] === company && h['x-zimam-authorized-company'] === company &&
      (!h['sec-fetch-site'] || h['sec-fetch-site'] === 'same-origin');
  }
  let pending = 0;
  return async function transcribe(req, res) {
    function send(status, body) {
      if (res.destroyed || res.writableEnded) return;
      if (!req.complete) {
        // Do not hold rejected uploads in memory or reuse this connection.
        res.setHeader('Connection', 'close');
        req.resume();
      }
      res.writeHead(status, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
        'Cross-Origin-Resource-Policy': 'same-origin'
      });
      res.end(JSON.stringify(body));
    }
    const fail = (status, code) => send(status, { ok: false, code });
    if (req.method !== 'POST' || req.url !== '/api/voice/transcribe') return fail(404, 'unavailable');
    if (!authorized(req.headers)) return fail(403, 'forbidden');
    const type = (req.headers['content-type'] || '').split(';')[0].toLowerCase().trim();
    const ext = FORMATS.get(type);
    if (!ext || req.headers['content-encoding']) return fail(415, 'unsupported_audio');
    if (Number(req.headers['content-length']) > LIMIT) return fail(413, 'too_large');
    if (pending >= 2) return fail(429, 'rate_limited');

    pending++;
    const abort = new AbortController();
    let deadline;
    const disconnected = () => abort.abort();
    res.once('close', disconnected);
    try {
      const chunks = [];
      let size = 0;
      for await (const chunk of req.iterator({ destroyOnReturn: false })) {
        size += chunk.length;
        if (size > LIMIT) return fail(413, 'too_large');
        chunks.push(chunk);
      }
      if (abort.signal.aborted || req.aborted) return;
      if (!size) return fail(422, 'no_speech');
      const bytes = Buffer.concat(chunks, size);
      if (!audioHeader(bytes, ext)) return fail(415, 'unsupported_audio');

      const body = new FormData();
      body.set('model', 'gpt-4o-mini-transcribe');
      body.set('language', 'ar');
      body.set('response_format', 'json');
      body.set('file', new Blob([bytes], { type }), 'clip.' + ext);
      deadline = AbortSignal.timeout(timeoutMs);
      const signal = AbortSignal.any([abort.signal, deadline]);
      const response = await fetchImpl(ENDPOINT, {
        method: 'POST', body, signal, redirect: 'error',
        headers: { Authorization: 'Bearer ' + token }
      });
      if (!response.ok) {
        // Upstream error details can contain sensitive payloads.
        await response.body?.cancel();
        if ([401, 403].includes(response.status)) return fail(502, 'upstream_auth');
        if (response.status === 429) return fail(429, 'rate_limited');
        if ([400, 415, 422].includes(response.status)) return fail(415, 'unsupported_audio');
        if (response.status === 413) return fail(413, 'too_large');
        return fail(502, 'upstream');
      }
      const result = await response.json();
      if (typeof result?.text !== 'string') return fail(502, 'upstream');
      const text = result.text.trim();
      if (!text || text.length > 600 || /[\x00-\x1f\x7f\u2028\u2029]/.test(text))
        return fail(422, 'no_speech');
      if (!signal.aborted) send(200, { ok: true, text });
      else if (!abort.signal.aborted) fail(504, 'timeout');
    } catch (err) {
      if (!abort.signal.aborted) {
        if (deadline?.aborted || err?.name === 'TimeoutError') fail(504, 'timeout');
        else fail(502, 'upstream');
      }
    } finally {
      res.off('close', disconnected);
      pending--;
    }
  };
}

module.exports = { createVoiceHandler, audioHeader, FORMATS };
if (require.main === module) {
  const port = Number(process.env.ZIMAM_VOICE_PORT || 8788);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid voice port.');
  http.createServer({
    headersTimeout: 5000, requestTimeout: 15000, connectionsCheckingInterval: 1000
  }, createVoiceHandler()).listen(port, '127.0.0.1');
}
