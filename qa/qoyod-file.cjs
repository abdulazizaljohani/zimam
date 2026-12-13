'use strict';
// Run: node qa/qoyod-file.cjs [index.html]. No provider account or real ledger.
const assert=require('node:assert/strict');
const test=require('node:test');
const vm=require('node:vm');
const fs=require('node:fs');
const path=require('node:path');
const {File}=require('node:buffer');
const source=fs.readFileSync(process.argv[2]||'index.html','utf8');
const start=source.indexOf('// ZIMAM-QOYOD-FILE-BEGIN'),end=source.indexOf('// ZIMAM-QOYOD-FILE-END');
assert(start>=0&&end>start);
const ctx=vm.createContext({TextDecoder});
const read=vm.runInContext(source.slice(start,end)+'\nzimamReadQoyodFile',ctx);
const file=(body,ext='csv')=>new File([body],'DEMO.'+ext);
const json=data=>file(JSON.stringify(data),'json');
const invoke=async f=>JSON.parse(JSON.stringify(await read(f,'QA')));
const reject=(f,pattern)=>assert.rejects(read(f,'QA'),err=>err.name==='QoyodImportError'&&
  /[\u0600-\u06ff]/.test(err.message)&&(!pattern||pattern.test(err.message))&&!err.message.includes('REDACT_ME'));
const example={id:42,reference:'QA-0042',issue_date:'2026-12-01',due_date:'2027-01-01',status:'Partially Paid',
  total:'120.30',paid_amount:'20.3',due_amount:'100.00',contact_id:22,description:'REDACT_ME',line_items:[{product:'REDACT_ME'}]};
const expected={id:'42',reference:'QA-0042',issueDate:'2026-12-01',dueDate:'2027-01-01',status:'partial',
  totalHalalas:12030,paidHalalas:2030,dueHalalas:10000};

