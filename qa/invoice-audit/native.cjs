'use strict';
/* Offline test. Only a temporary Chromium context receives an isolated synthetic book.
   Exercise the shipped application without HTML edits or private closure access. */
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),{createHash}=require('node:crypto');
const {chromium}=require('./support.cjs').pw;
const home='https://abdulazizaljohani.github.io/zimam/?v=9.0&ota=6ba90632';
const key='zimam_saas_v61_clean', local=process.cwd();
const base=require('./support.cjs').baseline();
const candidate=fs.readFileSync(process.argv[2]||require('./support.cjs').html);
const width=Number(process.argv[3]||390);
const hash=b=>createHash('sha256').update(b).digest('hex');
const stamp=new Date('2026-12-14T05:03:17Z');
const docNo='TEST-DV-4701';
const tripId='TRP-TEST-4701';
const day='12/12/2026', name='مؤسسة الاختبار المحلية', client='عميل التحقق الداخلي';
const trip={id:tripId,docNo,sourceDocNo:docNo,tripNo:4701,source:'مصنع التجربة',dest:'الرياض',date:day,loadingDate:day,
 unloadingDate:'13/12/2026',isDraft:false,delivered:true,auditStatus:'approved',auditedBy:'مراجع الاختبار',auditedAt:'13/12/2026 18:00',
 client,driver:'سائق الاختبار',plateNo:'QA-TEST',plate:'QA-TEST',grossWt:41,tareWt:14,netQty:27,unit:'طن',pricingBasis:'بالطن',
 unitPrice:67,netRevenue:1809,vatAmount:271.35,grossAmount:2080.35,needsReview:false,lockedByInvoiceNo:'',proformaNo:'',
 billingStatus:'بانتظار التسعير والفوترة'};
