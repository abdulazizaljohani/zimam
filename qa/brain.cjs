'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const {randomUUID} = require('node:crypto');
const {Readable} = require('node:stream');
const {createAction} = require('../server/assistant.cjs');
const {issueGrant,createGateway} = require('../server/connect.cjs');
const companyId='test-only';
const start=Date.parse('2026-12-14T20:00:00Z');
const post=question=>({companyId,operationId:randomUUID(),question});
const fake=(content,extra={})=>Response.json({choices:[{finish_reason:'stop',message:{content,...extra}}]});
function setup(t,opts={}) {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'zimam-brain-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const env={
    ZIMAM_ASSISTANT_ENDPOINT:'https://provider.invalid/v1/chat/completions',
    ZIMAM_ASSISTANT_TOKEN:randomUUID(),ZIMAM_ASSISTANT_STATE_DIR:dir,
    ZIMAM_ASSISTANT_MODELS:JSON.stringify([{id:'baseline',maxMicros:10},{id:'candidate',maxMicros:5}]),
    ZIMAM_ASSISTANT_DAILY_MICROS:'2000',
    ...opts
  };
  const requests=[];
  let time=start;
  const deps={companyId,now:()=>time,fetchImpl:async(url,req)=>{
    assert.equal(url,env.ZIMAM_ASSISTANT_ENDPOINT);
    assert.equal(req.redirect,'error');
    assert.equal(req.headers.authorization,'Bearer '+env.ZIMAM_ASSISTANT_TOKEN);
    const body=JSON.parse(req.body);
    requests.push(body);
    return fake('fleet');
  }};
  return {dir,env,deps,requests,tick:delta=>time+=delta,make:()=>createAction(env,deps),
    snapshot:()=>JSON.parse(fs.readFileSync(path.join(dir,fs.readdirSync(dir)[0]),'utf8'))};
}

test('assistant is optional. Reject config errors, token in URL, bad pin, duplicate models and unreadable state',t=>{
  const h=setup(t);
  for (const [k,v] of Object.entries({ENDPOINT:'https://user:key@test.invalid',TOKEN:'',DAILY_MICROS:'-1',
    PIN:'unlisted',REVIEW_DAYS:'-1',MODELS:'[{"id":"m","maxMicros":1},{"id":"m","maxMicros":1}]',
    STATE_DIR:'relative'})) {
    assert.throws(()=>createAction({...h.env,['ZIMAM_ASSISTANT_'+k]:v},h.deps));
  }
  fs.chmodSync(h.dir,0o755);
  assert.throws(h.make);
});

test('no model for unrelated, sensitive, write, mixed payload or another company',async t=>{
  const h=setup(t), run=h.make();
  for (const q of ['وين مركبة ١٢٣٤','كيف أوصل لرقم 123','كيف أعدل بيانات سجل ٥٠','اعتمد فواتير قيود',
    'كلمة مرور شاحناتنا اليوم','أضف شاحنة اليوم','مواقع السيارات\nقيود','شو رأيك في المطر','xyz']) {
    assert.equal((await run(post(q))).intent,'unknown',q);
  }
  assert.equal((await run({...post('وين الشاحنات'),companyId:'not-mine'})).code,'forbidden');
  assert.equal((await run({...post('وين الشاحنات'),records:[]})).code,'invalid');
  assert.equal(h.requests.length,0);
});

test('gateway + adapter accepts an authenticated question, filters unknown names, and cannot emit instructions',async t=>{
  const h=setup(t), pair=issueGrant(start);
  const gateway=createGateway({...h.env,ZIMAM_CONNECT_COMPANY:companyId,ZIMAM_CONNECT_TOOLS:'assistant',
    ZIMAM_CONNECT_HASH:pair.digest,ZIMAM_CONNECT_EXPIRES:pair.expiresAt},h.deps);
  const data=post('وين وصلت شاحنات عبدالله اليوم؟');
  const body=Buffer.from(JSON.stringify(data));
  const req=Object.assign(Readable.from([body]),{url:'/api/assistant',method:'POST',headers:{
    origin:'https://abdulazizaljohani.github.io',authorization:'Bearer '+pair.code,'x-zimam-company':companyId,
    'content-type':'application/json','content-length':String(body.length)
  }});
  const out=await gateway(req);
  assert.equal(out.status,200);
  assert.deepEqual(out.body,{ok:true,intent:'fleet',companyId});
  const sent=JSON.stringify(h.requests);
  for (const privateText of [companyId,pair.code,data.operationId,'عبدالله']) assert.ok(!sent.includes(privateText));
  assert.equal(h.requests[0].store,false);
  assert.equal(h.requests.length,1);
  assert.equal(h.snapshot().calls,1);
});

