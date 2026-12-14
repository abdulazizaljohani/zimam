'use strict';
// node qa/operations.cjs [index.html]
// Isolated Chromium, intercepted HTTPS requests and synthetic transcripts.
// No microphone, provider credentials, real vehicles, map tiles or accounting data.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { chromium } = require('playwright');
const src = fs.readFileSync(process.argv[2] || 'index.html', 'utf8');
const anchor = '      // Wire Command Palette Listeners';
assert.equal(src.split(anchor).length, 2);
assert(src.includes('zFleetOps'), 'Expected integrated fleet controls');
const html = src.replace(anchor, 'window.__ops=(fn,arg)=>eval("("+fn+")")(arg);\n'+anchor);
const origin = 'https://zimam.test', url = origin+'/zimam/?v=9.0&ota=6ba90632';
const snapshot = origin+'/api/telematics/snapshot';
const now = Date.parse('2026-12-13T10:00:00Z');
const ago = secs => new Date(now-secs*1000).toISOString();
const ascii = s => s.replace(/[٠-٩۰-۹]/g,c=>String(c.charCodeAt(0)&15)).replace(/[٬,]/g,'').replace(/٫/g,'.');
const point = {plate:'QAOPS 8321',observedAt:ago(90),distanceKm:220,consumedLiters:89,
  fuelLiters:204,tankCapacityLiters:400,speedKph:45,engineOn:true,lat:23.4,lng:44.7};

