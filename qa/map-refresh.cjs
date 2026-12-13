'use strict';
// node qa/map-refresh.cjs [index.html]
// Read-only UI exercise. No credentials, provider traffic, shared session or real fixes.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const {chromium} = require('playwright');
const source = fs.readFileSync(process.argv[2] || 'index.html','utf8');
const app = 'https://zimam.test/zimam/';
const feed = new URL('/api/telematics/snapshot',app).href;
const epoch = Date.parse('2026-12-13T09:00:00Z');
const iso = s => new Date(epoch + 1000*s).toISOString();
const sample = (plate,s,lat,lng,speed=0) => ({
  plate:'QAFIX '+plate, observedAt:iso(s), speedKph:speed, engineOn:speed>0, lat, lng
});
const ascii = s => s.replace(/[٠-٩۰-۹]/g,c=>String(c.charCodeAt(0)&15));
const initial = [sample(7411,-5,24.167,46.972,30),sample(7422,-6,26.168,43.412)];
const fresh = [sample(7411,17,24.1675,46.972,30), sample(7433,15,26.168,43.412),
  sample(7444,16,22.52,41.75),sample(7455,15,null,null),sample(7466,16,0,0)];

(async()=>{
  const browser=await chromium.launch({headless:true,
    executablePath:process.env.CHROMIUM_PATH || (fs.existsSync('/usr/bin/chromium')?'/usr/bin/chromium':undefined),
    args:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND']});
  try {
    const context=await browser.newContext({locale:'ar-SA',timezoneId:'Asia/Riyadh',permissions:[],
      serviceWorkers:'block',hasTouch:true,isMobile:true,viewport:{width:390,height:844}});
    context.setDefaultTimeout(8500);
    const errors=[], replies=[];
    let company, calls=0, checks=0;
    context.on('page',page=>page.on('pageerror',e=>errors.push(e.message)));
    await context.routeWebSocket('**/*',socket=>{errors.push('Unexpected socket');socket.close()});
    await context.route('**/*',async r=>{
      const req=r.request(),url=req.url();
      if(url===app&&req.method()==='GET')return r.fulfill({body:source,contentType:'text/html; charset=utf-8'});
      if(url!==feed){
        if(['document','fetch','xhr','image','eventsource'].includes(req.resourceType())||
           req.method()!=='GET'||/QAFIX|sactracking|qoyod/i.test(url))
          errors.push('Unexpected '+req.resourceType()+' request');
        return r.abort();
      }
      const h=await req.allHeaders();
      company??=h['x-zimam-company'];
      if(!company||company!==h['x-zimam-company']||req.method()!=='GET'||req.postData()!==null||
         h.referer||h.cookie||h.authorization||h['api-key']||h['x-api-key'])
        errors.push('Unscoped request, credential or payload');
      calls++;
      const next=replies.shift();
      if(!next){errors.push('Extra snapshot request');return r.abort()}
      const {status,seconds,vehicles,hold}=next;
      if(hold)await hold;
      const json=status===200?{ok:true,companyId:company,fetchedAt:iso(seconds),vehicles}:
        {ok:false,code:status===401?'forbidden':'upstream'};
      return r.fulfill({status,json});
    });
    const p=await context.newPage();
    await p.clock.setFixedTime(new Date(epoch));
    // Playwright routing can disable Chromium's cache. Check the request policy
    // selected by the application itself before forwarding the original call.
    await p.addInitScript(endpoint=>{
      const actual=window.fetch.bind(window);
      window.cachePolicies=[];
      window.fetch=(input,init)=>{
        const url=new URL(input instanceof Request?input.url:input,location.href);
        if(url.href===endpoint)window.cachePolicies.push(new Request(input,init).cache);
        return actual(input,init);
      };
    },feed);
    const el=id=>p.locator('#'+id);
    const button=el('zo-map-refresh'),bar=el('zo-map-bar'),sync=el('btn-sts-sync-live');
    const markers=p.locator('#zo-map g[data-zo-point]');
    const svg=p.locator('#zo-map svg');
    const plates=async()=>(await markers.locator('title').allTextContents()).sort();
    const summary=async()=>ascii(await el('zo-map-summary').innerText());
    const pass=async label=>{
      const policy=await p.evaluate(()=>window.cachePolicies);
      assert.deepEqual(policy,Array(calls).fill('no-store'));
      assert.equal(await p.locator('#zo-auto,#zo-poll').count(),0);
      assert.deepEqual(errors,[]);
      assert.equal(replies.length,0);
      assert.equal(context.pages().length,1);
      console.log('PASS',++checks,label);
    };
    const off=async()=>{
      assert(!await button.isVisible());
      assert(!await bar.isVisible());
      assert.equal(await el('zo-map-summary').textContent(),'');
    };
    const refresh=async(seconds,vehicles,{status=200,action=button,during}={})=>{
      const n=calls;
      await p.clock.setFixedTime(new Date(iso(seconds)));
      const gate=Promise.withResolvers();
      replies.push({seconds,vehicles,status,hold:gate.promise});
      const response=p.waitForResponse(feed);
      try {
        await Promise.all([p.waitForRequest(feed),action.tap()]);
        if(during)await during();
      } finally {gate.resolve()}
      await response;
      await p.locator('#btn-sts-sync-live:enabled').waitFor({state:'attached'});
      assert.equal(calls,n+1,'Expected exactly one new snapshot request');
    };
    await p.goto(app,{timeout:45000});
    await el('zt-options').tap();
    await el('zo-control').waitFor();
    await off();
    await el('btn-sts-run-isolated-sim').tap();
    assert.equal(await el('zo-fix').getAttribute('data-state'),'demo');
    await off();
    await el('zo-file').setInputFiles({name:'fake.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(initial))});
    await p.locator('#zo-control[data-mode="file"]').waitFor();
    await off();
    assert.equal(calls,0);
    await pass('Initial, demo and file views expose no server refresh shortcut');

    await refresh(0,initial,{action:sync});
    assert(await button.isVisible()&&await button.isEnabled());
    assert.deepEqual(await plates(),['QAFIX 7411','QAFIX 7422']);
    assert.match(await summary(),/2 من 2/);
    assert.match(await summary(),/12:00:00/);
    assert.match(await el('zo-next').innerText(),/تحديث يدوي/);
    await pass('Only a successful server read reveals the map shortcut, count and Riyadh fetch time');
    for(const width of [320,360,390,430,768,1280]){
      await p.setViewportSize({width,height:844});
      await button.tap({trial:true});
      assert(await bar.evaluate(node=>node.scrollWidth<=node.clientWidth+1));
      assert(await button.evaluate(node=>{
        const r=node.getBoundingClientRect();
        return r.left>=-1&&r.right<=innerWidth+1&&r.height>=40;
      }),'Clipped action at '+width+'px');
    }
    await p.setViewportSize({width:390,height:844});
    await pass('Refresh is reachable across six viewport widths');

    await el('zo-filter').selectOption('moving');
    await el('zo-find').fill('7411');
    await el('zo-follow').tap();
    await el('zo-plus').tap();
    const zoomed=Number(await svg.getAttribute('data-sy'));
    assert.deepEqual(await plates(),['QAFIX 7411']);
    assert.equal(await el('zo-follow').getAttribute('aria-pressed'),'true');
    await refresh(20,fresh,{during:async()=>{
      assert(await button.isDisabled()&&await sync.isDisabled());
      assert.equal(await button.getAttribute('aria-busy'),'true');
      assert.equal(await el('zo-map-summary').getAttribute('data-state'),'pending');
      assert.deepEqual(await plates(),['QAFIX 7411']);
      // Bypass the Playwright actionability wait, as a second simultaneous input would.
      await button.dispatchEvent('click');
      await sync.dispatchEvent('click');
    }});
    assert(await button.isEnabled());
    await pass('Concurrent presses of both controls cause one scoped GET with no-store');
    assert.equal(await el('zo-find').inputValue(),'');
    assert.equal(await el('zo-filter').inputValue(),'all');
    assert.equal(await el('zo-follow').getAttribute('aria-pressed'),'false');
    assert(Number(await svg.getAttribute('data-sy'))<zoomed);
    assert.deepEqual(await plates(),['QAFIX 7411','QAFIX 7433','QAFIX 7444']);
    assert.equal(await p.locator('[data-zo-row]').count(),fresh.length);
    assert.equal(await button.getAttribute('aria-busy'),'false');
    assert.equal(await el('zo-map-summary').getAttribute('data-state'),'ready');
    assert.match(await summary(),/3 من 5/);
    assert.match(await summary(),/12:00:20/);
    assert(await markers.evaluateAll(nodes=>nodes.every(m=>{
      const v=m.ownerSVGElement.viewBox.baseVal,t=m.transform.baseVal.consolidate().matrix;
      return t.e>0&&t.f>0&&t.e<v.width&&t.f<v.height;
    })));
    await pass('Success resets filters, focus and zoom, fits valid coordinates and removes missing vehicles');

    await el('zo-find').fill('999999');
    assert.equal(await markers.count(),0);
    assert(await button.isVisible());
    await refresh(40,fresh);
    assert.equal(await markers.count(),3);
    assert.equal(await el('zo-find').inputValue(),'');
    await pass('Refresh remains usable after a search with no results');
    await el('zo-filter').selectOption('moving');
    await el('zo-find').fill('7411');
    await el('zo-plus').tap();
    const last=await plates(),previous=await summary(),scale=await svg.getAttribute('data-sy');
    await refresh(60,[],{status:502});
    assert.deepEqual(await plates(),last);
    assert.equal(await el('zo-find').inputValue(),'7411');
    assert.equal(await el('zo-filter').inputValue(),'moving');
    assert.equal(await svg.getAttribute('data-sy'),scale);
    assert.equal(await el('zo-fix').getAttribute('data-state'),'error');
    assert.equal(await el('zo-map-summary').getAttribute('data-state'),'error');
    assert.match(await summary(),/تعذّ?ر التحديث/);
    assert.match(await summary(),/12:00:40/);
    assert.notEqual(await summary(),previous);
    assert(await button.isEnabled());
    await pass('A temporary outage preserves the previous map with a visible failure warning');

    await refresh(80,[sample(7477,78,null,null)]);
    assert.equal(await markers.count(),0);
    assert(await button.isVisible());
    assert.match(await summary(),/0 من 1/);
    assert.doesNotMatch(await summary(),/تعذّ?ر التحديث/);
    await refresh(100,[sample(7477,98,24.56,46.97)]);
    assert.deepEqual(await plates(),['QAFIX 7477']);
    await pass('Recovery through a snapshot without coordinates leaves the retry action usable');
    await refresh(110,[sample(7477,97,24.32,46.24)]);
    assert.equal(await el('zo-map-summary').getAttribute('data-state'),'error');
    assert.match(await summary(),/12:01:40/);
    assert.equal(Number(await svg.getAttribute('data-cy')),24.56);
    await pass('An older GPS fix cannot overwrite the last map or the last accepted server time');
    await refresh(120,[],{status:401});
    await off();
    assert(!await el('zo-view').isVisible());
    assert.equal(await markers.count(),0);
    assert.equal(await p.locator('[data-zo-history]').count(),0);
    assert.doesNotMatch(await el('sts-telematics-hub-card').textContent(),/QAFIX/);
    assert.doesNotMatch(await p.evaluate(()=>JSON.stringify([localStorage,sessionStorage])),/QAFIX|24\.1675|46\.972/);
    await pass('A denied session clears map, history and action without persisting any fix');

    await refresh(140,[sample(7499,139,25,45)],{action:sync});
    await refresh(160,[]);
    await off();
    assert.equal(await markers.count(),0);
    await pass('An empty server response removes the previous map and refresh shortcut');

    await refresh(180,[sample(7499,179,25,45)],{action:sync});
    await p.clock.setFixedTime(new Date(iso(200)));
    const gate=Promise.withResolvers();
    replies.push({seconds:200,vehicles:[sample(7499,198,25.1,45.1)],status:200,hold:gate.promise});
    const abort=p.waitForEvent('requestfailed',req=>req.url()===feed);
    await Promise.all([p.waitForRequest(feed),button.tap()]);
    try{await el('zo-clear').tap()}finally{gate.resolve()}
    await abort;
    await off();
    assert.equal(await markers.count(),0);
    assert.doesNotMatch(await el('sts-telematics-hub-card').textContent(),/QAFIX/);
    await pass('Closing the view aborts the outstanding refresh and prevents a late redraw');
    console.log(checks+' simulated refresh checks passed');
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
