'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),crypto=require('node:crypto');
const {chromium}=require('./support.cjs').pw;
(async()=>{
 const browser=await chromium.launch({executablePath:require('./support.cjs').chrome,headless:true,args:['--disable-background-networking']});
 try{
  const url='https://abdulazizaljohani.github.io/zimam/?v=9.0&ota=6ba90632';
  const kind=process.argv[2]||'candidate',actual=kind==='live'||kind==='before';
  const source=kind==='before'?require('./support.cjs').baseline():fs.readFileSync(require('./support.cjs').html);
  const ctx=await browser.newContext({locale:'ar-SA',timezoneId:'Asia/Riyadh',viewport:{width:390,height:844},isMobile:true,hasTouch:true,serviceWorkers:'block',permissions:[]});
  const errors=[],network=[],sha=b=>crypto.createHash('sha256').update(b).digest('hex');
  await ctx.route('**/*',r=>{
    const req=r.request();
    if(req.url()===url&&req.isNavigationRequest()&&req.method()==='GET')return actual?r.continue():r.fulfill({body:source,contentType:'text/html; charset=utf-8'});
    if(req.url().startsWith('https://api.github.com/repos/abdulazizaljohani/zimam/commits?'))return r.abort();
    if(['document','xhr','fetch','eventsource','ping'].includes(req.resourceType())||req.method()!=='GET')network.push(req.resourceType());
    return r.abort();
  });
  const p=await ctx.newPage(),el=s=>p.locator(s);
  p.on('pageerror',e=>errors.push(e.message));
  p.setDefaultTimeout(15000);
  const resp=await p.goto(url,{timeout:40000});
  assert.equal(resp.status(),200);
  assert.equal(sha(await resp.body()),sha(source));
  assert.equal(p.url(),url);
  await el('#dheeban-emblem-wrap').waitFor();
  assert.equal(await el('#zt-home').innerText(),'تحديث');
  if(kind==='before')assert.equal(await el('#zt-home').getAttribute('href'),'https://sactracking.com/live');
  else{
    const refresh=el('#zt-home');
    assert.equal(await refresh.getAttribute('href'),null);
    assert.equal(await refresh.getAttribute('aria-controls'),'zh-map');
    assert.equal(await refresh.evaluate(n=>n.tagName),'BUTTON');
    assert(await el('#zh-refresh').isVisible());
  }
  assert.equal(await el('#ztm-launch').count(),0);
  await el('#zimam-edge-swipe-handle').tap();
  await el('#zimam-right-sections-list [data-right-nav="invoicing"]').tap();
  await el('#posted-invoices-lifecycle-panel').waitFor();
  const audit=el('#posted-invoices-lifecycle-panel .zi-weight-slot');
  if(kind!=='before'){
    await audit.waitFor();
    assert.match(await audit.innerText(),/تدقيق الوزن/);
    assert.doesNotMatch(await audit.innerText(),/ريال|ر\.س|\d|[٠-٩]/);
    await audit.scrollIntoViewIfNeeded();
    await p.waitForTimeout(350);
    await p.screenshot({path:kind+'-empty.png'});
  }
  assert.equal(await el('.zi-amount,.zi-weight-audit').count(),0);
  const counts=await p.evaluate(()=>{
   const d=window.__ZIMAM_OS_V21__.getActiveDb();
   return [d.trips,d.clientInvoices,d.proformaInvoices,d.journalEntries].map(arr=>arr?.length||0)
  });
  assert.deepEqual(counts,[0,0,0,0]);
  assert.equal(p.url(),url);
  assert.deepEqual(errors,[]);assert.deepEqual(network,[]);
  console.log('PASS',kind,resp.status(),p.url(),sha(source),'no office data, audit amounts, automatic map or unsolicited requests',counts);
 }finally{await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1});
