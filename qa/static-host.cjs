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
    const portal='https://sactracking.com/live';
    let allowManualOpen=false,visits=0;
    const html=fs.readFileSync(process.argv[2]||'index.html','utf8'),requests=[],errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.context().routeWebSocket('**/*',ws=>{errors.push('Unexpected socket');ws.close()});
    await page.context().route('**/*',async route=>{
      const req=route.request();
      if(req.url()===url)return route.fulfill({body:html,contentType:'text/html; charset=utf-8'});
      if(allowManualOpen&&req.url()===portal&&req.isNavigationRequest()&&req.frame()===page.mainFrame()){
        const h=await req.allHeaders();
        if(req.method()!=='GET'||req.postData()!==null||h.authorization||h.cookie||h.referer||
            h['x-zimam-company']||h['api-key']||h['x-api-key'])errors.push('Unexpected portal request');
        visits++;
        return route.fulfill({body:'<!doctype html><title>Offline test</title>',contentType:'text/html'});
      }
      // The app checks the public latest commit after 2.5 s. On slower runs
      // this can fire before the last tap. Permit only that exact anonymous GET.
      if(req.url()==='https://api.github.com/repos/abdulazizaljohani/zimam/commits?per_page=1'&&
        req.method()==='GET'&&req.resourceType()==='fetch'&&req.postData()===null&&
        !Object.keys(req.headers()).some(k=>/^(authorization|cookie|api-key|x-.*)$/i.test(k)))
        return route.fulfill({json:[]});
      if(['xhr','fetch','websocket','eventsource'].includes(req.resourceType())||req.method()!=='GET'||
          req.url().includes('sactracking'))requests.push(new URL(req.url()).pathname);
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
    await el('sts-conn-diag-box').getByText(/خادم ربط خاص/).waitFor();
    assert.equal(await page.locator('#zo-auto,#zo-poll,#zt-start').count(),0);
    assert.equal(await el('zo-view').isVisible(),false);
    console.log('PASS static host fails clearly without a live badge or a backend request');
    const link=page.locator('#sts-telematics-hub-card a');
    assert.equal(await link.getAttribute('href'),'https://sactracking.com/live');
    assert.equal(await link.getAttribute('rel'),'noopener noreferrer');
    await el('btn-sts-run-isolated-sim').tap();
    await el('zo-view').waitFor();
    assert.equal(await page.locator('[data-zo-row]').count(),3);
    assert.deepEqual(requests,[]);assert.deepEqual(errors,[]);
    console.log('PASS provider URL carries no credentials, demo runs without provider or gateway requests');
    await page.goto(url);
    const home=el('zt-home');
    await home.waitFor();
    assert.equal(await home.getAttribute('href'),portal);
    assert.equal(await home.getAttribute('target'),'_self');
    assert.equal(await home.getAttribute('referrerpolicy'),'no-referrer');
    // Record the attempt count before the browser discards the original document.
    await page.evaluate(()=>window.addEventListener('pagehide',()=>{
      sessionStorage.setItem('qaAudioStarts',String(window.__mic));
    },{once:true}));
    assert.equal(visits,0);
    assert.deepEqual(requests,[]);
    allowManualOpen=true;
    await Promise.all([page.waitForURL(portal),home.tap()]);
    allowManualOpen=false;
    assert.equal(visits,1);
    assert.equal(page.context().pages().length,1);
    assert(await page.evaluate(()=>!document.referrer));
    await page.goto(url);
    assert.equal(await page.evaluate(()=>sessionStorage.getItem('qaAudioStarts')),'0');
    assert.equal(visits,1);
    assert.deepEqual(requests,[]);assert.deepEqual(errors,[]);
    console.log('PASS unpaired home tap navigates once in the same tab with no microphone or background refresh');
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
