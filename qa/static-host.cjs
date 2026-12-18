'use strict';
// Static-host behavior in a fresh browser context. All network routes are intercepted.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {chromium}=require('playwright');
const {randomUUID}=require('node:crypto');
(async()=>{
  const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||
    (fs.existsSync('/usr/bin/chromium')?'/usr/bin/chromium':undefined),
    args:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND']});
  try {
    const page=await browser.newPage({locale:'ar-SA',viewport:{width:360,height:800},
      hasTouch:true,isMobile:true,serviceWorkers:'block'});
    const url='https://static-test.github.io/zimam/';
    let loads=0;
    const html=fs.readFileSync(process.argv[2]||'index.html','utf8'),requests=[],errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    page.context().on('page',()=>errors.push('Unexpected new page'));
    await page.context().routeWebSocket('**/*',ws=>{errors.push('Unexpected socket');ws.close()});
    await page.context().route('**/*',async route=>{
      const req=route.request();
      if(req.url()===url&&req.isNavigationRequest()&&req.method()==='GET'&&req.frame()===page.mainFrame()){
        loads++;
        return route.fulfill({body:html,contentType:'text/html; charset=utf-8'});
      }
      // The app checks the public latest commit after 2.5 s. On slower runs
      // this can fire before the last tap. Permit only that exact anonymous GET.
      if(req.url()==='https://api.github.com/repos/abdulazizaljohani/zimam/commits?per_page=1'&&
        req.method()==='GET'&&req.resourceType()==='fetch'&&req.postData()===null&&
        !Object.keys(req.headers()).some(k=>/^(authorization|cookie|api-key|x-.*)$/i.test(k)))
        return route.fulfill({json:[]});
      // The optional spreadsheet script is blocked as well. Any other request
      // (including provider navigation and map tiles) fails this static-host test.
      if(req.resourceType()!=='script'||req.method()!=='GET'||
          req.url()!=='https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js')
        requests.push(req.resourceType()+' '+new URL(req.url()).pathname);
      return route.abort();
    });
    await page.addInitScript(()=>{
      window.__mic=0;window.__asked=0;
      window.confirm=()=>{window.__asked++;return false};
      window.SpeechRecognition=window.webkitSpeechRecognition=class {
        start(){window.__mic++}
        stop(){} abort(){}
      };
      Object.defineProperty(navigator,'mediaDevices',{value:{getUserMedia(){window.__mic++;throw Error()}}});
      Object.defineProperty(navigator,'permissions',{value:{query:async()=>({state:'denied'})}});
    });
    await page.goto(url,{timeout:45000});
    page.setDefaultTimeout(9000);
    const el=id=>page.locator('#'+id);
    assert.equal(await page.locator('#zo-auto,#zo-poll,#zt-start').count(),0);
    assert.deepEqual(requests,[]);
    await el('dheeban-workspace-status-btn').tap();
    await el('zo-mic-check').tap();
    await el('zo-mic-status').getByText(/محظور/).waitFor();
    assert.equal(await page.evaluate(()=>window.__mic),0);
    console.log('PASS permission diagnosis from original controls does not open the microphone');
    const notGoogle='sk-'+randomUUID();
    await page.locator('#zc-legacy summary').tap();
    await el('dheeban-key-vault-in').fill(notGoogle);
    await el('btn-save-dheeban-conn').tap();
    await el('dheeban-conn-test-msg').getByText(/Gemini فقط/).waitFor();
    assert(!await page.evaluate(v=>JSON.stringify(localStorage).includes(v),notGoogle));
    await el('dheeban-key-vault-in').fill('');
    console.log('PASS rejects an incompatible secret before storage or discovery');
    await el('zimam-voice-route').selectOption('private');
    assert.match(await el('zo-route-info').innerText(),/غير متاح/);
    await el('btn-close-dheeban-conn').tap();
    await el('zimam-record-once').tap();
    assert.deepEqual(await page.evaluate(()=>[window.__mic,window.__asked]),[0,0]);
    console.log('PASS private transcription on static hosting makes no recording or upload');
    if(!await el('dheeban-text-in').isVisible())await el('btn-mic-tilt-to-text').tap();
    await el('dheeban-text-in').fill('افتح التتبع');
    await el('btn-dheeban-send').tap();
    await el('btn-sts-sync-live').tap();
    await el('sts-conn-diag-box').getByText(/غير مرتبط.*ربط التتبّع/).waitFor();
    assert.equal(await page.locator('#zo-auto,#zo-poll,#zt-start').count(),0);
    assert.equal(await el('zo-view').isVisible(),false);
    console.log('PASS static host fails clearly without a live badge or a backend request');
    const assertInternal=async id=>{
      const control=el(id);
      await control.waitFor();
      assert(await control.evaluate(b=>b.matches('button[type="button"]')&&!b.hasAttribute('href')&&
        !b.hasAttribute('target')&&!b.closest('a,form')));
      const before=loads;
      await control.tap();
      const home=id!=='zt-open';
      const status=el(home?'zh-time':'sts-conn-diag-box');
      await status.waitFor();
      assert.match(await status.innerText(),home?/غير مرتبط.*لا توجد قراءة/:/غير مرتبط.*ربط التتبّع/);
      assert.equal(await page.evaluate(()=>document.body.dataset.activeView),home?'home':'section');
      assert.equal(await el('zh-map').isVisible(),home);
      assert.equal(await el('zo-control').isVisible(),!home);
      assert.equal(await page.locator('dialog[open]').count(),0);
      assert(!await el('zo-view').isVisible());
      assert.equal(loads,before);
      assert.equal(page.url(),url);
      assert.deepEqual(await page.evaluate(()=>[window.__mic,window.__asked]),[0,0]);
      assert.deepEqual(requests,[]);
      assert.deepEqual(errors,[]);
    };
    assert.equal(await page.locator('#sts-telematics-hub-card a[href*="sactracking"]').count(),0);
    await assertInternal('zt-open');
    await el('zl-open-t').tap();
    await el('zl-login-t').waitFor();
    assert.equal(await el('zl-modal').getAttribute('data-service'),'tracking');
    assert(!await el('zl-login-q').isVisible());
    assert(!await el('zl-file-q').isVisible());
    await el('zl-close').tap();
    assert(!await el('zl-modal').isVisible());
    await el('btn-sts-run-isolated-sim').tap();
    await el('zo-view').waitFor();
    assert.equal(await page.locator('[data-zo-row]').count(),3);
    assert.deepEqual(requests,[]);assert.deepEqual(errors,[]);
    console.log('PASS fleet refresh stays in Zimam, and the isolated demo runs with no provider requests');
    await page.goto(url);
    assert.equal(loads,2);
    for(const id of ['zh-refresh','zt-home','zh-refresh','zt-home'])await assertInternal(id);
    assert.equal(await page.locator('a[href*="sactracking"]').count(),0);
    const link=page.locator('#zl-modal #zl-login-t');
    assert(!await link.isVisible());
    await el('zl-entry').tap();
    await link.waitFor();
    assert(await link.evaluate(b=>b.matches('button[type="button"]')&&!b.closest('a,form')&&
      !b.hasAttribute('target')&&!b.hasAttribute('href')));
    await link.tap();
    await el('zl-url').waitFor();
    assert.equal(await el('zl-advanced').evaluate(e=>e.open),true);
    assert.equal(await el('zl-code').inputValue(),'');
    await el('zl-close').tap();
    assert(!await link.isVisible());
    assert.equal(await page.locator('iframe[src*="sactracking"]').count(),0);
    assert.equal(page.context().pages().length,1);
    assert.equal(loads,2);
    assert.equal(page.url(),url);
    assert.deepEqual(await page.evaluate(()=>[window.__mic,window.__asked]),[0,0]);
    assert.deepEqual(requests,[]);assert.deepEqual(errors,[]);
    console.log('PASS home refresh and explicit tracking setup stay inside Zimam with no outside page or automatic requests');
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
