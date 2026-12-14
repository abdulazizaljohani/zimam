'use strict';
// Local HTML only. All requests intercepted. The two tabs deliberately share one
// disposable browser profile to exercise transitions between company and demo.
const fs=require('node:fs');
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const pageUrl='https://abdulazizaljohani.github.io/zimam/?v=9.0&ota=6ba90632';
const demoUrl=pageUrl+'&demo=fleet';
const src=fs.readFileSync(process.argv[2]||'index.html','utf8');
const anchor='      // Wire Command Palette Listeners';
assert.equal(src.split(anchor).length,2);
const html=src.replace(anchor,'window.demoQA=(s,arg)=>eval("("+s+")")(arg);\n'+anchor);
const digits=s=>s.replace(/[٠-٩۰-۹]/g,c=>String(c.charCodeAt(0)&15));
const canary='QA_NORMAL_ACCOUNT_81234';
const time=new Date('2026-12-16T08:00:00.000Z');
(async()=>{
  const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||
    (fs.existsSync('/usr/bin/chromium')?'/usr/bin/chromium':undefined),
    args:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND']});
  try{
    const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,
      locale:'ar-SA',timezoneId:'Asia/Riyadh',serviceWorkers:'block'});
    const errors=[],outbound=[];
    const normal=await context.newPage(),demo=await context.newPage();
    for(const page of [normal,demo]){
      page.on('pageerror',e=>errors.push(e.message));
      page.setDefaultTimeout(9000);
      await page.clock.install({time});
    }
    await context.route('**/*',route=>{
      const req=route.request(),url=req.url(),u=new URL(url);
      if(req.isNavigationRequest()&&[pageUrl,demoUrl].includes(url))
        return route.fulfill({body:html,contentType:'text/html; charset=utf-8'});
      // Browser assets are not application data. No provider, upload or external
      // navigation is allowed in the trial. Even public static assets are aborted.
      if(req.frame().page()===demo&&(
        ['fetch','xhr','websocket','eventsource','document','ping'].includes(req.resourceType())||
        req.method()!=='GET'||/qoyod|sactracking|googleapis|generativelanguage/.test(u.host)))
        outbound.push(req.method()+' '+u.host+u.pathname);
      return route.abort();
    });
    const evaluate=(page,fn,arg)=>page.evaluate(([s,a])=>window.demoQA(s,a),[fn.toString(),arg]);
    const run=(fn,arg)=>evaluate(demo,fn,arg);
    const ask=q=>run(s=>processDheebanUserCommand(s,null,false,'text'),q);
    let n=0;
    const pass=msg=>{assert.deepEqual(errors,[]);console.log('PASS',++n,msg)};
    await normal.bringToFront();
    await normal.goto(pageUrl);
    assert.equal(await normal.locator('#z-demo-bar').isVisible(),false);
    const owner=await evaluate(normal,marker=>{
      db.trucks=[{plateNo:'9001',id:'QA-truck'}];
      db.drivers=[{name:marker,truckCode:'9001',id:'QA-driver'}];
      db.trips=[];
      localStorage.setItem('qa.normal.canary',marker);
      if(!saveDB(true))throw Error('Could not seed isolated normal account');
      return {key:SAAS_STORE_KEY,id:String(db.id)};
    },canary);
    const normalStore=()=>normal.evaluate(([key])=>[localStorage.getItem(key),localStorage.getItem('qa.normal.canary')],[owner.key]);
    const baseline=await normalStore();
    assert(baseline[0].includes(canary));
    pass('Normal account seeded in the shared profile. Demo controls are absent.');
    await demo.bringToFront();
    await demo.goto(demoUrl);
    const bar=demo.locator('#z-demo-bar');
    await bar.waitFor({state:'visible'});
    assert.match(digits(await bar.textContent()),/تجرب|تجريب|محاكا|وهمي/);
    const inventory=await run(marker=>({
      plates:db.trucks.map(x=>String(x.plateNo||x.plate)).sort(),
      drivers:db.employees.filter(x=>x.roleType==='driver').length,
      routes:db.trips.length,
      pending:db.trips.filter(x=>(x.sourceDocNo||x.docNo)==='00071'&&x.auditStatus!=='approved').length,
      approved:db.trips.filter(x=>(x.sourceDocNo||x.docNo)==='00072'&&x.auditStatus==='approved').length,
      isolated:!JSON.stringify(saasStore).includes(marker)&&!document.body.innerText.includes(marker)
    }),canary);
    assert.deepEqual(inventory.plates,Array.from({length:300},(_,i)=>String(1234+i)));
    assert.equal(inventory.drivers,300);assert.equal(inventory.routes,630);assert.equal(inventory.pending,1);assert.equal(inventory.approved,1);
    assert(inventory.isolated);
    assert.equal(await demo.evaluate(()=>localStorage.getItem('qa.normal.canary')),null);
    assert.equal(await demo.evaluate(()=>typeof indexedDB),'undefined');
    assert.equal(await demo.locator('#z-demo-exit').getAttribute('href').then(h=>new URL(h,demoUrl).href),pageUrl);
    assert.equal(digits(await demo.locator('#z-demo-trucks b').textContent()),'300');
    assert.equal(digits(await demo.locator('#z-demo-drivers b').textContent()),'300');
    assert.equal(digits(await demo.locator('#z-demo-trips b').textContent()),'6000');
    pass('Exactly 300 unique truck plates, 300 drivers, distinct draft and approved tickets, no company records.');
    for(const width of [320,360,390,430]){
      await demo.setViewportSize({width,height:844});
      await demo.clock.fastForward(300);
      const overflow=await demo.evaluate(()=>['z-demo-bar','z-demo-map','z-demo-exit','dheeban-emblem-wrap','z-week','z-attention'].filter(id=>{
        const e=document.getElementById(id),r=e?.getBoundingClientRect();
        return !r||!r.height||r.left<-.5||r.right>innerWidth+.5||e.scrollWidth>e.clientWidth+2;
      }));
      assert.deepEqual(overflow,[],'Outside viewport at '+width+'px: '+overflow.join(', '));
    }
    pass('Demo banner, mic and shortcuts fit 320, 360, 390 and 430 px.');
    await demo.setViewportSize({width:390,height:844});
    await demo.locator('#z-demo-map').tap();
    await demo.locator('#zo-rollup .zo-k strong').first().waitFor({state:'visible'});
    assert.equal(digits(await demo.locator('#zo-rollup .zo-k strong').first().textContent()).trim(),'300');
    assert.equal(await run(()=>zFleetOps.pulseState().count),300);
    assert.equal(await demo.locator('#zo-map [data-zo-point]').count(),300);
    assert((await ask('وين شاحنة ١٥٣٣؟')).ok);
    const detail=demo.locator('#zo-detail');
    assert.match(digits(await detail.textContent()),/1533/);
    assert((await ask('وين شاحنة ١٢٣٤؟')).ok);
    assert.match(digits(await detail.textContent()),/1234/);
    assert.match(await detail.textContent(),/هبوط/);
    await ask('وين شاحنة ١٢٣٧؟');
    assert.match(await detail.textContent(),/قديم/);
    await ask('وين شاحنة ١٢٣٨؟');
    const position=()=>detail.locator('bdi[dir=ltr]').first().textContent();
    const before=await position();
    await demo.clock.fastForward(16500);
    assert.notEqual(await position(),before,'Synthetic position must advance without a click');
    assert.match(digits(await detail.textContent()),/1238/);
    assert.equal(await demo.locator('#zo-map svg').isVisible(),true);
    pass('Tracking shows all 300 trucks, drop and stale readings, and automatic movement for 1238.');
    await run(()=>returnToHomeView(true));
    await run(()=>resetWorkspaceToInitialHeroState());
    await demo.locator('#z-week').tap();
    const report=demo.locator('#zs-trip-preview');
    await report.waitFor({state:'visible'});
    assert(await report.locator('tbody tr').count()>0);
    assert(!(await report.innerText()).includes(canary));
    assert.match(await report.innerText(),/00072/);
    assert.match(digits(await report.locator('tbody tr').filter({hasText:'00073'}).innerText()),/240/);
    const [file]=await Promise.all([demo.waitForEvent('download'),demo.locator('#zs-excel').tap()]);
    assert(file.suggestedFilename().endsWith('.xlsx'));
    const bytes=fs.readFileSync(await file.path());
    assert.equal(bytes.subarray(0,2).toString(),'PK');
    assert(bytes.includes(Buffer.from('xl/worksheets/sheet1.xml')));
    assert(!bytes.includes(Buffer.from(canary)));
    await ask('اعمل لي جدول جوجل شيت لرحلات الأسبوع هذا السائق واللوحة والطن والديزل وفرق الفاتورة');
    assert.equal(await report.locator('a[href*="google.com"]').count(),0);
    pass('Local report and actual XLSX download work. No cloud link or normal profile data is present.');
    const expenses=()=>run(()=>db.trips.find(x=>(x.sourceDocNo||x.docNo)==='00071').draftExpenses?.length||0);
    const previous=await expenses();
    const ledger=()=>run(()=>JSON.stringify([db.journalEntries,db.clientInvoices]));
    const original=await ledger();
    const result=await ask('ضيف مصروف المواقف ٢٥ ريال لمسودة الرحلة ٠٠٠٧١');
    assert(result.ok,result.spokenReply);
    assert.equal(await expenses(),previous+1);
    assert.equal(await ledger(),original);
    await ask('اختصر الردود');
    await demo.clock.fastForward(65000);
    assert.deepEqual(await normalStore(),baseline);
    assert.deepEqual(outbound,[]);
    pass('Demo expense saved without posting. Company storage unaffected and zero provider requests.');
    await demo.reload();
    await bar.waitFor({state:'visible'});
    assert.equal(await expenses(),previous);
    assert.deepEqual(await normalStore(),baseline);
    assert.deepEqual(outbound,[]);
    await Promise.all([demo.waitForURL(pageUrl),demo.locator('#z-demo-exit').tap()]);
    assert.equal(await bar.isVisible(),false);
    assert.deepEqual(await run(()=>db.drivers.map(d=>d.name)),[canary]);
    pass('Reload discards the exercise. Exit navigates to the original company and URL.');
    await demo.close();
    await normal.bringToFront();
    await normal.reload();
    await normal.clock.fastForward(2400);
    assert.equal(await normal.locator('#z-demo-bar').isVisible(),false);
    const restored=await evaluate(normal,()=>[String(db.id),db.trucks.map(x=>x.plateNo),db.drivers.map(x=>x.name),db.trips.length]);
    assert.deepEqual(restored,[owner.id,['9001'],[canary],0]);
    assert.equal((await normalStore())[1],canary);
    pass('Normal profile reload restores only the original company, truck and driver.');
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
