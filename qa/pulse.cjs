'use strict';
// Browser-only QA. Every network route intercepted, clock controlled, synthetic
// observations, no saved session, no shared tab, no real GPS or microphone.
const fs=require('node:fs');
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const {issueGrant,createGateway}=require('../server/connect.cjs');
const hook='      // Wire Command Palette Listeners';
const source=fs.readFileSync(process.argv[2]||'index.html','utf8');
assert.equal(source.split(hook).length,2);
const html=source.replace(hook,'window.pulseQa=(fn)=>eval("("+fn+")()");\n'+hook);
const app='https://private-qa.github.io/zimam/',host='https://company.invalid';
const feed='https://vehicles.invalid/positions';
const epoch=Date.parse('2026-12-13T12:00:00Z');
const grant=issueGrant(epoch);
const iso=ms=>new Date(ms).toISOString();
(async()=>{
  const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||
    (fs.existsSync('/usr/bin/chromium')?'/usr/bin/chromium':undefined),
    args:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND']});
  const c=await browser.newContext({viewport:{width:390,height:844},locale:'ar-SA',timezoneId:'Asia/Riyadh',isMobile:true,
    hasTouch:true,serviceWorkers:'block'});
  try{
    const p=await c.newPage(),errors=[];
    p.on('pageerror',e=>errors.push(e.message));
    p.setDefaultTimeout(6000);
    const run=fn=>p.evaluate(code=>window.pulseQa(code),String(fn));
    const state=()=>run(()=>zFleetOps.pulseState());
    const alerts=()=>run(()=>zFleetOps.priorities().map(x=>x.text));
    const $=id=>p.locator('#'+id);
    const step=name=>{assert.deepEqual(errors,[]);console.log('PASS',name)};
    let company,time=epoch,calls=0,status=200,empty=false,gateway;
    let reading={plate:'QA 0012',lat:26.35,lng:43.96,observedAt:iso(epoch),speedKph:0,
      engineOn:false,fuelLiters:300,tankCapacityLiters:400,odometerKm:110000};
    await p.clock.install({time:new Date(epoch)});
    await c.route('**/*',async route=>{
      const req=route.request(),url=new URL(req.url());
      if(req.url()===app)return route.fulfill({body:html,contentType:'text/html;charset=utf-8'});
      if(url.origin!==host){
        if(req.resourceType()==='fetch'&&url.host!=='api.github.com')errors.push('Unexpected '+url.host);
        return route.abort();
      }
      if(!gateway||!['GET','OPTIONS'].includes(req.method())){errors.push('Unexpected request');return route.abort()}
      time=await p.evaluate(()=>Date.now());
      const response=await gateway({method:req.method(),url:url.pathname,headers:await req.allHeaders()});
      return route.fulfill({status:response.status,headers:response.headers,...(response.body?{body:JSON.stringify(response.body)}:{})});
    });
    await p.goto(app);
    company=await run(()=>{
      speakAssistantReply=async()=>{};
      db.trucks=[{plateNo:'QA 0012',odometerKm:109900,nextPmKm:111000},
        {companyId:'other',plateNo:'OTHER',odometerKm:100,nextPmKm:110}];
      db.gpsFuelLogs=[200,210,190].map((distanceKm,i)=>({plate:'QA 0012',timestamp:'2026-12-'+(10+i)+' 12:00',distanceKm}));
      db.tiresAndParts=[10000,30000,50000,90000].map((base,i)=>({plate:'QA 0012',serialNo:'QA-'+i,
        installedOdometerKm:base,retiredOdometerKm:i===3?null:base+20000,status:i===3?'ACTIVE':'RETIRED_TO_SCRAP',
        partType:'إطار تجريبي',position:'خلفي'}));
      window.unchanged=JSON.stringify([db.trucks,db.gpsFuelLogs,db.tiresAndParts,db.journalEntries]);
      return String(db.id);
    });
    gateway=createGateway({ZIMAM_CONNECT_ORIGIN:new URL(app).origin,ZIMAM_CONNECT_COMPANY:company,ZIMAM_CONNECT_HASH:grant.digest,
      ZIMAM_CONNECT_EXPIRES:grant.expiresAt,ZIMAM_TRACKING_FEED_URL:feed,ZIMAM_TRACKING_BEARER:'synthetic-token'},{
      now:()=>time,fetchImpl:async(url,params)=>{
        if(url!==feed||params.method!=='GET')errors.push('Unexpected upstream');
        calls++;
        return Response.json(status===200?{companyId:company,vehicles:empty?[]:[reading]}:{ok:false},{status});
      }});
    const advance=ms=>p.clock.fastForward(ms);
    // All HTTP is intercepted above. Drive the browser's connectivity signal
    // separately so this test also works on an offline test runner.
    const connectivity=online=>p.evaluate(value=>{
      Object.defineProperty(navigator,'onLine',{value,configurable:true});
      window.dispatchEvent(new Event(value?'online':'offline'));
    },online);
    async function poll(ms){
      const before=calls;
      await Promise.all([p.waitForResponse(r=>r.url()===host+'/api/telematics/snapshot'&&r.request().method()==='GET'),advance(ms)]);
      await p.waitForFunction(()=>!document.getElementById('btn-sts-sync-live').disabled);
      assert.equal(calls,before+1);
    }
    const sample=async(extra={},offset=20000)=>{reading={...reading,...extra,observedAt:iso(await p.evaluate(()=>Date.now())+offset)}};
    await run(()=>zFleetOps.ask('افتح التتبع'));
    await advance(61000);
    assert.equal(calls,0);
    assert.equal((await state()).active,false);
    assert.equal((await alerts()).length,2);
    assert.match((await alerts()).join(' '),/أيام تشغيل/);
    assert.doesNotMatch((await alerts()).join(' '),/OTHER/);
    assert.match((await alerts()).join(' '),/إطار تجريبي/);
    step('Local service and parts estimates exclude foreign records and require three observations. No unpaired poll.');
    await connectivity(true);
    await $('zl-open-t').click();
    await p.locator('#zl-advanced > summary').click();
    await $('zl-url').fill(host);await $('zl-code').fill(grant.code);
    await $('zl-pair').click();
    await $('zl-disconnect').waitFor();
    await $('zl-t').click();
    await $('zp-controls').waitFor();
    assert.equal((await state()).active,true);
    await sample({},10000);
    await poll(16000);
    assert.equal((await state()).count,1);
    const svg=p.locator('#zo-map svg');
    const before=await svg.getAttribute('data-cy');
    assert.match(await $('zo-next').textContent(),/آلي/);
    await sample({lat:26.352,speedKph:35,engineOn:true});
    await poll(31000);
    assert.notEqual(await svg.getAttribute('data-cy'),before);
    assert.equal((await state()).observedAt,reading.observedAt);
    const reply=await run(()=>processDheebanUserCommand('وين شاحنة ٠٠١٢؟',null,true));
    assert.match(reply.spokenReply,/بريدة.*وقت الرصد/);
    assert.match((await run(()=>processDheebanUserCommand('وين الشاحنة رقم صفر صفر واحد اثنين الحين؟',null,true))).spokenReply,/بريدة/);
    step('A verified grant fetches without pressing refresh. Moving observation advances the map and Saudi voice lookup.');
    await sample({speedKph:0,engineOn:false,fuelLiters:260});
    await poll(31000);
    assert.doesNotMatch((await alerts()).join(' '),/هبوط/);
    await sample({fuelLiters:232});
    await poll(31000);
    assert.match((await alerts()).join(' '),/هبوط.*رصدين/);
    const fuel=await run(()=>processDheebanUserCommand('هل فيه سرقة ديزل؟',null,true));
    assert.match(fuel.spokenReply,/هبوط/);
    assert.doesNotMatch(fuel.spokenReply,/سرقة/);
    for(const width of [320,390,430]){
      await p.setViewportSize({width,height:844});
      assert(await $('sts-telematics-hub-card').evaluate(el=>el.scrollWidth<=el.clientWidth+2));
    }
    step('Only distinct stationary measurements flag a level drop. Phone widths 320, 390 and 430 fit.');
    status=429;const previous=(await state()).observedAt;
    await poll(31000);assert((await state()).offline);assert.equal((await state()).observedAt,previous);
    const n=calls;await advance(40000);assert.equal(calls,n);
    assert.match((await run(()=>zFleetOps.ask('وين شاحنه 0012'))).spokenReply,/آخر رصد/);
    status=200;await sample({},10000);await poll(22000);
    assert.equal((await state()).offline,false);
    step('Rate limiting keeps the last fix explicitly stale, backs off and recovers automatically.');
    const hidden=flag=>p.evaluate(value=>{
      Object.defineProperty(document,'hidden',{value,configurable:true});
      document.dispatchEvent(new Event('visibilitychange'));
    },flag);
    await hidden(true);const idle=calls;await advance(100000);assert.equal(calls,idle);
    await sample({},-2000);await Promise.all([p.waitForResponse(r=>r.url()===host+'/api/telematics/snapshot'&&r.request().method()==='GET'),hidden(false)]);
    await p.waitForFunction(()=>!document.getElementById('btn-sts-sync-live').disabled);
    assert.equal(calls,idle+1);
    await $('zp-interval').selectOption('0');await advance(121000);
    assert.equal(calls,idle+1);assert.equal((await state()).active,false);
    assert.equal((await state()).staleCount,1);
    await $('zp-interval').selectOption('15');await sample({},10000);await poll(16000);
    step('No calls in background or during pause. Foreground resume and selectable cadence work.');
    empty=true;await poll(16000);
    assert.equal((await state()).count,0);
    assert((await state()).offline);
    empty=false;await sample({},59000);await poll(61000);
    assert.equal((await state()).count,1);
    assert.equal((await state()).offline,false);
    step('An empty feed discards old locations but preserves the paired retry path.');
    await run(()=>returnToHomeView(true));
    await sample({lat:26.353},25000);await poll(31000);
    assert.equal((await state()).observedAt,reading.observedAt);
    assert.equal(await $('zo-map').isVisible(),false);
    await run(()=>zFleetOps.ask('افتح التتبع'));
    assert.match(await $('zo-detail').textContent(),/26.35300/);
    step('Telemetry keeps updating while using another section without forcing navigation.');
    const reads=calls;
    await connectivity(false);
    await advance(31000);
    assert.equal(calls,reads);
    assert.equal((await state()).offline,true);
    await sample({},-2000);
    await Promise.all([p.waitForResponse(r=>r.url()===host+'/api/telematics/snapshot'&&r.request().method()==='GET'),connectivity(true)]);
    await p.waitForFunction(()=>!document.getElementById('btn-sts-sync-live').disabled);
    assert.equal(calls,reads+1);
    assert.equal((await state()).observedAt,reading.observedAt);
    assert.equal((await state()).offline,false);
    step('An offline tab suspends polling. Reconnection gets one new synthetic fix.');
    await $('zl-open-t').click();await $('zl-disconnect').click();
    const end=calls;await advance(65000);
    assert.equal(calls,end);assert.equal((await state()).active,false);assert.equal((await state()).count,0);
    assert(await run(()=>JSON.stringify([db.trucks,db.gpsFuelLogs,db.tiresAndParts,db.journalEntries])===window.unchanged));
    assert.doesNotMatch(JSON.stringify(await p.evaluate(()=>[localStorage,sessionStorage])),/26\.352/);
    step('Disconnect cancels polling, removes fixes, and leaves operational records unchanged.');
    await p.locator('#zl-advanced > summary').click();
    await $('zl-url').fill(host);await $('zl-code').fill(grant.code);
    await $('zl-pair').click();await $('zl-disconnect').waitFor();await $('zl-t').click();
    await sample({},-2000);
    const immediate=await run(()=>processDheebanUserCommand('وين شاحنة ٠٠١٢؟',null,true));
    assert.match(immediate.spokenReply,/بريدة.*وقت الرصد/);
    assert.equal(calls,end+1);
    await $('btn-sts-run-isolated-sim').click();
    await advance(91000);
    assert.equal(calls,end+1);assert.equal((await state()).active,false);assert.deepEqual(await alerts(),[]);
    step('A location query can fetch on first use. Demo cancels polling and never mixes local priorities.');
  }finally{await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1});
