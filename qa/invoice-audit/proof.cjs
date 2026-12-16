'use strict';
// In-memory functional tests only. This file never becomes part of the website.
const fs=require('node:fs'), assert=require('node:assert/strict'), crypto=require('node:crypto');
const {chromium}=require('./support.cjs').pw;
const url='https://abdulazizaljohani.github.io/zimam/?v=9.0&ota=6ba90632';
const src=fs.readFileSync(process.argv[2]||require('./support.cjs').html,'utf8');
const anchor='      // Wire Command Palette Listeners';
assert.equal(src.split(anchor).length,2);
const html=src.replace(anchor,`
      window.__auditProof={makeInvoiceWeightReader,invoiceWeightMarkup,
        refresh:renderInvoiceWeightAudits,
        archive:()=>{switchStation('invoicing');renderClientInvoiceView()},
        rights:r=>{authSession={...authSession,...r};applyAuthRoleUi()},
        trial:value=>{z21TrialActive=value;renderInvoiceWeightAudits()}};
`+anchor);
const df='11/11/2026',name='شركة تدقيق محلية',client='عميل اختبار';
const trip=(id='unique',qty=31,rate=73,ref='W-157')=>({
 id,docNo:ref,sourceDocNo:ref,tripNo:'757',source:'مصنع اختبار',dest:'حائل',date:df,loadingDate:df,unloadingDate:'12/11/2026',isDraft:false,delivered:true,auditStatus:'approved',auditedBy:'مراجع',auditedAt:'12/11/2026 13:00',client,driver:'سائق',plateNo:'TEST',grossWt:qty+13,tareWt:13,netQty:qty,unit:'طن',pricingBasis:'بالطن',unitPrice:rate,netRevenue:Math.round(qty*rate*100)/100,needsReview:false,lockedByInvoiceNo:'I-5',billingStatus:'مفوترة وممرحلة'
});
const base=(billed=29,net=2117,discount=0,ts=[trip()])=>{
 const vat=Math.round(net*15)/100,gross=Math.round((net+vat)*100)/100,date='13/11/2026',entryNo=71;
 const j=(accountCode,debit,credit)=>({entryNo,date,accountCode,debit,credit,vendor:client,status:'معتمد ✓'});
 return {id:'co',name,profile:{name},syncConfig:{autoSync:false},trips:ts,clientInvoices:[
  {invoiceNo:'I-5',date,clientName:client,tripsCount:ts.length,tripIds:ts.map(t=>t.id),lifecycleStage:'POSTED',discount,totalTons:billed,cargoValueNet:net,totalWithVat:gross,vatAmount:vat,entryNo,paymentStatus:'غير مسددة',creditNotesTotal:0}],
  journalEntries:[j('11030155',gross,0),j('601010002',0,net),j('23050002',0,vat)],creditNotes:[],deletedTombstones:[]};
};
(async()=>{
 const browser=await chromium.launch({executablePath:require('./support.cjs').chrome,headless:true,args:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND']});
 try{
 const ctx=await browser.newContext({locale:'ar-SA',timezoneId:'Asia/Riyadh',viewport:{width:360,height:800},isMobile:true,hasTouch:true,serviceWorkers:'block'});
 const errors=[];
 await ctx.route('**/*',r=>{
   if(r.request().url()===url&&r.request().isNavigationRequest())return r.fulfill({body:html,contentType:'text/html; charset=utf-8'});
   if(r.request().url()==='https://api.github.com/repos/abdulazizaljohani/zimam/commits?per_page=1')return r.abort();
   if(['fetch','xhr','ping','document'].includes(r.request().resourceType()))errors.push('unexpected request');
   return r.abort();
 });
 const p=await ctx.newPage();
 p.on('pageerror',err=>errors.push(err.message));
 await p.addInitScript(t=>localStorage.setItem('zimam_saas_v61_clean',JSON.stringify({activeTenantId:'co',tenants:{co:t}})),base());
 await p.goto(url);
 await p.waitForFunction(()=>!!window.__auditProof);
 let count=0;
 const check=async (label,b,state='unknown',delta=undefined)=>{
   const r=await p.evaluate(b=>{
    const freeze=o=>{if(o&&typeof o==='object'){Object.values(o).forEach(freeze);Object.freeze(o)}};
    freeze(b);
    const w=window.__auditProof;
    const result=w.makeInvoiceWeightReader(b)(b.clientInvoices[0]);
    const el=document.createElement('div');el.innerHTML=w.invoiceWeightMarkup(result);
    return {result,markup:el.innerHTML,text:el.textContent,hostile:!!el.querySelector('img,script,a,button,input')};
   },b);
   assert.equal(r.result.state,state,label+' '+r.text);
   assert.equal(r.result.delta,delta,label+' delta');assert(!r.hostile);
   if(state==='unknown'){assert.deepEqual(Object.keys(r.result).sort(),['reason','state']);assert.doesNotMatch(r.text,/ريال|ر\.س|\d|[٠-٩]/)}
   if(['short','over'].includes(state))assert.match(r.markup,/class="zi-amount"/);
   console.log('PASS',++count,label);
 };
 await check('سند واحد بنقص موثق',base(),'short',14600);
 await check('متطابق بلا نقص',base(31,2263),'matched',0);
 await check('كمية فاتورة أعلى',base(32,2336),'over',-7300);
 await check('خصم موثق لا يدخل في الفارق',base(29,2000,117),'short',14600);
 await check('كيلوغرام واحد وهلل دقيقة',base(30.999,2262.93),'short',7);
 const two=[trip(),trip('second',10,73,'W-159')],mixed=[trip(),trip('second',10,69,'W-159')];
 await check('فاتورة مجمعة متجانسة',base(38,2774,0,two),'short',21900);
 await check('أسعار مختلفة مع تطابق الترحيل',base(41,2953,0,mixed),'matched',0);
 await check('فرق إجمالي غير قابل للتوزيع',base(40,2880,0,mixed));
 await check('خصم دون اتساق صافي الفاتورة',base(29,2117,15));
 await check('إجمالي غير قابل للمطابقة',base(31,2250));
 await check('فرق باتجاه مخالف',base(32,2100));
 for(const s of ['PAID','SENT','PARTIAL']){const b=base();b.clientInvoices[0].lifecycleStage=s;await check(s,b,'short',14600)}
 const altered=(make=base,change=()=>{})=>{const b=make();change(b,b.trips[0],b.clientInvoices[0],b.journalEntries);return b};
 for(const [msg,change] of [
  ['اشتراك فاتورتين في قيد واحد',(b,t,i)=>b.clientInvoices.push({...i,invoiceNo:'other',tripIds:['other']})],
  ['حساب مدين لا يعود للعميل',(b,t,i,j)=>j[0].accountCode='other'],
  ['إشارة قديمة لتسوية دائنة',(b,t,i)=>i.creditNoteTotal=440],
  ['عملة أجنبية معلنة',(b,t,i)=>i.currencyCode='USD'],
  ['تعارض الرقم الضريبي',(b,t,i)=>{i.clientVat='1';t.clientVat='2'}],
  ['سند ناقص',b=>b.trips=[]],
  ['معرف رحلة مكرر',(b,t)=>b.trips.push({...t})],
  ['تذكرة مكررة بأرقام عربية',(b,t)=>b.trips.push({...t,id:'other',docNo:'W-١٥٧',sourceDocNo:'W-١٥٧',lockedByInvoiceNo:''})],
  ['رقم فاتورة مكرر',(b,t,i)=>b.clientInvoices.push({...i,invoiceNo:'I-٥'})],
  ['رحلة مذكورة على فاتورتين',(b,t,i)=>b.clientInvoices.push({...i,invoiceNo:'other'})],
  ['فاتورة مشطوبة',(b,t,i)=>b.deletedTombstones.push({table:'clientInvoices',recordId:i.invoiceNo})],
  ['سند مشطوب',(b,t)=>b.deletedTombstones.push({table:'trips',recordId:t.id})],
  ['سند مرتبط غير مذكور بالفاتورة',b=>b.trips.push(trip('more',15,15,'W-X'))],
  ['تسوية دائنة ذات مرجع عربي',b=>b.creditNotes.push({originalInvoiceNo:'I-٥'})],
  ['تسوية مدينة قديمة',b=>b.creditDebitNotes=[{invoiceNo:'I-5'}]],
  ['قيد مفقود',b=>b.journalEntries=[]],
  ['قيد مثنى',(b,t,i,j)=>j.push(...j)],
  ['قيد غير متزن',(b,t,i,j)=>j[0].debit-=0.01],
  ['حساب إيراد آخر',(b,t,i,j)=>j[1].accountCode='other'],
  ['عكس القيد',(b,t,i,j)=>j[0].status='معكوس رقابياً'],
  ['طرف قيد تابع لشركة أخرى',(b,t,i,j)=>j[0].companyId='other'],
  ['سطر يومية معلق',(b,t,i,j)=>j[1].auditStatus='pending'],
  ['تاريخ قيد مختلف',(b,t,i,j)=>j[0].date='14/11/2026']
 ])await check(msg,altered(base,change));
 for(const [field,value] of Object.entries({auditStatus:'pending_audit',isDraft:true,sourceDocNo:'',source:'',docNo:'W-Z',unit:'لتر',pricingBasis:'رد مقطوع',netQty:30,netRevenue:1,tareWt:0,grossWt:0,unitPrice:-2,lockedByInvoiceNo:'other',client:'مختلف',auditedBy:'',auditedAt:'',tenantId:'other',deleted:true,delivered:false,unloadingDate:'15/11/2026',loadingDate:'31/11/2026',isDemo:true}))
  await check('سند '+field,altered(base,(b,t)=>t[field]=value));
 for(const [field,value] of Object.entries({lifecycleStage:undefined,auditStatus:'pending',source:'unknown',isProforma:true,disputeReason:'نزاع',cancelled:true,isDraft:true,status:'ملغاة',isDeleted:true,creditNotesTotal:12,debitedAmount:14,tripIds:['bad'],tripsCount:2,clientName:'مختلف',clientId:'other',companyId:'other',totalTons:0,vatAmount:310,totalWithVat:1,cargoValueNet:2001,entryNo:8,date:'',discount:-1})){
   if(field!=='source')await check('فاتورة '+field,altered(base,(b,t,i)=>i[field]=value));
 }
 for(const stage of ['REVERSED','DEBIT_ADJUSTED','DRAFT','CANCELLED_BY_CN','DISPUTED','CREDITED_CANCELLED','CREDITED_ADJUSTED','PENDING'])
  await check(stage,altered(base,(b,t,i)=>i.lifecycleStage=stage));
 await check('فاتورة فردية دون حقل خصم',altered(base,(b,t,i)=>delete i.discount),'short',14600);
 await check('قيمة الخصم مجهولة صراحة',altered(base,(b,t,i)=>i.discount=null));
 await check('فاتورة مجمعة دون حقل خصم',altered(()=>base(38,2774,0,two),(b,t,i)=>delete i.discount));
 for(const [msg,change] of [
  ['معرّف فاتورة الرحلة يشير إلى سجل آخر',(b,t,i)=>{i.id='F-1';t.clientInvoiceId='F-2'}],
  ['معرّف فاتورة مكرر برقم فاتورة مختلف',(b,t,i)=>{
    i.id='F-1';b.clientInvoices.push({...i,id:'F-١',invoiceNo:'I-6',entryNo:72,tripIds:['other']});
  }],
  ['شطب برقم الفاتورة مع وجود معرّف داخلي',(b,t,i)=>{
    i.id='F-1';b.deletedTombstones.push({table:'clientInvoices',recordId:i.invoiceNo});
  }],
  ['إلغاء مسجل في حالة السداد',(b,t,i)=>i.paymentStatus='cancelled'],
  ['مرجع فاتورة مختلف في قيد الإيراد',(b,t,i,j)=>j[1].invoiceNo='I-6'],
  ['عملة المنشأة تختلف عن الريال',b=>b.profile.currency='USD'],
  ['سند لا يزال بحاجة للمراجعة',(b,t)=>t.needsReview=true],
  ['سعر مقترح فقط دون سعر معتمد',(b,t)=>{t.suggestedRate=t.unitPrice;delete t.unitPrice}],
  ['كسور كيلوغرام مع بقاء الصافي صحيحًا',(b,t)=>{t.grossWt=44.0001;t.tareWt=13.0001}],
  ['وحدة وزن غير مدعومة',(b,t)=>t.unit='رطل']
 ])await check(msg,altered(base,change));
 // The reviewed image stores whole kilograms, while the trip stores tons.
 const scanned=patch=>altered(base,(b,t)=>{
   t.scanDocuments=[{id:'scan-1',tenantId:b.id,kind:'ticket',docNo:t.docNo,plate:t.plateNo,date:'2026-11-11',
     grossKg:44000,tareKg:13000,calculatedKg:31000,printedKg:null,reviewedPrintedKg:31000,
     status:'reviewed',reviewedBy:t.auditedBy,reviewedAt:'2026-11-12T10:00:00Z',...patch}];
 });
 await check('صافي صورة راجعه الموظف بالكيلوغرام يطابق السند بالطن',scanned(),'short',14600);
 await check('رقم صورة السند المراجعة يختلف عن الأصل',scanned({docNo:'W-158'}));
 await check('الصافي المطبوع بعد المراجعة يخالف الوزن المحسوب',scanned({reviewedPrintedKg:30999}));
 await check('مراجع صورة مجهول',scanned({reviewedBy:''}));
 await check('صورة مشطوبة',scanned({isDeleted:true}));
 await check('صورة لشاحنة أخرى',scanned({plate:'OTHER'}));
 await check('صورة ليوم آخر',scanned({date:'2026-11-10'}));
 await check('قائمة مرفقات تالفة',altered(base,(b,t)=>t.scanDocuments={}));
 await check('مرفق مفقود',altered(base,(b,t)=>t.scanDocuments=[null]));
 await check('اسم مصنع ونص سند غير موثوقين',altered(base,(b,t)=>{t.source='<img src=x>';t.docNo=t.sourceDocNo='<script>window.err=1</script>'}),'short',14600);
 await check('استبعاد مسودة غير مرتبطة',altered(base,(b,t)=>b.trips.unshift({...t,id:'other',auditStatus:'pending_audit',lockedByInvoiceNo:''})),'short',14600);
 const states=()=>p.locator('.zi-weight-audit').evaluateAll(nodes=>nodes.map(el=>el.dataset.state));
 await p.evaluate(()=>window.__auditProof.archive());
 assert.deepEqual(await states(),['short']);
 for(const [rights,expected] of [[{role:'company_admin',tenantId:'co',allowedStations:['invoicing']},true],[{tenantId:'other'},false],[{tenantId:'co',role:'driver'},false],[{role:'staff',allowedStations:['board']},false],[{role:'staff',allowedStations:['invoicing','scan']},true],[{portalRole:'client'},false],[{portalRole:'driver_field'},false],[{role:'super_admin',tenantId:null,portalRole:''},true]]){
  await p.evaluate(r=>window.__auditProof.rights(r),rights);
  assert.deepEqual(await states(),expected?['short']:[]);
  console.log('PASS',++count,JSON.stringify(rights));
 }
 await p.evaluate(()=>window.__auditProof.trial(true));assert.deepEqual(await states(),[]);
 await p.evaluate(()=>window.__auditProof.trial(false));assert.deepEqual(await states(),['short']);
 await p.evaluate(()=>window.dispatchEvent(new StorageEvent('storage',{key:'zimam_auth_session_v85'})));
 assert.deepEqual(await states(),[]);assert.deepEqual(errors,[]);
 console.log('PASS',++count,'زوال النتائج عند تبديل الجلسة أو تشغيل التجربة');
 console.log('PASS',count,'cases',crypto.createHash('sha256').update(src).digest('hex'));
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
