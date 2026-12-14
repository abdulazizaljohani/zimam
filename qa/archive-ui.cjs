'use strict';
// Local navigation only. Test isolated demo, loaded archive, downloads, reset and restoration.
const fs=require('node:fs'),assert=require('node:assert/strict'),{chromium}=require('playwright');
const hook='      // Wire Command Palette Listeners';
const src=fs.readFileSync(process.argv[2]||'index.html','utf8');
assert.equal(src.split(hook).length,2);
const html=src.replace(hook,'window.zTest=(fn)=>eval("("+fn+")()");\n'+hook);
const app='https://abdulazizaljohani.github.io/zimam/?v=9.0&ota=6ba90632',demo=app+'&demo=fleet';
(async()=>{
 const b=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||(fs.existsSync('/usr/bin/chromium')?'/usr/bin/chromium':undefined)});
 try{
  const p=await b.newPage({viewport:{width:360,height:780},locale:'ar-SA',timezoneId:'Asia/Riyadh',isMobile:true,hasTouch:true,acceptDownloads:true,serviceWorkers:'block'});
  const errors=[];p.on('pageerror',e=>errors.push(e.message));
  p.setDefaultTimeout(10000);
  await p.route('**/*',r=>r.request().url().startsWith(app)&&r.request().isNavigationRequest()?r.fulfill({body:html,contentType:'text/html; charset=utf-8'}):r.abort());
  const call=fn=>p.evaluate(fn=>window.zTest(fn),String(fn)),id=s=>p.locator('#'+s);
  await p.goto(app);await p.evaluate(()=>localStorage.setItem('sentinel','intact'));
  await p.goto(demo+'&view=history');await id('zd-archive').waitFor();
  assert.match(await id('zd-count').textContent(),/1983/);
  assert(await call(()=>db.trips[0]!==zTrainingHistory.trips[0]&&db.trucks[0]!==zTrainingHistory.trucks[0]));
  await id('zd-next').tap();assert.match(await id('zd-count').textContent(),/31/);
  await id('zd-type').selectOption({label:'الديزل'});assert(await id('zd-list').locator('details').count()>0);
  await p.locator('[data-zd=trips]').tap();assert.match(await id('zd-count').textContent(),/6000/);
  await id('zd-search').fill('٠٦٠٧٠');
  assert.equal(await id('zd-list').locator('details').count(),1);
  await id('zd-list').locator('summary').first().tap();
  await id('zd-list').getByText('نقاط مسار الرحلة').tap();
  assert.equal(await id('zd-list').locator('details').count(),5);
  await id('zd-search').fill('');assert.match(await id('zd-count').textContent(),/29265/);
  for(const width of [320,390,1280]){
    await p.setViewportSize({width,height:780});
    assert(await id('zd-archive').evaluate(d=>d.scrollWidth<=d.clientWidth+1&&d.getBoundingClientRect().right<=innerWidth));
  }
  console.log('PASS historical events, Arabic digits, filtering, pagination, cross-links, independent snapshots and 320–1280px');
  await p.locator('[data-zd=files]').click();
  const file=p.waitForEvent('download');
  await p.locator('[data-book=operations]').click();
  const dl=await file;assert.match(dl.suggestedFilename(),/operations.*xlsx$/);assert.equal(await dl.failure(),null);
  await id('zd-close').click();
  const voice=await call(()=>processDheebanUserCommand('اعرض رحلات الشهرين للشاحنة ١٢٣٤',null,true,'browser'));
  assert(voice.ok);await id('zd-archive').waitFor();
  assert.equal(await id('zd-search').inputValue(),'1234');
  assert((await id('zd-list').locator('summary').allInnerTexts()).every(t=>t.includes('1234')));
  await id('zd-close').click();
  console.log('PASS XLSX download button and archive speech command on plate 1234');
  await Promise.all([p.waitForURL(/empty=1/),id('z-demo-zero').click()]);
  for(let i=0;i<2;i++){
   await id('z-demo-restore').waitFor();await p.waitForTimeout(400);
   assert.deepEqual(await call(()=>[...['trucks','drivers','trips','employees','partsHistory','dieselPayments','journalEntries','clientInvoices','invoices','gpsFuelLogs'].map(k=>db[k].length),zFleetOps.pulseState().count,zTrainingHistory,zTrainingInvoices.invoices.length]),[...Array(11).fill(0),null,0]);
   assert.equal(await id('zd-archive').count(),0);
   assert.equal(await id('zh-refresh').isDisabled(),true);
   assert.equal(await id('z-demo-trucks').count(),0);
   if(i===0)await p.reload();
  }
  await Promise.all([p.waitForURL(demo),id('z-demo-restore').click()]);
  await id('z-demo-files').waitFor();
  assert.equal(await call(()=>zTrainingHistory.trips.length),6000);
  await Promise.all([p.waitForURL(app),id('z-demo-exit').click()]);
  assert.equal(await p.evaluate(()=>localStorage.getItem('sentinel')),'intact');
  assert.deepEqual(errors,[]);
  console.log('PASS reset survived reload, restored on request, personal browser storage untouched');
 }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
