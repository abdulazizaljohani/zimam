'use strict';
const assert=require('node:assert/strict');
const {session}=require('./browser.cjs');
(async()=>{
  const test=await session({probe:true});
  const {p,$,run,speak,ask,shot,pass,calls}=test;
  const impact=p.locator('#awn-action-stage .zc-impact');
  const next=async kind=>{
    await impact.waitFor();assert.equal(await impact.getAttribute('data-review'),kind);
    const content=await impact.textContent();
    for(const phrase of ['الفائدة','المخاطر','البديل'])assert(content.includes(phrase));
    assert(await impact.evaluate(e=>e.scrollWidth<=e.clientWidth+1&&parseFloat(getComputedStyle(e.querySelector('p')).fontSize)>=18));
  };
  const size=()=>run(()=>[db.employees.length,db.drivers.length,db.journalEntries.length,db.dieselPayments.length]);
  const dbState=()=>run(()=>JSON.stringify([db.employees,db.drivers,db.trucks,db.trips,db.clientInvoices,db.journalEntries,db.dieselPayments]));
  const yes=$('voice-action-review').getByRole('button',{name:'أكّد التنفيذ'});
  const cancel=$('voice-action-review').getByRole('button',{name:'إلغاء'});
  const words=$('dheeban-agent-transcript');
  const say=async t=>{
    await speak(t);
    await p.waitForFunction(()=>document.getElementById('dheeban-emblem-wrap').dataset.dheebanState==='idle');
  };
  try{
    await run(()=>{
      db.trucks=[{id:'qaA',plateNo:'1234',code:'1234',driverName:'سالم عينة'}];
      db.employees=[{id:'e1',name:'عمر تجريبي',baseSalary:3200,roleType:'admin'}];
      db.drivers=[{id:'d1',name:'سالم عينة',basicSalary:2400},{id:'d2',name:'اسم خاص',companyId:'QA-other'}];
      db.workSystem={...db.workSystem,dieselPrice:1.79};
      db.trips=[];db.journalEntries=[];db.dieselPayments=[];db.clientInvoices=[];db.invoices=[];
      window.qaUtterances=[];
      Object.defineProperty(window,'speechSynthesis',{value:{speaking:false,cancel(){},getVoices(){return [{lang:'ar-SA',localService:true}]},
        speak(x){window.qaUtterances.push(x.text)}},configurable:true});
    });
    const original=await dbState();
    await say('احذف الموظف عمر تجريبي');
    await next('remove');assert.match(await impact.innerText(),/هل أنت متأكّد/);
    assert.equal(await dbState(),original);
    await p.waitForFunction(()=>{const b=document.querySelector('.zc-impact')?.getBoundingClientRect();return b&&b.top>=42&&b.top<innerHeight/2});
    await shot('review-delete');
    pass('Spoken deletion shows the exact target, benefit, risk, alternative and two decisions without a write');
    await say('وش الأضرار؟');
    assert.match(await words.innerText(),/المخاطر/);assert(await yes.isVisible());
    await say('نعم');assert.equal(await dbState(),original);
    assert(await cancel.isVisible());
    await cancel.tap();assert.equal(await dbState(),original);assert.equal(await yes.count(),0);
    assert.deepEqual(await run(()=>window.qaUtterances),[]);
    pass('A spoken risk question and an ambiguous yes cannot approve. Cancel leaves every record unchanged and automatic speech off');
    await ask('احذف الموظف عمر تجريبي');await next('remove');
    await run(()=>processDheebanUserCommand('أكد التنفيذ',null,true,'transcript'));
    assert.equal(await dbState(),original);assert.equal(await yes.count(),0);
    pass('A cloud-generated transcription cannot confirm a pending write');
    await ask('احذف الموظف عمر تجريبي');await next('remove');
    await p.clock.fastForward(180001);await ask('أكد التنفيذ');
    assert.equal(await dbState(),original);assert.match(await words.innerText(),/انتهت/);
    pass('The original three minute review deadline is enforced');
    await ask('احذف السائق سالم عينة');await next('remove');
    assert.match(await impact.innerText(),/ارتباطات/);
    assert.equal(await yes.count(),0);await ask('أكد التنفيذ');assert.equal(await dbState(),original);
    await ask('احذف السائق اسم خاص');assert.equal(await yes.count(),0);
    assert.equal(await dbState(),original);pass('References and company scope prevent deletion even with the exact confirmation phrase');
    await ask('احذف الموظف عمر تجريبي');await next('remove');await yes.tap();
    await p.locator('[data-awn-undo-edit]').waitFor();
    assert.deepEqual(await size(),[0,2,0,0]);
    await ask('تراجع عن التعديل');assert.equal(await dbState(),original);
    pass('A single deliberate confirmation removes the unlinked employee only. Immediate undo restores the record');
    await ask('عدل راتب عمر تجريبي إلى ٤٠٠٠ ريال');await next('salary');
    await ask('وش الفائدة');assert.match(await words.innerText(),/الراتب/);
    await ask('إلغاء التعديل');assert.equal(await dbState(),original);
    pass('Salary review explains the payroll implication without a transfer or a change');
    await ask('سجل ديزل ٣٢ لتر للشاحنة ١٢٣٤');await next('diesel');
    assert.equal(await dbState(),original);await ask('وش بيصير لو وافقت؟');assert.match(await words.innerText(),/الديزل/);
    await say('أكّد التنفيذ');
    const after=await dbState();
    assert.equal(await run(()=>db.dieselPayments.length),1);
    assert.equal(await run(()=>db.dieselPayments[0].liters),32);
    assert.equal(await run(()=>db.journalEntries.length),2);
    await ask('أكّد التنفيذ');assert.equal(await dbState(),after);
    assert.equal(calls.length,0);
    pass('Voice confirmation posts one synthetic 32 L purchase with two journal lines. Duplicate confirmation causes no extra entry or network request');
    await ask('جهز سلفة لسالم عينة ثلاث مية ريال');await next('advance');
    assert.equal(await dbState(),after);await ask('ألغ السلفة');assert.equal(await dbState(),after);
    pass('An advance is identified as a draft and cancelled without disbursement');
  }catch(e){
    await shot('decisions-error');console.log('Status',(await words.textContent()).slice(0,144));throw e;
  }finally{await test.close()}
})().catch(e=>{console.error(e.stack?.slice(0,740));process.exitCode=1});
