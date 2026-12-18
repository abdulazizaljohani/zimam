'use strict';
// Regression of actual in-page routing using only intercepted providers + synthetic records.
const fs=require('node:fs'),assert=require('node:assert/strict');
const {chromium}=require('playwright'),{Readable}=require('node:stream');
const {randomUUID}=require('node:crypto'),{createGateway,issueGrant}=require('../server/connect.cjs');
const src=fs.readFileSync(process.argv[2]||'index.html','utf8');
const marker='      // Wire Command Palette Listeners';
const html=src.replace(marker,'window.runQa=(s,a)=>eval("("+s+")")(a);\n'+marker);
const app='https://private-qa.github.io/zimam/?v=9.0&ota=6ba90632',bridge='https://gateway.invalid';
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||(fs.existsSync('/usr/bin/chromium')?'/usr/bin/chromium':undefined)});
 try{
 const p=await browser.newPage({viewport:{width:360,height:820},isMobile:true,hasTouch:true,locale:'ar-SA',timezoneId:'Asia/Riyadh',serviceWorkers:'block'});
 const run=(fn,arg)=>p.evaluate(([s,a])=>window.runQa(s,a),[fn.toString(),arg]);
 const ask=q=>run(x=>processDheebanUserCommand(x,null,false),q);
 const errors=[],calls=[];
 const done=(s)=>{assert.deepEqual(errors,[]);console.log('PASS',s)};
 p.on('pageerror',e=>errors.push(e.message));
 let gateway,intent='priorities';
 p.setDefaultTimeout(7000);
 await p.route('**/*',async r=>{
   const req=r.request(),url=new URL(req.url());
   if(req.url()===app)return r.fulfill({body:html,contentType:'text/html; charset=utf-8'});
   if(!gateway||url.origin!==bridge)return r.abort();
   const bytes=req.postDataBuffer(),headers=await req.allHeaders();
   if(bytes)headers['content-length']=String(bytes.length);
   calls.push(url.pathname);
   const out=await gateway(Object.assign(Readable.from(bytes?[bytes]:[]),{headers,method:req.method(),url:url.pathname}));
   return r.fulfill({status:out.status,headers:out.headers,...(out.body?{body:JSON.stringify(out.body)}:{})});
 });
 await p.goto(app);
 for(const width of [320,360,390,430,768,1280]){
   await p.setViewportSize({width,height:820});
   await p.waitForTimeout(210);
   assert(await p.evaluate(()=>['z-photo','z-week','z-service','z-attention','dheeban-emblem-wrap','zt-home'].every(id=>{
     const e=document.getElementById(id),r=e.getBoundingClientRect();
     return r.left>=-.1&&r.right<=innerWidth+.1&&r.height>=42&&e.scrollWidth<=e.clientWidth+1;
   })),String(width));
 }
 await p.setViewportSize({width:390,height:820});
 done('Assistant, photo, tracking, priorities and reports fit at six widths');
 const tenant=await run(()=>{
   window.confirm=()=>true;
   window.SpeechRecognition=window.webkitSpeechRecognition=class {start(){window.sr=this}stop(){}abort(){}};
   db.trucks=[{plateNo:'0012',odometerKm:98700,nextPmKm:98800}];
   db.workSystem={...db.workSystem,dieselPrice:1.79};
   db.trips=[{id:'t71',docNo:'00071',source:'المصنع',netQty:20,unit:'طن',driver:'سالم',plateNo:'0012',loadingDate:zimamRiyadhDay(),auditStatus:'pending_audit'}];
   db.employees=[{id:'E',name:'سالم',baseSalary:3000,roleType:'admin'}];
   window.savedActor=authSession;
   zFocus.check(true);
   return String(db.id);
 });
 const say=async q=>{
   await p.locator('#dheeban-emblem-wrap').tap();
   await run(t=>{
     const sr=window.sr;
     sr.onresult({resultIndex:0,results:[Object.assign([{transcript:t}],{isFinal:true})]});
     sr.onend();sr.onend();
   },q);
   await p.waitForTimeout(110);
 };
 await say('سجّل ديزل عشرة فاصلة خمسة لتر');
 assert.match(await p.locator('#dheeban-agent-transcript').innerText(),/اللوحة|لوحة/);
 await say('صفر صفر واحد اثنين');
 assert.match(await p.locator('#voice-action-review').innerText(),/10\.5/);
 assert.equal(await run(()=>db.dieselPayments.length),0);
 await ask('إلغاء');await ask('أكد التنفيذ');
 assert.equal(await run(()=>db.dieselPayments.length),0);
 done('Two utterances preserve 0012 and 10.5 liters; repeated recognition, cancel and stale confirmation do not post');
 await ask('سجل ديزل ٥ لتر');
 await ask('إلغاء');
 await ask('٠٠١٢');
 assert(!await run(()=>!!pendingAssistantAction));
 await ask('سجل ديزل ٥ لتر');
 await run(()=>{authSession={...authSession,userName:'other'}});
 await ask('٠٠١٢');
 assert(!await run(()=>!!pendingAssistantAction));
 await run(()=>{authSession=window.savedActor});
 done('Missing-field context is lost on cancel and actor switch');
 const change='عدّل راتب سالم إلى أربعة آلاف وخمسمية';
 assert.equal((await ask(change)).proposalPending,true);
 assert.equal(await run(()=>db.employees[0].baseSalary),3000);
 await ask('أكد التعديل');
 assert.equal(await run(()=>db.employees[0].baseSalary),4500);
 await ask('تراجع عن التعديل');
 assert.equal(await run(()=>db.employees[0].baseSalary),3000);
 await run(()=>db.employees.push({id:'dup',name:'سالم',baseSalary:3800}));
 assert(!(await ask(change)).proposalPending);await ask('أكد التعديل');
 assert.equal(await run(()=>db.employees[0].baseSalary),3000);
 done('Spoken 4,500 salary, review, rollback, duplicate-name rejection');
 await run(()=>resetWorkspaceToInitialHeroState());
 await p.locator('#z-attention').tap();
 assert.match(await p.locator('#z-steps').innerText(),/صيانة/);
 assert.match(await p.locator('#z-steps').innerText(),/00071/);
 await p.locator('#z-steps button').filter({hasText:'00071'}).tap();
 assert.match(await p.locator('#awn-action-stage').innerText(),/00071/);
 assert.match((await ask('افتح سند الرحلة ٠٠٠٧١')).spokenReply,/00071/);
 await run(()=>resetWorkspaceToInitialHeroState());
 await p.locator('#z-week').tap();
 const quick=p.locator('#zs-trip-preview');
 assert.doesNotMatch(await quick.innerText(),/00071/);
 assert.equal(await quick.locator('tbody tr').count(),0);
 assert.equal(await quick.locator('#zs-excel').count(),0);
 await run(()=>{
   window.pendingTicket=db.trips[0];
   db.trips[0]={...window.pendingTicket,auditStatus:'approved',delivered:false};
   resetWorkspaceToInitialHeroState();
 });
 await p.locator('#z-week').tap();
 assert.doesNotMatch(await quick.innerText(),/00071/);
 await run(()=>{
   db.trips[0]={...db.trips[0],delivered:true,unloadingDate:zimamRiyadhDay()};
   resetWorkspaceToInitialHeroState();
 });
 await p.locator('#z-week').tap();
 assert.match(await p.locator('#zs-trip-preview').innerText(),/00071/);
 assert.equal(await quick.locator('tbody tr').count(),1);
 await run(()=>{db.trips[0]=window.pendingTicket;delete window.pendingTicket;zFocus.check(true)});
 assert.equal(calls.length,0);
 done('Priorities find a pending record. The local quick report includes the same ticket only after both approval and delivery');
 await ask('اختصر الردود');
 const first=await ask('وش يحتاج مني اليوم؟');
 assert(!first.spokenReply.includes('00071'));
 await run(()=>{setVoiceEngine('text_only');authSession={...authSession,userName:'anotherUser'};zimamConnections.check()});
 assert.equal(await run(()=>getVoiceEngine()),'instant');
 assert.match((await ask('وش يحتاج مني اليوم؟')).spokenReply,/00071/);
 await run(()=>{authSession=window.savedActor;zimamConnections.check()});
 assert.equal(await run(()=>getVoiceEngine()),'text_only');
 assert.equal((await ask('وش يحتاج مني اليوم؟')).spokenReply,first.spokenReply);
 done('Priority length and voice preference stay private to a user within one tenant');
 const grant=issueGrant();
 gateway=createGateway({ZIMAM_CONNECT_ORIGIN:new URL(app).origin,ZIMAM_CONNECT_COMPANY:tenant,ZIMAM_CONNECT_HASH:grant.digest,ZIMAM_CONNECT_EXPIRES:grant.expiresAt,
   ZIMAM_CONNECT_TOOLS:'assistant',ZIMAM_QOYOD_API_KEY:randomUUID(),ZIMAM_QOYOD_CUSTOMERS:'1'},{
   actionFactories:{assistant:()=>async()=>({ok:true,intent})},
   fetchImpl:async(url,opts)=>{
     assert.equal(opts.method,'GET');
     if(url.includes('/invoices'))return Response.json({companyId:tenant,currency:'SAR',total_pages:1,
       invoices:[{id:71,contact_id:10,total:'2.10',reference:'F-71',issue_date:'2026-12-14'}]});
     assert(url.includes('/customers'));
     return Response.json({companyId:tenant,total_pages:1,customers:[{id:10,name:'شركة الاختبار',email:'do-not-publish'}]});
   }
 });
 await ask('ربط الشركة');
 await p.locator('#zl-advanced > summary').tap();
 await p.fill('#zl-url',bridge);await p.fill('#zl-code',grant.code);await p.locator('#zl-pair').tap();
 await p.locator('#zl-disconnect').waitFor();
 await p.locator('#zl-close').tap();
 await ask('وش أهم مشاكل تحتاج تدخلي اليوم');
 assert(calls.includes('/api/assistant'),calls.join(','));
 assert.match(await p.locator('#z-steps').innerText(),/00071/);
 intent='generate_client_invoice';
 const before=await run(()=>JSON.stringify([db.journalEntries,db.clientInvoices]));
 const out=await ask('وش أهم مشاكل تحتاج تدخلي اليوم');
 assert.equal(calls.filter(x=>x==='/api/assistant').length,2); assert.equal(out.ok,false);
 assert.equal(await run(()=>JSON.stringify([db.journalEntries,db.clientInvoices])),before);
 done('Ambiguous query reaches only a paired read-only classifier; unsupported model choices are refused');
 await ask('حدث قيود');
 await p.locator('.zq-row').first().waitFor();
 assert.match(await p.locator('#zq-list').innerText(),/شركة الاختبار/);
 assert(!await run(()=>document.body.innerText.includes('do-not-publish')));
 assert.equal(await run(()=>JSON.stringify([db.journalEntries,db.clientInvoices])),before);
 await p.locator('#btn-qoyod-api-pull').tap();
 await p.locator('.zq-row').first().waitFor();
 assert.equal(await p.locator('.zq-row').count(),1);
 assert.equal(await run(()=>JSON.stringify([db.journalEntries,db.clientInvoices])),before);
 done('Customer ID links to the invoice after two read-only Qoyod refreshes');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
