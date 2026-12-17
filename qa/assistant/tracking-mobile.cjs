'use strict';
const {session,randomUUID}=require('./browser.cjs');
const assert=require('node:assert/strict');
(async()=>{
  const token=randomUUID(),feed='https://fleet.invalid/current';
  let reads=0,late=false;
  const test=await session({
    env:{ZIMAM_CONNECT_TOOLS:'trackdevice',ZIMAM_TRACKING_FEED_URL:feed,ZIMAM_TRACKING_BEARER:token,
      ZIMAM_QOYOD_API_KEY:randomUUID()},sensitive:[token],
    fetchImpl:async(url,params,{now,companyId})=>{
      assert.equal(url,feed);assert.equal(params.method,'GET');
      assert.equal(params.headers.Authorization,'Bearer '+token);
      reads++;
      const observedAt=new Date(now()-(late?92000:0)).toISOString();
      return Response.json({companyId,vehicles:[
        {plate:'QA 0123',observedAt,lat:26+reads*.002,lng:43.61,speedKph:41,engineOn:true},
        {plate:'QA 0234',observedAt,lat:27.09,lng:44.35,speedKph:0,engineOn:false}]});
    }
  });
  const {p,$,calls,shot,open,pair,pass,noSecrets}=test;
  const step=ms=>p.clock.fastForward(ms);
  const updated=()=>p.waitForFunction(()=>/آخر رصد|رصد متأخر/.test(document.getElementById('zh-time').innerText)&&
    !document.getElementById('zh-refresh').disabled);
  const get=async fn=>{
    const before=reads;
    await Promise.all([p.waitForResponse(r=>r.url().endsWith('/api/telematics/snapshot')&&r.request().method()==='GET'),fn()]);
    await updated();assert.equal(reads,before+1);
  };
  const assertQuiet=async ms=>{
    const start=reads;
    await step(ms);await p.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
    assert.equal(reads,start);
  };
  try{
    await assertQuiet(61000);assert.equal(calls.length,0);pass('Fresh page never contacts a provider without permission');
    await $('zl-entry').tap();await $('zl-login-t').tap();
    assert.equal(await p.locator('a[href*="sactracking"],iframe[src*="sactracking"]').count(),0);
    assert(await $('zl-url').isVisible());pass('Login opens the local pairing panel, with no other tab');
    await get(()=>pair('once'));
    await $('zl-device-save').waitFor();
    assert.match(await $('zl-device-cost').innerText(),/مرة|واحدة/);
    await p.evaluate(()=>window.approve=false);await $('zl-device-save').tap();
    assert(!calls.some(r=>r.method==='POST'));
    pass('Declining trust does not enroll a device');
    await p.evaluate(()=>window.approve=true);
    await $('zl-device-save').tap();
    await $('zl-device-state').getByText(/استئناف قراءة المواقع/).waitFor();
    assert.equal(calls.filter(r=>r.path==='/api/trackdevice'&&r.method==='POST').length,1);
    await noSecrets();
    const storage=await p.evaluate(async()=>{
      const db=await new Promise((resolve,reject)=>{
        const r=indexedDB.open('zimam-map-access-v1');r.onsuccess=()=>resolve(r.result);r.onerror=reject;
      });
      const rows=await new Promise((resolve,reject)=>{
        const r=db.transaction('devices').objectStore('devices').getAll();r.onsuccess=()=>resolve(r.result);r.onerror=reject;
      });db.close();
      return rows.map(d=>[d.key.type,d.key.extractable,d.key.usages,Object.keys(d).sort()]);
    });
    assert.deepEqual(storage,[['private',false,['sign'],['companyId','expiresAt','host','id','key','slot']]]);
    pass('Trust stores an unexportable signing key and no provider token, grant or position');
    await $('zl-device-rate').scrollIntoViewIfNeeded();await shot('tracking-settings');
    await $('zl-close').tap();await assertQuiet(125000);
    await get(open);
    assert.equal(calls.at(-1).device,true);await noSecrets();await shot('tracking-home');
    pass('Reopening the actual entry reads both devices immediately, with tracking-only authority');
    await assertQuiet(125000);
    await get(()=>$('zh-refresh').tap());
    pass('On-open economy mode does not poll. One manual tap causes one request');
    await $('zl-entry').tap();
    assert.match(await $('zl-qstate').innerText(),/لم تُفعّل|لم تفعل/);
    await pair();
    await $('zl-qstate').getByText(/متاح للقراءة/).waitFor();
    assert.equal(await $('zl-device-rate').inputValue(),'once');
    assert.equal(reads,3);await noSecrets();
    pass('An explicit new grant unlocks other tools without changing tracking costs');
    await $('zl-device-rate').selectOption('0');
    await $('zl-close').tap();
    await open();await p.waitForFunction(()=>document.getElementById('zl-entry').dataset.active==='true');
    const count=reads;
    await assertQuiet(125000);assert.equal(count,3);
    await get(()=>$('zt-home').tap());
    pass('Manual-only mode survives reload and does not fetch until a tap');
    await get(()=>test.speak('حدث التتبع'));
    assert(await $('zh-map').isVisible());
    await get(()=>test.ask('refresh tracking'));
    assert(await $('zh-map').isVisible());
    await get(()=>test.ask('دخول التتبع'));
    assert(await $('zh-map').isVisible());
    await assertQuiet(62000);
    pass('Spoken and typed refresh commands each read once within the same app in manual mode');
    await $('zl-entry').tap();await $('zl-device-rate').selectOption('60');
    assert.match(await $('zl-device-cost').innerText(),/60/);
    await $('zl-close').tap();await assertQuiet(30000);
    await get(()=>step(31000));
    pass('One minute interval includes an estimated hourly request count and honors the timer');
    await p.evaluate(()=>{Object.defineProperty(document,'hidden',{configurable:true,value:true});document.dispatchEvent(new Event('visibilitychange'))});
    await assertQuiet(132000);
    await get(async()=>{await p.evaluate(()=>{delete document.hidden;document.dispatchEvent(new Event('visibilitychange'))});await step(600)});
    pass('Hidden tab does not poll. A visible tab recovers without a backlog');
    await p.evaluate(()=>{Object.defineProperty(navigator,'onLine',{configurable:true,value:false});window.dispatchEvent(new Event('offline'))});
    await assertQuiet(122000);
    await get(async()=>{await p.evaluate(()=>{delete navigator.onLine;window.dispatchEvent(new Event('online'))});await step(600)});
    pass('Offline data stops refreshing. A single read resumes when the network returns');
    await $('zl-entry').tap();await $('zl-device-rate').selectOption('0');await $('zl-close').tap();
    await step(93000);late=true;
    await get(()=>$('zh-refresh').tap());
    assert.match(await $('zh-time').innerText(),/متأخر/);
    late=false;await get(()=>$('zh-refresh').tap());
    assert.match(await $('zh-time').innerText(),/آخر رصد/);
    pass('The device timestamp determines freshness even after a successful refresh');
    await $('zl-entry').tap();
    await Promise.all([p.waitForResponse(r=>r.request().method()==='DELETE'&&r.status()===200),$('zl-disconnect').tap()]);
    const before=calls.length;
    await open();await assertQuiet(121000);await noSecrets();
    assert.equal(calls.length,before);assert.equal(await $('zl-entry').getAttribute('data-active'),'false');
    pass('Disconnect deletes the device permission and prevents automatic reconnection');
    await pair('0');await $('zl-device-save').tap();await $('zl-device-state').getByText(/استئناف قراءة المواقع/).waitFor();
    const end=calls.length;
    await step(12*3600000);await open();await assertQuiet(65000);
    assert.equal(calls.length,end);
    pass('Expired authorization is not renewed silently');
    console.log('Requests',JSON.stringify({providerReads:reads,deviceStatus:calls.filter(c=>c.device&&c.path.endsWith('/status')).length}));
  }catch(e){await shot('tracking-error');throw e}finally{await test.close()}
})().catch(e=>{console.error(e.stack);process.exitCode=1})