const syntheticBook={activeTenantId:'org-alpha',tenants:{
 'org-alpha':{name,id:'org-alpha',profile:{name},syncConfig:{autoSync:false},workSystem:{invoicePrefix:'QA-ONLY',driverCommissionPct:10},
  nextEntryNo:982,nextInvoiceNo:751,trips:[trip],auditLogs:[],clientInvoices:[],journalEntries:[
   {entryNo:981,date:day,accountCode:'11010001',debit:42,credit:0,statement:'مراجعة الرصيد'},
   {entryNo:981,date:day,accountCode:'601010002',debit:0,credit:42,statement:'مراجعة الرصيد'}],
  proformaInvoices:[{proformaNo:'DRAFT-31',clientName:client,date:day,tripsCount:1,tripIds:[tripId],totalTons:27,cargoValueNet:1809,vatAmount:271.35,totalWithVat:2080.35,discount:0,status:'مسودة مطابقة أولية - غير ضريبية'}]},
 'org-beta':{name:'الفرع المعزول',id:'org-beta',profile:{name:'الفرع المعزول'},syncConfig:{autoSync:false},
  journalEntries:[{entryNo:981,date:day,accountCode:'11010001',debit:13,credit:0},{entryNo:981,date:day,accountCode:'601010002',debit:0,credit:13}]}
}};
const audit='#posted-invoices-lifecycle-panel details.zi-weight-audit';
async function run(browser,html,label,shouldHaveAudit,reloadHtml=html,seed=syntheticBook,review=null) {
 const faults=[],counts=[];
 const ctx=await browser.newContext({locale:'ar-SA',timezoneId:'Asia/Riyadh',serviceWorkers:'block',viewport:{width,height:844},hasTouch:true,isMobile:true,permissions:[]});
 ctx.setDefaultTimeout(9500);
 await ctx.routeWebSocket('**/*',socket=>{faults.push('Unexpected socket');socket.close()});
 await ctx.route('**/*',async r=>{
   const req=r.request();
   if(req.method()!=='GET')faults.push('non-GET request');
   if(req.isNavigationRequest()&&req.url()===home)return r.fulfill({body:html,contentType:'text/html; charset=utf-8'});
   if(req.url()==='https://api.github.com/repos/abdulazizaljohani/zimam/commits?per_page=1')return r.fulfill({json:[]});
   if(['document','xhr','fetch','eventsource','ping'].includes(req.resourceType()))faults.push('unexpected '+req.resourceType());
   return r.abort();
 });
 await ctx.addInitScript(({key,seed,home})=>{
   if(window!==top||location.href!==home)return;
   if(!localStorage.getItem(key))localStorage.setItem(key,JSON.stringify(seed));
   window.writeStats=[];
   for(const [proto,names] of [[Storage.prototype,['setItem','removeItem','clear']],[IDBObjectStore.prototype,['put','add','delete','clear']]]){
     for(const n of names){
       const orig=proto[n];
       proto[n]=function(...args){const ver=n==='setItem'&&this===localStorage&&args[0]==='zimam_active_sw_version'&&args[1]==='22.0.0'&&this.getItem(args[0])==='21.2.0';
         window.writeStats.push(ver?'upgrade_21.2.0_to_22.0.0':n);return Reflect.apply(orig,this,args)};
     }
   }
 },{key,seed,home});
 const p=await ctx.newPage(),loc=selector=>p.locator(selector);
 await p.clock.setFixedTime(stamp);
 p.on('pageerror',e=>faults.push(e.message));
 p.on('dialog',d=>{faults.push('Unexpected '+d.type());d.dismiss()});
 const shot=name=>p.screenshot({path:path.join(local,label+'-'+width+'-'+name+'.png'),animations:'disabled'});
 async function books(){
   return p.evaluate(key=>{
     const z=window.__ZIMAM_OS_V21__;
     const {trips,journalEntries,clientInvoices,proformaInvoices,creditNotes,auditLogs,nextEntryNo,nextInvoiceNo}=z.getActiveDb();
     const a=z.generateSocpaStatements();
     const saved=JSON.parse(localStorage.getItem(key));
     return {trips,journalEntries,clientInvoices,proformaInvoices,creditNotes,auditLogCount:auditLogs.length,nextEntryNo,nextInvoiceNo,
       ledger:{debit:a.totalDebit,credit:a.totalCredit,balanced:a.isBalanced,profit:a.incomeStatement.netProfit,second:z.getUnifiedCompanyMetrics('org-beta').netProfit},
       archivedInvoices:saved.tenants['org-alpha'].clientInvoices,archivedJournals:saved.tenants['org-alpha'].journalEntries,
       archivedSecond:saved.tenants['org-beta'].journalEntries};
   },key)
 }
 async function archives(){
   // The native app writes two persistent IndexedDB copies alongside the small localStorage book.
   return p.evaluate(async key=>{
     const read=(name,store,handle)=>new Promise((resolve,reject)=>{
       const open=indexedDB.open(name);
       open.onupgradeneeded=()=>{open.transaction.abort();reject(Error('database missing'))};
       open.onerror=()=>reject('archive unavailable');
       open.onsuccess=()=>{
         const db=open.result, req=db.transaction(store,'readonly').objectStore(store).get(handle);
         req.onsuccess=()=>{const result=req.result;db.close();resolve(result)};
         req.onerror=()=>{db.close();reject('archive read failed')};
       };
     });
     const rows=await Promise.all([read('ZimamPermanentVault_v7','kv',key),read('ZimamCoreDB','tenants_vault','saas_master')]);
     return rows.map(row=>row?.tenants['org-alpha']??null);
   },key);
 }
 const checkpoint=async stage=>{
   const marks=await p.evaluate(()=>window.writeStats.splice(0));
   counts.push({stage,marks});
   assert.deepEqual(faults,[]);
   assert.equal(p.url(),home);
   assert.equal(ctx.pages().length,1);
   return marks;
 };
 async function fromHome(){
   await loc('#dheeban-emblem-wrap').waitFor();
   assert.equal(await loc('#zt-home').innerText(),'تحديث');
   assert(await loc('#zt-home').isVisible());
   if(html===base)assert.equal(await loc('#zt-home').getAttribute('href'),'https://sactracking.com/live');
   else{
     const refresh=loc('#zt-home');
     assert.equal(await refresh.getAttribute('href'),null);
     assert.equal(await refresh.getAttribute('aria-controls'),'zh-map');
     assert.equal(await refresh.evaluate(n=>n.tagName),'BUTTON');
     assert(await loc('#zh-refresh').isVisible());
   }
   assert(!await loc('#ztm-launch').count());
   await loc('#zimam-edge-swipe-handle').tap();
   await loc('#zimam-right-sections-list [data-right-nav="invoicing"]').tap();
   await loc('#cfo-cinv').waitFor();
   await loc('#btn-post-cinv').waitFor();
   await loc('#posted-invoices-lifecycle-panel').waitFor();
   assert.equal(await loc('#cinv-cli-sel').inputValue(),client);
 }
 async function checkPosted(){
   const b=await books();
   assert.equal(b.clientInvoices.length,1);
   const inv=b.clientInvoices[0];
   assert.deepEqual(inv.tripIds,[tripId]);
   assert.equal(inv.tripsCount,1);
   assert.equal(inv.totalTons,27);
   assert.equal(inv.cargoValueNet,1809);
   assert.equal(inv.vatAmount,271.35);
   assert.equal(inv.totalWithVat,2080.35);
   assert.equal(inv.lifecycleStage,'POSTED');
   assert.equal(b.trips.length,1);
   assert.equal(b.trips[0].lockedByInvoiceNo,inv.invoiceNo);
   assert.equal(b.proformaInvoices.length,1);
   assert.equal(b.proformaInvoices[0].proformaNo,'DRAFT-31');
   assert.equal(b.journalEntries.length,7);
   assert.equal(b.ledger.balanced,true);
   assert.equal(b.ledger.debit,b.ledger.credit);
   assert.equal(b.ledger.second,13);
   assert.equal(b.archivedSecond.length,2);
   assert.deepEqual(b.archivedInvoices,b.clientInvoices);
   assert.deepEqual(b.archivedJournals,b.journalEntries.map(j=>({docUrl:'',...j})));
   const snapshots=await archives();
   for(const saved of snapshots){
     assert.deepEqual(saved.clientInvoices,b.archivedInvoices);
     assert.deepEqual(saved.journalEntries,b.archivedJournals);
     assert.deepEqual(saved.proformaInvoices,b.proformaInvoices);
   }
   const storageSnapshot=await p.evaluate(()=>JSON.stringify([window.__ZIMAM_OS_V21__.getActiveDb(),{...localStorage},{...sessionStorage}]));
   const card=loc('#posted-invoices-lifecycle-panel');
   assert((await card.innerText()).includes(inv.invoiceNo));
   assert((await loc('#proforma-drafts-panel').innerText()).includes('DRAFT-31'));
   assert.equal(await loc(audit).count(),shouldHaveAudit?1:0);
   if(shouldHaveAudit){
     const d=loc(audit);
     assert.equal(await d.getAttribute('data-state'),'matched',(await d.innerText()));
     await d.locator('summary').tap();
     assert(await d.evaluate(el=>el.open));
     const evidence=await d.innerText();
     assert(evidence.includes(docNo),evidence);
     assert(!evidence.includes('الفرع المعزول'));
     await d.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
     await p.waitForTimeout(200);
     await shot('audit');
     const dim=await d.evaluate(el=>({left:el.getBoundingClientRect().left,right:el.getBoundingClientRect().right,width:innerWidth,over:el.scrollWidth-el.clientWidth}));
     assert(dim.left>=-1&&dim.right<=dim.width+1&&dim.over<=1,JSON.stringify(dim));
     await d.locator('summary').tap();
     assert(!await d.evaluate(el=>el.open));
     assert.deepEqual(await books(),b);
   }
   assert.equal(await p.evaluate(()=>JSON.stringify([window.__ZIMAM_OS_V21__.getActiveDb(),{...localStorage},{...sessionStorage}])),storageSnapshot);
   assert.deepEqual(await archives(),snapshots);
   return b;
 }
 try {
   await p.goto(home,{timeout:35000});
   await fromHome();
   await checkpoint('boot');
   if(review)return await review({p,loc,books,checkpoint,shot});
   {
     const before=await books();
     assert.equal(before.clientInvoices.length,0);
     assert.equal(before.journalEntries.length,2);
     assert.equal(before.trips.length,1);
     assert.equal(await loc(audit).count(),0);
     await loc('#btn-post-cinv').tap();
     await p.waitForFunction(()=>window.__ZIMAM_OS_V21__.getActiveDb().clientInvoices.length===1);
     await p.waitForTimeout(350);
     await checkpoint('native-post');
   }
   const posted=await checkPosted();
   assert.deepEqual(await checkpoint('audit'),[]);
   const stored=await p.evaluate(key=>JSON.parse(localStorage.getItem(key)),key);
   if(reloadHtml!==html){
     html=reloadHtml;
     shouldHaveAudit=true;
   }
   await p.reload({timeout:35000});
   await fromHome();
   await checkpoint('reopen');
   const reopened=await checkPosted();
   assert.deepEqual(reopened,{...posted,journalEntries:posted.archivedJournals,trips:posted.trips.map(t=>({docUrl:'',...t}))});
   assert.deepEqual(await checkpoint('audit-after-reopen'),[]);
   console.log('PASS',label,width,hash(html),posted.ledger,counts);
   return {posted,reopened,stored,counts};
 }catch(error){
   await shot('failed').catch(()=>{});
   console.error(label,faults,counts);
   console.error(await p.evaluate(()=>[document.body.dataset.activeView,document.querySelector('#posted-invoices-lifecycle-panel')?.innerText?.slice(0,200),document.querySelector('#cinv-hard-lock-banner')?.innerText?.slice(0,200)]).catch(()=>{}));
   throw error;
 } finally {await ctx.close()}
}
module.exports={run,base,candidate,hash,audit,width};
if(require.main===module)(async()=>{
 const browser=await chromium.launch({headless:true,executablePath:require('./support.cjs').chrome,
   args:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND']});
 try{
   const old=await run(browser,base,'baseline',false);
   if(hash(base)===hash(candidate))return;
   const changed=await run(browser,candidate,'candidate',true);
   assert.deepEqual(changed.posted,old.posted);
   assert.deepEqual(changed.reopened,old.reopened);
   assert.deepEqual(changed.counts,old.counts);
   const carried=await run(browser,base,'inherited',false,candidate);
   assert.deepEqual(carried.reopened,old.reopened);
   // v22 writes one extra version stamp on first upgrade only. Never exempt ledger writes.
   assert.deepEqual(carried.counts,old.counts.map(x=>x.stage==='reopen'?{...x,marks:['upgrade_21.2.0_to_22.0.0',...x.marks]}:x));
   console.log('PASS native invoice post identical vs baseline, archived baseline store opened unchanged, no writes on audit');
 }finally {await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
