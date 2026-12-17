'use strict';

// A paired operator can register a device public key. The private key never
// leaves IndexedDB. Each request is signed once, scoped to a single company,
// origin, verb and path. No browser-held password or reusable gateway grant.
const {createPublicKey, randomBytes, verify} = require('node:crypto');

const route = '/api/trackdevice';
const reads = new Set(['/api/connect/status', '/api/telematics/snapshot']);

function createRegistry({companyId, origin, expiresAt, now}) {
  const devices = new Map();
  const skew = 90000;
  function enroll(payload) {
    if (payload.companyId !== companyId) return {ok:false,code:'forbidden'};
    if (Object.keys(payload).some(k=>!['operationId','companyId','publicKey'].includes(k)) ||
        typeof payload.publicKey !== 'string' || !/^[\w-]{120,126}$/.test(payload.publicKey))
      return {ok:false,code:'invalid'};
    let key;
    try {
      const der = Buffer.from(payload.publicKey,'base64url');
      key = createPublicKey({key:der,format:'der',type:'spki'});
      if (key.asymmetricKeyType !== 'ec' || key.asymmetricKeyDetails.namedCurve !== 'prime256v1' ||
          !key.export({format:'der',type:'spki'}).equals(der)) throw Error();
    } catch { return {ok:false,code:'invalid'}; }
    if (devices.size >= 12) return {ok:false,code:'limit'};
    const id = randomBytes(24).toString('base64url');
    devices.set(id,{key,seen:new Map()});
    return {ok:true,id,expiresAt};
  }
  function authorize(header,verb,url) {
    if (verb==='GET' ? !reads.has(url) : verb!=='DELETE' || url!==route) return false;
    const match = /^ZDevice ([\w-]{32})\.(\d{13})\.([\w-]{24})\.([\w-]{86})$/.exec(header);
    if (!match) return false;
    const [,id,timestamp,nonce,signature] = match, record = devices.get(id), time = now();
    if (!record || Math.abs(time-Number(timestamp))>skew || time>=Date.parse(expiresAt)) return false;
    for (const [name,until] of record.seen) if (until < time) record.seen.delete(name);
    if (record.seen.size >= 128 || record.seen.has(nonce)) return false;
    const message=JSON.stringify(['zimam-tracking-v1',origin,companyId,id,verb,url,timestamp,nonce]);
    if (!verify('sha256',Buffer.from(message),{key:record.key,dsaEncoding:'ieee-p1363'},Buffer.from(signature,'base64url'))) return false;
    record.seen.set(nonce,Number(timestamp)+skew);
    if (verb==='DELETE') devices.delete(id);
    return true;
  }
  return {enroll,authorize};
}
module.exports={createRegistry,route};
