'use strict';
// Real entry, fresh private profile and native file chooser. Only the generated
// company and accounts live in storage. No connector or external web request.
const path=require('node:path'),fs=require('node:fs');
const {make,ledger}=require('./documents.cjs');
module.exports=async({open,test,assert,out,entry,route,sha})=>{
  const file=make(out),home=entry+route;
  const driver='سائق الفحص',client='منشأة الفحص';
  const dec=x=>String(x).replace(/[٠-٩۰-۹]/g,v=>String(v.charCodeAt(0)&15)).replace(/٫/g,'.');
  let p;
  const id=k=>p.locator('#'+k),tap=k=>id(k).tap(),view=()=>p.evaluate(ledger);
  const quiet=()=>id('toast').waitFor({state:'hidden',timeout:6300});
  const mobile=async()=>{
    const box=await p.evaluate(()=>[innerWidth,innerHeight,document.documentElement.dir,document.documentElement.scrollWidth]);
    assert.deepEqual(box,[360,800,'rtl',360]);return box;
  };
  const check=(k,title,fn,mode='mobile-e2e')=>test(k,title,mode,async()=>{
    p=await open();
    try{
      const value=await fn();assert.deepEqual(p.errors,[]);return value;
    }catch(e){await p.shot('failure-'+k).catch(()=>{});throw e}
    finally{await p.close()}
  });
  const choose=async(button,payload,input)=>{
    const [chooser]=await Promise.all([p.waitForEvent('filechooser'),tap(button)]);
    assert.equal(await chooser.element().getAttribute('id'),input);
    await chooser.setFiles(payload);
  };
  async function asDriver(scenario='valid'){
    // Seed local identities only. Let the actual entry's login and routing run.
    await p.evaluate(({name,scenario})=>{
      const key='zimam_saas_v61_clean',store=JSON.parse(localStorage.getItem(key));
      const t=store.tenants[store.activeTenantId];
      t.companyCode='ZMM-TEST';t.profile.name='شركة الفحص التجريبية';
      t.drivers=[{id:'QA-2',name:'سائق آخر',truckCode:'9876'},{id:'QA-1',name,truckCode:'1234'},
        {id:'QA-9',name,truckCode:'1234',companyId:'QA-OTHER'}];
      if(scenario==='ambiguous')t.drivers.push({id:'QA-3',name,truckCode:'1234'});
      t.accessControl ||= {};
      t.accessControl.staffCodes=[{name,role:'driver',plate:scenario==='missing'?'00099':'١٢٣٤',accessCode:'qa-4701',active:true}];
      t.messages=[{to:'سائق آخر',body:'توجيه لسائق آخر'},{to:name,body:'مراجعة الشحنة'}];
      store.masterSecurity={...store.masterSecurity,ownerPin:'812946'};
      localStorage.setItem(key,JSON.stringify(store));
    },{name:driver,scenario});
    await p.goto(home+'&company=ZMM-TEST&role=driver&driver='+encodeURIComponent(driver)+'&code=qa-4701',{timeout:15000});
    assert.equal(await p.evaluate(()=>JSON.parse(localStorage.getItem('zimam_auth_session_v85'))?.role),'driver');
    await id('role-driver').waitFor();
  }
  async function asOwner(){
    await tap('dp-switch-session');await p.locator('[data-auth-tab=owner]').tap();
    await id('auth-owner-pin-in').fill('812946');await tap('btn-auth-owner-submit');
    await id('zimam-auth-modal').waitFor({state:'hidden'});
    assert.equal(await p.evaluate(()=>JSON.parse(localStorage.getItem('zimam_auth_session_v85'))?.role),'super_admin');
  }
  async function preview(name='ticket.png'){
    assert(await id('dp-upload-voucher').isVisible(),'Driver upload control unavailable');
    await choose('dp-upload-voucher',file(name),'dp-cam-file');
    await id('dp-confirm').waitFor();await p.locator('#dp-preview img').evaluate(e=>e.decode());
  }
  async function submit(){
    await tap('dp-confirm');
    await id('dp-preview').waitFor({state:'hidden'});
    const msg=await id('dp-feedback').innerText();
    assert.match(msg,/أُضيف السند/);return msg;
  }
  const queue=p=>p.locator('[data-driver-review]');
  async function current(){
    return p.evaluate(()=>{
      const t=window.__ZIMAM_OS_V21__.getActiveDb();
      return {trips:t.trips,invoices:t.clientInvoices,journal:t.journalEntries,next:t.nextInvoiceNo};
    });
  }
  await check('DP-VIEW','دخول السائق المطابق لاسمه ولوحته وعرضه دون حجب عند 360 × 800',async()=>{
    await asDriver();await quiet();
    assert.equal(await id('dp-name').textContent(),driver);
    assert.equal(await id('dp-plate').textContent(),'1234');
    for(const k of ['dp-admin','driver-portal-owner-guide','dheeban-live-shell','zimam-edge-swipe-handle','zimam-peeking-orb-btn','zimam-driver-inbox'])
      assert(!await id(k).isVisible(),k);
    assert.doesNotMatch(await id('dp-msgs-list').innerText(),/آخر/);
    assert.match(await id('dp-msgs-list').innerText(),/مراجعة الشحنة/);
    const target=await id('dp-upload-voucher').evaluate(e=>{
      const b=e.getBoundingClientRect();return b.height>=44&&b.bottom<=innerHeight&&e.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2));
    });
    assert(target);return {screen:await mobile(),preview:await p.shot('driver-360')};
  });
  await check('DP-RELOAD','العودة من المدخل المعتاد تحافظ على هوية السائق ولا تعيد رقم الدخول في الرابط',async()=>{
    await asDriver();assert(!new URL(p.url()).searchParams.has('code'));
    await p.goto(home);await id('role-driver').waitFor();
    assert.equal(await id('dp-name').textContent(),driver);assert(!await id('dheeban-live-shell').isVisible());
    assert.equal(await p.locator('#drv-portal-select option').count(),1);return p.url();
  });
  for(const scenario of ['ambiguous','missing'])await check('DP-'+scenario,'منع اختيار أول سائق عند '+(scenario==='ambiguous'?'تكرار المطابقة':'اختلاف اللوحة'),async()=>{
    await asDriver(scenario);
    const name=await id('dp-name').textContent();assert.match(name,/تعذّر/);
    assert(await id('dp-upload-voucher').isDisabled());assert(!await id('dp-plate').textContent());return name;
  });
  await check('DP-CANCEL','إلغاء صورة السائق قبل التأكيد لا ينشئ طلبًا أو مسودة أو قيدًا',async()=>{
    await asDriver();const before=await view();await preview();assert.equal(await view(),before);
    await tap('dp-discard');assert(!await id('dp-preview').isVisible());assert.match(await id('dp-feedback').innerText(),/أُلغيت/);
    await asOwner();await quiet();assert.equal(await queue(p).count(),0);assert.equal(await view(),before);
  });
  await check('DP-REJECT','صورة غير قابلة للقراءة لا تصل إلى المعاينة',async()=>{
    await asDriver();const before=await view();assert(await id('dp-upload-voucher').isVisible());
    await choose('dp-upload-voucher',file('readme.txt','paper.png','image/png'),'dp-cam-file');
    await id('dp-feedback').filter({hasText:/صالحة/}).waitFor();
    assert(!await id('dp-preview').isVisible());assert.equal(await view(),before);
    return await id('dp-feedback').innerText();
  });
  await check('DP-SESSION','تغيير الحساب أثناء المعاينة يبطل الصورة المعلّقة',async()=>{
    await asDriver();const before=await view();await preview();await asOwner();
    assert(!await id('dp-preview').isVisible());assert.equal(await p.locator('#dp-preview img').getAttribute('src'),null);
    assert.equal(await view(),before);assert.equal(await queue(p).count(),0);
  });
  await check('DP-DUP','نفس البكسلات بضغط مختلف تدخل قائمة مراجعة الشركة مرة واحدة',async()=>{
    await asDriver();const before=await view();await preview();await submit();
    await preview('same-image.png');await tap('dp-confirm');await id('dp-preview').waitFor({state:'hidden'});
    const msg=await id('dp-feedback').innerText();assert.match(msg,/بالفعل/);
    await asOwner();await queue(p).first().waitFor();assert.equal(await queue(p).count(),1);
    const digest=await queue(p).first().getAttribute('data-driver-review');
    assert.match(digest,/^[\da-f]{64}$/);
    await p.goto(home);await queue(p).first().waitFor();
    assert.equal(await queue(p).first().getAttribute('data-driver-review'),digest);
    assert.equal(await view(),before);return {msg,digest};
  });
  async function fillScan(fromDriver){
    await id('scan-docNo').waitFor();
    if(fromDriver){
      assert.equal(await id('scan-plate').inputValue(),'1234');
      assert.equal(await id('scan-source-plate').getAttribute('data-source'),'driver');
    }else await id('scan-plate').fill('1234');
    await id('scan-kind').selectOption('ticket');
    for(const [key,value] of Object.entries({docNo:'٠٠٠٧١',date:'2026-12-17',grossKg:'٤٠٠٠٠',tareKg:'12000',printedKg:'28000'}))
      await id('scan-'+key).fill(value);
    assert(await id('scan-save').isEnabled(),await id('scan-hint').textContent());
  }
  async function draft(fromDriver){
    await fillScan(fromDriver);
    await tap('scan-save');await id('doc-modal').waitFor();
    const {trips,invoices,journal}=await current(),t=trips[0];
    assert.deepEqual([trips.length,t.docNo,t.plateNo,t.isDraft,t.auditStatus,t.netQty,invoices.length,journal.length],
      [1,'00071','1234',true,'pending_audit',28,0,0]);
    if(fromDriver){
      assert.deepEqual([t.driver,t.driverId,t.fieldSources.driver,t.fieldSources.plateNo],[driver,'QA-1','driver','driver']);
      assert.equal(await queue(p).count(),0);
    }
    await id('modal-wb-img').evaluate(e=>e.decode());
    if(!fromDriver)await id('mdl-f-driver').fill(driver);
    for(const [key,value] of Object.entries({client,source:'القصيم',dest:'حائل',unitPrice:'10.25',unloadingDate:'17/12/2026'}))
      await id('mdl-f-'+key).fill(value);
    return t.id;
  }
  await check('DP-CORRECTION','رفض لوحة مخالفة لسند السائق وإبقاء الصورة في القائمة بعد الإغلاق',async()=>{
    await asDriver();const before=await view();await preview();await submit();await asOwner();
    await queue(p).first().tap();await fillScan(true);await id('scan-plate').fill('9876');
    assert(await id('scan-save').isDisabled());assert.match(await id('scan-hint').innerText(),/لا يطابق/);
    await p.locator('#zimam-scan-review [aria-label="إغلاق"]').tap();
    assert.equal(await queue(p).count(),1);assert.equal(await view(),before);
  });
  const approve=()=>p.locator('#doc-modal [data-approve-modal-trip]').tap();
  await check('IMG-MANUAL','من صورة ميزان مستقلة حتى منع الاعتماد قبل خانة المراجعة وأمام فرق الصافي',async()=>{
    await choose('zimam-single-upload-btn',file('ticket.png'),'dheeban-file-in');
    await draft(false);const before=await view();await approve();
    assert.match(await id('z-approve-note').innerText(),/خانة/);assert.equal(await view(),before);
    await id('z-proof').check();await id('z-printed-kg').fill('27000');await approve();
    assert.match(await id('z-approve-note').innerText(),/الصافي/);assert.equal(await view(),before);
    await id('z-printed-kg').fill('28000');await approve();await id('doc-modal').waitFor({state:'hidden'});
    const t=await current();assert.deepEqual([t.trips[0].auditStatus,t.invoices.length,t.journal.length],['approved',0,0]);
    return t.trips[0].docNo;
  });
  const navigate=async key=>{
    await tap('zimam-edge-swipe-handle');
    await p.locator('#zimam-right-sections-list [data-right-nav='+key+']').tap();
  };
  async function billing(){
    await navigate('invoicing');await id('btn-post-cinv').waitFor();
    assert.equal(await id('cinv-cli-sel').inputValue(),client);
  }
  const balanced=entries=>{
    const totals=new Map();
    assert(entries.length>=2);
    for(const r of entries){
      assert(r.entryNo);const debit=Math.round((r.debit||0)*100),credit=Math.round((r.credit||0)*100);
      assert(Number.isSafeInteger(debit)&&Number.isSafeInteger(credit));assert(debit>=0&&credit>=0);
      totals.set(r.entryNo,(totals.get(r.entryNo)||0)+debit-credit);
    }
    assert([...totals.values()].every(x=>x===0));return Object.fromEntries(totals);
  };
  async function matchInvoice(number,expected='matched',amount='330.05',status='Unpaid',paid='',remaining='',ext='csv'){
    const sep=ext==='csv'?',':'\t';
    const text=[['reference','issueDate','total','status','paid','dueAmount'],[number,'2026-12-17',amount,status,paid,remaining]]
      .map(row=>row.join(sep)).join('\r\n')+'\r\n';
    const buf=Buffer.from('\uFEFF'+text),name='qa-'+expected+'.'+ext;
    fs.writeFileSync(path.join(out,name),buf);
    const before=await view();
    p.once('dialog',dialog=>dialog.type()==='confirm'&&/ملف/.test(dialog.message())?dialog.accept():dialog.dismiss());
    await choose('zq-pick',{name,mimeType:ext==='csv'?'text/csv':'text/tab-separated-values',buffer:buf},'zq-file');
    const record=p.locator('#zq-list [data-match="'+expected+'"]');
    await record.waitFor();assert.equal(await p.locator('#zq-list article').count(),1);
    const content=await record.innerText();assert(content.includes(number));assert.equal(await view(),before);
    return {text:content,name,sha256:sha(buf)};
  }
  const show=async(k,photo)=>{
    await id(k).evaluate(e=>{e.scrollIntoView({block:'start',behavior:'instant'});window.scrollBy({top:-75,behavior:'instant'})});
    return p.shot(photo);
  };
  await check('E2E-DRIVER','دخول السائق ← صورة ← مراجعة المالك ← اعتماد بشري ← إصدار ← مطابقة قيود محلية',async()=>{
    await asDriver();const initial=await view(),shots=[];
    await preview();await quiet();shots.push(await p.shot('driver-preview'));
    await submit();assert.equal(await view(),initial);await asOwner();await queue(p).first().waitFor();await quiet();
    shots.push(await show('zimam-driver-inbox','owner-queue'));
    await queue(p).first().tap();const tripId=await draft(true);await quiet();
    shots.push(await show('z-proof','owner-proof'));
    await id('z-proof').check();await approve();await id('doc-modal').waitFor({state:'hidden'});
    const checked=await current();
    assert.deepEqual([checked.trips[0].auditStatus,checked.trips[0].isDraft,checked.trips[0].delivered,checked.trips[0].netRevenue,
      checked.trips[0].vatAmount,checked.trips[0].grossAmount,checked.invoices.length,checked.journal.length],['approved',false,true,287,43.05,330.05,0,0]);
    await billing();await tap('btn-post-cinv');
    await p.waitForFunction(()=>window.__ZIMAM_OS_V21__.getActiveDb().clientInvoices.length===1);
    const {invoices:[iv],journal,trips}=await current();const diff=balanced(journal);
    assert.deepEqual([iv.tripIds,iv.tripsCount,iv.totalTons,iv.cargoValueNet,iv.vatAmount,iv.totalWithVat,iv.lifecycleStage],
      [[tripId],1,28,287,43.05,330.05,'POSTED']);
    assert(journal.some(j=>j.debit===330.05));assert(journal.some(j=>j.credit===43.05));
    assert.equal(trips[0].lockedByInvoiceNo,iv.invoiceNo);
    const once=await view();if(await id('btn-post-cinv').isEnabled())await tap('btn-post-cinv');assert.equal(await view(),once);
    await quiet();shots.push(await show('posted-invoices-lifecycle-panel','invoice-issued'));
    await p.locator('[data-inv-sub=qoyod]').tap();
    const match=await matchInvoice(iv.invoiceNo,'matched','330.05','unpaid','0','330.05');
    assert.match(dec(match.text),/قيود\s+330\.05\s+زِمام\s+330\.05\s+الفرق\s+0\.00/);
    shots.push(await show('zq-status','qoyod-match'));await mobile();
    await p.goto(home);const reopened=await current();
    assert.deepEqual(reopened.invoices,[iv]);assert.equal(reopened.trips[0].lockedByInvoiceNo,iv.invoiceNo);
    assert.deepEqual(balanced(reopened.journal),diff);assert.equal(await queue(p).count(),0);
    return {invoice:iv.invoiceNo,ticket:trips[0].docNo,net:iv.cargoValueNet,tax:iv.vatAmount,total:iv.totalWithVat,
      lines:journal.length,balanceHalalas:diff,match,shots};
  });


  async function seed(rows,other={}){
    // This is the only other setup boundary. Load the saved synthetic store as on a return visit.
    await p.evaluate(({rows,other,client,driver})=>{
      const key='zimam_saas_v61_clean',store=JSON.parse(localStorage.getItem(key));
      const t=store.tenants[store.activeTenantId];
      t.trips=rows.map((patch,i)=>({id:'QA-'+i,tripNo:i+1,docNo:'0007'+i,client,plateNo:'1234',driver,
        source:'القصيم',dest:'حائل',unit:'طن',netQty:28,grossWt:40,tareWt:12,unitPrice:10.25,auditStatus:'approved',
        delivered:true,loadingDate:'17/12/2026',unloadingDate:'17/12/2026',...patch}));
      Object.assign(t,other);
      localStorage.setItem(key,JSON.stringify(store));
    },{rows,other,client,driver});
    await p.goto(home);assert.equal((await current()).trips.length,rows.length);
  }
  const mixed=[{},{cancelled:true},{isDraft:true},{unloadingDate:'',delivered:false},{companyId:'other',id:'QA-0'},
    {docNo:'00078'},{docNo:'٠٠٠٧٨'},{auditStatus:'pending_audit'},{tenantId:'other'}];

  async function contracts(rows,extra={}){
    await seed(rows.map(t=>({billingStatus:'بانتظار التسعير والفوترة',...t})),extra);
    await navigate('invoicing');
    const details=p.locator('details').filter({has:p.locator('[data-cfo-sub=trips]')}).last();
    if(!await details.isVisible())await p.locator('[data-inv-sub=stmt_qr]').tap();
    if(!await details.evaluate(n=>n.open))await details.locator(':scope > summary').tap();
    await p.locator('[data-cfo-sub=trips]').tap();await id('cfo-trips').waitFor();
  }
  const single=()=>p.locator('#trips-cards-list [data-bill]');
  await check('UI-SINGLE-SCOPE','شاشة عقود النقل تعرض زر إصدار للمؤهل وحده وتحتفظ بسعره العربي',async()=>{
    await contracts(mixed.map((x,i)=>i?x:{...x,unitPrice:'١٠٫٢٥'}));
    const labels=await single().evaluateAll(nodes=>nodes.map(n=>n.dataset.bill));
    assert.deepEqual(labels,['QA-0']);
    const before=await current();
    await single().tap();
    const after=await current();
    assert.equal(after.invoices.length,1);assert.equal(after.invoices[0].totalWithVat,330.05);
    assert.deepEqual(after.invoices[0].tripIds,['QA-0']);assert.deepEqual(after.trips.slice(1),before.trips.slice(1));
    return {buttons:labels,total:after.invoices[0].totalWithVat,balances:balanced(after.journal)};
  });
  await check('UI-SINGLE-QUOTA','رفض التخزين لا يترك ترحيلًا أو عمولة أو رقمًا مستهلكًا في عقود النقل',async()=>{
    await contracts([{}],{drivers:[{name:driver,earnedCommissionsSar:19,truckCode:'1234'}]});
    const state=()=>p.evaluate(()=>{
      const t=window.__ZIMAM_OS_V21__.getActiveDb();
      return [t.nextEntryNo,t.nextInvoiceNo,t.trips,t.clientInvoices,t.drivers,t.journalEntries,t.auditLogs];
    });
    const before=await state();
    await p.evaluate(()=>{
      const put=Storage.prototype.setItem;
      Storage.prototype.setItem=function(k,v){
        if(k==='zimam_saas_v61_clean')throw new DOMException('QA storage full','QuotaExceededError');
        return put.call(this,k,v);
      };
    });
    await single().tap();
    assert.deepEqual(await state(),before);const msg=await id('toast').innerText();assert.match(msg,/حفظ/);return msg;
  },'simulated-storage');
  await check('UI-SINGLE-RETRY','وجود رقم الفاتورة نفسه يمنع إصدارًا فرديًا مكررًا',async()=>{
    await contracts([{}],{nextInvoiceNo:41,clientInvoices:[{invoiceNo:'INV-41',tripIds:['prior'],entryNo:88,
      lifecycleStage:'POSTED',clientName:client,totalWithVat:15,remainingBalance:15,paidAmount:0,date:'16/12/2026'}]});
    const before=await current();await single().tap();assert.deepEqual(await current(),before);
    return id('toast').innerText();
  });
  await check('UI-SINGLE-PRICE','إدخال سعر عربي من شاشة عقود النقل وإثبات الضريبة ومنع عمولة لشركة أخرى',async()=>{
    await contracts([{unitPrice:0,driverId:'QA-1'}],{drivers:[
      {id:'QA-2',companyId:'OTHER',name:driver,truckCode:'1234',earnedCommissionsSar:11},
      {id:'QA-1',name:driver,truckCode:'1234',earnedCommissionsSar:10}
    ]});
    const input=id('tr-rate-QA-0');
    await input.fill('١٠٫٢٥');await single().tap();
    const after=await current();
    assert.equal(after.invoices.length,1);
    const iv=after.invoices[0];assert.deepEqual([iv.cargoValueNet,iv.vatAmount,iv.totalWithVat],[287,43.05,330.05]);
    const earned=await p.evaluate(()=>window.__ZIMAM_OS_V21__.getActiveDb().drivers.map(x=>x.earnedCommissionsSar));
    assert.deepEqual(earned,[11,38.7]);assert.equal(after.trips[0].fieldSources?.unitPrice,'manual');
    return {earned,balances:balanced(after.journal)};
  });
  await check('UI-REISSUE','إعادة إصدار سند مفكوك الارتباط لا تُعيد تطبيق خصم الفاتورة السابقة',async()=>{
    await seed([{invoiceDiscountSar:10}]);await billing();await tap('btn-post-cinv');
    const {invoices:[iv],trips:[t]}=await current();
    assert.equal(iv.totalWithVat,330.05);assert.equal(t.invoiceDiscountSar??0,0);return iv.totalWithVat;
  });
  await check('UI-PENDING','السجل المعلق لا يحجب السند المعتمد عند ضغط زر الفاتورة ولا يحصل على اعتماد',async()=>{
    await seed([{},{docNo:'00070',auditStatus:'pending_audit'}]);await billing();
    const before=await current();await tap('btn-post-cinv');const after=await current();
    assert.deepEqual(after.invoices[0].tripIds,['QA-0']);assert.deepEqual(after.trips[1],before.trips[1]);
    return after.invoices[0].tripIds;
  });
  await check('ASSISTANT-POST','معاينة المساعد وتأكيد فاتورة واحدة لا يغيّران سجلًا مستبعدًا له المعرّف نفسه',async()=>{
    await seed([{}, {id:'QA-0',companyId:'other'}, {id:'QA-0',status:'cancelled'}, {id:'QA-0',isDraft:true}]);
    const before=await current();
    await tap('btn-mic-tilt-to-text');await id('dheeban-text-in').fill('أصدر فاتورة للعميل '+client);await tap('btn-dheeban-send');
    await id('voice-action-review').waitFor();const summary=dec(await id('voice-action-review').innerText());
    assert.match(summary,/330\.05/);assert.deepEqual(await current(),before);
    await p.locator('#voice-action-review button').first().tap();
    await p.waitForFunction(()=>window.__ZIMAM_OS_V21__.getActiveDb().clientInvoices.length===1);
    const after=await current();assert.deepEqual(after.invoices[0].tripIds,['QA-0']);
    assert.equal(after.invoices[0].totalWithVat,330.05);
    assert.deepEqual(after.trips.slice(1),before.trips.slice(1));return {summary,balances:balanced(after.journal)};
  },'assistant-confirm');
  await check('UI-DELIVERY','إعادة فتح المتصفح لا تقلب علامة عدم التسليم أو تزيل دليل انقلاب التوقيت',async()=>{
    await seed([{}, {delivered:false}, {loadingDate:'2026-12-17T12:12:00+03:00',unloadingDate:'2026-12-17T10:12:00+03:00'}]);
    const before=await current();await billing();await tap('btn-post-cinv');const after=await current();
    assert.deepEqual(after.invoices[0].tripIds,['QA-0']);assert.deepEqual(after.trips.slice(1),before.trips.slice(1));
    assert.equal(after.trips[1].delivered,false);return after.invoices[0].tripIds;
  });

  await check('UI-FILTER','زر الإصدار يجمع المؤهل فقط مع بقاء الملغى والمسودة والمكرر وغير المسلّم والشركة الأخرى كما هي',async()=>{
    await seed(mixed);const before=await current();await billing();await tap('btn-post-cinv');const after=await current();
    assert.equal(after.invoices.length,1);const iv=after.invoices[0];assert.deepEqual(iv.tripIds,['QA-0']);assert.equal(iv.totalWithVat,330.05);
    assert.deepEqual(after.trips.slice(1),before.trips.slice(1));return {ids:iv.tripIds,ignored:mixed.length-1,balances:balanced(after.journal)};
  });
  await check('UI-ORIGIN','رقم سند متطابق من مصنعين مختلفين يحتفظ بالسطرين في فاتورة واحدة',async()=>{
    await seed([{}, {docNo:'00070',source:'مصنع مختلف'}]);await billing();await tap('btn-post-cinv');
    const {invoices:[iv],journal}=await current();assert.deepEqual(iv.tripIds,['QA-0','QA-1']);assert.equal(iv.totalWithVat,660.1);
    return {ids:iv.tripIds,balances:balanced(journal)};
  });
  await check('UI-PRICE','سعر نصي داخل دفعة مختلطة يمنع إصدارها وترحيل عمولتها',async()=>{
    await seed([{}, {unitPrice:'غير محدد'}]);const before=await current();await billing();await tap('btn-post-cinv');
    assert.deepEqual(await current(),before);return await id('toast').innerText();
  });
  await check('UI-CANCEL','إلغاء آخر سند بعد فتح الفوترة يعاد فحصه عند الإصدار',async()=>{
    await seed([{}]);await billing();
    await p.evaluate(()=>{window.__ZIMAM_OS_V21__.getActiveDb().trips[0].status='ملغاة'});
    const before=await current();await tap('btn-post-cinv');assert.deepEqual(await current(),before);
    return await id('toast').innerText();
  });
  await check('UI-QUOTA','فشل كتابة مخزن الشركة يعيد السند والعمولة وتسلسل الأرقام والسطور',async()=>{
    await seed([{}],{drivers:[{name:driver,earnedCommissionsSar:19,truckCode:'1234'}]});await billing();
    const state=()=>p.evaluate(()=>{
      const t=window.__ZIMAM_OS_V21__.getActiveDb();
      return [t.nextEntryNo,t.nextInvoiceNo,t.trips,t.clientInvoices,t.drivers,t.journalEntries,t.auditLogs];
    });
    const before=await state();
    await p.evaluate(()=>{
      const put=Storage.prototype.setItem;
      Storage.prototype.setItem=function(k,v){
        if(k==='zimam_saas_v61_clean')throw new DOMException('QA storage full','QuotaExceededError');
        return put.call(this,k,v);
      };
    });
    await tap('btn-post-cinv');assert.deepEqual(await state(),before);const msg=await id('toast').innerText();assert.match(msg,/حفظ/);return msg;
  },'simulated-storage');
  await check('UI-VAT','من زر إصدار سطرين بثلاث هللات إلى مطابقة XML مع قيمة الضريبة والقيد',async()=>{
    const small={unitPrice:'٠٫٠٣',grossWt:13,tareWt:12,netQty:1};
    await seed([small,small]);await billing();await tap('btn-post-cinv');
    const {invoices:[iv],trips,journal}=await current();
    assert.deepEqual([iv.cargoValueNet,iv.vatAmount,iv.totalWithVat],[.06,.01,.07]);
    assert.equal(trips.reduce((sum,r)=>sum+Math.round(r.vatAmount*100),0),1);
    const xml=await p.evaluate(()=>{
      const api=window.__ZIMAM_OS_V21__;
      const pkg=api.modules().zatcaP2.buildZatcaPhase2InvoicePackage({},api.getActiveDb().clientInvoices[0]);
      if(!pkg.ok)throw Error(pkg.msg);
      const x=new DOMParser().parseFromString(pkg.xml,'application/xml');
      if(x.querySelector('parsererror'))throw Error('XML');
      const items=Array.from(x.getElementsByTagNameNS('*','InvoiceLine'));
      const cents=(node,k)=>Math.round(Number(node.getElementsByTagNameNS('*',k)[0].textContent)*100);
      return [items.length,items.reduce((s,n)=>s+cents(n,'TaxAmount'),0),cents(x,'TaxAmount'),cents(x,'PayableAmount')];
    });
    assert.deepEqual(xml,[2,1,1,7]);return {xml,balances:balanced(journal)};
  });
  const localBill={id:'B1',invoiceNo:'QA-00071',date:'17/12/2026',clientName:client,
    totalWithVat:330.05,remainingBalance:330.05,paidAmount:0,lifecycleStage:'POSTED'};
  for(const [name,title,expected,total,status,paid,due,ext] of [
    ['EQUAL','تطابق المرجع وحده','matched','330.05','unpaid','0','330.05','csv'],
    ['CENT','فرق هللة واحدة','difference','330.06','unpaid','0','330.06','tsv'],
    ['PARTIAL','دفعة جزئية معلومة','review','330.05','partial','100','230.05','csv'],
    ['GAPS','دفعة جزئية ينقصها المدفوع والمتبقي','review','330.05','partial','','','tsv']
  ]){
    await check('QFILE-'+name,'قراءة قيود من '+ext.toUpperCase()+' • '+title,async()=>{
      await seed([],{clientInvoices:[localBill]});await navigate('invoicing');await p.locator('[data-inv-sub=qoyod]').tap();
      const audit=await matchInvoice(localBill.invoiceNo,expected,total,status,paid,due,ext);
      if(name==='GAPS'){assert.match(audit.text,/المدفوع/);assert.match(audit.text,/المتبقي/)}
      if(name==='CENT')assert.match(dec(audit.text),/الفرق\s+\+?0\.01/);
      return audit;
    });
  }
};
