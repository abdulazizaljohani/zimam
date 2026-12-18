'use strict';
const fs=require('node:fs');
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const {test}=require('node:test');
const fixture=process.env.ZIMAM_TEST_HTML||'index.html';
const marker='      // Wire Command Palette Listeners';
const app='https://private-qa.github.io/zimam/';
const source=fs.readFileSync(fixture,'utf8');
const request='اعمل لي جدول جوجل شيت لرحلات الأسبوع هذا: السائق واللوحة والطن والديزل وفرق الفاتورة';
test('mobile trip report: Riyadh dates, isolation, provenance, Excel, preferences and safe cloud outcomes',async t=>{
  const html=source.replace(marker,'window.__zs=(fn,arg)=>eval("("+fn+")")(arg);\n'+marker);
  const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||
    (fs.existsSync('/usr/bin/chromium')?'/usr/bin/chromium':undefined)});
  t.after(()=>browser.close());
  const page=await browser.newPage({serviceWorkers:'block',viewport:{width:390,height:844},isMobile:true,hasTouch:true,timezoneId:'America/Chicago'});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.setDefaultTimeout(6000);
  await page.clock.setFixedTime(new Date('2026-12-13T21:05:00Z'));
  await page.route('**/*',r=>r.request().url()===app?r.fulfill({body:html,contentType:'text/html; charset=utf-8'}):r.abort());
  await page.goto(app);
  const run=(fn,arg)=>page.evaluate(([f,x])=>window.__zs(f,x),[String(fn),arg]);
  await run(()=>{
    const trip={id:'R1',source:'محطة الاختبار',docNo:'00071',driver:'سائق اختباري',plateNo:'0010',
      loadingDate:'2026-12-12T21:00:00Z',delivered:true,unloadingDate:'2026-12-13',auditStatus:'approved',unit:'طن',netQty:'28.055',dieselLiters:'12.50'};
    db.trips=[trip,{...trip,id:'R2',docNo:'00072',loadingDate:'2026-12-13T21:01:00Z',unloadingDate:'2026-12-14',driver:'تجربة ثانية',netQty:'٢٫٥',dieselLiters:null},
      {...trip,id:'R8',docNo:'00078',loadingDate:'2026-12-13T21:01:00Z',driver:'تسليم قبل التحميل'},
      {...trip,id:'R3',docNo:'00073',loadingDate:'2026-12-12T20:59:59Z',driver:'خارج الفترة'},
      {...trip,id:'R4',docNo:'00074',companyId:'other',driver:'شركة أخرى'},
      {...trip,id:'R5',docNo:'00075',isDraft:true,driver:'مسودة'},
      {...trip,id:'R6',docNo:'00077',driver:'سند مكرر'},{...trip,id:'R7',docNo:'00077',driver:'سند مكرر'}];
    db.clientInvoices=[];db.journalEntries=[];
    window.initial=JSON.stringify(db.trips);
    window.calls=[];
    window.owner=authSession;
    speakAssistantReply=async()=>{};
    zimamConnections={...zimamConnections,available:()=>!!window.paired,post:async (name,payload)=>{
      window.calls.push([name,payload]);
      return {ok:true,url:window.bad?'https://invalid.example/sheets':'https://docs.google.com/spreadsheets/d/qa_spreadsheet_00071/edit',
        rows:payload.rows.length,companyId:String(db.id)};
    }};
  });
  const ask=q=>run(s=>processDheebanUserCommand(s,null,true),q);
  const preview=page.locator('#zs-trip-preview');
  const offline=await ask(request);
  assert.match(offline.spokenReply,/لم يُنشأ/);
  assert.equal(await preview.locator('tbody tr').count(),2);
  const body=await preview.textContent();
  for(const x of ['00071','00072','0010','30.555','12.5','2026-12-13','2026-12-14','للمراجعة'])assert(body.includes(x),body);
  assert(!/شركة أخرى|مسودة|خارج الفترة|سند مكرر|تسليم قبل التحميل/.test(body));
  assert.equal(await page.evaluate(()=>window.calls.length),0);
  const [xlsx]=await Promise.all([page.waitForEvent('download'),page.locator('#zs-excel').evaluate(b=>b.click())]);
  assert(xlsx.suggestedFilename().endsWith('.xlsx'));
  const bytes=fs.readFileSync(await xlsx.path());
  assert.equal(bytes.subarray(0,2).toString(),'PK');
  assert.match((await ask('سو لي جدول رحلات اليوم اللوحة والسائق')).spokenReply,/1 رحلة/);
  assert.match((await ask('تذكر هذا')).spokenReply,/حفظت/);
  assert.match((await ask('وش تفضيل الجدول')).spokenReply,/اليوم.*اللوحة.*السائق/);
  await run(()=>{authSession={...authSession,userName:'other'};zSheets.check()});
  assert.equal(await preview.count(),0);
  assert.match((await ask('وش تفضيل الجدول')).spokenReply,/لا يوجد/);
  await run(()=>{authSession=window.owner});
  await ask('جدول الرحلات');
  assert.equal(await preview.locator('tbody tr').count(),1);
  assert.equal(await preview.locator('thead th').first().textContent(),'اللوحة');
  await run(()=>{window.confirm=q=>{window.forgetPrompt=q;return false}});
  assert.match((await ask('انس تفضيل الجدول')).spokenReply,/بقي/);
  assert.match(await run(()=>window.forgetPrompt),/هل أنت متأكد/);
  assert.match((await ask('وش تفضيل الجدول')).spokenReply,/اليوم.*اللوحة.*السائق/);
  await run(()=>{window.confirm=()=>true});
  assert.match((await ask('انس تفضيل الجدول')).spokenReply,/مسحت/);
  assert.match((await ask('وش تفضيل الجدول')).spokenReply,/لا يوجد/);
  await run(()=>{window.paired=true});
  await ask(request+'؟');
  await ask('اعمل جدول جوجل شيت لرحلات السائق عادل');
  assert.equal(await page.evaluate(()=>window.calls.length),0);
  const review=await ask(request);
  assert.match(review.spokenReply,/أكّد التنفيذ/);
  assert.equal(await page.evaluate(()=>window.calls.length),0);
  assert.match(await preview.innerText(),/المخاطر/);
  await ask('وش الأضرار؟');await ask('نعم');
  assert.equal(await page.evaluate(()=>window.calls.length),0);
  assert.match((await ask('أكد التنفيذ')).spokenReply,/أنشأت/);
  assert.equal(await preview.locator('a').count(),1);
  await ask(request);await ask('أكد التنفيذ');
  const [a,b]=await page.evaluate(()=>window.calls);
  assert.equal(a[0],'sheets');
  assert.equal(a[1].operationId,b[1].operationId);
  assert.deepEqual(a[1].columns.slice(0,5),['driver','plate','tons','diesel','delta']);
  assert.deepEqual(a[1].rows[0].slice(1,5),['0010',28055,12500,null]);
  await run(()=>{window.bad=true});
  await ask(request);assert.match((await ask('أكد التنفيذ')).spokenReply,/تعذّر تأكيد/);
  assert.equal(await preview.locator('a').count(),0);
  assert(await run(()=>JSON.stringify(db.trips)===window.initial));
  assert.deepEqual(errors,[]);
});

