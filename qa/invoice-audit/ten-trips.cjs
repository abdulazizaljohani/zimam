'use strict';
// Unmodified application bytes. Only the throwaway browser's storage has these records.
const fs=require('node:fs'),assert=require('node:assert/strict'),path=require('node:path');
const {createHash}=require('node:crypto');
const {pw:{chromium},chrome,html}=require('./support.cjs');
const home='https://abdulazizaljohani.github.io/zimam/?v=9.0&ota=6ba90632';
const source=fs.readFileSync(process.argv[2]||html);
const date='12/12/2026',client='عميل اختبار النقل',storeKey='zimam_saas_v61_clean';
const digits=s=>s.replace(/[٠-٩۰-۹]/g,c=>String(c.charCodeAt(0)&15)).replace(/[٬,\u061c\u200e\u200f]/g,'').replace(/٫/g,'.').replace(/−/g,'-');
const arabic=n=>String(n).replace(/\d/g,c=>'٠١٢٣٤٥٦٧٨٩'[+c]);
const hash=s=>createHash('sha256').update(s).digest('hex');

// Independent expectations in halalas, no reuse of the application calculator.
// The two duplicate references belong to separate posted invoices.
const cases=[
  {n:1,delta:24000,tax:3600,net:2160,vat:324,tons:27,qty:30,rate:80,earned:2400},
  {n:2,delta:-10050,tax:-1507,net:1809,vat:271.35,tons:27,qty:25.5,rate:67,earned:1708.5},
  {n:3,delta:0,tax:0,net:2200,vat:330,tons:28,qty:28,rate:80,earned:2240,discount:40},
  {n:4,delta:2125,tax:319,net:1180,vat:177,tons:28,qty:28500,rate:42.5,earned:1211.25,unit:'كجم',discount:10},
  {n:5,reason:/ربط فاتورة/,noInvoice:true},
  {n:6,reason:/سعر الطن/,noRate:true},
  {n:7,reason:/اعتماده/,pending:true},
  {n:8,reason:/تكراره/,doc:'00008'},
  {n:9,reason:/تكراره/,doc:'٠٠٠٠٨'},
  {n:10,reason:/الوحدة/,unit:'لتر'}
];
function book(){
  const tenant={id:'test',name:'منشأة التحقق الاصطناعية',profile:{currency:'SAR'},trips:[],clientInvoices:[],
    journalEntries:[],syncConfig:{autoSync:false},creditNotes:[],deletedTombstones:[]};
  for(const c of cases){
    const {n,qty=30,rate=80,earned=2400,tons=27,net=2160,vat=324,unit='طن',discount=0}=c;
    const doc=c.doc||String(n).padStart(5,'0'),invoiceNo='INV-'+n,entryNo=500+n,tareWt=unit==='كجم'?12000:12;
    const t={id:'T-'+n,tripNo:String(n+100),sourceDocNo:doc,docNo:doc,source:'مصنع التجربة',dest:'الرياض',
      date,loadingDate:date,unloadingDate:date,client,driver:'سائق الاختبار',plateNo:'QA-'+n,delivered:true,
      auditStatus:c.pending?'pending_audit':'approved',isDraft:false,auditedBy:'مدقق افتراضي',auditedAt:date,
      grossWt:qty+tareWt,tareWt,netQty:qty,unit,pricingBasis:'بالطن',salesOrderNo:'SO-'+n,
      unitPrice:rate,suggestedRate:90,netRevenue:earned,lockedByInvoiceNo:c.noInvoice?'':invoiceNo};
    if(c.noRate)delete t.unitPrice;
    tenant.trips.push(t);
    if(c.noInvoice)continue;
    const gross=Number((net+vat).toFixed(2));
    tenant.clientInvoices.push({invoiceNo,entryNo,date,clientName:client,tripIds:[t.id],tripsCount:1,discount,
      lifecycleStage:'POSTED',totalTons:tons,cargoValueNet:net,vatAmount:vat,totalWithVat:gross});
    for(const [accountCode,debit,credit] of [['11030155',gross,0],['601010002',0,net],['23050002',0,vat]]){
      tenant.journalEntries.push({date,entryNo,accountCode,debit,credit,vendor:client,status:'معتمد ✓'});
    }
  }
  return {activeTenantId:'test',tenants:{test:tenant,other:{id:'other',name:'منشأة أخرى',trips:[]}}};
}