test('Arabic template handles Arabic numbers and decimal or grouping separators',async()=>{
  const sample=fs.readFileSync(path.join(__dirname,'qoyod-template.csv'));
  const result=await invoke(file(sample,'CSV'));
  assert.deepEqual(result.invoices.map(v=>[v.id,v.status,v.totalHalalas]),[
    ['101','approved',115025],['102','partial',57500],['103','draft',12340]]);
  assert.equal(result.invoices[2].dueDate,null);
});
test('Qoyod invoice envelope keeps only scoped comparison fields',async()=>{
  const body={company_id:'QA',currency:'SAR',invoices:[example],notes:'REDACT_ME'};
  const out=await invoke(json(body));
  assert.equal(new Date(out.fetchedAt).toISOString(),out.fetchedAt);
  assert.deepEqual(out,{ok:true,companyId:'QA',fetchedAt:out.fetchedAt,invoices:[expected]});
  assert.deepEqual((await invoke(json([example]))).invoices,[expected]);
  const withOrg={organization:{id:'QA'},currency:{code:'SAR'},invoices:[{...example,notes:'{}"field":1'}]};
  assert.deepEqual((await invoke(json(withOrg))).invoices,[expected]);
});
test('CSV, Arabic delimiter, TSV and quoted multiline text give the same snapshot',async()=>{
  const ar='معرف قيود،رقم الفاتورة،تاريخ الإصدار،تاريخ الاستحقاق،الحالة،إجمالي الفاتورة،المدفوع،المتبقي\r\n'+
    '٤٢،QA-0042،٠١/١٢/٢٠٢٦،٠١/٠١/٢٠٢٧،مدفوعة جزئيًا،١٢٠٫٣٠،٢٠٫٣٠،١٠٠';
  const columns='id;reference;issue_date;due_date;status;total;paid_amount;due_amount;currency_code;notes';
  const row='42;QA-0042;2026-12-01;2027-01-01;Partially Paid;120.3;20.30;100;SAR;"test;\n""REDACT_ME"""';
  const en=columns+'\r\n'+row;
  for(const f of [file(ar),file('sep=;\r\n'+en),file(en.replaceAll(';','\t'),'tsv')])
    assert.deepEqual((await invoke(f)).invoices,[expected]);
});
test('Absent optional values, explicit zero and unknown status stay distinct',async()=>{
  const out=await invoke(file('id,issueDate,total\n99,2024-02-29,0'));
  assert.deepEqual(out.invoices,[{id:'99',issueDate:'2024-02-29',dueDate:null,status:'unknown',reference:null,
    totalHalalas:0,paidHalalas:null,dueHalalas:null}]);
  const settled=await invoke(file('id,issueDate,total,status,paidAmount,dueAmount\n1,2026-01-01,"1,000.01",Paid,"1,000.01",0'));
  assert.equal(settled.invoices[0].paidHalalas,100001);
  assert.equal(settled.invoices[0].dueHalalas,0);
});
test('Rejects mismatched companies and explicit non-SAR currency on envelope or any row',async()=>{
  await assert.rejects(read(json([example]),''),e=>e.name==='QoyodImportError');
  for(const attrs of [{companyId:'OTHER'},{tenant_id:'OTHER'},{company_id:null},{organization_id:'OTHER'},{organization:{id:'OTHER'}},{currency:{code:'USD'}},{currency:'USD'},{currencyCode:''}]){
    await reject(json({...attrs,invoices:[example]}));
    await reject(json({companyId:'QA',invoices:[example,{...example,...attrs,id:43}]}));
  }
  await reject(file('id,issue_date,total,معرف الشركة\n42,2026-01-01,1,REDACT_ME'),/الشركة/);
});
test('Invalid money, dates, references or duplicate invoice IDs reject the whole file',async()=>{
  for(const fields of [{id:42},{id:'٤٢'},{id:0},{id:1e17},{id:'1.2'},{id:'9'.repeat(19)},{total:'1.005'},
    {total:'1,22'},{total:'1e7'},{total:-1},{total:1e10},{total:null},{total:{}},{paid_amount:121},
    {paid_amount:0},{status:'Paid'},{status:'Unpaid'},{due_amount:-1},{due_amount:'0.001'},
    {issue_date:'2025-02-29'},{issue_date:'01/13/2026'},{due_date:'2026-11-25'},{reference:'=REDACT_ME'},
    {reference:'<script>'},{reference:'A\u202eB'},{reference:'REDACT_ME'.repeat(12)},{reference:{}}])
    await reject(json([example,{...example,id:43,...fields}]));
});
test('Rejects corrupt, empty, structurally ambiguous and oversized files with redacted errors',async()=>{
  for(const bad of [file(''),file('abc','xlsx'),file('REDACT_ME','json'),file(Uint8Array.of(0xc3,0x28)),
    file('id,total,issue_date\n2,100,2026-01-01\0'),file('x'.repeat(2*1024*1024+1)),json([]),json({ok:false,invoices:[example]}),
    file('{"companyId":"OTHER","companyId":"QA","invoices":[{"id":1,"total":1,"issue_date":"2026-01-01"}]}','json'),
    file('[{"id":1,"total":0,"total":1,"issue_date":"2026-01-01"}]','json'),
    json({error:'REDACT_ME',invoices:[example]}),json([null]),json([{...example,invoiceId:77}]),
    file('id,total,issue_date\n3,"REDACT_ME,2026-01-01'),file('id,total,issue_date\n3,"1"x,2026-01-01'),
    file('id,total,issue_date\n3,1'),file('id,total,issue_date\n3,1,2026-01-01,REDACT_ME'),
    file('id,total,invoiceTotal,issue_date\n3,1,1,2026-01-01')])await reject(bad);
});
test('Exactly 1000 invoices succeed while an extra invoice rejects the entire input',async()=>{
  const many=Array.from({length:1000},(_,i)=>({id:i+1,issue_date:'2026-01-01',total:'45.05'}));
  assert.equal((await invoke(json(many))).invoices.length,1000);
  await reject(json([...many,{...example,id:1001}]),/١٠٠٠/);
});
if(source.includes('// ZIMAM-QOYOD-MATCH-BEGIN')){
  test('Parsed rows pass the actual read-only invoice matcher without touching local data',async()=>{
    const a=source.indexOf('// ZIMAM-QOYOD-MATCH-BEGIN'),b=source.indexOf('// ZIMAM-QOYOD-MATCH-END');
    const compare=vm.runInContext(source.slice(a,b)+'\nzimamCompareQoyod',ctx);
    const db={id:'QA',clientInvoices:[{invoiceNo:'QA-0042',date:'01/12/2026',totalWithVat:120.30,lifecycleStage:'POSTED'}]};
    const before=JSON.stringify(db);
    const out=await invoke(json([{...example,status:'Approved',paid_amount:0,due_amount:'120.30'}]));
    assert.equal(compare(out,db).totals.matched,1);
    assert.equal(compare(await invoke(json([example])),db).totals.review,1);
    assert.equal(JSON.stringify(db),before);
  });
}
