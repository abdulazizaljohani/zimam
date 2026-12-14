'use strict';
// Synthetic in-memory checks on the original assistant, never a live ledger.
const assert=require('node:assert/strict'),fs=require('node:fs'),{chromium}=require('playwright');
const anchor='      // Wire Command Palette Listeners';
const input=fs.readFileSync(process.argv[2]||'index.html','utf8');
assert.equal(input.split(anchor).length,2);
const html=input.replace(anchor,'window.__tripRun=(code,arg)=>eval("("+code+")")(arg);\n'+anchor);
const url='https://zimam.test/zimam/',key='zimam_saas_v61_clean';
const client='عميل التجربة',date='12/12/2026',day='2026-12-14';
const base={id:'t01',client,docNo:'00071',sourceDocNo:'00071',date,loadingDate:date,unloadingDate:date,
  driver:'مراجعة',plateNo:'TEST',source:'مصنع التجربة',dest:'الرس',delivered:true,unit:'طن',pricingBasis:'بالطن',
  netQty:28,grossWt:40.12,tareWt:12.12,unitPrice:80,netRevenue:2240,dieselLiters:50,isDraft:true,auditStatus:'pending_audit'};
const approved={...base,id:'t02',docNo:'00072',sourceDocNo:'00072',auditStatus:'approved',auditedAt:date,auditedBy:'فحص',isDraft:false};
const billed={...approved,id:'t03',docNo:'00073',sourceDocNo:'00073',lockedByInvoiceNo:'F-1'};
const seed={id:'A',name:'شركة تجريبية',trips:[base,approved,billed],syncConfig:{autoSync:false},clientInvoices:[
  {invoiceNo:'F-1',date,clientName:client,tripIds:[billed.id],lifecycleStage:'POSTED',tripsCount:1,
   totalTons:25,cargoValueNet:2000,vatAmount:300,totalWithVat:2300,entryNo:9,convertedFromProforma:'PF-21'}],
  journalEntries:[['11030155',2300,0],['601010002',0,2000],['23050002',0,300]].map(([accountCode,debit,credit])=>(
    {accountCode,date,debit,credit,entryNo:9,vendor:client,status:'معتمد ✓'}))};
