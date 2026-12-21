'use strict';
const path=require('node:path'),fs=require('node:fs'),{execFileSync}=require('node:child_process');
const inspect=(file,markers=[])=>JSON.parse(execFileSync('python3',[path.join(__dirname,'workbook.py'),file,...markers],{encoding:'utf8'}));
module.exports=async({open,test,assert,sha,out,route})=>{
  const p=await open({demo:true,suffix:route+'&view=files'});
  let report;
  await test(49,'تنزيل المصنف كاملًا وقراءة أرشيفه ومحتويات 14 ورقة','download',async()=>{
    assert.deepEqual(p.errors,[]);
    const [x]=await Promise.all([p.waitForEvent('download',{timeout:60000}),p.locator('[data-book=full]').tap()]);
    const name=x.suggestedFilename(),file=path.join(out,'company.xlsx');
    await x.saveAs(file);
    report=inspect(file);
    assert.equal(Object.keys(report.counts).length,14);
    assert.equal(report.counts['الرحلات'],6000);
    assert.equal(report.tripIds,6000);
    assert.deepEqual(p.errors,[]);
    return {name,sha256:sha(fs.readFileSync(file)),bytes:fs.statSync(file).size,...report};
  });
  await test('BOOK-ROUTES','عدّ الاتجاهين من عمودَي مدينة الانطلاق ومدينة الوصول','download',()=>{
    const counts=report.routeCounts;
    assert.deepEqual([counts['القصيم → حائل'],counts['حائل → القصيم']],[1000,1000]);return counts;
  });
  await test('BOOK-GPS','ارتباط كل نقطة برحلة وخمس نقاط لكل مسار','download',()=>{
    assert.deepEqual([report.counts['التتبع'],report.orphanGPS,report.fixCounts],[29265,0,{'5':5853}]);
    return report.fixCounts;
  });
  await test('BOOK-JRN','إعادة بناء اليومية ومطابقة آخر صف والحركات والقيود من مصادرها','download',()=>{
    // Compare the independent XML cell count to every expected posting, using
    // the actual download. Keep the prior report's disputed claim in evidence.
    const file=path.join(out,'company.xlsx');
    const journal=JSON.parse(execFileSync('python3',[path.join(__dirname,'../release/journal.py'),file],{encoding:'utf8'}));
    assert.equal(journal.sha256,sha(fs.readFileSync(file)));
    const n=report.counts['اليومية'];
    assert.deepEqual([journal.headerRows,journal.firstDataRow,journal.lastDataRow,journal.totalRow],[3,4,19284,19285]);
    assert.equal(n,journal.lastDataRow-journal.firstDataRow+1);
    assert.equal(n,journal.postingLines);
    assert.deepEqual(journal.linesBySource,{opening:4,sales:12544,fuel:5943,suppliers:332,collections:458});
    assert.equal(n,Object.values(journal.linesBySource).reduce((s,v)=>s+v,0));
    assert.equal(journal.entries,report.entries);
    assert.deepEqual([journal.entries,journal.debitHalala,journal.creditHalala],[805,2159394728,2159394728]);
    assert.deepEqual(journal.rejectedControls,['missing','duplicated']);
    assert.equal(journal.reportPostingClaim,19284);
    assert.equal(journal.claimMatches,false);
    return journal;
  });
  await test('BOOK-BALANCE','اتزان كل قيد بالهللة في الملف الفعلي دون العناوين','download',()=>{
    const n=report.counts['اليومية'];assert.ok(n>0&&report.entries>0);assert.equal(report.imbalances,0);
    return {lines:n,entries:report.entries,imbalances:report.imbalances};
  });
  await test('BOOK-SUM','مقارنة الدليل بالعدّ الفعلي للصفوف','download',()=>{assert.equal(report.directoryMatches,true);return report.counts});
  await p.close();
  const q=await open({unit:true});
  for(const kind of ['trips','daily','full']){
    await test('BOOK-'+kind,'حجب السجلات غير المؤهلة من ملف '+kind,'xlsx',async()=>{
      const markers=['OK-QZ','CANCEL-QZ','DRAFT-QZ','OPEN-QZ','FOREIGN-QZ','DUP-QZ'];
      const data=await q.run(({kind,markers})=>{
        const t={...getCleanSeed(),id:'QA',trips:[...markers,markers[5]].map((docNo,i)=>({
          id:'QA-'+i,source:'مصنع',docNo,client:'عميل التجربة',dest:'حائل',unit:'طن',netQty:28,unitPrice:10.25,tareWt:12,grossWt:40,
          loadingDate:'17/12/2026',unloadingDate:'17/12/2026',delivered:i!==3,auditStatus:'approved',
          isDraft:i===2,cancelled:i===1,companyId:i===4?'OTHER':'QA'
        }))};
        return Array.from(generateZimamBoardWorkbook(t,kind,{day:'2026-12-17'}));
      },{kind,markers});
      const file=path.join(out,'board-'+kind+'.xlsx');
      fs.writeFileSync(file,Buffer.from(data));
      const result=inspect(file,markers);
      assert.deepEqual(result.markers,[markers[0]]);
      return result;
    });
  }
  for(const kind of ['trips','daily'])await test('BOOK-LINES-'+kind,'مجاميع '+kind+' تحتفظ بخصم الفاتورة وتوزيع الضريبة بالهللة في الخلايا المحفوظة','xlsx',async()=>{
    const bytes=await q.run(kind=>{
      const t={...getCleanSeed(),id:'QA',trips:[.03,.03,10.03,10.03].map((unitPrice,i)=>{
        const net=i<2?.03:9.53,vat=[0,.01,1.43,1.43][i];
        return {id:'L'+i,docNo:'CELL-'+i,client:'فحص الخلايا',source:'مصنع',dest:'حائل',unit:'طن',
          loadingDate:'17/12/2026',unloadingDate:'17/12/2026',delivered:true,auditStatus:'approved',
          tareWt:12,grossWt:13,netQty:1,unitPrice,netRevenue:net,vatAmount:vat,grossAmount:+(net+vat).toFixed(2),
          invoiceDiscountSar:i<2?0:.50,lockedByInvoiceNo:'INV-'+Math.floor(i/2)};
      })};
      return Array.from(generateZimamBoardWorkbook(t,kind,{day:'2026-12-17'}));
    },kind);
    const file=path.join(out,'posted-'+kind+'.xlsx');fs.writeFileSync(file,Buffer.from(bytes));
    const cells=inspect(file,['--posted',kind]).posted;
    assert.deepEqual(cells,kind==='daily'?[[3],[3],[953],[953]]:[[3,0,3],[3,1,4],[953,143,1096],[953,143,1096]]);
    return cells;
  });

  await q.close();
};
