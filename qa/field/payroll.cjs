'use strict';
// All data lives in temporary Chromium profiles. Only local CSV and in-memory accounting.
const fs=require('node:fs'),path=require('node:path');
module.exports=async({assert,open,entry,route,sha,test,out})=>{
  const home=entry+route;
  let p;
  const id=k=>p.locator('#'+k),tap=k=>id(k).tap();
  const books=()=>p.evaluate(()=>{
    const t=window.__ZIMAM_OS_V21__.getActiveDb();
    const {employees,driverAdvances,paymentVouchers,postedPeriods,journalEntries,bookBankBalance,nextEntryNo}=t;
    return {employees,driverAdvances,paymentVouchers,postedPeriods,journalEntries,bookBankBalance,nextEntryNo};
  });
  async function payroll(){
    await tap('zimam-edge-swipe-handle');
    await p.locator('#zimam-right-sections-list [data-right-nav=reports]').tap();
    await p.locator('[data-rep-sub=hrgov]').tap();
    await id('btn-export-mudad-wps').waitFor();await id('btn-post-payroll-jrn').waitFor();
  }
  const check=(k,title,scenario,fn)=>test(k,title,'mobile-payroll',async()=>{
    p=await open();
    try{
      await p.evaluate(s=>{
        const key='zimam_saas_v61_clean',store=JSON.parse(localStorage.getItem(key)),db=store.tenants[store.activeTenantId];
        const emp={roleType:'driver',name:'@اختبار',driverId:'D-12',baseSalary:s==='bad'?'١٬٠٠':'٣٬٠٠٠٫٥٠',
          housingAllowance:'٥٠٠٫٠٥',transportAllowance:50,tripBonuses:'٢٫٠٥',otherDeductions:'0.10',isSaudi:false};
        const due=s==='cap'?4000:450;
        const advance={id:'A-1',driverName:emp.name,driverId:emp.driverId,amount:due+20,
          installmentPlan:{schedule:[{monthKey:'2026-12',amountSar:due,paid:false},{monthKey:'2027-01',amountSar:'20.00',paid:false}]}};
        db.employees=[emp,{...emp,companyId:'OTHER',name:'مستبعد'}];
        db.drivers=[{id:emp.driverId,name:emp.name,truckCode:'1234'}];
        db.driverAdvances=[advance,{...advance,id:'A-2',cancelled:true}];
        db.paymentVouchers=[advance];db.bookBankBalance=17000;
        if(s==='taken')db.journalEntries=[{entryNo:db.nextEntryNo,accountCode:'11010001',debit:1,credit:0},
          {entryNo:db.nextEntryNo,accountCode:'11010002',debit:0,credit:1}];
        localStorage.setItem(key,JSON.stringify(store));
      },scenario);
      await p.goto(home);await payroll();
      const proof=await fn();assert.deepEqual(p.errors,[]);return proof;
    }catch(e){await p.shot('failure-'+k).catch(()=>{});throw e}
    finally{await p.close()}
  });
  async function wps(month,net,deduction){
    const before=await books();
    const [download]=await Promise.all([p.waitForEvent('download'),tap('btn-export-mudad-wps')]);
    const name=download.suggestedFilename();assert(name.includes(month));assert(name.endsWith('.csv'));
    const file=path.join(out,'WPS-'+month+'.csv');await download.saveAs(file);
    const bytes=fs.readFileSync(file),rows=bytes.toString().trim().split('\r\n');
    assert.deepEqual(Array.from(bytes.slice(0,3)),[239,187,191]);
    assert.equal(rows.length,2);
    const r=rows[1].split(',');assert.equal(r.length,15);assert.equal(r[0],"'@اختبار");
    assert.deepEqual(r.slice(5,12),['3000.50','500.05','52.05',deduction,net,'SAR',month]);
    assert.deepEqual(await books(),before);return {name,sha256:sha(bytes),fields:r.slice(5,12)};
  }
  await check('WPS-CSV','تنزيل ملف مُدد من زر المسير مع قسط الشهر فقط وحماية الاسم النصي','valid',async()=>{
    const december=await wps('2026-12','3102.50','450.10');
    await id('payroll-month-in').fill('2027-01');await id('payroll-month-in').blur();
    const january=await wps('2027-01','3532.50','20.10');
    return {december,january};
  });
  for(const s of ['bad','cap'])await check('WPS-'+s,'منع تصدير المسير والترحيل عند '+(s==='cap'?'تجاوز القسط الأجر':'تجميع رقمي خاطئ'),s,async()=>{
    const before=await books();const files=[];p.on('download',d=>files.push(d.suggestedFilename()));
    const note=await id('payroll-review-note').innerText();assert.match(note,/راجع/);
    await tap('btn-export-mudad-wps');assert.match(await id('toast').innerText(),/راجع/);
    await tap('btn-post-payroll-jrn');assert.match(await id('toast').innerText(),/راجع/);
    assert.deepEqual(await books(),before);assert.deepEqual(files,[]);return note;
  });
  await check('WPS-POST','قيد استحقاق تجريبي متوازن وتسوية قسط واحد وقفل الشهر وإعادة فتح الملف','valid',async()=>{
    const before=await books();await id('payroll-pay-acc').selectOption('ACCRUAL_ONLY');await tap('btn-post-payroll-jrn');
    const after=await books(),entry=after.postedPeriods['PAYROLL_2026-12'];
    assert(entry);assert.equal(entry.entryNo,before.nextEntryNo);
    assert.equal(after.bookBankBalance,before.bookBankBalance);
    assert.equal(after.nextEntryNo,before.nextEntryNo+1);
    assert(after.journalEntries.every(r=>r.entryNo===entry.entryNo));
    assert.equal(after.journalEntries.reduce((sum,r)=>sum+Math.round(r.debit*100)-Math.round(r.credit*100),0),0);
    assert.equal(after.journalEntries.find(r=>r.accountCode==='11040001').credit,450);
    const a=after.driverAdvances[0];assert.deepEqual(a.installmentPlan.schedule.map(x=>x.paid),[true,false]);
    assert.equal(a.remainingAmount,20);assert.equal(a.deductedAmount,450);
    assert.deepEqual(after.driverAdvances[1],before.driverAdvances[1]);
    await tap('btn-post-payroll-jrn');assert.deepEqual(await books(),after);
    await p.goto(home);await payroll();assert.deepEqual(await books(),after);
    await wps('2026-12','3102.50','450.10');
    return {number:entry.entryNo,lines:after.journalEntries.length,deducted:a.deductedAmount,remaining:a.remainingAmount};
  });
  await check('WPS-ROLLBACK','تعذّر التخزين لا يغيّر السلفة ولا نسخة سند الصرف المشتركة ولا أرقام القيود','valid',async()=>{
    await p.evaluate(()=>{
      const db=window.__ZIMAM_OS_V21__.getActiveDb();
      // The advance-entry form stores this same object in both lists before a reload.
      db.paymentVouchers[0]=db.driverAdvances[0];
      const put=Storage.prototype.setItem;
      Storage.prototype.setItem=function(k,v){
        if(k==='zimam_saas_v61_clean')throw new DOMException('QA storage full','QuotaExceededError');
        return put.call(this,k,v);
      };
    });
    const before=await books();await id('payroll-pay-acc').selectOption('ACCRUAL_ONLY');await tap('btn-post-payroll-jrn');
    assert.deepEqual(await books(),before);const message=await id('toast').innerText();assert.match(message,/لم يُحفظ/);return message;
  });
  await check('WPS-TAKEN','رفض استخدام رقم قيد مسير مستخدم سابقًا','taken',async()=>{
    const before=await books();assert(before.journalEntries.some(j=>j.entryNo===before.nextEntryNo));
    await id('payroll-pay-acc').selectOption('ACCRUAL_ONLY');await tap('btn-post-payroll-jrn');
    assert.deepEqual(await books(),before);return await id('toast').innerText();
  });
};
