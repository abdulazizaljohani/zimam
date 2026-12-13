'use strict';
// In-memory request/response streams, synthetic codec headers and a mocked provider.
// No ports, network, actual microphone, access tokens or company records.
const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { Readable } = require('node:stream');
const { randomBytes } = require('node:crypto');
const { setTimeout: delay } = require('node:timers/promises');
const { createVoiceHandler } = require('../server/transcription.cjs');

const env = {
  ZIMAM_VOICE_COMPANY:'TEST_FLEET',
  ZIMAM_VOICE_PROXY_SECRET:randomBytes(32).toString('hex'),
  OPENAI_API_KEY:randomBytes(32).toString('hex')
};
const headers = {
  'x-zimam-company':env.ZIMAM_VOICE_COMPANY,
  'x-zimam-authorized-company':env.ZIMAM_VOICE_COMPANY,
  'x-zimam-gateway':env.ZIMAM_VOICE_PROXY_SECRET,
  'sec-fetch-site':'same-origin',
  'content-type':'audio/webm;codecs=opus',
  'cookie':'session-id-for-test'
};
const webm = Buffer.from([0x1a,0x45,0xdf,0xa3,...Array(100).fill(1)]);
const utterance = 'لا تسجّل ديزل للشاحنة ٣٤٥٦';
const sample = () => Response.json({ text: utterance });
function invoke(handler, opts = {}) {
  const req = Readable.from(opts.chunks ?? [webm]);
  req.method=opts.method ?? 'POST';
  req.url=opts.url ?? '/api/voice/transcribe';
  req.headers={...headers,...opts.headers};
  const res=new EventEmitter();
  res.headers={};
  res.setHeader=(key,val)=>res.headers[key]=val;
  res.writeHead=(status,h)=>{res.status=status; Object.assign(res.headers,h)};
  res.end=bytes=>{res.body=JSON.parse(bytes);res.writableEnded=true;};
  return {res,done:handler(req,res)};
}
async function call(fn,opts) {
  const {res,done}=invoke(fn,opts);
  await done;
  assert.ok(res.writableEnded);
  assert.equal(res.headers['Cache-Control'],'private, no-store');
  assert.equal(res.headers['Access-Control-Allow-Origin'],undefined);
  return res;
}
function error(res,status,code) {
  assert.equal(res.status,status);
  assert.deepEqual(res.body,{ok:false,code});
}
test('missing or unusable private configuration fails closed',()=>{
  for(const bad of [{ZIMAM_VOICE_COMPANY:''},{ZIMAM_VOICE_PROXY_SECRET:'short'},
    {OPENAI_API_KEY:''},{ZIMAM_VOICE_COMPANY:'two companies'},
    {OPENAI_API_KEY:env.ZIMAM_VOICE_PROXY_SECRET}])
    assert.throws(()=>createVoiceHandler({env:{...env,...bad}}),/configuration/);
});
test('only the exact POST path with trusted matching tenant is accepted',async()=>{
  let calls=0;
  const fn=createVoiceHandler({env,fetchImpl:()=>{calls++;return sample()}});
  for(const bad of [
    {'x-zimam-company':'OTHER'},{'x-zimam-authorized-company':'OTHER'},
    {'x-zimam-gateway':undefined},{'x-zimam-gateway':'a'.repeat(64)},
    {'x-zimam-authorized-company':undefined},{'x-zimam-company':undefined},
    {'sec-fetch-site':'cross-site'},{'sec-fetch-site':'same-site'}
  ])error(await call(fn,{headers:bad}),403,'forbidden');
  error(await call(fn,{method:'GET'}),404,'unavailable');
  error(await call(fn,{url:'/api/voice/transcribe?unknown=1'}),404,'unavailable');
  assert.equal(calls,0);
});
test('refuses malformed, empty, compressed and oversized audio before provider access',async()=>{
  let calls=0;
  const fn=createVoiceHandler({env,fetchImpl:()=>{calls++;return sample()}});
  error(await call(fn,{headers:{'content-type':'application/json'}}),415,'unsupported_audio');
  error(await call(fn,{headers:{'content-type':'audio/mp4'}}),415,'unsupported_audio');
  error(await call(fn,{headers:{'content-encoding':'gzip'}}),415,'unsupported_audio');
  error(await call(fn,{chunks:[Buffer.from('not an audio clip')]}),415,'unsupported_audio');
  error(await call(fn,{chunks:[]}),422,'no_speech');
  error(await call(fn,{headers:{'content-length':'4194305'}}),413,'too_large');
  error(await call(fn,{chunks:[webm,Buffer.alloc(4*1024*1024)]}),413,'too_large');
  assert.equal(calls,0);
});
test('sends only fixed transcription fields and exact clip bytes; preserves Arabic negation',async()=>{
  let captured;
  const fn=createVoiceHandler({env,fetchImpl:(url,opts)=>{
    captured={url,opts}; return Response.json({text:'  '+utterance+'  ',ignored:{internal:true}});
  }});
  const answer=await call(fn,{chunks:[webm.subarray(0,2),webm.subarray(2)]});
  assert.deepEqual(answer.body,{ok:true,text:utterance});
  assert.equal(answer.status,200);
  assert.equal(captured.url,'https://api.openai.com/v1/audio/transcriptions');
  const {headers:h,body,method,redirect}=captured.opts;
  assert.equal(method,'POST');assert.equal(redirect,'error');
  assert.deepEqual(h,{Authorization:'Bearer '+env.OPENAI_API_KEY});
  assert.deepEqual([...body.keys()].sort(),['file','language','model','response_format']);
  assert.equal(body.get('model'),'gpt-4o-mini-transcribe');
  assert.equal(body.get('language'),'ar');
  assert.equal(body.get('response_format'),'json');
  const clip=body.get('file');
  assert.equal(clip.name,'clip.webm'); assert.equal(clip.type,'audio/webm');
  assert.deepEqual(Buffer.from(await clip.arrayBuffer()),webm);
});
test('accepts supported mobile recorder headers and exact boundary size',async()=>{
  let file;
  const fn=createVoiceHandler({env,fetchImpl:(_,o)=>{file=o.body.get('file');return sample()}});
  for(const [mime,tag,suffix] of [
    ['audio/mp4','0000ftypmp42','mp4'],['audio/x-m4a','0000ftypM4A ','m4a'],
    ['audio/wav','RIFF0000WAVE','wav'],['audio/mpeg','ID3000000000','mp3'],
    ['audio/ogg','OggS00000000','ogg'],['audio/flac','fLaC00000000','flac']
  ]){
    assert.equal((await call(fn,{headers:{'content-type':mime},chunks:[Buffer.from(tag)]})).status,200);
    assert.equal(file.name,'clip.'+suffix);
  }
  assert.equal((await call(fn,{chunks:[webm,Buffer.alloc(4*1024*1024-webm.length)]})).status,200);
  assert.equal(file.size,4*1024*1024);
});
test('never echoes vendor errors, redirects or transport details',async()=>{
  for(const [upstream,status,code] of [
    [401,502,'upstream_auth'],[403,502,'upstream_auth'],[429,429,'rate_limited'],
    [415,415,'unsupported_audio'],[413,413,'too_large'],[503,502,'upstream'],[302,502,'upstream']
  ]){
    const fn=createVoiceHandler({env,fetchImpl:()=>new Response('sensitive upstream details',{status:upstream})});
    error(await call(fn),status,code);
  }
  for(const fetchImpl of [()=>{throw Error('sensitive upstream details')},
    ()=>new Response('not JSON'),()=>Response.json({text:42})])
    error(await call(createVoiceHandler({env,fetchImpl})),502,'upstream');
});
test('refuses empty, multi-line or excessive output',async()=>{
  for(const text of ['', '  ', 'أمر\nأمر', 'أمر\u2028أمر', 'س'.repeat(601)])
    error(await call(createVoiceHandler({env,fetchImpl:()=>Response.json({text})})),422,'no_speech');
});
test('timeout cancels upstream without dispatching a result',async()=>{
  let aborted=false;
  const fn=createVoiceHandler({env,timeoutMs:10,fetchImpl:async(_,o)=>{
    try{await delay(1000,null,{signal:o.signal})}catch(e){aborted=true;throw e}
    return sample();
  }});
  error(await call(fn),504,'timeout');
  assert.equal(aborted,true);
});
test('disconnect cancels processing and restores capacity after concurrent calls',async()=>{
  let calls=0;
  const fn=createVoiceHandler({env,fetchImpl:async(_,o)=>{
    calls++;
    if(calls<3)await delay(1000,null,{signal:o.signal});
    return sample();
  }});
  const first=invoke(fn),second=invoke(fn);
  await new Promise(r=>setImmediate(r));
  assert.equal(calls,2);
  error(await call(fn),429,'rate_limited');
  first.res.emit('close');second.res.emit('close');
  await Promise.all([first.done,second.done]);
  assert.equal(first.res.body,undefined);assert.equal(second.res.body,undefined);
  assert.equal((await call(fn)).status,200);
});
