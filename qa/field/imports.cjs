'use strict';
const {make}=require('./documents.cjs');
const fs=require('node:fs'),path=require('node:path'),{execFileSync}=require('node:child_process');
module.exports=async({open,test,assert,out,sha})=>{
  const file=make(out);
  let p;
  // Export directly from the application, then verify the actual cells with
  // Python's ZIP/XML libraries before sending the bytes to a fresh mobile page.
  await test('IMPORT-ROUNDTRIP','توليد جدول سندات من مُصدّر زمام والتحقق المستقل من خلاياه','xlsx',async()=>{
    const dir=path.join(out,'fixtures'),book=path.join(dir,'trips.xlsx');
    const [headers,row]=JSON.parse(fs.readFileSync(path.join(dir,'ticket-table.json'),'utf8'));
    const seed=await open({unit:true});
    try{
      const bytes=Buffer.from(await seed.run(([h,r])=>Array.from(buildCustomSheetXlsxBytes('سندات الميزان',h,[r])),[headers,row]));
      fs.writeFileSync(book,bytes);
      const manifest=path.join(dir,'fixtures.json');
      const sums=JSON.parse(fs.readFileSync(manifest,'utf8'));sums['trips.xlsx']=sha(bytes);
      fs.writeFileSync(manifest,JSON.stringify(sums,null,2)+'\n');
      const cells=JSON.parse(execFileSync('python3',[path.join(__dirname,'workbook.py'),book,'--ticket'],{encoding:'utf8'}));
      assert.deepEqual(cells,[row]);return {sha256:sha(bytes),cells};
    }finally{await seed.close()}
  });
  const check=(id,title,fn)=>test('IMPORT-'+id,title,'mobile-import',async()=>{
    p=await open();
    try{const r=await fn();assert.deepEqual(p.errors,[]);return r}
    finally{await p.close()}
  });
  const read=()=>p.evaluate(()=>{
    const db=window.__ZIMAM_OS_V21__.getActiveDb();
    return {trips:db.trips,invoices:db.clientInvoices,journal:db.journalEntries,drivers:db.drivers,trucks:db.trucks};
  });
  const choose=async name=>{
    const [chooser]=await Promise.all([p.waitForEvent('filechooser'),p.tap('#zimam-single-upload-btn')]);
    await chooser.setFiles(file(name));
  };
  const accept=async name=>{
    const before=await read();
    await choose(name);
    const approval=p.locator('[data-smart-file-proposal=commit_matched_erp]').first();
    await approval.waitFor();
    assert.deepEqual(await read(),before);
    await approval.tap();
    await p.locator('#zimam-file-message:visible,[data-awn-undo-edit]:visible').first().waitFor({timeout:2500});
  };
  async function expectRejected(name,reason){
    const before=await read();
    await accept(name);
    const after=await read();
    assert.equal(after.trips.length,before.trips.length);
    assert.deepEqual(after,before);
    const alert=await p.locator('#zimam-file-message').textContent();
    assert.match(alert,reason);return alert;
  }
  for(const format of ['csv','xlsx'])await check(format,'سند مستورد من '+format+' يحفظ أصفاره وسعره ولا يعتمد أو يرحّل',async()=>{
    await accept('trips.'+format);
    await p.reload();
    const {trips,invoices,journal}=await read(),t=trips[0];
    assert.deepEqual([trips.length,t?.docNo,t?.source,t?.dest,t?.grossWt,t?.tareWt,t?.netQty,t?.unitPrice,t?.netRevenue,t?.vatAmount,
      t?.auditStatus,t?.delivered,invoices.length,journal.length],[1,'00073','القصيم','حائل',40,12,28,10.25,287,43.05,'pending_audit',false,0,0]);
    return {docNo:t.docNo,weight:t.netQty,unitPrice:t.unitPrice,status:t.auditStatus};
  });
  await check('SOURCES','شارات مصدر الحقول المستوردة والمحسوبة والافتراضية بعد إعادة الفتح',async()=>{
    await accept('trips.xlsx');await p.reload();
    await p.evaluate(()=>{const o=window.__ZIMAM_OS_V21__;o.openSplitScreenVoucherModal(o.getActiveDb().trips[0].id)});
    const tags=await p.evaluate(()=>Object.fromEntries([...document.querySelectorAll('[id^=mdl-f-]')].map(e=>
      [e.id.slice(6),e.parentElement.querySelector('[data-field-source]')?.dataset.fieldSource])));
    for(const key of ['docNo','source','dest','plateNo','client','driver','unitPrice','loadingDate','tareWt','grossWt'])
      assert.equal(tags[key],'imported',key);
    assert.equal(tags.cementType,'default');assert.equal(tags.unloadingDate,'empty');
    await p.locator('#mdl-f-driver').fill('سائق المراجعة');
    assert.equal(await p.locator('label[for=mdl-f-driver] [data-field-source]').getAttribute('data-field-source'),'manual');
    await p.locator('[data-save-modal-trip]').tap();await p.reload();
    const {trips}=await read();assert.equal(trips[0].fieldSources.driver,'manual');
    assert.equal(trips[0].fieldSources.plateNo,'imported');return tags;
  });
  for(const [name,reason,title] of [
    ['other',/الشركة/,'معرف شركة غير مطابق في الصف'],
    ['bad_weight',/وزن|كمية/,'وزن يحتوي على أحرف'],
    ['mismatch',/وزن|صافي/,'صافي وزن يخالف القائم ناقص الفارغ'],
    ['same',/مكرر|تكرار/,'رقم السند نفسه من المصدر ذاته مرتين'],
    ['rate',/سعر/,'سعر يحوي نصًا بين الأرقام'],
    ['missing',/رقم السند/,'صف بلا مرجع أصلي']
  ])await check(name,'رفض الدفعة قبل أي تغيير عند وجود '+title,()=>expectRejected(name+'.csv',reason));
  await check('DERIVED','الصافي المستنتج من الوزنَين يحمل شارة محسوب',async()=>{
    await accept('derived.csv');await p.reload();
    const {trips:[t]}=await read();
    assert.equal(t.netQty,28);assert.equal(t.fieldSources.netQty,'calculated');
    return [t.netQty,t.fieldSources.netQty];
  });
  await check('REVIEW','اعتماد الصف المحلي لا يغيّر صفًا آخر في ملف تجريبي ذي معرفات متشابهة',async()=>{
    await accept('trips.csv');await p.reload();
    await p.evaluate(()=>{
      const o=window.__ZIMAM_OS_V21__,d=o.getActiveDb(),t=d.trips[0];
      d.trips.push({...t,companyId:'QA-OTHER'},{...t,cancelled:true});
      o.openSplitScreenVoucherModal(t.id);
    });
    const before=await read();
    await p.locator('#doc-modal [data-approve-modal-trip]').tap();
    const after=await read();assert.equal(after.trips[0].auditStatus,'approved');
    assert.deepEqual(after.trips.slice(1),before.trips.slice(1));
    assert.deepEqual(after.journal,before.journal);return after.trips.map(t=>t.auditStatus);
  });
  await check('REPLAY','منع تكرار استيراد السند من جدول ثان بصيغة أخرى',async()=>{
    await accept('trips.csv');await p.reload();
    assert.equal((await read()).trips.length,1);
    return expectRejected('trips.xlsx',/مكرر|تكرار/);
  });
  await check('DISTINCT','الرقم نفسه مقبول من مصنعين مختلفين موثقين',async()=>{
    await accept('origin.csv');const {trips}=await read();
    const refs=trips.map(t=>t.source+' '+t.docNo).sort();
    assert.deepEqual(refs,['القصيم 00073','الرياض 00073'].sort());return refs;
  });
  await check('STORAGE','فشل التخزين يعيد الرحلة والسيارة والسائق معًا',async()=>{
    await p.evaluate(()=>{
      const write=Storage.prototype.setItem;
      Storage.prototype.setItem=function(k,v){
        if(k==='zimam_saas_v61_clean')throw new DOMException('QA','QuotaExceededError');
        return write.call(this,k,v);
      };
    });
    return expectRejected('trips.csv',/مساحة|تخزين/);
  });
  await check('SCAN','سندان مصوّران بالرقم نفسه من مصنعين مختلفين مع إعادة فحص المصدر عند المراجعة',async()=>{
    await choose('text.pdf');await p.fill('#scan-source','القصيم',{timeout:2500});
    await p.tap('#scan-save');await p.locator('#doc-modal').waitFor();await p.reload();
    await choose('ticket.png');await p.selectOption('#scan-kind','ticket');
    for(const [k,v] of Object.entries({docNo:'00071',plate:'1234',date:'2026-12-17',grossKg:'40000',tareKg:'12000',printedKg:'28000',source:'القصيم'}))await p.fill('#scan-'+k,v);
    assert(await p.isDisabled('#scan-save'));
    await p.fill('#scan-source','الرياض');assert(await p.isEnabled('#scan-save'));
    await p.tap('#scan-save');await p.locator('#doc-modal').waitFor();
    assert.equal(await p.inputValue('#mdl-f-source'),'الرياض');
    await p.fill('#mdl-f-source','القصيم');await p.locator('[data-save-modal-trip]').tap();
    assert.match(await p.innerText('#z-approve-note'),/مطابقة|مكرر/);
    const {trips,journal,invoices}=await read();
    assert.deepEqual([trips.length,journal.length,invoices.length],[2,0,0]);
    assert.deepEqual(trips.map(t=>t.source).sort(),['الرياض','القصيم'].sort());
    return trips.map(t=>[t.docNo,t.source,t.fieldSources.source]);
  });
};