const store={activeTenantId:'A',tenants:{A:seed,B:{id:'B',name:'شركة أخرى',trips:[{...base,driver:'SECRET'}]}}};
(async()=>{
  const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||
    (fs.existsSync('/usr/bin/chromium')?'/usr/bin/chromium':undefined),args:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND']});
  try{
    const p=await browser.newPage({locale:'ar-SA',timezoneId:'Asia/Riyadh',viewport:{width:360,height:800},isMobile:true,hasTouch:true,serviceWorkers:'block'});
    const errors=[];
    p.setDefaultTimeout(5000);
    p.on('pageerror',e=>errors.push(e.message));
    await p.context().route('**/*',r=>{
      if(r.request().url()===url&&r.request().isNavigationRequest())return r.fulfill({body:html,contentType:'text/html; charset=utf-8'});
      if(r.request().method()!=='GET')errors.push('Unexpected network write');
      return r.abort();
    });
    await p.clock.setFixedTime(new Date(day+'T09:00:00Z'));
    await p.addInitScript(([k,s])=>{if(!localStorage.getItem(k))localStorage.setItem(k,JSON.stringify(s))},[key,store]);
    await p.goto(url);
    const run=(fn,arg)=>p.evaluate(([code,arg])=>window.__tripRun(code,arg),[String(fn),arg]);
    const ask=(q,source='text')=>run(([q,s])=>processDheebanUserCommand(q,null,s==='browser',s),[q,source]);
    const snapshot=()=>run(()=>JSON.stringify([db.journalEntries,db.clientInvoices,db.proformaInvoices,db.dieselPayments,db.invoices,db.nextEntryNo,db.nextInvoiceNo]));
    const stage=()=>p.locator('#dheeban-result-stage').innerText();
    const drafts=()=>run(()=>db.trips.find(x=>x.id==='t01').draftExpenses||[]);
    const original=await snapshot();
    const cmd='ضيف مصروف المواقف ٢٥ ريال لمسودة الرحلة ٠٠٠٧١';
    let n=0;
    const pass=message=>console.log('PASS',++n,message);
    assert.equal((await ask('اعرض سند الرحلة ٠٠٠٧١')).ok,true);
    assert.match(await stage(),/00071/);assert.doesNotMatch(await stage(),/SECRET/);
    assert.equal((await ask('اعرض سند الرحلة ٧١')).ok,false);
    pass('Exact references preserve initial zeros and company isolation');
    assert.match((await ask('وين راحت فلوس الرحلة؟')).spokenReply,/أي رحلة/);
    assert.match((await ask('وين راحت فلوس الرحلة ٠٠٠٧٣؟')).spokenReply,/٢٤٠|240/);
    assert.match(await stage(),/PF-21/);
    pass('Ambiguity and converted proforma with verified delta');
    await run(()=>{db.trips[2].grossWt=40;});
    assert.match((await ask('وين راحت فلوس الرحلة 00073')).spokenReply,/لا يمكن احتساب/);
    assert.doesNotMatch(await stage(),/٢٤٠|240/);
    assert.equal(await run(()=>zTrip.priorities()[0]?.kind),'weight');
    await run(()=>{db.trips[2].grossWt=40.12;});
    pass('Mismatched weight blocks amounts and elevates an actionable alert');
    await run(()=>{switchStation('invoicing');renderClientInvoiceView(false)});
    const drawer=p.locator('.zi-close-review').first();
    await drawer.evaluate(el=>el.open=true);
    await p.waitForFunction(()=>document.querySelector('.zi-close-review')?.textContent.includes('PF-21'));
    assert.match(await drawer.textContent(),/٢٤٠|240/);
    assert.equal(await snapshot(),original);
    pass('Read-only invoice drawer beside existing weight audit');
    assert.equal((await ask('جهز مطالبة الرحلة ٠٠٠٧٣')).ok,false);
    assert.equal((await ask('جهّز مطالبة الرحلة ٠٠٠٧٢','browser')).ok,true);
    await p.locator('#ztrip-select').click();
    assert.deepEqual(await run(()=>Array.from(document.querySelectorAll('[data-cinv-chk]:checked')).map(x=>x.dataset.cinvChk)),['t02']);
    assert.equal(await snapshot(),original);
    pass('Claim review selects only one eligible native row, no invoice or journal');
    await run(()=>returnToHomeView(true));
    for(const [q,s] of [[cmd,'model'],[cmd+'؟'],['لا '+cmd],[cmd.replace('٢٥','٢٥ دولار أو ٢٥')],[cmd.replace('٢٥','-٢٥')],[cmd.replace('٢٥','٢٥٫١١١')],[cmd.replace('٠٠٠٧١','٠٠٠٧٢')],[cmd.replace('٠٠٠٧١','٠٠٠٧٣')]]){
      const reply=await ask(q,s);
      assert(!reply.ok,JSON.stringify([q,reply]));assert.equal((await drafts()).length,0);
    }
    pass('Reject ambiguous, negated, foreign-source, invalid amount, approved and billed edits');
    for(const patch of [{currency:'USD'},{tenantId:'B'},{deleted:true},{lockedByInvoiceNo:'X'}]){
      await run(a=>Object.assign(db.trips[0],a),patch);
      assert(!(await ask(cmd)).ok);
      await run(a=>{for(const k in a)delete db.trips[0][k]},patch);
    }
    await run(()=>{db.trips.push({...db.trips[0],id:'other'})});
    assert.match((await ask(cmd)).spokenReply,/أي رحلة/);
    await run(()=>{db.trips.pop()});
    pass('Currency, record scope, tombstone, billing lock and collisions');
    await run(()=>{
      const t=db.trips[0];
      t.scanDocuments=[
        {id:'ticket-photo',kind:'ticket',docNo:'00071',status:'draft',printedKg:null,calculatedKg:28000,issues:['غير مقروء']},
        {id:'fuel-photo',kind:'diesel',docNo:'G-77',status:'draft',liters:45,amountHalalas:9870},
        {id:'foreign-photo',tenantId:'B',kind:'diesel',docNo:'SECRET',status:'draft',liters:55,amountHalalas:9870}];
    });
    await ask('اعرض سند الرحلة 00071');
    assert.match(await stage(),/الصافي المطبوع غير مقروء/);
    assert.match(await stage(),/كمية الإيصال تختلف/);
    assert.doesNotMatch(await stage(),/SECRET/);
    assert.equal(await p.locator('#dheeban-result-stage [data-scan-show]').count(),2);
    assert.equal(await run(()=>zTrip.priorities().some(x=>x.kind==='document')),true);
    await run(()=>{delete db.trips[0].scanDocuments});
    pass('Non-posting receipt and weight review, scoped photo buttons');
    await run(()=>{(db.dailyJournals||={})[zimamRiyadhDay()]={closed:true}});
    assert(!(await ask(cmd)).ok);
    await run(()=>{delete db.dailyJournals[zimamRiyadhDay()]});
    const disk=await run(k=>localStorage.getItem(k),key);
    await run(()=>{
      const original=Storage.prototype.setItem;
      window.__restoreTripStorage=()=>{Storage.prototype.setItem=original};
      Storage.prototype.setItem=function(k,v){if(k===SAAS_STORE_KEY)throw new DOMException('Quota','QuotaExceededError');return original.call(this,k,v)};
    });
    assert(!(await ask(cmd)).ok);
    await run(()=>window.__restoreTripStorage());
    assert.equal(await run(k=>localStorage.getItem(k),key),disk);
    assert.deepEqual(await drafts(),[]);
    pass('Closed day and strict local save rollback');
    const added=await ask(cmd,'browser');
    assert(added.ok,JSON.stringify(added));
    assert.equal((await drafts())[0].amountHalalas,2500);
    const saved=await run(k=>JSON.parse(localStorage.getItem(k)).tenants,key);
    assert.equal(saved.A.trips[0].draftExpenses[0].amountHalalas,2500);
    assert(!saved.B.trips[0].draftExpenses);
    assert.equal(await snapshot(),original);
    pass('Local durable note, no cross-company or financial mutation');
    await p.locator('#dheeban-result-stage [data-awn-undo-edit]').click();
    assert.equal((await drafts()).length,0);
    assert.equal(await snapshot(),original);
    pass('Undo through original voice edit control');
    const words=cmd.replace('٢٥','خمسة وعشرين');
    assert((await ask(words)).ok);
    assert.match((await ask(cmd)).spokenReply,/موجود/);
    assert.equal((await drafts()).length,1);
    assert.equal(await snapshot(),original);
    pass('Spoken amount parsing and idempotent duplicate rejection');
    await run(()=>{db.trips[0].notes='تعديل لاحق'});
    await ask('تراجع عن التعديل');
    assert.equal((await drafts()).length,1);
    await run(()=>{authSession={...authSession,role:'driver'}});
    assert(!(await ask('اعرض سند الرحلة 00071')).ok);
    assert.deepEqual(await run(()=>zTrip.priorities()),[]);
    pass('Stale undo rejected, restricted roles see no trip information');
    assert.deepEqual(errors,[]);
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
