'use strict';
// node qa/account-access.cjs [index.html]
// Qoyod still has an explicit external link. Tracking must stay inside Zimam.
// The test intercepts every navigation. No real sign-in page can be loaded.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {chromium}=require('playwright');
const app='https://abdulazizaljohani.github.io/zimam/';
const update='https://api.github.com/repos/abdulazizaljohani/zimam/commits?per_page=1';
const providers={q:'https://app.qoyod.com/users/sign_in'};
const html=fs.readFileSync(process.argv[2]||'index.html','utf8');

(async()=>{
  const browser=await chromium.launch({headless:true,
    executablePath:process.env.CHROMIUM_PATH||(fs.existsSync('/usr/bin/chromium')?'/usr/bin/chromium':undefined),
    args:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND']});
  try{
    const context=await browser.newContext({locale:'ar-SA',timezoneId:'Asia/Riyadh',viewport:{width:390,height:844},
      serviceWorkers:'block',isMobile:true,hasTouch:true});
    const errors=[],visits=[];
    context.setDefaultTimeout(8000);
    context.on('page',p=>p.on('pageerror',e=>errors.push(e.name)));
    await context.routeWebSocket('**/*',ws=>{errors.push('Unexpected websocket');ws.close()});
    await context.route('**/*',async route=>{
      const req=route.request(),url=req.url(),h=await req.allHeaders();
      if(req.method()!=='GET'||req.postData()!==null||h.cookie||h.authorization||h['x-zimam-company']||
        h['api-key']||h['x-api-key'])errors.push('Unexpected body, method or private header');
      if(url===app)return route.fulfill({body:html,contentType:'text/html; charset=utf-8'});
      if(url===update)return route.fulfill({json:[]});
      if(Object.values(providers).includes(url)&&req.isNavigationRequest()){
        if(h.referer||h.origin)errors.push('Provider received referrer or origin');
        visits.push(url);
        return route.fulfill({body:'<!doctype html><title>Offline</title>',contentType:'text/html'});
      }
      if(['fetch','xhr','document','eventsource'].includes(req.resourceType())||/qoyod|sactracking/i.test(url))
        errors.push('Unexpected network request');
      return route.abort();
    });
    const p=await context.newPage(),el=id=>p.locator('#'+id);
    const modal=el('zl-modal');
    let count=0;
    const pass=label=>{assert.deepEqual(errors,[]);console.log('PASS',++count,label)};
    const unpaired=async()=>{
      assert.equal(p.url(),app);
      assert.equal(await el('zl-entry').getAttribute('data-active'),'false');
      assert(!await el('zl-disconnect').isVisible());
      assert.equal(await el('zl-code').inputValue(),'');
      assert.equal(await el('zl-url').inputValue(),'');
    };
    await p.addInitScript(()=>{
      window.confirm=()=>true;
      window.SpeechRecognition=window.webkitSpeechRecognition=class {
        start(){window.testRec=this;this.onstart?.()}
        abort(){} stop(){}
      };
    });
    await p.goto(app);
    await el('zl-entry').tap();
    await modal.waitFor();
    const advanced=modal.locator('details#zl-advanced');
    assert.equal(await advanced.evaluate(e=>e.open),false);
    assert.equal(await advanced.locator('#zl-url,#zl-code').count(),2);
    assert.equal(await modal.locator('input:visible').count(),0);
    await unpaired();
    pass('Account access opens without a password, key or server prompt');
    for(const width of [320,390,768,1280]){
      await p.setViewportSize({width,height:844});
      assert(await modal.evaluate(e=>e.scrollWidth<=e.clientWidth+1&&e.getBoundingClientRect().width<=innerWidth+1));
    }
    await p.setViewportSize({width:390,height:844});
    assert.deepEqual(visits,[]);
    pass('Dialog fits four widths and never automatically contacts a provider');
    for(const [id,url] of Object.entries(providers)){
      if(!await modal.isVisible())await el('zl-entry').tap();
      const link=modal.locator('a#zl-login-'+id);
      assert.equal(await link.getAttribute('href'),url);
      assert.equal(await link.getAttribute('target'),'_blank');
      const rel=(await link.getAttribute('rel')).split(/\s+/);
      assert(rel.includes('noopener')&&rel.includes('noreferrer'));
      assert.equal(await link.getAttribute('referrerpolicy'),'no-referrer');
      const [tab]=await Promise.all([context.waitForEvent('page'),link.tap()]);
      await tab.waitForURL(url);
      assert.equal(await tab.evaluate(()=>window.opener===null&&document.referrer===''),true);
      await tab.close();
      await unpaired();
      pass(id+' opens one isolated official destination without acquiring a connection');
    }
    assert.deepEqual(visits,[providers.q]);
    await modal.locator('button#zl-login-t').tap();
    await el('zl-url').waitFor();
    assert.equal(await advanced.evaluate(e=>e.open),true);
    assert.equal(await modal.getAttribute('data-service'),'tracking');
    assert.equal(await p.locator('[href*="sactracking"],[src*="sactracking"]').count(),0);
    assert.equal(context.pages().length,1);
    assert.equal(await el('zl-url').evaluate(e=>document.activeElement===e),true);
    await unpaired();
    pass('Tracking opens only the signed company connection in the same page');
    if(await modal.isVisible())await el('zl-close').tap();
    for(const [id,command] of [['q','دخول قيود'],['t','دخول التتبع']]){
      await p.goto(app);
      if(id==='q'){
        if(!await el('dheeban-text-in').isVisible())await el('btn-mic-tilt-to-text').tap();
        await el('dheeban-text-in').fill(command);
        await el('btn-dheeban-send').tap();
      }else{
        await el('dheeban-emblem-wrap').tap();
        await p.waitForFunction(()=>!!window.testRec);
        await p.evaluate(text=>{
          const rec=window.testRec;
          if(rec.lang!=='ar-SA')throw Error('Expected Arabic speech recognition');
          rec.onresult({resultIndex:0,results:[Object.assign([{transcript:text}],{isFinal:true})]});
          rec.onend();
        },command);
      }
      await modal.waitFor();
      await p.waitForFunction(key=>document.activeElement.id==='zl-login-'+key,id);
      assert.deepEqual(visits,[providers.q]);
      await unpaired();
      pass(command+' focuses the correct account control only ('+(id==='q'?'typed':'simulated speech')+')');
      const [chooser]=await Promise.all([p.waitForEvent('filechooser'),el('zl-file-'+id).tap()]);
      const key=id==='q'?'zq':'zo';
      assert.equal(await chooser.element().getAttribute('id'),key+'-file');
      await chooser.setFiles(path.join(__dirname,id==='q'?'qoyod-template.csv':'fleet-template.csv'));
      await el(key+'-view').waitFor();
      const list=el(key+'-list');
      assert.equal(await list.locator(id==='q'?'.zq-row':'[data-zo-row]').count(),3);
      assert.match(await list.innerText(),id==='q'?/DEMO-001/:/تجريبي/);
      assert.equal(await el(key+'-file').inputValue(),'');
      assert.deepEqual(visits,[providers.q]);
      await unpaired();
      pass(key+' opens the existing report picker and reads three local rows without login');
    }
    const persisted=await p.evaluate(()=>JSON.stringify([localStorage,sessionStorage]));
    assert.doesNotMatch(persisted,/DEMO-00[123]|تجريبي ٠٠[١٢٣]/);
    assert.equal(context.pages().length,1);
    pass('No report values retained in Web Storage or extra tabs left open');
    console.log(count+' local account access checks passed');
  }finally{await browser.close()}
})().catch(e=>{console.error(e.stack);process.exitCode=1});
