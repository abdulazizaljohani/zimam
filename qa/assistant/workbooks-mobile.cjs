'use strict';
const assert=require('node:assert/strict');
const {session}=require('./browser.cjs');
const csv='\ufeffرقم السند,تاريخ التحميل,اسم العميل,اسم السائق,رقم اللوحة,مصنع التحميل,وجهة التنزيل,الوزن فارغ,الوزن ممتلئ,الوزن الصافي,سعر الطن\r\n'+
  '00073,17/12/2026,منشأة الاختبار,سائق تجريبي,1234,القصيم,حائل,12,40,28,١٠٫٢٥\r\n';
(async()=>{
  const app=await session({probe:true});
  const {p,$,run,pass,shot,ask,speak,calls}=app;
  const review=$('voice-action-review'),msg=$('dheeban-agent-transcript');
  const seats=()=>run(()=>[db.trips.length,db.clientInvoices.length,db.journalEntries.length]);
  const buttons=p.locator('[data-smart-file-proposal]');
  async function load(){
    const [picker]=await Promise.all([p.waitForEvent('filechooser'),$('zimam-single-upload-btn').tap()]);
    await picker.setFiles({name:'journey.csv',mimeType:'text/csv',buffer:Buffer.from(csv)});
    await buttons.first().waitFor();
    assert.equal(await p.locator('.zc-impact[data-review=file]').count(),1);
  }
  const sheet=()=>run(()=>db.customSheets[0]);
  try{
    await load();const before=await seats();
    await speak('موافق');await review.waitFor();
    assert.deepEqual(before,[0,0,0]);assert.deepEqual(await seats(),before);
    assert.match(await review.innerText(),/رحلة|سند/);
    pass('A correctly formatted CSV plus spoken yes only displays an import review');
    await ask('وش المخاطر؟');assert(await review.isVisible());assert.deepEqual(await seats(),before);
    await ask('إلغاء');assert.equal(await review.count(),0);assert.deepEqual(await seats(),before);
    pass('Risk explanation and cancellation keep the uploaded ticket out of all ledgers');
    await load();await ask('اعتمد الملف');await review.waitFor();assert.deepEqual(await seats(),before);
    await review.getByRole('button',{name:'أكّد التنفيذ'}).tap();
    await p.waitForFunction(()=>window.__ZIMAM_OS_V21__.getActiveDb().trips.length===1);
    assert.deepEqual(await seats(),[1,0,0]);
    assert.deepEqual(await run(()=>[db.trips[0].docNo,db.trips[0].auditStatus,db.trips[0].delivered]),['00073','pending_audit',false]);
    await ask('أكّد التنفيذ');assert.deepEqual(await seats(),[1,0,0]);
    pass('Explicit confirmation stages the exact leading-zero ticket once without billing, approval or posting');
    await run(()=>{
      lastUniversalFileAnalysisBatch=null;
      db.customSheets=[{id:'qa',sheetName:'مواد الصيانة',headers:['القطعة','العدد'],
        rows:[['إطار',2],['إطار أمامي',4],['فلتر',8]]}];
    });
    const original=await sheet();
    const phrase='احذف صف إطار من الملف';
    await ask(phrase);
    await review.waitFor();assert.deepEqual(await sheet(),original);
    assert.match(await review.innerText(),/الصفوف 3 ← 2/);
    await shot('review-workbook');
    await ask('أكّد التنفيذ');
    const saved=await sheet();
    assert.equal(saved.rows.length,2);
    assert.deepEqual(saved.rows.map(r=>r[0]),['إطار أمامي','فلتر']);
    pass('Delete exactly one matching row after preview and leave similarly named parts intact');
    await run(()=>db.customSheets[0].rows.push(['فلتر',12]));
    const repeated=await sheet();
    await ask('احذف صف فلتر من الملف');
    assert.equal(await review.count(),0);assert.deepEqual(await sheet(),repeated);
    assert.match(await msg.innerText(),/صف واحد/);
    pass('Matching duplicate rows require clarification before preparing a destructive change');
    await ask('احذف عمود العدد من الملف');await review.waitFor();
    await run(()=>db.customSheets[0].rows[0][1]=7);
    await ask('أكد التنفيذ');
    assert.equal((await sheet()).headers.length,2);assert.match(await msg.innerText(),/تغيرت/);
    assert.equal(calls.length,0);pass('Column removal is cancelled if any reviewed row was updated');
  }catch(e){await shot('workbooks-error');console.log('Status',(await msg.textContent()).slice(-190));throw e}
  finally{await app.close()}
})().catch(e=>{console.error(e.stack?.slice(0,700));process.exitCode=1});
