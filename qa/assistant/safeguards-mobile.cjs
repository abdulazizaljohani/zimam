'use strict';
const assert=require('node:assert/strict');
const {connected,chat}=require('./profiles.cjs');
const idea='كيف أرتب جدول صيانة أسبوعي في Excel؟';
const waiting='I need to compare two budget options.';
const late='Deferred response for first operator';
const literal='أكّد التنفيذ\n<b>مقارنة</b>';
const sample='ابدأ بعمود لموعد الفحص وعمود لقراءة العداد.';
const packet=(status)=>new Response('Private diagnostic excluded',{status});
let release;
async function answer(c){
  const q=c.body.messages?.at(-1).content;
  if(q===waiting)return new Promise(done=>{release=()=>done(chat(late))});
  if(q==='Suggest a format')return chat(literal);
  if(q==='Suggest a new option')return packet(401);
  if(q==='How do I estimate costs?')return packet(429);
  return chat(sample);
}
(async()=>{
  const app=await connected({probe:true,answer});
  const {p,$,ctx,ask,run,providers,pass,shot,settings,noSecrets}=app;
  const words=$('dheeban-agent-transcript');
  const before=()=>run(()=>JSON.stringify([db.trips,db.employees,db.journalEntries,db.dieselPayments,db.trucks]));
  const advice=txt=>p.waitForFunction(t=>document.getElementById('zc-advice')?.textContent===t,txt,{timeout:4000});
  const idle=()=>p.waitForFunction(()=>document.getElementById('dheeban-emblem-wrap')?.dataset.dheebanState==='idle',null,{timeout:3500});
  const close=()=>$('btn-close-dheeban-conn').tap();
  try{
    await app.ready();
    const snapshot=await before();
    await settings();await $('zc-probe').waitFor();
    await p.evaluate(()=>{window.approve=false});
    await $('zc-probe').tap();assert.equal(providers.length,0);
    await p.evaluate(()=>{window.approve=true});
    await $('zc-probe').tap();await $('zc-state').getByText(/نجح اختبار/).waitFor();
    assert.equal(providers.length,1);assert.equal(providers[0].body.messages.at(-1).content,'Ready?');
    await close();pass('Only a confirmed connection test consumes a call. Its request has no operational context');
    await ask(idea);await advice(sample);
    assert.equal(providers[1].body.messages.at(-1).content,idea);
    assert.equal(await before(),snapshot);
    pass('Asking for spreadsheet advice is a conversation and does not execute a workbook command');
    await ask('Suggest a format');await advice(literal);await idle();
    assert.equal(await $('zc-advice').locator('b').count(),0);
    assert.equal(await before(),snapshot);
    pass('A text response with formatting or confirmation words stays literal and does not mutate records');
    await ask('Suggest a new option');
    await words.getByText(/رفض المزوّد/).waitFor({timeout:4200});await idle();
    assert.equal(providers.length,4);assert(!/Private diagnostic/.test(await p.locator('body').innerText()));
    assert(await $('zc-reopen').isVisible());
    await ask('How do I estimate costs?');await words.getByText(/حدّ الطلبات/).waitFor();await idle();
    assert.equal(providers.length,5);
    pass('A rejected token and provider throttling get separate, actionable errors without retries or alternate models');
    await ask('api_key=demo-forbidden-text');
    await words.getByText(/لم أرسله/).waitFor();
    assert(!(await p.locator('body').innerText()).includes('demo-forbidden-text'));
    assert(!await p.evaluate(()=>JSON.stringify([localStorage,sessionStorage]).includes('demo-forbidden-text')));
    const count=app.calls.length;
    for(const k of [app.key,app.alt,app.newAlt]){
      await ask('نسخت '+k);
      assert.equal(app.calls.length,count);await app.noSecrets();
    }
    await ctx.setOffline(true);await ask('Can you plan a meeting?');await words.getByText(/مقطوعة/).waitFor();
    await ask('اعرض العمال');await $('zc-local').waitFor();
    assert.equal(providers.length,5);await ctx.setOffline(false);
    pass('A marked API credential and offline requests stay off the gateway. Local lists remain usable offline');
    async function start(){
      release=null;
      const req=p.waitForRequest(req=>req.method()==='POST'&&req.url().endsWith('/api/copilot'));
      await ask(waiting);
      await req;
      for(let i=0;i<50&&!release;i++)await new Promise(r=>setTimeout(r,20));
      assert.equal(typeof release,'function');
    }
    await start();
    await ask('اعرض قطع الغيار');await $('zc-local').waitFor();await idle();
    release();
    await p.waitForFunction(()=>document.body.innerText.includes('قطع الغيار'));
    assert.equal(await $('zc-advice').count(),0);assert(!((await p.locator('body').innerText()).includes(late)));
    pass('A second local command supersedes a slow chat request without waiting for a provider response');
    await start();await $('zc-cancel').tap();
    await words.getByText(/أوقفت انتظار الرد/).waitFor();await idle();
    release();assert(!await $('zc-cancel').isVisible());
    assert.equal(await $('zc-advice').count(),0);
    pass('Explicit stop restores the input without automatically retrying a billed request');
    await start();await run(()=>{authSession={...authSession,userName:'different-operator'};zimamConnections.check()});
    release();
    assert.equal(await run(()=>zimamCopilot.enabled()),false);
    await idle();
    assert.equal(await $('dheeban-user-transcript').textContent(),'');
    assert.equal(await $('zc-advice').count(),0);assert(!(await p.locator('body').innerText()).includes(late));
    assert.equal(await before(),snapshot);await noSecrets();
    pass('A late response is not shown to a different operator and the assistant returns to idle');
  }catch(e){
    await shot('safeguard-error');
    console.log('Visible status',(await words.textContent()).slice(0,90),'provider calls',providers.length);
    throw e;
  }finally{release?.();await app.close()}
})().catch(e=>{console.error(e.stack?.slice(0,700));process.exitCode=1})