(async()=>{
  const browser = await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||
    (fs.existsSync('/usr/bin/chromium')?'/usr/bin/chromium':undefined),
    args:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND']});
  try {
    const p = await browser.newPage({locale:'ar-SA',timezoneId:'Asia/Riyadh',hasTouch:true,isMobile:true,
      serviceWorkers:'block',viewport:{width:390,height:844}});
    const errors=[],net=[],calls=[],queue=[];
    p.on('pageerror',e=>errors.push(e.message));
    p.setDefaultTimeout(5000);
    await p.clock.install({time:new Date(now)});
    await p.clock.setFixedTime(new Date(now));
    await p.addInitScript(endpoint=>{
      // Count attempts before browser scheduling, including any that abort before routing.
      const fetch=window.fetch.bind(window);
      window.snapshotAttempts=0;
      window.fetch=(input,init)=>{
        if(new URL(input instanceof Request?input.url:input,location.href).href===endpoint)window.snapshotAttempts++;
        return fetch(input,init);
      };
      window.audioAttempts=0;
      Object.defineProperty(navigator,'mediaDevices',{value:{
        getUserMedia(){window.audioAttempts++;throw Error('No microphone in offline checks')}
      }});
      window.confirm=()=>true;
      window.webkitSpeechRecognition=window.SpeechRecognition=class {
        start(){window.audioAttempts++;window.testRecognizer=this;this.onstart?.()}
        stop(){}
        abort(){}
      };
    },snapshot);
    await p.context().routeWebSocket('**/*',ws=>{errors.push('Unexpected socket');ws.close()});
    await p.context().route('**/*',async r=>{
      const req=r.request();
      if(req.url()===url)return r.fulfill({contentType:'text/html; charset=utf-8',body:html});
      if(req.url()!==snapshot){
        if(['xhr','fetch','websocket','eventsource'].includes(req.resourceType())||/sactracking/i.test(req.url()))net.push(req.url());
        return r.abort();
      }
      const hdr=req.headers();
      calls.push([req.method(),hdr['x-zimam-company'],req.postData(),hdr.authorization,hdr.referer]);
      const options=queue.shift();
      if(!options){errors.push('Unscheduled tracking request');return r.abort()}
      const {wait,fetchedAt=ago(0),companyId=hdr['x-zimam-company'],vehicles=[point],status=200,code,plain}=options;
      if(wait)await wait;
      const body=plain||JSON.stringify({ok:status===200,companyId,fetchedAt,vehicles,code});
      try {await r.fulfill({contentType:plain?'text/html':'application/json',status,body})}
      catch(e){if(!wait)errors.push(e.message)}
    });
    await p.goto(url,{timeout:45000});
    const run=(fn,arg)=>p.evaluate(([code,arg])=>window.__ops(code,arg),[String(fn),arg]);
    const loc=sel=>p.locator(sel);
    const txt=async sel=>ascii(await loc(sel).innerText());
    const mode=state=>loc('#zo-control[data-mode="'+state+'"]').waitFor({state:'attached'});
    const meter=()=>txt('#sts-conn-diag-box');
    const receipt=async(text,voice=true)=>{
      const result=await run(([q,v])=>processDheebanUserCommand(q,null,v),[text,voice]);
      assert(result?.spokenReply, 'Missing command reply for '+text);
      return ascii(result.spokenReply);
    };
    const list='#zo-list button[data-zo-row]',sync='#btn-sts-sync-live';
    const noData=async()=>{
      assert.equal(await loc('#zo-view').isVisible(),false);
      assert.equal((await loc('#zo-list,#zo-map,#zo-rollup,#zo-detail,#zo-count').allTextContents()).join('').trim(),'');
      assert.equal(await loc('#zo-find').inputValue(),'');
      assert.equal(await loc('#zo-auto,#zo-poll,#zt-start').count(),0);
    };
    const refresh=async(options={},state='live',trigger=()=>loc(sync).click())=>{
      const before=calls.length;
      queue.push(options);
      await Promise.all([p.waitForResponse(snapshot),trigger()]);
      await loc(sync+':enabled').waitFor();
      await mode(state);
      assert.equal(queue.length,0);
      assert.equal(calls.length,before+1);
      assert.equal(await p.evaluate(()=>window.snapshotAttempts),before+1);
    };
    const quiet=async action=>{
      const before=calls.length;
      if(action)await action();
      // A local age display can update. Timer ticks cannot request fresh locations.
      await p.clock.fastForward(60001);
      await p.clock.fastForward(60001);
      assert.equal(await p.evaluate(()=>window.snapshotAttempts),before);
      assert.equal(calls.length,before);
    };
    const upload=async(body,state='file',ext='json')=>{
      const file={name:'qa.'+ext,mimeType:ext==='csv'?'text/csv':'application/json',
        buffer:Buffer.from(ext==='csv'?body:JSON.stringify(body))};
      await loc('#zo-file').setInputFiles(file);
      await mode(state);
      await loc(sync+':enabled').waitFor();
      assert.equal(await loc('#zo-file').inputValue(),'');
    };
    let count=0;
    const pass=label=>{assert.deepEqual(errors,[]);console.log('PASS',++count,label)};
    const company=await run(()=>{
      window.owner=authSession;
      const records=()=>JSON.stringify([db.trucks,db.trips,db.dieselLogs,db.dieselPayments,
        db.gpsFuelLogs,db.journalEntries,db.driverAdvances,db.employees,db.expenses]);
      const before=records();
      window.unmodified=()=>records()===before;
      window.spoken=[];
      speakAssistantReply=async(msg)=>window.spoken.push(msg);
      return String(db.id);
    });
    await quiet();
    assert.equal(calls.length,0);
    assert.equal(await loc('#zo-auto,#zo-poll,#zt-start').count(),0);
    assert.equal(await p.evaluate(()=>window.audioAttempts),0);
    await loc('#dheeban-emblem-wrap').tap();
    await p.waitForFunction(()=>window.testRecognizer);
    await p.evaluate(()=>{
      const rec=window.testRecognizer;
      if(rec.lang!=='ar-SA')throw Error('Expected an Arabic recognizer');
      rec.onresult({resultIndex:0,results:[Object.assign([{transcript:'جرب التتبع'}],{isFinal:true})]});
      rec.onend();rec.onend();
    });
    await mode('demo');
    await loc('#zo-view').waitFor();
    assert.equal(await loc(list).count(),3);
    assert.equal(await loc('#zo-map svg g').count(),3);
    assert.match(await txt('#zo-rollup'),/197 لتر/);
    assert.match(await txt('#zo-rollup'),/528 كم/);
    assert.equal(calls.length,0);
    pass('Synthetic Arabic mic command opens the local three-vehicle demo');
    assert.match(await receipt('وين الشاحنة ١٢٣٤'),/متحركة.*112 لتر/);
    assert.equal(await loc('#zo-find').inputValue(),'1234');
    assert.equal(await loc(list).count(),1);
    assert.match(await txt('#zo-detail'),/140 لتر.*28 لتر/);
    assert.match(await txt('#zo-detail'),/26\.35600.*43\.96300/);
    assert.match(await txt('#zo-detail'),/215 لتر/);
    pass('Arabic plate lookup distinguishes measured consumption, fill, delta and tank');
    assert.match(await receipt('تنبيهات التتبع'),/2 مركبات/);
    assert.equal(await loc('#zo-filter').inputValue(),'flagged');
    assert.equal(await loc(list).count(),2);
    await loc(list).filter({hasText:'3021'}).click();
    assert.match(await txt('#zo-detail'),/قراءة قديمة/);
    assert.match(await receipt('كم استهلاك الأسطول اليوم'),/197 لتر.*2 مركبات/);
    assert.equal(await loc(list).count(),3);
    assert.match(ascii(await p.evaluate(()=>window.spoken.at(-1))),/197 لتر/);
    pass('Alerts, stale selection and daily consumption use measured coverage');
    await loc('#zo-map svg g').filter({hasText:'1234'}).locator('circle').last().click();
    assert.match(await txt('#zo-detail'),/1234/);
    pass('Point selection reveals the corresponding truck without a map service');
    assert.match(await receipt('وش يحتاج تعبئة؟'),/5678/);
    assert.equal(await loc('#zo-filter').inputValue(),'low');
    assert.equal(await loc(list).count(),1);
    assert.match(await receipt('مين أكثر انتظار؟'),/5678.*2.1 ساعة/);
    assert.equal(await loc('#zo-filter').inputValue(),'long');
    assert.match(await receipt('أعلى معدل استهلاك'),/5678.*55.2 لتر/);
    pass('Arabic low tank, long idle and consumption rate rankings use fresh metrics');
    await loc('#zo-clear').click();
    await noData();
    await run(()=>{
      const input=document.getElementById('dheeban-text-in');
      input.value='جرب التتبع';
      input.dispatchEvent(new Event('input',{bubbles:true}));
      input.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}));
    });
    await mode('demo');
    assert.equal(await loc(list).count(),3);
    assert.equal(await run(()=>window.unmodified()),true);
    pass('Original typed composer opens the same demo without posting');
    await upload('plate,observedAt,consumedLiters,speedKph,engineOn\nQAOPS ٤٢٣١,'+ago(10)+',٧٧,0,false','file','csv');
    assert.equal(await loc(list).count(),1);
    assert.match(await txt('#zo-detail'),/متوقفة/);
    assert.match(await receipt('كم استهلاك الأسطول اليوم',false),/من الملف.*77 لتر/);
    assert.equal(calls.length,0);
    pass('Local Arabic CSV replaces the demo and does not contact the relay');
    await upload([point,{...point,speedKph:61},{...point,plate:'QANEXT 8321',observedAt:ago(86400)}]);
    assert.match(await txt('#zo-list'),/قراءات متعارضة/);
    assert.match(await txt('#zo-list'),/قراءة قديمة/);
    assert.match(await receipt('وين الشاحنة ٨٣٢١'),/أكثر من تطابق/);
    assert.match(await receipt('كم استهلاك الأسطول اليوم'),/لم يرد قياس/);
    pass('Conflict and yesterday are excluded from totals, numeric ambiguity requires a plate');
    assert.match(await receipt('مين أكثر انتظار'),/لا توجد قياسات حديثة/);
    pass('Stale and conflicting readings never lead an idle ranking');
    await upload({companyId:'wrong',vehicles:[point]},'error');
    assert.match(await meter(),/شركة/);
    await noData();
    pass('Foreign-company file rejected atomically');
    await refresh({},'live',()=>receipt('حدث التتبع'));
    assert.match(await txt('#zo-detail'),/QAOPS 8321/);
    assert.match(await txt('#zo-rollup'),/89 لتر/);
    assert.deepEqual(calls[0],['GET',company,null,undefined,undefined]);
    pass('Voice refresh sends only a scoped, same-origin GET');
    await refresh({fetchedAt:'2026-12-13T13:00:00'},'error');
    assert.match(await meter(),/مطابقة/);
    pass('Reject fetchedAt with missing time zone');
    await refresh({vehicles:[{...point,observedAt:ago(95),consumedLiters:68}]},'error');
    assert.match(await meter(),/أقدم/);
    assert.match(await txt('#zo-rollup'),/89 لتر/);
    assert.match(await receipt('كم استهلاك الأسطول اليوم'),/تعذر التحديث.*89 لتر/);
    pass('Out-of-order live point preserves the previous reading and warns in speech');
    await refresh({vehicles:[{...point,consumedLiters:123}]},'error');
    assert.match(await meter(),/مطابقة/);
    assert.match(await txt('#zo-rollup'),/89 لتر/);
    pass('Conflicting values for the same time across two updates do not overwrite the display');
    await refresh({vehicles:[point,point]},'error');
    assert.match(await meter(),/مطابقة/);
    assert.equal(await loc(list).count(),1);
    await refresh({fetchedAt:ago(360)},'error');
    assert.match(await meter(),/مطابقة/);
    await refresh({vehicles:[{...point,companyId:'wrong'}]},'error');
    assert.match(await meter(),/مطابقة|صلاحية/);
    pass('Live duplicate, expired envelope and nested scope mismatch rejected');
    await refresh({companyId:'wrong'},'error');
    await noData();
    await refresh({plain:'<html>not a relay</html>'},'error');
    await noData();
    assert.match(await meter(),/خادم ربط/);
    await refresh({vehicles:[]},'empty');
    await noData();
    pass('Wrong envelope company, missing API and empty scope clear the display');
    await refresh();
    await quiet();
    await refresh({vehicles:[{...point,observedAt:ago(30),consumedLiters:96}]});
    assert.match(await txt('#zo-rollup'),/96 لتر/);
    const visibility=hidden=>p.evaluate(hidden=>{
      Object.defineProperty(document,'hidden',{value:hidden,configurable:true});
      document.dispatchEvent(new Event('visibilitychange'));
    },hidden);
    await quiet(()=>visibility(true));
    await quiet(()=>visibility(false));
    assert.match(await txt('#zo-rollup'),/96 لتر/);
    await refresh({vehicles:[{...point,observedAt:ago(20),consumedLiters:97}]});
    assert.match(await txt('#zo-rollup'),/97 لتر/);
    pass('Launch, minute ticks and visibility changes fetch nothing until a deliberate refresh');
    await refresh({status:429,code:'rate_limited'},'error');
    assert.match(await meter(),/حدّ الطلبات/);
    await quiet();
    assert.equal(await loc(sync).isEnabled(),true);
    pass('A rate-limited manual read reports 429 without retrying automatically');
    await refresh({status:401},'error');
    await noData();
    assert.match(await meter(),/صلاحية/);
    pass('Expired server session drops cached locations');
    await refresh();
    await run(()=>{saasStore.activeTenantId='qa-other';zFleetOps.check()});
    await noData();
    assert.equal(await loc('#zo-denied').isVisible(),true);
    await run(()=>{saasStore.activeTenantId=db.id;zFleetOps.check()});
    await noData();
    pass('Changing company purges the old result even after restoring access');
    let release;
    queue.push({wait:new Promise(resolve=>{release=resolve})});
    const done=p.waitForEvent('requestfailed',req=>req.url()===snapshot);
    await Promise.all([p.waitForRequest(snapshot),loc(sync).click()]);
    await run(()=>{
      authSession={role:'driver',tenantId:db.id,userName:'qa-driver',allowedStations:['driver_portal']};
      zFleetOps.check();
    });
    release();await done;
    await noData();
    assert.equal(await loc('#zo-control').isVisible(),false);
    assert.match(await receipt('جرب التتبع'),/المخوّل|المخول/);
    await run(()=>{authSession=window.owner;zFleetOps.check()});
    await noData();
    pass('Role downgrade aborts an in-flight manual request and blocks spoken access');
    await refresh();
    await run(()=>{
      authSession={role:'company_admin',tenantId:db.id,userName:'qa-fleet-restricted',
        allowedStations:['board','hrgov','scan','invoicing']};
      zFleetOps.check();
    });
    await noData();
    assert.equal(await loc('#zo-manual').isVisible(),false);
    assert.match(await receipt('حدث التتبع'),/المخوّل|المخول/);
    await run(()=>{authSession=window.owner;zFleetOps.check()});
    pass('A company admin without fleet access cannot refresh or open the manual ledger');
    await quiet(()=>run(()=>returnToHomeView(true)));
    const beforeAudio=await p.evaluate(()=>window.audioAttempts);
    const prior=calls.length;
    queue.push({});
    await Promise.all([p.waitForResponse(snapshot),loc('#zt-home').tap()]);
    await mode('live');
    assert.equal(calls.length,prior+1);assert.equal(queue.length,0);
    assert.equal(await p.evaluate(()=>document.body.dataset.activeView),'home');
    assert.equal(await loc('#zl-modal').isVisible(),false);
    await loc('#zh-readings').getByText('QAOPS 8321',{exact:true}).waitFor({state:'visible'});
    assert.match(await loc('#zh-readings').innerText(),/QAOPS 8321/);
    await quiet();
    assert.match(await txt('#zo-detail'),/QAOPS 8321/);
    assert.equal(await p.evaluate(()=>window.audioAttempts),beforeAudio);
    assert.equal(p.url(),url);
    assert.equal(p.context().pages().length,1);
    pass('Home refresh beside the microphone sends one scoped GET without starting audio');
    await p.evaluate(()=>dispatchEvent(new Event('pagehide')));
    await noData();
    assert.equal(await run(()=>window.unmodified()),true);
    assert.equal(await run(()=>[localStorage,sessionStorage,db].every(obj=>!/QAOPS|QANEXT/.test(JSON.stringify(obj)))),true);
    assert.deepEqual(net,[]);
    for(const call of calls)assert.deepEqual(call,['GET',company,null,undefined,undefined]);
    assert.equal(queue.length,0);
    pass('Page exit clears telemetry, ledgers unchanged, no storage or provider requests');
    console.log(count+' integrated fleet checks passed');
  } finally {await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
