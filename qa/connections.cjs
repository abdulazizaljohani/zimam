'use strict';
// node qa/connections.cjs [index.html]
// Isolated browser + production gateway and both relay functions in memory.
// Intercept every browser route. Upstream fetch is synthetic. No live service,
// user record, credential, network socket, browser profile or phone is used.
const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const fs=require('node:fs');
const {chromium}=require('playwright');
const {createGateway,issueGrant}=require('../server/connect.cjs');

const source=fs.readFileSync(process.argv[2]||'index.html','utf8');
const hook='      // Wire Command Palette Listeners';
assert.equal(source.split(hook).length,2);
assert(source.includes('zl-modal')&&source.includes('zq-hub'),'Missing connection controls');
const html=source.replace(hook,'window.__conn=(fn,arg)=>eval("("+fn+")")(arg);\n'+hook);
const app='https://abdulazizaljohani.github.io/zimam/';
const origin=new URL(app).origin,bridge='https://bridge.invalid';
const status='/api/connect/status',q='/api/qoyod/snapshot',t='/api/telematics/snapshot';
const feed='https://fleet.invalid/vehicles';
const now=Date.parse('2026-12-13T11:00:00Z');
const iso=offset=>new Date(now+offset).toISOString();
const grant=issueGrant(now),qSecret=randomUUID(),tSecret=randomUUID();
const point={plate:'QAONLY 8421',observedAt:iso(-10000),lat:24.2,lng:44.1,
  speedKph:49,engineOn:true,consumedLiters:52,distanceKm:130};
const raw={id:201,reference:'QAONLY-901',issue_date:'2026-12-13',due_date:'2026-12-30',
  total:'312.34',due_amount:'312.34',paid_amount:'0.00',status:'unpaid',currency:'SAR'};
const ascii=s=>s.replace(/[٠-٩۰-۹]/g,c=>String(c.charCodeAt(0)&15)).replace(/[٬,]/g,'').replace(/٫/g,'.');

