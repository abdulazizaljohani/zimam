'use strict';
// node qa/map-watch.cjs [index.html]
// Logic only. A fresh headless context, synthetic fixes and simulated Saudi
// speech. No account, GPS, shared browser, live network, device or microphone.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const {createHash} = require('node:crypto');
const { chromium } = require('playwright');
const source = fs.readFileSync(process.argv[2] || 'index.html', 'utf8');
const app = 'https://zimam.test/zimam/';
const endpoint = new URL('/api/telematics/snapshot', app).href;
const epoch = Date.parse('2026-12-13T09:00:00Z');
const iso = seconds => new Date(epoch + seconds * 1000).toISOString();
const sample = {plate:'QAMAP 8392', lat:24.71364, lng:46.67532, speedKph:25, engineOn:true};
const point = (seconds, props = {}) => ({...sample,observedAt:iso(seconds),...props});
// Construct the previous version's exact opt-in key for this synthetic operator.
const actor = {tenantId:'tenant_zimam_01',role:'company_admin',userName:'qa-scope',allowedStations:['board','fleet']};
const oldSetting = 'zimam.map.start.v1.' + createHash('sha256').update(JSON.stringify([
  new URL(app).pathname,actor.tenantId,actor.tenantId,actor.userName,actor.role
])).digest('hex');

