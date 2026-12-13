'use strict';
// Exercise only the read-only invoice comparison with generated data.
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),test=require('node:test');
const src=fs.readFileSync(process.argv[2]||'index.html','utf8');
const start='// ZIMAM-QOYOD-MATCH-BEGIN',end='// ZIMAM-QOYOD-MATCH-END';
assert.equal(src.split(start).length,2);assert.equal(src.split(end).length,2);
const compare=vm.runInNewContext(src.slice(src.indexOf(start),src.indexOf(end))+'\nzimamCompareQoyod',Object.create(null));
const local={invoiceNo:'TX-001',date:'13/12/2026',lifecycleStage:'POSTED',paymentStatus:'غير مسددة',totalWithVat:'123.45',paidAmount:0,remainingBalance:123.45};
const invoice={id:'101',reference:'TX-001',issueDate:'2026-12-13',dueDate:'2026-12-19',status:'unpaid',totalHalalas:12345,paidHalalas:0,dueHalalas:12345};
function match(invoices=[invoice],clientInvoices=[local],db={},meta={}){
  return compare({ok:true,companyId:'A',fetchedAt:'2026-12-13T10:00:00Z',invoices,...meta},{id:'A',clientInvoices,...db});
}
const one=(iv={},lv={},db={})=>match([{...invoice,...iv}],[{...local,...lv}],db).rows[0];
test('رقم وتاريخ وإجمالي متطابق دون تغيير المتجر أو نسخ الأسماء',()=>{
  const a=Object.freeze([Object.freeze({...invoice,customerName:'secret1'})]);
  const b=Object.freeze([Object.freeze({...local,clientName:'secret2'})]);
  const {rows,totals}=match(a,b);
  assert.equal(rows[0].match,'matched');
  assert.equal(rows[0].dueDate,'2026-12-19');
  assert.equal(rows[0].deltaHalalas,0);
  assert.equal(totals.matched,1);
  assert.doesNotMatch(JSON.stringify(rows),/secret/);
});
test('فرق هللة بالاتجاهين دون تقريب قيمة ناقصة أو اقتطاع كسر',()=>{
  for(const [value,delta] of [[123.44,1],['123.46',-1]]){
    const r=one({}, {totalWithVat:value,remainingBalance:value});
    assert.equal(r.match,'difference');assert.equal(r.deltaHalalas,delta);
  }
  for(const n of [null,'','12،3.45','123.451','-123.45','123,45','1e2',Infinity,NaN,{},10000000000]){
    const r=one({}, {totalWithVat:n});
    assert.equal(r.match,'review');assert.equal(r.deltaHalalas,null);
  }
});
test('الأرقام العربية والفارسية وتنسيق الألوف والصفر',()=>{
  const iv={totalHalalas:123456,dueHalalas:123456};
  const lv={invoiceNo:'TX-٠٠١',date:'١٣/١٢/٢٠٢٦',totalWithVat:'۱٬۲۳۴٫۵۶',remainingBalance:1234.56};
  assert.equal(one(iv,lv).match,'matched');
  assert.equal(one({totalHalalas:0,dueHalalas:0},{totalWithVat:0,remainingBalance:0}).match,'matched');
  assert.equal(one({paidHalalas:null,dueHalalas:null}).dueHalalas,null);
  assert.equal(one({},{totalWithVat:'123.4500'}).match,'matched');
});
test('تساوي المبلغ أو جزء من المرجع لا يكفي لمطابقة المرجع',()=>{
  for(const invoiceNo of ['TX-1','TX001','001','TX-001-A','TX-0010','tx-001',''])
    assert.equal(one({},{invoiceNo}).match,'missing');
  assert.equal(one({reference:null}).match,'review');
  assert.equal(one({reference:null},{qoyodRemoteId:101}).match,'matched');
  assert.equal(one({reference:null},{qoyodSyncedId:'101',date:'2026-12-12'}).match,'review');
});
test('منع التباس المعرّفات والصفوف المحلية والمراجع الخارجية المتكررة',()=>{
  for(const lv of [{qoyodRemoteId:101,qoyodSyncedId:102},{qoyodRemoteId:102},{qoyodRemoteId:101,invoiceNo:'Y'}])
    assert.equal(one({},lv).match,'review');
  for(const other of [{...local},{...local,invoiceNo:'Y',qoyodRemoteId:101}]){
    const r=match([invoice],[local,other]).rows[0];
    assert.equal(r.match,'review');assert.equal(r.localHalalas,null);
  }
  const rows=match([invoice,{...invoice,id:'102',reference:'TX-٠٠١'}]).rows;
  assert(rows.every(r=>r.match==='review'));
  const crossed=match([{...invoice,reference:null},{...invoice,id:'102'}],[{...local,qoyodRemoteId:'101'}]);
  assert(crossed.rows.every(r=>r.match==='review'));
  assert.throws(()=>match([invoice,invoice]),/bad_feed/);
});
test('المسودات والملغى والمعكوس والمحذوف لا تنشئ فرقًا ماليًا',()=>{
  for(const lv of [{lifecycleStage:'CREDITED_CANCELLED'},{status:'ملغاة بإشعار دائن'},
    {paymentStatus:'ملغاة بقيد عكسي'},{isDeleted:true},{isDraft:true},{isVoid:true},{isReversed:true},
    {lifecycleStage:'REVERSED'},{paymentStatus:'Draft'}]){
    const r=one({},lv);assert.equal(r.match,'excluded');assert.equal(r.deltaHalalas,null);
  }
  for(const status of ['draft','void'])assert.equal(one({status}).match,'excluded');
  assert.equal(one({},{},{deletedTombstones:[{table:'clientInvoices',recordId:'TX-001'}]}).match,'excluded');
  assert.equal(one({},{id:'L'},{deletedTombstones:[{recordId:'L'}]}).match,'excluded');
  assert.equal(one({},{},{deletedTombstones:[{table:'trips',recordId:'TX-001'}]}).match,'matched');
});
test('حجب المطابقة عند سداد جزئي أو تعديل أو اعتراض أو نسخة مستوردة',()=>{
  for(const iv of [{status:'partial',paidHalalas:6000,dueHalalas:6345},{status:'unknown'},
    {status:'approved',paidHalalas:0,dueHalalas:10000}])assert.equal(one(iv).match,'review');
  for(const lv of [{paymentStatus:'مسددة جزئياً'},{paidAmount:110,remainingBalance:13.45},{lifecycleStage:'DISPUTED'},
    {creditNotesTotal:1},{debitedAmount:3},{currency:'USD'},{date:'12/12/2026'},{id:'CINV-QYD-101'}])
    assert.equal(one({},lv).match,'review');
  assert.equal(one({},{},{creditNotes:[{originalInvoiceNo:'TX-001'}]}).match,'review');
});
test('الجلسة وحدود الشركة ومنع إدراج مراجع شركة مختلفة',()=>{
  assert.throws(()=>match([invoice],[local],{id:'B'}),/forbidden/);
  assert.throws(()=>match([invoice],[local],{}, {tenantId:'B'}),/forbidden/);
  for(const k of ['tenantId','tenant_id','companyId','company_id']){
    assert.throws(()=>one({[k]:'B'}),/forbidden/);
    const r=one({},{[k]:'B'});assert.equal(r.match,'missing');assert.equal(r.localHalalas,null);
  }
  const db={deletedTombstones:[{recordId:'TX-001',companyId:'B'}],creditNotes:[{originalInvoiceNo:'TX-001',tenantId:'B'}]};
  assert.equal(one({},{},db).match,'matched');
});
test('التحقق الذري من التاريخ والمبالغ ومعرّف الفاتورة وسلامة العرض',()=>{
  for(const patch of [{status:'invalid'},{id:1},{id:'0'},{issueDate:'2026-02-30'},{dueDate:'2026-10-10'},
      {totalHalalas:12345.1},{paidHalalas:1},{dueHalalas:-1},{status:'paid'},
      {reference:'A\u202eZ'},{status:'partial'},{status:'unpaid',paidHalalas:1,dueHalalas:0},{reference:'<i>'},{reference:'X'.repeat(81)}])
    assert.throws(()=>match([invoice,{...invoice,id:'102',...patch}]),/bad_feed/);
  assert.throws(()=>match([],[],{},{ok:false}),/bad_feed/);
});
test('اكتمال العدادات مع أقصى حجم للّقطة ورفض تجاوز الحد',()=>{
  const batch=Array.from({length:1000},(_,n)=>({...invoice,id:String(n+1),reference:'Q-'+n}));
  const ledger=batch.slice(0,-1).map(iv=>({...local,invoiceNo:iv.reference}));
  const {rows,totals}=match(batch,ledger);
  assert.equal(rows.length,1000);assert.equal(totals.count,1000);assert.equal(totals.matched,999);assert.equal(totals.missing,1);
  assert.throws(()=>match([...batch,{...invoice,id:'1001'}],ledger),/bad_feed/);
});
