'use strict';
// Optional, company-authorized Google Cloud Vision adapter. No text is executed.
const { createHash } = require('node:crypto');
const endpoint = 'https://vision.googleapis.com/v1/images:annotate';
const fail = code => ({ ok: false, code });
function createAction(env, { fetchImpl = globalThis.fetch, now = Date.now, companyId } = {}) {
  const token = env.ZIMAM_SCAN_TOKEN;
  if (!companyId || !/^[!-~]{10,4096}$/.test(token || '')) throw Error('Invalid scan configuration');
  const cache = new Map();
  const pending = new Map();
  async function read(image) {
    const signal = AbortSignal.timeout(18000);
    try {
      const r = await fetchImpl(endpoint, {
        method:'POST', redirect:'error', signal, headers:{
          'Authorization': 'Bearer ' + token, 'Content-Type':'application/json'
        },
        body:JSON.stringify({requests:[{image:{content:image},features:[{type:'DOCUMENT_TEXT_DETECTION'}],
          imageContext:{languageHints:['ar','en']}}]})
      });
      if (!r.ok) return fail([401,403].includes(r.status) ? 'upstream_auth' : r.status === 429 ? 'rate_limited' : 'upstream');
      if (Number(r.headers.get('content-length')) > 8000000 || !r.body) return fail('bad_feed');
      let length=0;
      const chunks=[];
      for await (const c of r.body) {
        if ((length += c.byteLength)>8000000) return fail('bad_feed');
        chunks.push(c);
      }
      const data = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      if (!Array.isArray(data?.responses) || data.responses.length !== 1 || !data.responses[0] || data.responses[0].error) return fail('bad_feed');
      const text = data.responses[0].fullTextAnnotation?.text ?? data.responses[0].textAnnotations?.[0]?.description ?? '';
      if (typeof text !== 'string' || text.length > 24000) return fail('bad_feed');
      return {ok:true, text};
    } catch (_) {return fail(signal.aborted ? 'timeout' : 'upstream');}
  }
  return async payload => {
    const image = payload?.image;
    if (payload?.companyId !== companyId) return fail('forbidden');
    if (Object.keys(payload).some(k=>!['companyId','operationId','image'].includes(k)) ||
        typeof image !== 'string' || image.length > 2150000 || image.length < 64 || !image.startsWith('/9j/')) return fail('invalid');
    const bytes=Buffer.from(image,'base64');
    if (bytes.toString('base64') !== image || bytes.readUInt16BE(bytes.length-2) !== 0xffd9) return fail('invalid');
    const key=createHash('sha256').update(bytes).digest('hex');
    for (const [k,entry] of cache) if (entry.until<=now()) cache.delete(k);
    if (cache.has(key)) return {...cache.get(key).result, cached:true};
    if (pending.has(key)) return pending.get(key);
    if (pending.size >= 3) return fail('rate_limited');
    const call=read(image);
    pending.set(key,call);
    try {
      const result=await call;
      if (result.ok) {
        if (cache.size>=20) cache.delete(cache.keys().next().value);
        const entry={result,until:now()+90000};
        cache.set(key,entry);
        setTimeout(()=>{if(cache.get(key)===entry)cache.delete(key);},90000).unref();
      }
      return result;
    } finally { pending.delete(key); }
  };
}
module.exports={createAction};
