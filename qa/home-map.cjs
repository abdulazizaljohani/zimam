'use strict';
// Synthetic observations only, all network routes intercepted.
const fs=require('node:fs');
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const {issueGrant,createGateway}=require('../server/connect.cjs');
const hook='      // Wire Command Palette Listeners';
const source=fs.readFileSync(process.argv[2]||'index.html','utf8');
assert.equal(source.split(hook).length,2);
// Count entries into the shared home handler, even when an unpaired tap
// repeats the same status or a second handler would be ignored while busy.
const refreshHook='          function refresh(){';
assert.equal(source.split(refreshHook).length,2);
const html=source.replace(refreshHook,refreshHook+' window.homeRefreshes=(window.homeRefreshes||0)+1;')
  .replace(hook,'window.homeMapQA=(fn)=>eval("("+fn+")()");\n'+hook);
const app='https://private-qa.github.io/zimam/',host='https://company.invalid';
const feed='https://vehicles.invalid/positions';
(async()=>{
  const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||
    (fs.existsSync('/usr/bin/chromium')?'/usr/bin/chromium':undefined),
    args:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND']});
  const c=await browser.newContext({viewport:{width:390,height:844},locale:'ar-SA',timezoneId:'Asia/Riyadh',isMobile:true,
    hasTouch:true,serviceWorkers:'block'});
  try{
    const p=await c.newPage(),errors=[];
    p.on('pageerror',e=>errors.push(e.message));
    p.setDefaultTimeout(10000);
    const run=fn=>p.evaluate(code=>window.homeMapQA(code),String(fn));
    const $=id=>p.locator('#'+id);
    const step=name=>{assert.deepEqual(errors,[]);console.log('PASS',name)};
    const hint=$('zh-map').getByText('اضغط على الخريطة للتحديث');
    const count=()=>p.evaluate(()=>window.homeRefreshes||0);
    const tapRefresh=async id=>{
      const here=p.url(),previous=await count();
      await $(id).tap();
      assert.equal(await count(),previous+1,id+' must refresh exactly once');
      assert.equal(p.url(),here);assert.equal(c.pages().length,1);
      assert.equal(await $('zl-modal').isVisible(),false);
      assert.equal(await p.evaluate(()=>document.body.dataset.activeView),'home');
      assert(await $('zh-surface').isVisible());
    };
    let company,calls=0,gateway;
    await c.route('**/*',async route=>{
      const req=route.request(),url=new URL(req.url());
      if([app,app+'?demo=fleet'].includes(req.url()))return route.fulfill({body:html,contentType:'text/html;charset=utf-8'});
      if(url.origin!==host){
        if(req.resourceType()==='fetch'&&url.host!=='api.github.com')errors.push('Unexpected '+url.host);
        return route.abort();
      }
      if(!gateway||!['GET','OPTIONS'].includes(req.method())){errors.push('Unexpected request');return route.abort()}
      const response=await gateway({method:req.method(),url:url.pathname,headers:await req.allHeaders()});
      return route.fulfill({status:response.status,headers:response.headers,...(response.body?{body:JSON.stringify(response.body)}:{})});
    });
    await p.goto(app);
    await $('zh-surface').waitFor();
    await hint.waitFor();
    await $('zh-time').getByText(/^غير مرتبط$/).waitFor();
    assert.equal(await $('zh-filters').isVisible(),false);
    assert.equal(await p.locator('#zh-blank,#zh-pair,#zh-info').count(),0);
    for(const id of ['zh-surface','zh-refresh','zt-home']){
      await tapRefresh(id);
      assert.match(await $('zh-time').innerText(),/غير مرتبط.*لا توجد قراءة/);
    }
    assert.equal(calls,0);
    step('Unpaired map and both buttons refresh once in place without a provider request');
    await $('zh-expand').tap();await $('zo-atlas').waitFor();
    assert.equal(await count(),3);
    assert.equal(p.url(),app);assert.equal(await $('zl-modal').isVisible(),false);
    await p.waitForFunction(()=>{
      const canvas=document.getElementById('zo-atlas');
      return canvas.clientHeight>=220&&canvas.getContext('2d').getImageData(32,48,1,1).data[3]===255;
    });
    await $('zo-mini-back').tap();await $('zh-surface').waitFor();
    assert.equal(await p.evaluate(()=>document.body.dataset.activeView),'home');

    // A provider report is opened locally, with the phone's native picker when needed.
    await p.evaluate(()=>{window.showOpenFilePicker=undefined});
    const reportFile=(plate,age=0)=>({name:'fleet.csv',mimeType:'text/csv',
      buffer:Buffer.from('plate,observedAt,latitude,longitude,speedKph\n'+plate+','+
        new Date(Date.now()-age).toISOString()+',25.87,43.51,28\nQA 9081,'+
        new Date(Date.now()-age).toISOString()+',26.35,43.97,0')});
    await $('zh-source').tap();
    assert(await $('zl-url').isVisible());
    assert(!await $('zl-q').isVisible());
    const pick=async(id,doc)=>{
      const [chooser]=await Promise.all([p.waitForEvent('filechooser'),$(id).tap()]);
      await chooser.setFiles(doc);
    };
    await pick('zl-file-t',reportFile('QA 9092',10000));
    await $('zh-readings').getByText('QA 9092',{exact:true}).waitFor();
    assert.equal(await p.evaluate(()=>document.body.dataset.activeView),'home');
    assert.match(await $('zh-readings').innerText(),/ملف/);
    await pick('zh-surface',reportFile('QA 9092',120000));
    await $('zh-time').getByText(/أقدم/).waitFor();
    assert.equal(calls,0);
    await p.reload();await $('zh-source').waitFor();
    await p.evaluate(()=>{
      window.testPicks=window.testReads=0;
      window.showOpenFilePicker=async()=>{
        window.testPicks++;
        return [{getFile:async()=>new File([JSON.stringify([
          {plate:'QA 1031',lat:26.35,lng:43.96,observedAt:new Date(Date.now()-20000+(++window.testReads)*5000).toISOString()},
          {plate:'QA 5301',lat:24.68,lng:46.66,observedAt:new Date(Date.now()-20000+window.testReads*5000).toISOString()}
        ])],'sample.json')}];
      };
    });
    await $('zh-source').tap();await $('zl-file-t').tap();
    await $('zh-readings').getByText('QA 1031',{exact:true}).waitFor();
    await $('zh-surface').tap();
    await p.waitForFunction(()=>window.testReads===2);
    assert.equal(await p.evaluate(()=>window.testPicks),1);
    assert.equal(calls,0);
    await p.reload();await $('zh-source').waitFor();
    assert.equal(await $('zh-readings').isVisible(),false);
    step('Updated report on mobile and session-only reread use device time without a network call');
    await $('zh-expand').tap();await $('zl-open-t').tap();
    await $('zl-advanced').waitFor();
    assert.equal(await $('zl-q').isVisible(),false);
    assert.equal(await $('zl-login-q').isVisible(),false);
    assert.doesNotMatch(await $('zl-modal').innerText(),/قيود|فواتير/);
    step('Only explicit tracking setup exposes provider controls, completely separate from finance');
    const grant=issueGrant(Date.now());
    company=await run(()=>String(db.id));
    gateway=createGateway({ZIMAM_CONNECT_ORIGIN:new URL(app).origin,ZIMAM_CONNECT_COMPANY:company,ZIMAM_CONNECT_HASH:grant.digest,
      ZIMAM_CONNECT_EXPIRES:grant.expiresAt,ZIMAM_TRACKING_FEED_URL:feed,ZIMAM_TRACKING_BEARER:'synthetic-token'},{
      now:()=>Date.now(),fetchImpl:async(url,params)=>{
        if(url!==feed||params.method!=='GET')errors.push('Unexpected upstream');
        calls++;
        const observedAt=new Date(Date.now()-70000+calls*15000).toISOString();
        return Response.json({companyId:company,vehicles:[
          {plate:'QA 0012',lat:26.35,lng:43.96,observedAt,speedKph:0,engineOn:false},
          {plate:'QA 0345',lat:24.68+.003*calls,lng:46.66,observedAt,speedKph:62,engineOn:true}]});
      }});

    // The shortcut should get a snapshot immediately when pairing succeeds.
    await $('zl-close').tap();await $('zo-mini-back').tap();
    await $('zh-source').tap();await $('zl-url').fill(host);await $('zl-code').fill(grant.code);
    await p.evaluate(()=>{
      Object.defineProperty(document,'hidden',{value:true,configurable:true});document.dispatchEvent(new Event('visibilitychange'));
      delete document.hidden;document.dispatchEvent(new Event('visibilitychange'));
    });
    assert.equal(await $('zl-code').inputValue(),'');assert.equal(await $('zl-url').inputValue(),host);
    await $('zl-code').fill(grant.code);
    await $('zl-pair').click();await $('zh-readings').getByText('QA 0012',{exact:true}).waitFor();
    assert.equal(calls,1);assert.equal(await $('zl-modal').isVisible(),false);
    assert.equal(await p.evaluate(()=>document.body.dataset.activeView),'home');
    await p.reload();await $('zh-source').waitFor();calls=0;
    step('New home connection reads one snapshot immediately, and never retains the grant after reloading');
    await $('zh-expand').tap();await $('zl-open-t').tap();
    await p.locator('#zl-advanced > summary').click();
    await $('zl-url').fill(host);await $('zl-code').fill(grant.code);
    await $('zl-pair').click();await $('zl-disconnect').waitFor();
    await $('zl-t').click();await $('zp-controls').waitFor();
    await $('zp-interval').selectOption('0'); // Only manual snapshots during these assertions.
    await run(()=>returnToHomeView(true));
    const liveRefresh=async id=>{
      const previous=calls;
      const [response]=await Promise.all([
        p.waitForResponse(r=>r.url()===host+'/api/telematics/snapshot'&&r.request().method()==='GET'),
        tapRefresh(id)
      ]);
      assert(response.ok());
      const {vehicles}=await response.json();
      // A fast response can arrive before the busy state has even painted.
      await p.waitForFunction(at=>window.homeMapQA('()=>zFleetOps.pulseState().observedAt')===at,vehicles[0].observedAt);
      await $('zh-filters').waitFor();
      await p.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
      assert.equal(await $('zh-refresh').isDisabled(),false);
      assert.equal(calls,previous+1);
      assert.equal(await p.evaluate(()=>document.body.dataset.activeView),'home');
    };
    await liveRefresh('zh-refresh');
    assert.equal((await run(()=>zFleetOps.pulseState())).count,2);
    const checksum=()=>$('zh-canvas').evaluate(c=>c.toDataURL());
    await hint.waitFor();
    for(const id of ['zh-surface','zt-home']){
      const first=await checksum();
      await liveRefresh(id);
      assert.notEqual(await checksum(),first,id+' must redraw the new observations');
    }
    assert.equal(await $('zh-readings').locator('[role=listitem]').count(),2);
    assert.match(await $('zh-readings').innerText(),/بريدة/);
    assert.match(await $('zh-readings').innerText(),/نفس الموقع/);
    assert.equal(await $('zh-readings').locator('.zh-trail svg').count(),1);
    const liveCalls=calls;
    await $('zh-expand').tap();await $('zo-map').waitFor();
    assert.equal(await p.locator('#zo-map [data-zo-point]').count(),2);
    await $('zo-compact').tap();await $('zh-readings').waitFor();
    assert.equal(calls,liveCalls,'Expanding the current readings must not request a new snapshot');
    const pair=await run(()=>processDheebanUserCommand('وين السيارتين؟',null,true,'browser'));
    assert(pair.ok);assert.match(pair.spokenReply,/QA 0012/);assert.match(pair.spokenReply,/QA 0345/);
    assert.match(pair.spokenReply,/بريدة/);assert.match(pair.spokenReply,/وقت الرصد/);
    assert.equal(p.url(),app);
    assert.equal(await $('zl-modal').isVisible(),false);
    await run(()=>returnToHomeView(true));
    step('Map and both buttons each read one authenticated test snapshot and update two vehicles in place');
    await run(()=>{authSession={role:'driver',tenantId:db.id,userName:'qa-driver',allowedStations:['driver_portal']};zFleetOps.check()});
    assert.equal(await $('zh-map').isVisible(),false);
    assert.equal(await $('zh-time').textContent(),'');
    assert.equal(await $('zh-readings').textContent(),'');
    step('Loss of fleet access clears the miniature map');
    const before=calls;
    // Keep manual taps strictly between automatic 15-second simulation ticks.
    await p.clock.install({time:new Date('2026-12-16T08:00:00Z')});
    await p.clock.pauseAt(new Date('2026-12-16T08:05:00Z'));
    await p.goto(app+'?demo=fleet');
    await p.clock.runFor(150);
    await $('zh-filters').waitFor();
    for(const width of [320,390,1280]){
      await p.setViewportSize({width,height:844});await p.clock.runFor(150);
      await hint.waitFor();
      assert(await $('zh-surface').evaluate(e=>{
        const r=e.getBoundingClientRect(),m=document.getElementById('zimam-mic-text-morph-host').getBoundingClientRect();
        return r.left>=0&&r.right<=innerWidth&&r.top>=m.bottom&&r.top<innerHeight&&r.height>=175;
      }));
    }
    const firstDemo=await checksum();
    await p.locator('[data-zh-state=idle]').tap();
    assert.notEqual(await checksum(),firstDemo);
    const demoRefresh=async id=>{
      const previous=await run(()=>zFleetOps.pulseState().observedAt);
      await p.clock.fastForward(2000);
      await tapRefresh(id);
      await p.clock.runFor(50);
      const state=await run(()=>zFleetOps.pulseState());
      assert.equal(state.count,300);
      assert(Date.parse(state.observedAt)>Date.parse(previous));
      assert.equal(calls,before);
    };
    await demoRefresh('zh-refresh');await demoRefresh('zt-home');
    await $('zh-choose').tap();await $('zh-selection').waitFor();
    await $('zh-first').selectOption({label:'1235'});await $('zh-second').selectOption({label:'1235'});
    assert.equal(await $('zh-apply').isDisabled(),true);
    await $('zh-second').selectOption({label:'1238'});await $('zh-apply').tap();
    await $('zh-readings').waitFor();
    const plates=()=>$('zh-readings').locator('.zh-plate bdi').allTextContents();
    assert.deepEqual(await plates(),['1235','1238']);
    for(const id of ['zh-surface','zh-refresh']){
      const oldReadings=await $('zh-readings').innerText();
      await demoRefresh(id);
      assert.notEqual(await $('zh-readings').innerText(),oldReadings);
      assert.deepEqual(await plates(),['1235','1238']);
      assert.equal(await $('zh-readings').locator('.zh-trail svg').count(),2);
    }
    await p.clock.resume();
    step('A map tap or button refresh advances the simulation in place and retains both selected tracks');
    await $('zh-expand').tap();await $('zo-map').waitFor();
    assert.equal(await p.locator('#zo-map [data-zo-point]').count(),2);
    assert.equal(p.url(),app+'?demo=fleet');
    await $('zo-compact').waitFor();
    assert.match(await $('zo-map-summary').innerText(),/المركبتين/);
    await $('zo-compact').tap();
    await $('zh-readings').waitFor();
    assert.deepEqual(await plates(),['1235','1238']);
    await $('zh-expand').tap();await $('zo-map').waitFor();
    await $('zo-fit').click();
    assert.equal(await p.locator('#zo-map [data-zo-point]').count(),300);
    assert.equal(calls,before);
    step('Demo atlas fits mobile and desktop, filters and expands without sending locations');
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
