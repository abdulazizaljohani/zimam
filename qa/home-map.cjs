'use strict';
// Synthetic observations only, all network routes intercepted.
const fs=require('node:fs');
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const {issueGrant,createGateway}=require('../server/connect.cjs');
const hook='      // Wire Command Palette Listeners';
const source=fs.readFileSync(process.argv[2]||'index.html','utf8');
assert.equal(source.split(hook).length,2);
const html=source.replace(hook,'window.homeMapQA=(fn)=>eval("("+fn+")()");\n'+hook);
const app='https://abdulazizaljohani.github.io/zimam/',host='https://company.invalid';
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
    p.setDefaultTimeout(5500);
    const run=fn=>p.evaluate(code=>window.homeMapQA(code),String(fn));
    const $=id=>p.locator('#'+id);
    const step=name=>{assert.deepEqual(errors,[]);console.log('PASS',name)};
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
    assert.match(await $('zh-time').innerText(),/غير مرتبط/);
    assert.equal(await $('zh-filters').isVisible(),false);
    await $('zh-refresh').tap();
    await $('zl-advanced').waitFor();
    step('Unpaired home opens the local atlas without markers and offers pairing without navigation');
    const grant=issueGrant(Date.now());
    company=await run(()=>String(db.id));
    gateway=createGateway({ZIMAM_CONNECT_COMPANY:company,ZIMAM_CONNECT_HASH:grant.digest,
      ZIMAM_CONNECT_EXPIRES:grant.expiresAt,ZIMAM_TRACKING_FEED_URL:feed,ZIMAM_TRACKING_BEARER:'synthetic-token'},{
      now:()=>Date.now(),fetchImpl:async(url,params)=>{
        if(url!==feed||params.method!=='GET')errors.push('Unexpected upstream');
        calls++;
        const observedAt=new Date(Date.now()-1000).toISOString();
        return Response.json({companyId:company,vehicles:[
          {plate:'QA 0012',lat:26.35,lng:43.96,observedAt,speedKph:0,engineOn:false},
          {plate:'QA 0345',lat:24.68+.1*calls,lng:46.66,observedAt,speedKph:62,engineOn:true}]});
      }});
    await p.locator('#zl-advanced > summary').click();
    await $('zl-url').fill(host);await $('zl-code').fill(grant.code);
    await $('zl-pair').click();await $('zl-disconnect').waitFor();
    await $('zl-t').click();await $('zp-controls').waitFor();
    await run(()=>returnToHomeView(true));
    const click=async(id)=>{
      const previous=calls;
      await Promise.all([p.waitForResponse(r=>r.url()===host+'/api/telematics/snapshot'&&r.request().method()==='GET'),$(id).tap()]);
      await $('zh-filters').waitFor();
      await p.waitForFunction(()=>!document.getElementById('zh-refresh').disabled);
      assert.equal(calls,previous+1);
      assert.equal(await p.evaluate(()=>document.body.dataset.activeView),'home');
    };
    await click('zh-refresh');
    assert.equal((await run(()=>zFleetOps.pulseState())).count,2);
    const checksum=()=>$('zh-canvas').evaluate(c=>c.toDataURL());
    const first=await checksum();
    await click('zt-home');
    assert.notEqual(await checksum(),first);
    step('Both refresh controls read exactly one authenticated test snapshot and update two vehicles in place');
    await run(()=>{authSession={role:'driver',tenantId:db.id,userName:'qa-driver',allowedStations:['driver_portal']};zFleetOps.check()});
    assert.equal(await $('zh-map').isVisible(),false);
    assert.equal(await $('zh-time').textContent(),'');
    step('Loss of fleet access clears the miniature map');
    const before=calls;
    await p.goto(app+'?demo=fleet');
    await $('zh-filters').waitFor();
    for(const width of [320,390,1280]){
      await p.setViewportSize({width,height:844});await p.waitForTimeout(140);
      assert(await $('zh-surface').evaluate(e=>{
        const r=e.getBoundingClientRect(),m=document.getElementById('zimam-mic-text-morph-host').getBoundingClientRect();
        return r.left>=0&&r.right<=innerWidth&&r.top>=m.bottom&&r.top<innerHeight&&r.height>=175;
      }));
    }
    const firstDemo=await checksum();
    await p.locator('[data-zh-state=idle]').tap();
    assert.notEqual(await checksum(),firstDemo);
    await $('zh-refresh').tap();await $('zt-home').tap();
    assert.equal(await p.evaluate(()=>document.body.dataset.activeView),'home');
    await $('zh-expand').tap();await $('zo-map').waitFor();
    assert.equal(calls,before);
    step('Demo atlas fits mobile and desktop, filters and expands without sending locations');
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