(async () => {
  const browser = await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH ||
    (fs.existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined),
    args:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND']});
  try {
    const context = await browser.newContext({locale:'ar-SA',timezoneId:'Asia/Riyadh',hasTouch:true,
      isMobile:true,viewport:{width:390,height:844},serviceWorkers:'block',permissions:[]});
    context.setDefaultTimeout(8500);
    const errors = [], queue = [];
    let count = 0, calls = 0, company;
    const pass = label => {
      assert.deepEqual(errors,[]);
      assert.equal(queue.length,0);
      console.log('PASS',++count,label);
    };
    context.on('page', page => page.on('pageerror', e => errors.push(e.message)));
    await context.routeWebSocket('**/*', socket => {errors.push('Unexpected socket');socket.close()});
    await context.route('**/*', async route => {
      const req = route.request(), url = req.url();
      if (url === app && req.method() === 'GET')
        return route.fulfill({contentType:'text/html; charset=utf-8',body:source});
      if (url !== endpoint) {
        // Also block static assets. Any extra data call or network tile fails the run.
        if (['document','fetch','xhr','eventsource','image'].includes(req.resourceType()) ||
            req.method() !== 'GET' || /sactracking|QAMAP|24\.71364|46\.67532/i.test(url))
          errors.push('Unexpected network request of type ' + req.resourceType());
        return route.abort();
      }
      const headers = await req.allHeaders();
      if (company === undefined) company = headers['x-zimam-company'];
      if (!company || company !== headers['x-zimam-company'] || req.method() !== 'GET' || req.postData() ||
          headers.authorization || headers.cookie || headers.referer || headers['api-key'] || headers['x-api-key'])
        errors.push('Unexpected snapshot scope, credential or payload');
      calls++;
      const next = queue.shift();
      if (!next) {errors.push('Unscheduled snapshot');return route.abort()}
      const {status, rows, seconds} = next;
      return route.fulfill({status,json:status === 200 ?
        {ok:true,companyId:company,fetchedAt:iso(seconds),vehicles:rows} :
        {ok:false,code:status === 401 ? 'forbidden' : 'upstream'}});
    });
    const p = await context.newPage();
    const el = id => p.locator('#' + id);
    const points = p.locator('#zo-map svg g[data-zo-point]');
    const trail = p.locator('#zo-map [data-zo-history]');
    await p.clock.install({time:new Date(epoch-36000)});
    await p.addInitScript(({actor,oldSetting}) => {
      localStorage.setItem('zimam_auth_session_v85',JSON.stringify(actor));
      localStorage.setItem(oldSetting,'1');
      window.confirm = message => /بدء الاستماع/.test(message);
      window.SpeechRecognition = window.webkitSpeechRecognition = class {
        start(){window.testRecognizer=this;this.onstart?.()}
        stop(){} abort(){}
      };
    },{actor,oldSetting});
    const sync = () => el('btn-sts-sync-live').tap();
    const mapTap = () => el('zo-map-refresh').tap();
    const manualOnly = async () => {
      assert.equal(await p.locator('#zo-auto,#zo-poll').count(),0);
      assert.equal(context.pages().length,1);
      assert.equal(p.url(),app);
    };
    // Run all due timers without replacing any app callback. Device time and
    // time elapsed in the browser can progress independently of server replies.
    const idle = async (seconds,elapsedMs) => {
      const before=calls;
      await p.clock.setFixedTime(new Date(iso(seconds)));
      await p.clock.fastForward(elapsedMs);
      await p.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
      assert.equal(calls,before,'Elapsed time or page visibility must not initiate a request');
      await manualOnly();
    };
    const hidden = value => p.evaluate(v => {
      Object.defineProperty(document,'hidden',{value:v,configurable:true});
      document.dispatchEvent(new Event('visibilitychange'));
    }, value);
    const refresh = async (seconds, rows, expected, trigger=mapTap, status=200) => {
      await p.clock.setFixedTime(new Date(epoch+seconds*1000));
      const before = calls;
      queue.push({seconds,rows,status});
      await Promise.all([p.waitForResponse(endpoint),trigger()]);
      await p.locator('#btn-sts-sync-live:enabled').waitFor({state:'attached'});
      assert.equal(calls,before+1);
      if (expected) {
        assert.equal(await el('zo-fix').getAttribute('data-state'),expected);
        assert.match(await el('zo-next').textContent(),/تحديث يدوي/);
      }
    };
    const cleared = async () => {
      assert.equal(await points.count(),0);
      assert.equal(await trail.count(),0);
      await manualOnly();
      assert(!await el('zo-view').isVisible());
      assert.doesNotMatch(await el('sts-telematics-hub-card').textContent(),/QAMAP|24\.71364|46\.67532/);
    };
    await p.goto(app,{timeout:45000});
    await el('dheeban-emblem-wrap').waitFor();
    await idle(-30,6000);
    assert.equal(calls,0);
    assert(!await el('zt-dialog').isVisible());
    assert(!await el('zo-view').isVisible());
    pass('A previous account-specific startup preference cannot open the provider or fetch a snapshot');
    await el('dheeban-emblem-wrap').tap();
    await p.waitForFunction(()=>window.testRecognizer);
    await p.evaluate(() => {
      const rec = window.testRecognizer;
      if (rec.lang !== 'ar-SA') throw Error('Expected Saudi Arabic');
      rec.onresult({resultIndex:0,results:[Object.assign([{transcript:'خريطة التتبع'}],{isFinal:true})]});
      rec.onend();
    });
    await el('zo-control').waitFor();
    assert.equal(calls,0);
    await cleared();
    pass('Spoken map request opens the fleet panel without activation or fake positions');

    await el('btn-sts-run-isolated-sim').click();
    assert.equal(await el('zo-fix').getAttribute('data-state'),'demo');
    await el('zo-file').setInputFiles({name:'sample.json',mimeType:'application/json',
      buffer:Buffer.from(JSON.stringify([point(-5)]))});
    await p.locator('#zo-control[data-mode="file"]').waitFor();
    assert.equal(await el('zo-fix').getAttribute('data-state'),'file');
    assert.equal(calls,0);
    assert.equal(await trail.count(),0);
    pass('Neither the demo nor a recent local file is presented as a live source');

    await el('zo-clear').click();
    assert.equal(calls,0);
    const first = point(-5);
    await refresh(0,[first],'first',sync);
    assert.equal(await points.count(),1);
    assert.match(await points.locator('title').textContent(),/QAMAP/);
    assert.equal(await trail.count(),0);
    pass('An initial observation is a single fix, without fabricated history');

    await p.waitForFunction(()=>{
      const map=document.getElementById('zo-map-bar').getBoundingClientRect();
      const layer=document.querySelector('#zo-map svg').getBoundingClientRect();
      return map.top>=55&&map.top<=110&&layer.bottom<innerHeight;
    });
    pass('The first authorized synthetic position brings the map and status into the phone viewport');
    await el('zo-control').evaluate(n=>n.scrollIntoView({block:'start',behavior:'instant'}));
    const beforeIdle=await el('zo-control').evaluate(n=>n.getBoundingClientRect().top);
    const initialAge=await el('zo-age').textContent();
    const initialSummary=await el('zo-map-summary').innerText();
    await idle(10,10000);
    assert.notEqual(await el('zo-age').textContent(),initialAge);
    assert.equal(await el('zo-map-summary').innerText(),initialSummary);
    assert.equal(await el('zo-fix').getAttribute('data-state'),'first');
    assert(Math.abs((await el('zo-control').evaluate(n=>n.getBoundingClientRect().top))-beforeIdle)<3);
    pass('Only the local age advances while the operator remains at the controls');
    await refresh(15,[first],'repeat');
    assert.equal(await trail.count(),0);
    assert.equal(await points.count(),1);
    pass('A newer server fetch timestamp cannot turn a repeated observation into a fresh fix');
    const subsequent = point(27,{lat:24.71415});
    await refresh(30,[subsequent],'new');
    assert.equal(await points.count(),1);
    assert((await trail.count()) > 0);
    pass('A strictly newer observation updates the position and preserves measured history');
    const historyCount = await trail.count();
    await refresh(45,[subsequent],'repeat');
    assert.equal(await trail.count(),historyCount);
    pass('Repeated observations never manufacture more route points');

    const svg = p.locator('#zo-map svg');
    const scale = async () => Number(await svg.getAttribute('data-sy'));
    const fitted = await scale();
    assert(fitted > 0);
    assert(Math.abs(+await svg.getAttribute('data-cy') - subsequent.lat) < 1e-6);
    assert(Math.abs(+await svg.getAttribute('data-cx') - subsequent.lng) < 1e-6);
    await el('zo-plus').click();
    const closer = await scale();
    assert(closer > fitted);
    await el('zo-minus').click();
    assert(await scale() < closer);
    await el('zo-follow').click();
    assert.equal(await el('zo-follow').getAttribute('aria-pressed'),'true');
    await el('zo-fit').click();
    assert.equal(await el('zo-follow').getAttribute('aria-pressed'),'false');
    assert.equal(await scale(),fitted);
    assert.equal(await points.count(),1);
    for (const width of [320,390,768,1280]) {
      await p.setViewportSize({width,height:844});
      assert(await el('zo-map').evaluate(m=>m.clientWidth>0 && m.scrollWidth<=m.clientWidth+1));
    }
    assert.equal(calls,4);
    await p.setViewportSize({width:390,height:844});
    pass('Local map controls retain the fix and fit four widths without requesting tiles');

    const stationary = {...subsequent,observedAt:iso(57),speedKph:0};
    await refresh(60,[stationary],'new');
    assert.match(await el('zo-fix').textContent(),/نفس الإحداثيات/);
    assert.equal(await points.count(),1);
    pass('A new device fix at an unchanged position is not described as movement');
    await refresh(150,[stationary],'late');
    await refresh(960,[stationary],'stale');
    pass('A repeated fix is delayed after 90s and stale after 15min regardless of fetch time');
    await refresh(975,[point(974,{lat:null,lng:null})],'none');
    assert.equal(await points.count(),0);
    assert.equal(await trail.count(),0);
    await refresh(990,[point(989,{lat:0,lng:0})],'none');
    assert.equal(await points.count(),0);
    pass('Missing coordinates and null-island placeholders do not place trucks on the map');
    await refresh(1005,[point(1004)],'first');
    await refresh(1020,[],'error',mapTap,502);
    pass('Recovered coordinates restart proof and an upstream failure cannot claim a new fix');
    await idle(1030,10000);
    assert.equal(await el('zo-fix').getAttribute('data-state'),'error');
    await refresh(1035,[point(1034)],'new',sync);
    pass('Failed reads remain marked until a successful manual retry');
    const lastSummary=await el('zo-map-summary').innerText();
    const lastFix=await points.locator('title').textContent();
    const lastCalls=calls;
    await hidden(true);
    await idle(1045,10000);
    await hidden(false);
    await idle(1050,5000);
    assert.equal(calls,lastCalls);
    assert.equal(await el('zo-map-summary').innerText(),lastSummary);
    assert.equal(await points.locator('title').textContent(),lastFix);
    assert.equal(await el('zo-fix').getAttribute('data-state'),'new');
    pass('Neither backgrounding nor returning to the tab refreshes device or server observations');
    await refresh(1065,[],null,mapTap,401);
    await cleared();
    pass('Denied session clears markers, history and map actions');
    await refresh(1080,[point(1079)],'first',sync);
    await refresh(1095,[point(1110)],'future');
    assert.equal(await points.count(),0);
    assert.equal(await trail.count(),0);
    pass('A future device timestamp never proves a new observation');
    await refresh(1125,[point(1124)],'first');
    await refresh(1140,[point(1139),point(1139,{plate:'QAMAP 8491',lat:24.906})],'new');
    assert.equal(await points.count(),2);
    await points.filter({hasText:'8491'}).press('Enter');
    assert.equal(await el('zo-fix').getAttribute('data-state'),'first');
    assert.equal(await trail.count(),0);
    assert.match(await el('zo-detail').textContent(),/QAMAP 8491/);
    await points.filter({hasText:'8392'}).press('Space');
    assert.equal(await el('zo-fix').getAttribute('data-state'),'new');
    assert.equal(await trail.count(),1);
    pass('Keyboard selection shows each vehicle’s own fix history and status');
    const pausedCalls = calls;
    const lastReceived=await el('zo-map-summary').innerText();
    for (const [seconds,elapsedMs,expected] of [[1230,90000,'late'],[2040,810000,'stale']]) {
      await idle(seconds,elapsedMs);
      await p.locator('#zo-fix[data-state="'+expected+'"]').waitFor();
      assert.equal(await el('zo-map-summary').innerText(),lastReceived);
    }
    assert.equal(calls,pausedCalls);
    pass('Device positions age from recent to late and stale without any network retrieval');
    await refresh(2055,[point(2054)],'first',sync);
    await refresh(2060,[point(2054)],'repeat');
    await refresh(2065,[point(2063)],'new');
    assert.equal(await trail.count(),1);
    pass('Rapid deliberate taps distinguish repeated and new observations correctly');
    await refresh(2070,[],'error',mapTap,502);
    const failedSummary=await el('zo-map-summary').innerText();
    let previous=2070;
    for(const seconds of [2075,2085,2100,2130,2190]){
      await idle(seconds,(seconds-previous)*1000);
      previous=seconds;
      assert.equal(await el('zo-fix').getAttribute('data-state'),'error');
      assert.equal(await el('zo-map-summary').innerText(),failedSummary);
    }
    await refresh(2200,[point(2198)],'new');
    pass('A network error never starts a retry timer, and an explicit tap recovers the map');
    await p.evaluate(()=>window.dispatchEvent(new Event('pagehide')));
    await cleared();
    await idle(2260,60000);
    await cleared();
    assert.doesNotMatch(await p.evaluate(()=>JSON.stringify([localStorage,sessionStorage])),/QAMAP|24\.71364|46\.67532/);
    assert.equal(context.pages().length,1);
    pass('Page exit clears telemetry without opening providers or persisting any sample fixes');
    console.log(count+' simulated map checks passed');
  } finally {await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