test('mobile paired Sheets-only grant through actual gateway, synthetic Google responses, duplicate retry', async t=>{
  const {createGateway,issueGrant}=require('../server/connect.cjs');
  const {Readable}=require('node:stream');
  const {randomUUID}=require('node:crypto');
  const dir=fs.mkdtempSync(require('node:path').join(require('node:os').tmpdir(),'zs-mobile-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||
    (fs.existsSync('/usr/bin/chromium')?'/usr/bin/chromium':undefined)});
  t.after(()=>browser.close());
  const p=await browser.newPage({serviceWorkers:'block',viewport:{width:390,height:844},isMobile:true,hasTouch:true});
  const bridge='https://reports.invalid', grant=issueGrant(), calls=[];
  let gateway;
  const html=source.replace(marker,'window.__zs=(fn,arg)=>eval("("+fn+")")(arg);\n'+marker);
  await p.route('**/*',async route=>{
    const req=route.request(), u=new URL(req.url());
    if(req.url()===app)return route.fulfill({body:html,contentType:'text/html; charset=utf-8'});
    if(!gateway||u.origin!==bridge||!['/api/connect/status','/api/sheets'].includes(u.pathname))return route.abort();
    const headers=await req.allHeaders(), bytes=req.postDataBuffer();
    if(bytes)headers['content-length']=String(bytes.length);
    const out=await gateway(Object.assign(Readable.from(bytes?[bytes]:[]),{headers,method:req.method(),url:u.pathname}));
    return route.fulfill({status:out.status,headers:out.headers,...(out.body&&{body:JSON.stringify(out.body)})});
  });
  p.setDefaultTimeout(6000);
  await p.goto(app);
  const run=(fn,arg)=>p.evaluate(([f,x])=>window.__zs(f,x),[String(fn),arg]);
  const tenant=await run(()=>{
    speakAssistantReply=async()=>{};
    const trip={id:'TRA7',docNo:'00071',source:'مصنع',loadingDate:zimamRiyadhDay(),unit:'طن',netQty:17.5,driver:'عينة',plate:'0011'};
    db.trips=[{...trip,unloadingDate:zimamRiyadhDay(),delivered:true,auditStatus:'approved'},
      {...trip,id:'TRA8',docNo:'00072',plate:'0022'},
      {...trip,id:'TRA9',docNo:'00073',plate:'0033',auditStatus:'approved',delivered:false}];
    db.clientInvoices=[];db.journalEntries=[];
    zimamConnections.ask('ربط الشركه');
    return String(db.id);
  });
  const id='sheet_project_test_00071';
  gateway=createGateway({ZIMAM_CONNECT_ORIGIN:new URL(app).origin,ZIMAM_CONNECT_COMPANY:tenant,ZIMAM_CONNECT_HASH:grant.digest,ZIMAM_CONNECT_EXPIRES:grant.expiresAt,
    ZIMAM_CONNECT_TOOLS:'sheets',ZIMAM_SHEETS_TOKEN:randomUUID(),ZIMAM_SHEETS_JOURNAL:dir},
    {fetchImpl:async(url,opts)=>{
      assert(!JSON.stringify(opts).includes(grant.code));
      calls.push([url,opts.body&&JSON.parse(opts.body)]);
      if(url.endsWith('/spreadsheets'))return Response.json({spreadsheetId:id});
      if(url.includes('/drive/v3/files/'))return Response.json({id,mimeType:'application/vnd.google-apps.spreadsheet',shared:false,trashed:false,ownedByMe:true});
      return Response.json({spreadsheetId:id,replies:[{},{},{}]});
    }});
  if(!await p.locator('#zl-url').isVisible())await p.locator('#zl-advanced > summary').tap();
  await p.locator('#zl-url').fill(bridge);
  await p.locator('#zl-code').fill(grant.code);
  await p.locator('#zl-pair').tap();
  await p.waitForFunction(()=>window.__zs("()=>zimamConnections.available('sheets')"));
  await p.locator('#zl-modal').evaluate(e=>e.close());
  const ask=()=>run(q=>processDheebanUserCommand(q,null,true),request);
  const confirmed=()=>run(()=>processDheebanUserCommand('أكد التنفيذ',null,true));
  assert((await ask()).pendingAction);
  assert.equal(await p.locator('#zs-trip-preview tbody tr').count(),1);
  assert.equal(calls.length,0);
  await p.locator('#voice-action-review button').last().tap();
  assert.equal(calls.length,0);
  assert((await ask()).pendingAction);
  await run(()=>{db.trips[0].netQty=19});
  assert(!(await confirmed()).ok);assert.equal(calls.length,0);
  assert((await ask()).pendingAction);
  const a=await confirmed();
  assert.match(a.spokenReply,/أنشأت/);
  assert.equal(await p.locator('#zs-trip-preview a').getAttribute('href'),'https://docs.google.com/spreadsheets/d/'+id+'/edit');
  await ask();const b=await confirmed();
  assert.match(b.spokenReply,/السابق/);
  assert.equal(calls.filter(([url])=>url.endsWith('/spreadsheets')).length,1);
  assert.equal(calls.filter(([url])=>url.endsWith(':batchUpdate')).length,1);
  assert.equal(calls[2][1].requests[0].updateCells.rows[1].values[1].userEnteredValue.stringValue,'0011');
  assert(!(await run(()=>JSON.stringify([localStorage,sessionStorage,db]))).includes(grant.code));
});
