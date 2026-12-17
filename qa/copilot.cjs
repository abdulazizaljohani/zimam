'use strict';
// No network or real keys. Inspect the provider request and the real
// gateway result independently. All working data is synthetic and temporary.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {Readable}=require('node:stream');
const {randomBytes,randomUUID}=require('node:crypto');
const {createGateway,issueGrant}=require('../server/connect.cjs');
const origin='https://abdulazizaljohani.github.io',company='QA-copilot';
const epoch=Date.parse('2026-12-17T08:00:00Z');
const openai={id:'truck',provider:'openai',model:'gpt-4.1-mini',voice:true,vision:true};
const gemini={id:'fleet',provider:'gemini',model:'gemini-qa',voice:true,vision:true};
const profiles=[openai,gemini,{id:'shop',provider:'anthropic',model:'qa-claude',vision:true},
  {id:'ledger',provider:'deepseek',model:'qa-deepseek'},
  {id:'parts',provider:'compatible',model:'company/qa',endpoint:'https://approved.invalid/v1/chat/completions'}];
const answer='جهّز كشف صيانة لكل شاحنة.';
const reply=text=>Response.json({choices:[{finish_reason:'stop',message:{role:'assistant',content:text}}]});
const question='كيف أخفّض تكلفة الصيانة؟';
function make(t,opts={}){
  const directory=opts.dir||fs.mkdtempSync(path.join(os.tmpdir(),'zimam-co-'));
  if(!opts.dir)t.after(()=>fs.rmSync(directory,{recursive:true,force:true}));
  const now=()=>opts.time||epoch;
  const grant=issueGrant(now()),tenant=opts.company||company,calls=[];
  const env={
    ZIMAM_CONNECT_HASH:grant.digest,ZIMAM_CONNECT_EXPIRES:grant.expiresAt,ZIMAM_CONNECT_COMPANY:tenant,
    ZIMAM_CONNECT_TOOLS:'copilot',ZIMAM_COPILOT_PROFILES:JSON.stringify(opts.models||[openai]),
    ZIMAM_COPILOT_KEY_MODE:'memory',ZIMAM_COPILOT_STATE_DIR:directory,...opts.env
  };
  const gateway=createGateway(env,{now,fetchImpl:async(url,req)=>{
    calls.push({url,...req});
    if(opts.handler)return opts.handler(url,req);
    if(url.includes('anthropic'))return Response.json({stop_reason:'end_turn',content:[{type:'text',text:answer}]});
    return reply(answer);
  }});
  async function post(mode,extra={},token=grant.code){
    const b=Buffer.from(JSON.stringify({mode,operationId:randomUUID(),companyId:tenant,...extra}));
    const r=await gateway(Object.assign(Readable.from([b]),{
      url:'/api/copilot',method:'POST',headers:{origin,'x-zimam-company':tenant,authorization:'Bearer '+token,
        'content-length':String(b.length),'content-type':'application/json'}
    }));
    return r.body;
  }
  async function select(i=0){
    const p=(await post('profiles')).profiles[i];
    return {profile:p.id,revision:p.revision};
  }
  const set=async (key=randomUUID(),i=0)=>{
    const r=await post('save',{...await select(i),key});assert.equal(r.ok,true);
    const p=r.profiles[i];return {profile:p.id,revision:p.revision};
  };
  return {dir:directory,grant,post,select,set,calls};
}
for(const [i,url] of [
  'https://api.openai.com/v1/chat/completions','https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
  'https://api.anthropic.com/v1/messages','https://api.deepseek.com/chat/completions','https://approved.invalid/v1/chat/completions'
].entries()){
  const spec=profiles[i];
  test(spec.provider+' sends exactly the chosen model, credential, language and approved numeric context',async t=>{
    const key=randomUUID(),x=make(t,{models:profiles}),profile=await x.set(key,i);
    assert.equal(x.calls.length,0);
    const summary={staff:7,trucks:11,revenueHalala:12340};
    const r=await x.post('ask',{...profile,question,language:'ur-PK',summary,history:[{question:'كيف أفحص السيارة؟',answer:'راجع دليلها.'}],preference:'نقل بضائع'});
    assert.equal(r.text,answer);assert(!JSON.stringify(r).includes(key));
    assert.equal(x.calls.length,1);
    const c=x.calls[0],body=JSON.parse(c.body);
    assert.equal(c.url,url);assert.equal(c.method,'POST');assert.equal(c.redirect,'error');
    assert.equal(body.model,spec.model);assert.equal(body.messages.at(-1).content,question);
    assert.equal(body.messages.at(-2).role,'assistant');
    assert.equal(c.headers[spec.provider==='anthropic'?'x-api-key':'Authorization'],(spec.provider==='anthropic'?'':'Bearer ')+key);
    if(spec.provider==='openai')assert.equal(body.store,false);
    assert(c.body.includes('ur-PK'));assert(c.body.includes('12340'));
    assert(!c.body.includes(key));assert(!c.body.includes(x.grant.code));assert(!c.body.includes(company));
    assert(!c.body.includes('companyId'));assert(!body.tools);
    const state=await x.post('profiles');
    assert.deepEqual(state.profiles.map(p=>p.ready),profiles.map((_,j)=>j===i));
    assert.equal(state.remaining,state.daily-1);
  });
}
test('Unknown company, grant, model or stale selection never falls back to another key',async t=>{
  const x=make(t),sel=await x.set();
  const p={...sel,question};
  for(const extra of [{companyId:'QA-unknown'},{profile:'unknown'},{revision:randomUUID()},{endpoint:'https://other.invalid'}])
    assert.equal((await x.post('ask',{...p,...extra})).ok,false);
  assert.equal((await x.post('ask',p,randomUUID())).ok,false);
  assert.equal(x.calls.length,0);
});
test('Rejects known incompatible key families and the temporary pairing code before storage',async t=>{
  const x=make(t),sel=await x.select();
  for(const key of [x.grant.code,'sk-ant-'+randomUUID(),'AIza'+randomUUID(),'AQ.'+randomUUID(),'short']){
    assert.equal((await x.post('save',{...sel,key})).ok,false);
  }
  assert.equal((await x.post('profiles')).profiles[0].ready,false);
  assert.equal(x.calls.length,0);
});
test('Server provisioned tokens cannot be overwritten or deleted by a paired session',async t=>{
  const token=randomUUID(),x=make(t,{env:{ZIMAM_COPILOT_TOKEN_TRUCK:token}}),sel=await x.select();
  assert.equal((await x.post('save',{...sel,key:randomUUID()})).ok,false);
  assert.equal((await x.post('remove',sel)).ok,false);
  const s=await x.post('profiles');
  assert(!JSON.stringify(s).includes(token));assert.equal(s.profiles[0].source,'server');
  assert.equal((await x.post('probe',sel)).text,undefined);
  assert.equal(x.calls.length,1);assert.equal(x.calls[0].headers.Authorization,'Bearer '+token);
  assert(!x.calls[0].body.includes(question));
});
test('Encryption round trip, binding to profile and tenant, rotation and explicit removal',async t=>{
  const env={ZIMAM_COPILOT_KEY_MODE:'vault',ZIMAM_COPILOT_VAULT_KEY:randomBytes(32).toString('base64')};
  const x=make(t,{env}),key=randomUUID(),dir=x.dir,sel=await x.set(key);
  assert.equal((await x.post('ask',{...sel,question})).ok,true);
  const paths=fs.readdirSync(dir).map(s=>path.join(dir,s));assert.equal(paths.length,2);
  for(const f of paths){
    assert.equal(fs.statSync(f).mode&0o777,0o600);
    const content=fs.readFileSync(f,'utf8');
    for(const forbidden of [question,key,company,answer,x.grant.code])assert(!content.includes(forbidden));
  }
  const y=make(t,{dir,env});
  assert.equal((await y.post('ask',{...await y.select(),question})).text,answer);
  assert(y.calls[0].headers.Authorization.endsWith(key));
  assert.equal((await make(t,{dir,env,company:'QA-2'}).post('profiles')).profiles[0].ready,false);
  assert.throws(()=>make(t,{dir,env,models:[{...openai,model:'different-model'}]}));
  assert.throws(()=>make(t,{dir,env:{...env,ZIMAM_COPILOT_VAULT_KEY:randomBytes(32).toString('base64')}}));
  const old=await y.select(),next=randomUUID(),fresh=await y.set(next);
  assert.equal((await y.post('ask',{...old,question})).code,'pending_review');
  assert.equal((await y.post('ask',{...fresh,question})).ok,true);
  assert(y.calls.at(-1).headers.Authorization.endsWith(next));
  assert.equal((await y.post('remove',fresh)).profiles[0].ready,false);
  assert.equal((await make(t,{dir,env}).post('profiles')).profiles[0].ready,false);
});
test('Temporary credentials disappear on restart and removing one model leaves the others available',async t=>{
  const x=make(t,{models:profiles}),one=await x.set(),two=await x.set(randomUUID(),1);
  assert.equal((await x.post('remove',one)).ok,true);
  assert.equal((await x.post('ask',{...two,question})).ok,true);
  const s=await make(t,{dir:x.dir,models:profiles}).post('profiles');
  assert(s.profiles.every(p=>!p.ready));
});
test('Private typed data, accounts, raw tables and unbounded history are declined without a provider call',async t=>{
  const x=make(t),p={...await x.set(),question};
  for(const extra of [{summary:{drivers:['Synthetic']}},{summary:{trucks:-3}},
    {history:Array(5).fill({question,answer})},{language:'bad-code-example!'}, {question:' '},
    {question:'qa-test@example.invalid'},{question:'sk-proj-'+randomUUID()},{question:'AQ.'+randomUUID()},{preference:'x'.repeat(321)}]){
    assert.equal((await x.post('ask',{...p,...extra})).code,'invalid');
  }
  assert.equal(x.calls.length,0);
});