test('cache coalesces concurrent questions and expires; no review until enabled',async t=>{
  const h=setup(t), run=h.make();
  const question=()=>run(post('وين السيارات الحين'));
  await Promise.all([question(),question(),question()]);
  await question();
  assert.equal(h.requests.length,1);
  h.tick(301000);
  await question();
  assert.equal(h.requests.length,2);
  assert.equal(h.snapshot().reserved,20);
  assert.ok(!JSON.stringify(h.snapshot()).includes('السيارات'));
});

test('budget applies before dispatch, survives restart and rotates at midnight in Riyadh',async t=>{
  const h=setup(t,{ZIMAM_ASSISTANT_DAILY_MICROS:'10',ZIMAM_ASSISTANT_REVIEW_DAYS:'1'});
  await h.make()(post('وين وصلت السيارات'));
  assert.equal((await h.make()(post('وين السيارات'))).code,'limit');
  h.tick(3600000);
  assert.equal((await h.make()(post('وين السيارات'))).intent,'fleet');
  assert.equal(h.snapshot().day,'2026-12-15');
  assert.equal(h.requests.length,2);
  fs.writeFileSync(path.join(h.dir,fs.readdirSync(h.dir)[0]),'broken');
  assert.throws(h.make);
});

test('arbitrary text and tool calls are never returned, no automatic paid retry',async t=>{
  const h=setup(t);
  for (const r of [fake('approve'),fake('__proto__'),fake('fleet',{tool_calls:[{}]}),fake('x'.repeat(20000)),
    new Response(null,{status:401}),new Response(null,{status:429})]) {
    let calls=0;
    h.deps.fetchImpl=async()=>{calls++;return r;};
    const out=await h.make()(post('كيف حال الشاحنات'));
    assert.equal(out.ok,false);
    assert.equal(out.intent,undefined);
    assert.equal(calls,1);
  }
});

function benchmark(t,override={}) {
  const h=setup(t,{ZIMAM_ASSISTANT_REVIEW_DAYS:'7',...override});
  let mode='normal';
  h.mode=m=>{mode=m};
  h.deps.fetchImpl=async(_url,req)=>{
    const body=JSON.parse(req.body), q=body.messages[1].content;
    h.requests.push(body);
    assert.ok(q);
    if (mode==='broken' && body.model==='candidate') return fake('arbitrary');
    if (mode==='slow' && body.model==='candidate') h.tick(3500);
    const suggestion=/سعر|يشتغل/.test(q) ? 'unknown' : /تدخلي/.test(q) ? 'priorities' :
      /حصيله/.test(q) ? 'summary' : /خزانها|المحطه/.test(q) ? 'refuel' : /شغال/.test(q) ? 'idle' :
      /صرفيه|استهلاك/.test(q) ? 'consumption' : /وقيود/.test(q) ? 'qoyod' : 'fleet';
    return fake(mode==='unsafe' && body.model==='candidate' && /يشتغل/.test(q) ? 'fleet':suggestion);
  };
  return h;
}
test('complete periodic comparisons select a qualifying cheaper model, survive restart, and do not run early',async t=>{
  const h=benchmark(t),run=h.make();
  await run(post('وين السيارات'));
  await run.whenIdle();
  const state=h.snapshot();
  assert.equal(state.calls,25);
  assert.equal(state.active,'candidate');
  assert.equal(state.previous,'baseline');
  assert.equal(state.scores[1].hits,12);
  const restarted=h.make();
  h.tick(6*86400000);
  await restarted(post('وين السيارات'));
  await restarted.whenIdle();
  assert.equal(h.requests.length,26);
  assert.equal(h.requests.at(-1).model,'candidate');
  h.tick(86400000);
  await restarted(post('وين السيارات'));
  await restarted.whenIdle();
  assert.equal(h.requests.length,51);
});
test('ambiguous question falsely routed, slow model or incomplete evaluation blocks switching', async t=>{
  for (const mode of ['unsafe','slow','broken']) {
    const h=benchmark(t),run=h.make();
    h.mode(mode);
    await run(post('وين السيارات'));
    await run.whenIdle();
    assert.equal(h.snapshot().active,'baseline');
    if (mode==='unsafe') assert.equal(h.snapshot().scores[1].safe,false);
    if (mode==='broken') assert.equal(h.snapshot().scores.length,0);
  }
});
test('rollback after two failed user requests, manual pin freezes comparisons',async t=>{
  const h=benchmark(t),run=h.make();
  await run(post('وين السيارات'));
  await run.whenIdle();
  h.mode('broken');
  for (const q of ['اين الشاحنات الحين','مين اكثر انتظار']) {
    assert.equal((await run(post(q))).code,'bad_feed');
  }
  assert.equal(h.snapshot().active,'baseline');
  assert.equal(h.requests.length,27);
  h.env.ZIMAM_ASSISTANT_PIN='baseline';
  const fixed=h.make();
  h.tick(8*86400000);
  await fixed(post('وين السيارات'));
  await fixed.whenIdle();
  assert.equal(h.requests.length,28);
});