(async()=>{
  const browser=await chromium.launch({headless:true,
    executablePath:process.env.CHROMIUM_PATH||(fs.existsSync('/usr/bin/chromium')?'/usr/bin/chromium':undefined),
    args:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND']});
  try {
    const p=await browser.newPage({serviceWorkers:'block',locale:'ar-SA',timezoneId:'Asia/Riyadh',
      viewport:{width:390,height:844},isMobile:true,hasTouch:true});
    const errors=[],calls=[],upstream=[];
    let gateway,company,modification=null;
    p.setDefaultTimeout(9000);
    p.on('pageerror',e=>errors.push(e.name));
    await p.clock.setFixedTime(new Date(now));
    await p.addInitScript(()=>{
      window.confirm=()=>true;
      window.SpeechRecognition=window.webkitSpeechRecognition=class {
        start(){window.rec=this;this.onstart?.()}
        abort(){} stop(){}
      };
    });
    await p.route('**/*',async route=>{
      const req=route.request();
      if(req.url()===app)return route.fulfill({body:html,contentType:'text/html; charset=utf-8'});
      // Old built-in update checker. Intercept its public metadata lookup and verify
      // that pairing headers are not forwarded to it.
      if(req.url()==='https://api.github.com/repos/abdulazizaljohani/zimam/commits?per_page=1'){
        const h=await req.allHeaders();
        if(req.method()!=='GET'||h.authorization||h['x-zimam-company']||h.cookie||
            req.postData()!==null||JSON.stringify(h).includes(grant.code))errors.push('Unexpected update check headers');
        return route.abort();
      }
      const u=new URL(req.url());
      if(u.origin!==bridge||![status,q,t].includes(u.pathname)){
        if(['fetch','xhr','eventsource','websocket'].includes(req.resourceType())||
            req.method()!=='GET'||req.url().includes(grant.code)||/sactracking|qoyod/i.test(u.hostname)){
          errors.push('Unexpected request to an unapproved endpoint');
        }
        return route.abort();
      }
      const hdr=await req.allHeaders(),method=req.method();
      if(!gateway||u.search||u.hash||hdr.referer||hdr.cookie||req.postData()!==null||
          hdr['api-key']||hdr['x-api-key']||hdr['x-zimam-gateway']||hdr.origin!==origin||
          !['GET','OPTIONS'].includes(method))errors.push('Unexpected envelope');
      if(method==='GET'){
        if(hdr['x-zimam-company']!==company||hdr.authorization!=='Bearer '+grant.code)
          errors.push('Incorrect grant or company');
        calls.push(u.pathname);
      }
      const response=await gateway({method,url:u.pathname,headers:hdr});
      if(method==='GET'&&modification){
        const modify=modification;modification=null;
        await modify(response);
      }
      const serialized=JSON.stringify(response);
      if([grant.code,qSecret,tSecret,'NO_PROVIDER_METADATA'].some(v=>serialized.includes(v)))
        errors.push('Gateway leaked sensitive data');
      try{
        await route.fulfill({status:response.status,headers:response.headers,
          ...(response.body?{body:JSON.stringify(response.body)}:{})});
      }catch(e){if(!/abort|cancel|intercept|closed/i.test(e.message))errors.push('Route failed')}
    });
    const el=id=>p.locator('#'+id);
    const view=async id=>ascii(await el(id).innerText());
    const run=(fn,arg)=>p.evaluate(([s,arg])=>window.__conn(s,arg),[String(fn),arg]);
    const ask=async text=>{
      const out=await run(s=>processDheebanUserCommand(s,null,true),text);
      assert(out?.spokenReply,'Missing reply to '+text);
      return ascii(out.spokenReply);
    };
    let count=0;
    const pass=label=>{
      assert.deepEqual(errors,[]);
      console.log('PASS',++count,label);
    };
    await p.goto(app,{timeout:45000});
    company=await run(()=>{
      window.qaOwner=authSession;
      const snapshot=()=>JSON.stringify([db.clientInvoices,db.invoices,db.trips,db.trucks,db.receiptVouchers,
        db.journalEntries,db.dieselPayments,db.gpsFuelLogs,db.qoyodConfig]);
      const before=snapshot();
      window.unmodified=()=>snapshot()===before;
      window.spoken=[];
      speakAssistantReply=async s=>window.spoken.push(s);
      return String(db.id);
    });
    gateway=createGateway({
      ZIMAM_CONNECT_COMPANY:company,ZIMAM_CONNECT_ORIGIN:origin,ZIMAM_CONNECT_HASH:grant.digest,
      ZIMAM_CONNECT_EXPIRES:iso(3600000),ZIMAM_QOYOD_API_KEY:qSecret,
      ZIMAM_TRACKING_FEED_URL:feed,ZIMAM_TRACKING_BEARER:tSecret
    },{
      now:()=>now,
      fetchImpl:async (url,opts)=>{
        const h=new Headers(opts.headers);
        if(opts.method!=='GET'||opts.body||opts.redirect!=='error'||opts.credentials!=='omit'||
            JSON.stringify(opts).includes(grant.code)||h.has('cookie')||h.has('x-zimam-company'))
          errors.push('Sensitive upstream envelope');
        if(url===feed){
          if(h.get('authorization')!=='Bearer '+tSecret||h.has('api-key'))errors.push('Tracking auth mismatch');
          upstream.push(t);
          return Response.json({companyId:company,vehicles:[{...point,driver:'NO_PROVIDER_METADATA'}]});
        }
        if(url==='https://api.qoyod.com/2.0/invoices?q%5Bs%5D=id+asc'){
          if(h.get('api-key')!==qSecret||h.has('authorization'))errors.push('Qoyod auth mismatch');
          upstream.push(q);
          return Response.json({companyId:company,invoices:[{...raw,contact:{name:'NO_PROVIDER_METADATA'}}],
            meta:{total_count:1,current_page:1,total_pages:1}});
        }
        errors.push('Unexpected upstream URL');
        return Response.json({ok:false},{status:404});
      }
    });
    const clean=async()=>{
      assert.equal(await run(()=>window.unmodified()),true);
      const persistent=await run(()=>[JSON.stringify(localStorage),JSON.stringify(sessionStorage),JSON.stringify(db),
        location.href,window.spoken.join(' ')].join('\n'));
      for(const s of [grant.code,qSecret,tSecret,'QAONLY-901','QAONLY-902','QAONLY 8421','NO_PROVIDER_METADATA'])
        assert(!persistent.includes(s),'Session leaked private data into storage, URL, speech or company');
      assert.equal(await el('zl-code').inputValue(),'');
      assert.deepEqual(errors,[]);
    };
    const waitGet=async(path,action)=>{
      const n=calls.length;
      await Promise.all([p.waitForResponse(r=>r.url()===bridge+path&&r.request().method()==='GET'),action()]);
      await p.waitForFunction(id=>!document.getElementById(id).disabled,
        path===q?'btn-qoyod-api-pull':path===t?'btn-sts-sync-live':'zl-pair');
      assert.deepEqual(calls.slice(n),[path]);
    };
    const open=async id=>{await el(id).tap();await el('zl-modal').waitFor()};
    const enter=async url=>{
      if(!await el('zl-url').isVisible())await p.locator('#zl-advanced > summary').tap();
      await el('zl-url').fill(url);
      await el('zl-code').fill(grant.code);
    };
    const pair=async()=>{
      await enter(bridge);
      await waitGet(status,()=>el('zl-pair').tap());
    };
    const staticRefresh=async()=>{
      const n=calls.length;
      await el('btn-qoyod-api-pull').tap();
      assert.equal(calls.length,n);
      assert.doesNotMatch(await view('zq-list'),/QAONLY/);
    };
    assert.equal(await p.locator('#qoyod-api-key-in,#modal-qoyod-api-key-in,#btn-qoyod-api-push').count(),0);
    assert(await run(async()=>{
      const api=window.__ZIMAM_QOYOD__;
      let attempts=0;
      const options={apiKey:'INVALID',fetchImpl:()=>{attempts++;throw Error()}};
      for(const name of ['callQoyodRestEndpoint','syncMasterDataFromQoyodApi','pushInvoicesAndJournalsToQoyodApi',
                          'syncAll19ResourcesFromQoyodApi','syncReverseToQoyodApi']){
        if(typeof api?.[name]!=='function')continue;
        const target=name==='callQoyodRestEndpoint'?'/invoices':{};
        try{if((await api[name](target,options))?.ok!==false)return false}catch{}
      }
      return !attempts;
    }));
    assert.equal(calls.length,0);
    pass('Legacy API key fields and browser-side sync or write calls are disabled');
    await el('dheeban-workspace-status-btn').tap();
    await open('zl-open-header');
    for(const width of [320,390,768,1280]){
      await p.setViewportSize({width,height:844});
      assert(await el('zl-modal').evaluate(x=>x.scrollWidth<=x.clientWidth+2&&x.getBoundingClientRect().width<=innerWidth+1));
    }
    await p.setViewportSize({width:390,height:844});
    pass('Connection dialog reachable from the original UI and fits phone and desktop widths');
    for(const host of ['http://bridge.invalid','https://bridge.invalid/path','https://bridge.invalid?redirect=x']){
      await enter(host);
      await el('zl-pair').tap();
      assert.equal(await el('zl-code').inputValue(),'');
      assert.equal(await el('zl-status').getAttribute('data-issue'),'true');
    }
    assert.deepEqual(calls,[]);
    pass('Plain HTTP, custom paths and query strings are rejected before sending a grant');
    await el('zl-url').fill(bridge);
    await el('zl-code').fill('not-a-grant');
    await el('zl-pair').tap();
    assert.equal(await el('zl-code').inputValue(),'');
    assert.deepEqual(calls,[]);
    pass('A malformed code is cleared with no outbound request');
    modification=r=>{r.body.companyId='another-company'};
    await pair();
    assert.equal(await el('zl-modal').isVisible(),true);
    assert.equal(await el('zl-disconnect').isVisible(),false);
    assert.equal(await el('zl-setup').isVisible(),true);
    assert.equal(upstream.length,0);
    pass('A different company cannot complete pairing');
    modification=r=>{r.body.expiresAt=iso(-10000)};
    await pair();
    assert.equal(await el('zl-modal').isVisible(),true);
    assert.equal(await el('zl-disconnect').isVisible(),false);
    assert.equal(await el('zl-setup').isVisible(),true);
    assert.equal(upstream.length,0);
    pass('An expired status cannot complete pairing');
    modification=r=>{r.status=403;r.body={ok:false,code:'forbidden'}};
    await pair();
    assert.equal(await el('zl-disconnect').isVisible(),false);
    assert.equal(await el('zl-setup').isVisible(),true);
    assert.equal(upstream.length,0);
    pass('Denied status does not unlock either service');
    await pair();
    await clean();
    assert.equal(await el('zl-disconnect').isVisible(),true);
    assert.equal(upstream.length,0);
    pass('Verified session uses the real in-memory gateway without provider requests or persistent secrets');
    await el('zl-q').tap();
    await el('zq-hub').waitFor();
    await waitGet(q,()=>el('btn-qoyod-api-pull').tap());
    await el('zq-list').getByText(/QAONLY-901/).first().waitFor();
    assert.deepEqual(upstream,[q]);
    await clean();
    pass('Invoice snapshot traverses Qoyod adapter and is only displayed');
    await waitGet(q,()=>ask('حدث قيود'));
    assert.match(await view('zq-list'),/QAONLY-901/);
    assert.deepEqual(upstream,[q,q]);
    await clean();
    pass('Arabic invoice refresh uses one scoped GET and never posts');
    await open('zl-open-q');
    assert.equal(await el('zl-t').isVisible(),false);assert.equal(await el('zl-login-t').isVisible(),false);
    assert.doesNotMatch(await view('zl-modal'),/التتبّع|المركبات/);
    await el('zl-close').tap();
    await ask('افتح التتبع');
    await el('sts-telematics-hub-card').waitFor();
    await waitGet(t,()=>el('btn-sts-sync-live').tap());
    await el('zo-list').getByText(/QAONLY 8421/).first().waitFor();
    assert.deepEqual(upstream,[q,q,t]);
    await clean();
    pass('Existing tracking screen uses a distinct provider credential through the same grant');
    await open('zl-open-t');
    await el('zl-disconnect').tap();
    assert(!/QAONLY/.test(await p.locator('#zq-list,#zo-list').allTextContents().then(a=>a.join(''))));
    await clean();
    pass('Explicit disconnect clears both stored-in-memory views');
    assert.equal(await el('zl-q').isVisible(),false);assert.equal(await el('zl-login-q').isVisible(),false);
    if(await el('zl-modal').isVisible())await el('zl-close').tap();
    await ask('افتح قيود');
    await staticRefresh();
    pass('Unpaired static site makes no request to either provider');
    const n=calls.length;
    await ask('جرب قيود');
    await el('zq-view').waitFor();
    const rows=()=>el('zq-list').locator('.zq-row');
    assert.equal(await rows().count(),3);
    for(const state of ['matched','difference','missing'])
      assert.equal(await el('zq-list').locator('[data-match="'+state+'"]').count(),1);
    for(const width of [320,390,768,1280]){
      await p.setViewportSize({width,height:844});
      assert(await el('zq-hub').evaluate(x=>x.scrollWidth<=x.clientWidth+2&&x.getBoundingClientRect().width<=innerWidth+1));
    }
    await p.setViewportSize({width:390,height:844});
    await ask('فروقات قيود');
    assert.equal(await rows().count(),1);
    assert.equal(await el('zq-filter').inputValue(),'difference');
    assert.equal(calls.length,n);
    await clean();
    pass('Demo and difference-only voice query are local and do not modify the ledger');
    const upload=async(body,name)=>el('zq-file').setInputFiles({name,
      mimeType:name.endsWith('.csv')?'text/csv':'application/json',buffer:Buffer.from(body)});
    await upload('معرف الفاتورة,المرجع,تاريخ الإصدار,الإجمالي,الحالة\n٣٠١,QAONLY-902,١٣/١٢/٢٠٢٦,٣٤٥٫٦٧,غير مسددة','local.csv');
    await el('zq-list').getByText(/QAONLY-902/).first().waitFor();
    assert.match(await view('zq-list'),/345\.67/);
    await el('zq-search').fill('nonexistent');
    assert.equal(await rows().count(),0);
    await el('zq-search').fill('');
    assert.equal(await rows().count(),1);
    assert.equal(await el('zq-file').inputValue(),'');
    assert.equal(calls.length,n);
    await clean();
    pass('Arabic decimal CSV and search are local and isolated from company ledgers');
    await upload(JSON.stringify({companyId:'another-company',invoices:[raw]}),'wrong.json');
    await el('zq-status').getByText(/شركة|الشركة/).waitFor();
    assert.doesNotMatch(await view('zq-list'),/QAONLY/);
    assert.equal(calls.length,n);
    await clean();
    pass('A foreign invoice file cannot leave any partial rows');
    await ask('أرسل الفواتير إلى قيود');
    await ask('أكد التنفيذ');
    assert.equal(calls.length,n);
    await clean();
    pass('A spoken reverse sync plus confirmation never sends any invoice');
    await ask('افتح قيود');
    await open('zl-open-q');
    await pair();
    await el('zl-q').tap();
    await waitGet(q,()=>el('btn-qoyod-api-pull').tap());
    await el('zq-list').getByText(/QAONLY-901/).first().waitFor();
    modification=r=>{r.body.companyId='another-company'};
    await waitGet(q,()=>el('btn-qoyod-api-pull').tap());
    assert.equal(await el('zq-view').isVisible(),false);
    assert.doesNotMatch(await view('zq-list'),/QAONLY/);
    await clean();
    pass('A wrong-company response replaces neither prior results nor any ledger');
    await waitGet(q,()=>el('btn-qoyod-api-pull').tap());
    await el('zq-list').getByText(/QAONLY-901/).first().waitFor();
    await run(()=>{authSession={...authSession,userName:'different-actor'};applyAuthRoleUi()});
    await p.waitForFunction(()=>!document.getElementById('zq-list').textContent.includes('QAONLY'));
    await ask('افتح قيود');
    await staticRefresh();
    await clean();
    pass('Changing the active user drops a valid grant and clears all previous invoices');
    await open('zl-open-q');
    await pair();
    await el('zl-q').tap();
    let release;
    const delayed=new Promise(resolve=>{release=resolve});
    modification=()=>delayed;
    const blocked=p.waitForEvent('requestfailed',req=>req.url()===bridge+q);
    await Promise.all([p.waitForRequest(req=>req.url()===bridge+q),el('btn-qoyod-api-pull').tap()]);
    await open('zl-open-q');
    await el('zl-disconnect').tap();
    try{await blocked}finally{release()}
    await el('zl-q').tap();
    await staticRefresh();
    assert.equal(await el('zq-view').isVisible(),false);
    await clean();
    pass('Disconnecting while a request is pending aborts it without retaining an invoice');
    await open('zl-open-q');
    await pair();
    await el('zl-q').tap();
    await waitGet(q,()=>el('btn-qoyod-api-pull').tap());
    await el('zq-list').getByText(/QAONLY-901/).first().waitFor();
    modification=r=>{r.status=403;r.body={ok:false,code:'forbidden'}};
    await waitGet(q,()=>el('btn-qoyod-api-pull').tap());
    assert.equal(await el('zl-entry').getAttribute('data-active'),'false');
    assert.equal(await el('zq-view').isVisible(),false);
    await staticRefresh();
    await clean();
    pass('A revoked grant removes active data and blocks the next request');
    await open('zl-open-q');
    await pair();
    await el('zl-q').tap();
    await waitGet(q,()=>el('btn-qoyod-api-pull').tap());
    await el('zq-list').getByText(/QAONLY-901/).first().waitFor();
    await p.clock.setFixedTime(new Date(now+3601000));
    await staticRefresh();
    assert.equal(await el('zl-entry').getAttribute('data-active'),'false');
    assert.equal(await el('zq-view').isVisible(),false);
    await clean();
    pass('A client clock beyond the grant lifetime clears the snapshot before any new request');
    const last=calls.length;
    await run(()=>returnToHomeView(true));
    await el('dheeban-emblem-wrap').tap();
    await p.waitForFunction(()=>window.rec);
    await p.evaluate(()=>{
      const sr=window.rec;
      if(sr.lang!=='ar-SA')throw Error('Expected Arabic recognizer');
      sr.onresult({resultIndex:0,results:[Object.assign([{transcript:'جرّب قيود'}],{isFinal:true})]});
      sr.onend();sr.onend();
    });
    await el('zq-view').waitFor();
    assert.equal(await rows().count(),3);
    assert.equal(calls.length,last);
    await clean();
    pass('The original microphone routes a simulated final Saudi Arabic transcript to Qoyod');
    console.log(count+' connection checks passed');
  } finally {await browser.close()}
})().catch(e=>{console.error(e.stack);process.exitCode=1});