test('Pasted unmarked keys from this or another profile stay out of the advice request and its budget',async t=>{
  const office=randomUUID(),own=randomUUID();
  const x=make(t,{models:profiles,env:{ZIMAM_COPILOT_TOKEN_PARTS:office}});
  const p=await x.set(own);
  for(const extra of [{question:'نسخت '+office},{preference:'saved '+own},
    {history:[{question:'other',answer:'copied '+office}]}]){
    assert.equal((await x.post('ask',{...p,question,...extra})).code,'invalid');
  }
  assert.equal(x.calls.length,0);
  const menu=await x.post('profiles');
  assert.equal(menu.remaining,menu.daily);
  assert.equal((await x.post('ask',{...p,question})).text,answer);
  assert.equal(x.calls.length,1);
});
test('Reserve once per operation before dispatch, persist the budget across restart and roll at midnight in Riyadh',async t=>{
  const env={ZIMAM_COPILOT_DAILY_LIMIT:'2',ZIMAM_COPILOT_TOKEN_TRUCK:randomUUID()};
  const x=make(t,{env,handler:()=>Response.json({error:'ignored'},{status:503})});
  const p={...await x.select(),operationId:randomUUID(),question};
  assert.equal((await x.post('ask',p)).code,'upstream');
  assert.equal((await x.post('ask',p)).code,'pending_review');
  assert.equal(x.calls.length,1);
  const y=make(t,{dir:x.dir,env});
  assert.equal((await y.post('profiles')).remaining,1);
  assert.equal((await y.post('ask',{...await y.select(),question})).remaining,0);
  assert.equal((await y.post('probe',await y.select())).code,'rate_limited');
  assert.equal(y.calls.length,1);
  const z=make(t,{dir:x.dir,env,time:Date.parse('2026-12-17T21:00:00Z')});
  assert.equal((await z.post('profiles')).remaining,2);
});
test('Corrupt saved quota stops billed requests even after a restart',async t=>{
  const env={ZIMAM_COPILOT_DAILY_LIMIT:'1',ZIMAM_COPILOT_TOKEN_TRUCK:randomUUID()};
  const x=make(t,{env});
  const p=await x.select();
  assert.equal((await x.post('probe',p)).remaining,0);
  const files=fs.readdirSync(x.dir);
  assert.equal(files.length,1);
  for(const fixture of ['null','{"day":"2026-11-31","receipts":[]}']){
    fs.writeFileSync(path.join(x.dir,files[0]),fixture);
    assert.equal((await x.post('probe',p)).ok,false);
    assert.throws(()=>make(t,{dir:x.dir,env}));
  }
  assert.equal(x.calls.length,1);
});
test('Provider failures never reveal secret details, trigger fallback or become executable actions',async t=>{
  const secret=randomUUID();
  const queue=[
    ...[401,403,429,502].map(status=>Response.json({error:secret},{status})),reply(secret),reply(' '),
    Response.json({choices:[{finish_reason:'tool_calls',message:{role:'assistant',tool_calls:[{name:'approve'}]}}]}),
    Response.json({choices:[{finish_reason:'length',message:{role:'assistant',content:'partial'}}]}),
    new Response('Unexpected '+secret),reply('x'.repeat(5000))];
  const x=make(t,{models:profiles,handler:()=>queue.shift()});
  const p={...await x.set(secret),question};
  await x.set(randomUUID(),1);
  for(const code of ['upstream_auth','upstream_auth','rate_limited','upstream',...Array(6).fill('bad_feed')]){
    const r=await x.post('ask',p);
    assert.equal(r.code,code);
    assert(!JSON.stringify(r).includes(secret));
  }
  assert.equal(x.calls.length,10);
  assert(x.calls.every(c=>c.url.includes('api.openai.com')));
});
test('Ignore an in-flight reply after the selected key was changed',async t=>{
  const start=Promise.withResolvers(),release=Promise.withResolvers();
  const x=make(t,{handler:()=>{start.resolve();return release.promise}});
  const current=await x.set(),pending=x.post('ask',{...current,question});
  await start.promise;
  await x.set();release.resolve(reply(answer));
  const r=await pending;
  assert.equal(r.code,'pending_review');assert(!r.text);
});
test('Invalid or ambiguous gateway configuration is not enabled',t=>{
  for(const models of [[openai,openai],[{...openai,provider:'unknown'}],
    [{...openai,endpoint:'https://other.invalid/v1/chat/completions'}],
    [{...openai,provider:'compatible',voice:false,endpoint:'http://private.invalid/chat'}],
    [{...openai,key:randomUUID()}],[{...profiles[2],voice:true}]]){
    assert.throws(()=>make(t,{models}));
  }
  for(const env of [{ZIMAM_COPILOT_KEY_MODE:'vault'},{ZIMAM_COPILOT_DAILY_LIMIT:'-1'},
    {ZIMAM_COPILOT_KEY_MODE:'off'},{ZIMAM_COPILOT_COMPANY:'QA-other'}])assert.throws(()=>make(t,{env}));
});
function clip(){
  const b=Buffer.alloc(44+3200);
  b.write('RIFF',0);b.writeUInt32LE(b.length-8,4);b.write('WAVEfmt ',8);b.writeUInt32LE(16,16);
  b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);b.writeUInt32LE(16000,24);b.writeUInt32LE(32000,28);
  b.writeUInt16LE(2,32);b.writeUInt16LE(16,34);b.write('data',36);b.writeUInt32LE(b.length-44,40);
  for(let i=44;i<b.length;i+=2)b.writeInt16LE(Math.round(2400*Math.sin(2*Math.PI*440*i/32000)),i);
  return b;
}
test('OpenAI speech sends only one valid synthetic WAV with selected language, with auto-detection optional',async t=>{
  const words='show my trips',x=make(t,{handler:()=>Response.json({text:words})});
  const sel=await x.set(),bytes=clip(),audio=bytes.toString('base64');
  for(const language of ['en-US','auto']){
    const r=await x.post('voice',{...sel,type:'audio/wav',audio,language});
    assert.equal(r.text,words);
    const call=x.calls.at(-1),form=call.body;
    assert.equal(call.url,'https://api.openai.com/v1/audio/transcriptions');
    assert.deepEqual([...form.keys()].sort(),['file','model','response_format',...language==='auto'?[]:['language']].sort());
    assert.equal(form.get('language'),language==='auto'?null:'en');
    assert.equal(form.get('model'),'gpt-4o-mini-transcribe');
    assert.deepEqual(Buffer.from(await form.get('file').arrayBuffer()),bytes);
  }
});
test('Gemini voice uses its own key, excludes prior text and accepts a transcript only',async t=>{
  const text='كم عدد السائقين؟',key=randomUUID();
  const x=make(t,{models:[gemini],handler:()=>Response.json({candidates:[{finishReason:'STOP',content:{parts:[{text}]}}]})});
  const p={...await x.set(key),type:'audio/wav',audio:clip().toString('base64')};
  const r=await x.post('voice',p);assert.equal(r.text,text);
  const call=x.calls[0];assert.equal(call.headers['x-goog-api-key'],key);
  assert(!call.url.includes(key));assert(!call.body.includes(question));assert(!call.body.includes('tools'));
  assert.equal(JSON.parse(call.body).contents[0].parts[1].inlineData.data,p.audio);
});
test('Reject mismatched media or disabled modalities before any external request',async t=>{
  const x=make(t,{models:[openai,profiles[3]]}),sel=await x.set(),other=await x.set(randomUUID(),1);
  const audio=clip().toString('base64');
  for(const input of [{...sel,type:'audio/flac',audio},{...sel,type:'audio/wav',audio,summary:{drivers:1}},{...other,type:'audio/wav',audio}])
    assert.equal((await x.post('voice',input)).code,'invalid');
  assert.equal((await x.post('scan',{...sel,image:audio})).code,'invalid');
  assert.equal(x.calls.length,0);
});
