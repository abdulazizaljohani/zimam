import {test} from 'node:test';
import assert from 'node:assert/strict';
import {audit,project,infer} from '../../../tools/money.mjs';
import {scaled,format} from '../../../tools/numbers.mjs';
import {csv,loadFile} from '../../../tools/import.mjs';
const way={scope:'أ',ref:'00073',amount:'89.05',weight:'30000',price:'100',tolerance:'100',state:'مسلم'};
const inv={scope:'أ',ref:'00073',billed:'27500',state:'صادرة'};
const other={...inv,ref:'0074'};
const audit1=(w=way,b=inv)=>audit([w],[b],{complete:true});
test('Arabic decimal precision and grouping',()=>{
  assert.equal(scaled('١٬٢٠٠٫٣٠'),120030n);assert.equal(format(120030n),'1,200.30');
  for(const v of [undefined,'','20.002','12x','1,2','2..1','-10','Infinity','1e3'])assert.equal(scaled(v),null);
});
test('tolerance as exempt kg, price per tonne and one round',()=>{
  assert.equal(audit1().totals.weight,24000n);
  assert.equal(audit1({...way,weight:'30',unit:'t'}).totals.weight,24000n);
  assert.equal(audit1({...way,price:'0.01',tolerance:0},{...inv,billed:'29500'}).totals.weight,1n);
  assert.equal(audit1(way,{...inv,billed:'29900'}).counts.matched,1);
  assert.equal(audit1(way,{...inv,billed:'31500'}).counts.over,1);
});
test('missing rate, tolerance, weight or unclear state never create amounts',()=>{
  for(const change of [{price:''},{tolerance:undefined},{price:0},{weight:0},{state:'قيد البحث'}]){
    const r=audit1({...way,...change});assert.equal(r.totals.weight,0n);assert.equal(r.counts.review,1);
  }
  for(const change of [{billed:0},{billed:'٧٠ كجم'},{state:'مسودة'}])assert.equal(audit1(way,{...inv,...change}).totals.weight,0n);
});
test('source is part of key, Arabic digit variants equivalent, left zeros preserved',()=>{
  assert.equal(audit1(way,{...inv,ref:'٠٠٠٧٣'}).totals.weight,24000n);
  for(const b of [{...inv,scope:'ب'},{...inv,ref:'73'}])assert.equal(audit1(way,b).totals.confirmed,8905n);
  const {scope,...unscoped}=inv;assert.throws(()=>audit1(way,unscoped));
});
test('duplicates on either side excluded in full, including split invoices',()=>{
  for(const [a,b] of [[[way,way],[other]],[[way],[inv,inv]],[[way,way],[inv,inv]]]){
    const r=audit(a,b,{complete:true});assert.equal(r.counts.duplicate,1);assert.equal(r.maxima.length,0);
    assert.deepEqual(r.totals,{confirmed:0n,potential:0n,weight:0n});
  }
});
test('all maximum ties, no accidental first or miss',()=>{
  const result=audit([way,{...way,ref:'00072'},{...way,ref:'00070',amount:'0.11'}],[other],{complete:true});
  assert.equal(result.totals.confirmed,17821n);assert.deepEqual(result.maxima.map(r=>r.rows[0].ref),['00073','00072']);
});
test('absence is not a confirmed amount until completeness and delivery are explicit',()=>{
  assert.equal(audit([way],[other]).totals.potential,8905n);
  const {state,...unsure}=way;assert.equal(audit1(unsure,other).totals.confirmed,0n);
  assert.equal(audit1({...way,state:'مسودة'},other).totals.potential,0n);
  assert.equal(audit1({...way,amount:''},other).totals.potential,300000n);
  assert.equal(audit1({...way,amount:'',weight:''},other).totals.potential,0n);
  assert.equal(audit([way],[other,{...inv,ref:''}],{complete:true}).totals.confirmed,0n);
  assert.equal(audit1(way,{...other,ref:''}).totals.potential,0n);
  assert.equal(audit1({...way,ref:''},other).totals.confirmed,0n);
});
test('CSV quotes, newlines, manual mapping, exact source and duplicated headings',()=>{
  const table=csv('المصدر,رقم السند,أجرة السند,ملاحظات\r\n"أ، ب",0072,"1,290.10","نص\nثان"\nس,0073,200,');
  const map=infer(table.headers,'tickets');
  const rows=project(table,'tickets',map);assert.equal(rows[1].line,4);
  assert.equal(rows[0].amount,'1,290.10');assert.equal(rows[0].ref,'0072');
  assert.equal(infer(['السند','رقم السند'],'tickets').ref,-1);
  assert.throws(()=>project(table,'tickets',{...map,amount:map.ref}));
});
test('invalid or active files refused without evaluation',async()=>{
  for(const s of ['a,b\n1,=1+1','a;b\n2;@SUM','a,b\n1,"b','a,b\n1,2,3'])assert.throws(()=>csv(s));
  for(const f of [new File(['A,B\n1,2'],'a.xlsm'),new File(['A,B\n1,2'],'a.xlsx'),new File(['abc'],'a.csv',{type:'application/pdf'}),new File([new Uint8Array(3*1024*1024+1)],'a.csv')])await assert.rejects(()=>loadFile(f));
});
test('explicit terms apply only to unmapped columns, never replace selected blanks or errors',()=>{
  const sheet=csv('كشف تجريبي\nالمصدر,رقم السند (D.V),وزن السند (طن),ملاحظات\nأ,00073,30,تدريب');
  const mapping=infer(sheet.headers,'tickets');
  assert.equal(sheet.headerLine,2);
  const [w]=project(sheet,'tickets',mapping,'t',{price:'١٠٠',tolerance:'١٠٠'});
  assert.equal(w.line,3);assert.equal(audit1(w).totals.weight,24000n);
  const [missing]=project(sheet,'tickets',mapping,'t',{price:'100'});
  assert.equal(audit1(missing).totals.weight,0n);
  assert.throws(()=>project(sheet,'tickets',mapping,'t',{price:'١٫١١١',tolerance:'١٠٠'}));
  const [bad]=project(sheet,'tickets',{...mapping,price:3},'t',{price:'100',tolerance:'100'});
  assert.equal(audit1(bad).totals.weight,0n);
});
test('unrecognized status is never treated as a confirmed reference absence',()=>{
  assert.equal(audit1(way,{...other,state:'?'}).totals.confirmed,0n);
  const r=audit1({...way,state:''},other);
  assert.equal(r.counts.unmatched,1);assert.equal(r.totals.confirmed,0n);assert.equal(r.totals.potential,0n);
});
test('reference and source matching is deterministic across shuffled order',()=>{
  const tickets=[way,{...way,ref:'00072'},{...way,ref:'00072'},{...way,scope:'ب'}];
  const bills=[inv,{...inv,ref:'0074'}];
  const a=audit(tickets,bills,{complete:true}),b=audit(tickets.reverse(),bills.reverse(),{complete:true});
  assert.deepEqual(a.counts,b.counts);assert.deepEqual(a.totals,b.totals);
  assert.equal(a.totals.confirmed,8905n);assert.equal(a.counts.duplicate,1);
});