// Boundary cases are separate throwaway contexts. Vary a single field of the
// first posted invoice so its journal and all other data are still identical.
const limits=[
  ['null-discount', t=>t.clientInvoices[0].discount=null, false],
  ['zero-discount', t=>t.clientInvoices[0].discount=0, true],
  ['legacy-single', t=>delete t.clientInvoices[0].discount, true],
  ['other-reference', t=>t.journalEntries[1].invoiceNo='INV-OTHER', false],
  ['pending', t=>t.trips[0].auditStatus='pending_audit', false],
  ['no-approved-rate', t=>delete t.trips[0].unitPrice, false],
  ['cancelled', t=>t.clientInvoices[0].paymentStatus='cancelled', false]
];
async function test(browser,width,variant){
  const ctx=await browser.newContext({viewport:{width,height:[360,390].includes(width)?800:844},locale:'ar-SA',timezoneId:'Asia/Riyadh',
    isMobile:true,hasTouch:true,serviceWorkers:'block',permissions:[]});
  const errors=[];
  try{
    ctx.setDefaultTimeout(15000);
    await ctx.routeWebSocket('**/*',w=>{errors.push('socket');w.close()});
    await ctx.route('**/*',r=>{
      const req=r.request();
      if(req.method()==='GET'&&req.isNavigationRequest()&&req.url()===home)
        return r.fulfill({body:source,contentType:'text/html; charset=utf-8'});
      if(req.url()==='https://api.github.com/repos/abdulazizaljohani/zimam/commits?per_page=1'&&req.method()==='GET')
        return r.fulfill({json:[]});
      if(req.method()!=='GET'||['document','xhr','fetch','ping','eventsource'].includes(req.resourceType()))
        errors.push(req.resourceType());
      return r.abort();
    });
    const fixture=book();
    if(variant)variant[1](fixture.tenants.test);
    await ctx.addInitScript(([key,data])=>{
      if(!localStorage.getItem(key))localStorage.setItem(key,JSON.stringify(data));
    },[storeKey,fixture]);
    const p=await ctx.newPage(),loc=s=>p.locator(s);
    await p.clock.setFixedTime(new Date('2026-12-12T12:00:00Z'));
    p.on('pageerror',e=>errors.push(e.message));
    const response=await p.goto(home,{timeout:45000});
    assert.equal(hash(await response.body()),hash(source));
    const books=()=>p.evaluate(key=>{
      const fields=t=>[t.trips,t.clientInvoices,t.journalEntries,t.creditNotes,t.proformaInvoices,t.dieselPayments,
        t.nextInvoiceNo,t.nextEntryNo,t.bookBankBalance,t.accounts];
      const saved=JSON.parse(localStorage.getItem(key)).tenants;
      return JSON.stringify([fields(window.__ZIMAM_OS_V21__.getActiveDb()),fields(saved.test),fields(saved.other)]);
    },storeKey).then(hash);
    const before=await books();
    const shot=async name=>{
      if(!process.env.ZIMAM_SHOTS)return;
      await p.screenshot({path:path.join(process.env.ZIMAM_SHOTS,width+'-'+name+'.png'),animations:'disabled'});
    };
    const stage=loc('#dheeban-result-stage');
    const ask=async q=>{
      await loc('#dheeban-text-in').fill(q);
      await loc('#btn-dheeban-send').tap();
      await p.waitForFunction(()=>!document.getElementById('dheeban-text-in').value);
      await stage.waitFor();
    };
    if(variant){
      const [label,,show]=variant;
      if(!await loc('#dheeban-text-in').isVisible())await loc('#btn-mic-tilt-to-text').tap();
      await ask('فرق فاتورة الرحلة ١٠١');
      await stage.getByText('الرحلة 00001',{exact:true}).first().waitFor();
      const text=digits(await stage.innerText());
      const amount=/240[.]00 ر[.]س قبل الضريبة/.test(text);
      const vat=/فرق الضريبة وحدها [+]36[.]00/.test(text);
      assert.equal(await stage.locator('.zi-freight').count(),Number(show),label);
      assert.equal(amount,show,label);
      assert.equal(vat,show,label);
      if(!show){
        assert.match(text,/لا يمكن احتساب الفرق/);
        assert.doesNotMatch(text,/ر[.]س|ريال/);
      }
      assert(await stage.evaluate(e=>e.scrollWidth<=e.clientWidth+1));
      await shot(label);
      assert.equal(await books(),before);
      assert.equal(p.url(),home);
      assert.deepEqual(errors,[]);
      console.log('PASS',width,label,show?'240 net, 36 VAT':'withheld','unchanged books');
      return;
    }
    // Exercise the actual microphone button and dispatch, with synthetic browser events.
    const say=async q=>{
      p.once('dialog',d=>d.type()==='confirm'&&d.message().includes('مزوّد المتصفح')?d.accept():d.dismiss());
      await p.evaluate(()=>{
        window.SpeechRecognition=window.webkitSpeechRecognition=class {
          start(){window.rec=this;this.onstart?.()}
          stop(){} abort(){}
        };
      });
      await loc('#dheeban-emblem-wrap').tap();
      await p.waitForFunction(()=>window.rec?.lang==='ar-SA');
      await p.evaluate(transcript=>{
        window.rec.onresult({resultIndex:0,results:[Object.assign([{transcript}],{isFinal:true})]});
        window.rec.onend();
        window.rec.onend();
      },q);
    };
    await loc('#voice-guide-btn').tap();
    await loc('#voice-guide').waitFor();
    let positive=0,negative=0,zero=0,skipped=0;
    for(const c of cases){
      await (c.n===1?say:ask)('وين راحت فلوس الرحلة '+arabic(c.n+100)+'؟');
      const ref='الرحلة '+(c.doc||String(c.n).padStart(5,'0'));
      await stage.getByText(ref,{exact:true}).first().waitFor();
      const card=stage.locator('.zi-freight');
      const body=digits(await stage.innerText());
      if(c.delta==null){
        assert.equal(await card.count(),0,body);
        assert.match(body,c.reason);
        assert.doesNotMatch(body,/ر\.س|ريال/);
        skipped++;
      }else{
        assert.equal(await card.count(),1,body);
        const delta=digits(await card.locator('.zi-verdict strong').innerText());
        const signed=n=>(n>0?'+':'')+(n/100).toFixed(2);
        assert.equal(delta,signed(c.delta)+' ر.س قبل الضريبة');
        assert(body.includes('فرق الضريبة وحدها '+signed(c.tax)),body);
        for(const s of ['سند الميزان','سعر الطن من الرحلة المعتمدة','SO-'+c.n,'INV-'+c.n,'قيد '+(500+c.n),
          c.rate.toFixed(2),c.earned.toFixed(2),c.net.toFixed(2),c.vat.toFixed(2),(c.discount||0).toFixed(2)])assert(body.includes(s),body);
        assert.match(body,c.delta>0?/نقص الفوترة/:c.delta<0?/الزيادة قبل المطالبة/:/لا يلزم تعديل/);
        if(c.n===4)assert.match(body,/28500 كجم أي 28.5 طن/);
        assert(await card.evaluate(e=>e.scrollWidth<=e.clientWidth+1&&e.getBoundingClientRect().left>=-1&&
          e.getBoundingClientRect().right<=innerWidth+1));
        if(c.delta>0)positive+=c.delta;
        else if(c.delta<0)negative+=c.delta;
        else zero++;
      }
      if(process.env.ZIMAM_SHOTS&&[1,2,3,4,6,9].includes(c.n)){
        await (c.delta==null?stage:card).evaluate(e=>e.scrollIntoView({block:'center',behavior:'instant'}));
        await shot('trip-'+c.n);
      }
      assert.equal(await books(),before);
      console.log('PASS',width,'trip',c.n,c.delta??'withheld',c.tax??'withheld');
    }
    assert.deepEqual([positive,negative,zero,skipped],[26125,-10050,1,6]);
    // Exercise the existing local report, including its actual totals and omissions.
    await ask('جدول رحلات اليوم رقم السند وفرق الفاتورة');
    const table=loc('#zs-trip-preview table');
    await table.waitFor();
    const data=await table.evaluate(t=>[...t.rows].map(row=>[...row.cells].map(c=>c.innerText)));
    const col=data[0].findIndex(s=>s.includes('فرق'));
    assert(col>=0,JSON.stringify(data[0]));
    // The pre-gate branch listed pending 00007 with no amount. Only approved,
    // unique tickets belong in the report, although all ten can be reviewed.
    const references=data.slice(1,-1).map(row=>digits(row[0])).sort();
    assert.deepEqual(references,['00001','00002','00003','00004','00005','00006','00010']);
    assert(!/00007|00008/.test(digits(JSON.stringify(data))),'pending and both duplicate references withheld');
    const byReference=Object.fromEntries(data.slice(1,-1).map(row=>[digits(row[0]),digits(row[col])]));
    assert.deepEqual(byReference,{'00001':'240','00002':'-100.5','00003':'0','00004':'21.25',
      '00005':'—','00006':'—','00010':'—'});
    const nums=data.slice(1,-1).map(row=>digits(row[col])).filter(s=>/^-?\d+(\.\d+)?$/.test(s));
    assert.deepEqual(nums.map(Number).sort((a,b)=>a-b),[-100.5,0,21.25,240],JSON.stringify(data));
    assert.equal(Number(digits(data.at(-1)[col])),160.75);
    assert.equal(await books(),before);
    await loc('#zimam-edge-swipe-handle').tap();
    await loc('#zimam-right-sections-list [data-right-nav="invoicing"]').tap();
    const slot=loc('.zi-weight-slot[data-invoice="INV-2"]');
    const drawer=slot.locator('.zi-close-review');
    await drawer.locator('summary').tap();
    const evidence=drawer.locator('.zi-freight');
    await evidence.waitFor();
    assert.equal(await evidence.count(),1);
    assert.equal(digits(await evidence.locator('strong').innerText()),'-100.50 ر.س قبل الضريبة');
    await evidence.evaluate(e=>e.scrollIntoView({block:'center',behavior:'instant'}));
    await shot('archive');
    assert.equal(await books(),before);
    assert.equal(p.url(),home);
    assert.deepEqual(errors,[]);
    console.log('PASS',width,'report 160.75, archive, unchanged books',before,'no provider requests');
  }finally{await ctx.close()}
}

(async()=>{
  console.log('HTML',hash(source),home);
  const browser=await chromium.launch({executablePath:chrome,headless:true,
    args:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND']});
  try{
    if(process.argv[3]==='--limits'){
      for(const [index,variant] of limits.entries())await test(browser,index%2?390:360,variant);
    }else{
      const widths=process.argv[3]?[Number(process.argv[3])]:[320,360,390,430];
      for(const width of widths)await test(browser,width);
    }
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
