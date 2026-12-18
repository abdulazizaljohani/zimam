'use strict';
// Test the saved /zimam/ entry, not a standalone UI. All traffic is local.
// Prefer the unchanged bytes. An opt-in probe is for isolated data fixtures.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {Readable}=require('node:stream');
const {randomUUID,createHash}=require('node:crypto');
const {chromium}=require('playwright');
const {issueGrant,createGateway}=require('../../server/connect.cjs');
const host='https://company.invalid',publicEntry='https://abdulazizaljohani.github.io/zimam/?v=9.0&ota=6ba90632';
const sha=x=>createHash('sha256').update(x).digest('hex');
const epoch=Date.parse('2026-12-17T08:05:00Z');

async function session(options={}){
  // The official Pages site is local-only. Pairing tests use a separate intercepted static origin.
  const entry=options.env?publicEntry.replace('abdulazizaljohani.github.io','private-qa.github.io'):publicEntry;
  const source=fs.readFileSync(process.argv[2]||'index.html','utf8');
  assert.equal(sha(source),sha(fs.readFileSync(path.join(path.dirname(process.argv[2]||'index.html'),'docs','index.html'))));
  const hook='      // Wire Command Palette Listeners';
  const html=options.probe?source.replace(hook,'window.qaScope=(fn,args)=>eval("("+fn+")")(args);\n'+hook):source;
  const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||
    (fs.existsSync('/usr/bin/chromium')?'/usr/bin/chromium':undefined),
    args:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND']});
  try{
    const ctx=await browser.newContext({hasTouch:true,isMobile:true,locale:'ar-SA',timezoneId:'Asia/Riyadh',
      serviceWorkers:'block',viewport:{width:360,height:800}});
    const errors=[],calls=[],grant=issueGrant(epoch);
    const p=await ctx.newPage(),$=id=>p.locator('#'+id);
    let time=epoch,gateway,companyId;
    p.setDefaultTimeout(10000);
    p.on('pageerror',e=>errors.push('UI '+e.name+': '+e.message.slice(0,140)));
    ctx.on('page',()=>errors.push('unexpected tab'));
    await p.clock.install({time:new Date(epoch)});
    await p.addInitScript(()=>{
      window.approve=true;window.questions=[];
      window.confirm=message=>{window.questions.push(message);return window.approve};
      window.SpeechRecognition=window.webkitSpeechRecognition=class{
        start(){window.recognition=this;this.onstart?.()}
        stop(){} abort(){}
      };
    });
    const now=()=>time;
    const env={ZIMAM_CONNECT_ORIGIN:new URL(entry).origin,ZIMAM_CONNECT_HASH:grant.digest,ZIMAM_CONNECT_EXPIRES:grant.expiresAt,...options.env};
    await ctx.routeWebSocket('**/*',ws=>{errors.push('Unexpected socket');ws.close()});
    await ctx.route('**/*',async r=>{
      const req=r.request(),url=new URL(req.url()),headers=await req.allHeaders(),method=req.method();
      if(req.url()===entry&&method==='GET'&&req.isNavigationRequest())return r.fulfill({body:html,contentType:'text/html;charset=utf-8'});
      if(url.origin!==host){
        const housekeeping=req.url()==='https://api.github.com/repos/abdulazizaljohani/zimam/commits?per_page=1';
        if(!housekeeping&&(['fetch','xhr','eventsource','document'].includes(req.resourceType())||method!=='GET')||
          headers.authorization||headers['x-zimam-company']||headers['x-goog-api-key']||headers['x-api-key']||req.postData())errors.push('unapproved browser request');
        return r.abort();
      }
      time=await p.evaluate(()=>Date.now());
      if(headers.origin!==new URL(entry).origin||headers.referer||headers.cookie||url.search||headers['x-api-key']||headers['x-goog-api-key'])
        errors.push('invalid request scope');
      if(method==='OPTIONS'&&!gateway)return r.fulfill({status:204,headers:{
        'Access-Control-Allow-Origin':new URL(entry).origin,'Access-Control-Allow-Methods':'GET',
        'Access-Control-Allow-Headers':'Authorization, X-Zimam-Company, Cache-Control, Pragma'}});
      if(!gateway){
        assert.equal(url.pathname,'/api/connect/status');
        companyId=headers['x-zimam-company'];
        gateway=createGateway({...env,ZIMAM_CONNECT_COMPANY:companyId},{now,
          fetchImpl:(url,request)=>options.fetchImpl(url,request,{companyId,now}),actionFactories:options.factories});
      }
      if(method!=='OPTIONS')calls.push({method,path:url.pathname,device:headers.authorization?.startsWith('ZDevice ')});
      const payload=req.postDataBuffer();
      if(payload)headers['content-length']=String(payload.length);
      const body=Object.assign(Readable.from(payload?[payload]:[]),{url:url.pathname,method,headers});
      const res=await gateway(body);
      const data=res.body?JSON.stringify(res.body):'';
      if(data.includes(grant.code)||(options.sensitive||[]).some(k=>data.includes(k)))errors.push('unexpected private output');
      try{await r.fulfill({status:res.status,headers:res.headers,...(data?{body:data}:{})})}
      catch(e){if(!/abort|cancel|intercept|closed/i.test(e.message))errors.push('route error')}
    });
    const open=async()=>{
      const response=await p.goto(entry);
      assert.equal(sha(await response.body()),sha(html));
      await $('zh-map').waitFor();
    };
    await open();
    const shot=async name=>{
      if(!process.env.ZIMAM_QA_OUT)return;
      const dir=path.resolve(process.env.ZIMAM_QA_OUT);
      fs.mkdirSync(dir,{recursive:true});
      await p.screenshot({path:path.join(dir,name+'.png'),animations:'disabled'});
    };
    let steps=0;
    function pass(label){
      assert.deepEqual(errors,[]);
      assert.equal(p.url(),entry);
      assert.equal(ctx.pages().length,1);
      console.log('PASS',++steps,label);
    }
    const run=(fn,x)=>p.evaluate(([s,x])=>window.qaScope(s,x),[String(fn),x]);
    async function pair(rate='30'){
      if(!await $('zl-modal').isVisible())await $('zl-entry').tap();
      if(!await $('zl-url').isVisible())await p.locator('#zl-advanced summary').tap();
      if(await $('zl-rate').isVisible())await $('zl-rate').selectOption(rate);
      if(await $('zl-url').isEditable())await $('zl-url').fill(host);else assert.equal(await $('zl-url').inputValue(),host);
      await $('zl-code').fill(grant.code);
      await $('zl-pair').tap();await $('zl-disconnect').waitFor();
    }
    async function ask(txt){
      if(!await $('dheeban-text-in').isVisible())await $('btn-mic-tilt-to-text').tap();
      await $('dheeban-text-in').fill(txt);await $('btn-dheeban-send').tap();
    }
    async function speak(txt){
      await p.evaluate(()=>{window.recognition=null});
      await $('dheeban-emblem-wrap').tap();
      await p.waitForFunction(()=>!!window.recognition);
      return p.evaluate(t=>{
        const rec=window.recognition;
        rec.onresult({resultIndex:0,results:[Object.assign([{transcript:t}],{isFinal:true})]});rec.onend();
        return rec.lang;
      },txt);
    }
    async function noSecrets(){
      const data=await p.evaluate(()=>JSON.stringify([localStorage,sessionStorage,document.body.innerText,
        Array.from(document.querySelectorAll('input[type=password]'),i=>i.value)]));
      for(const secret of [grant.code,...options.sensitive||[]])assert(!data.includes(secret),'private data shown or stored');
    }
    console.log('Chromium',browser.version(),'entry',entry,options.probe?'scoped fixture':'exact',sha(source));
    return {p,$,ctx,run,ask,speak,noSecrets,shot,pass,pair,calls,open,async close(){await browser.close()}};
  }catch(e){await browser.close();throw e}
}
module.exports={session,randomUUID};
