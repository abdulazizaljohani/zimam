'use strict';
const assert = require('node:assert/strict');
const cases = [];

// Use the shipped proposal card, event delegation, confirmation and storage path.
function test(id,title,expected,fix,run,want) {
  cases.push({id,title,expected,fix,async test(page) {
    await page.evaluateInApp(() => {
      setVoiceEngine('text_only');
      Object.assign(db, {
        employees:[{id:'e1',name:'سالم',roleType:'driver',driverId:'d1',baseSalary:3000,basicSalary:3000}],
        drivers:[],trips:[{id:71,docNo:'WB-171',source:'ينبع',dest:'حائل',client:'النور',netQty:30,unitPrice:80}],
        clientInvoices:[],dailyJournals:{},dheebanActionLog:[],softDeletedRecords:[]
      });
      window.driver = () => ({id:'d1',name:'سالم',basicSalary:3100});
      window.review = async (command='عدل راتب سالم إلى ٤٢٠٠') => {
        const p = prepareVoiceEditProposal(command);
        if (!directEditProposals.has(p)) return false;
        return !!(await presentVoiceEditProposalCard(p)).proposalPending;
      };
      window.confirmBtn = () => document.querySelector('[data-awn-confirm-edit]');
      window.undoBtn = () => document.querySelector('[data-awn-undo-edit]');
      window.state = () => [db.employees[0]?.baseSalary,db.drivers[0]?.basicSalary ?? null,db.dheebanActionLog.length];
      window.draft = () => { document.getElementById('dheeban-text-in').value='توقف، أحتاج للمراجعة'; };
      window.changedVersion = () => { saasStore.updatedAt = Number(saasStore.updatedAt || 0)+1; };
      window.accept = async () => (await applyConfirmedVoiceEdit()).ok;
    });
    assert.deepEqual(await page.evaluateInApp(run),want);
  }});
}

test(141,'إضافة ملف سائق مطابق أثناء انتظار اعتماد راتب الموظف',
 'تبقى قيمة الموظف ٣٠٠٠ والسائق الجديد ٣١٠٠ دون أي تسجيل للنجاح.',
 'أتحقق من جدولَي الرواتب والسائقين حتى إذا كان أحدهما خالياً عند العرض.',
 async()=>{const p=await review(); db.drivers.push(driver()); return [p,await accept(),state()];},
 [true,false,[3000,3100,0]]);
test(142,'ظهور موظف جديد مرتبط بعد مراجعة راتب سائق منفرد',
 'لا يشمل التأكيد الموظف الذي أضيف بعد العرض ولا يغيّر السائق الأصلي.',
 'أعدت فحص مجموعة الموظفين عند اعتماد راتب يبدأ من السائقين.',
 async()=>{const e=db.employees.pop(); db.drivers.push({...driver(),baseSalary:3000,basicSalary:3000});
   const p=await review(); db.employees.push(e); return [p,await accept(),state()];},
 [true,false,[3000,3000,0]]);
test(143,'تبديل اسم سائق موجود ليصبح مطابقاً لاسم الموظف',
 'يبطل تعديل الراتب عند تغيير الاسم حتى لو لم يتغير عدد السائقين.',
 'أقارن مضمون بيانات السائقين ولا أعتمد على عدد المطابقات السابق.',
 async()=>{db.drivers.push({...driver(),name:'سلمان'}); const p=await review(); db.drivers[0].name='سالم';
   confirmBtn().click();return [p,state()];},[true,[3000,3100,0]]);
test(144,'مسودة كتابة جديدة قبل الضغط على حفظ الراتب',
 'تبقى المسودة في مكانها ويرفض الحفظ دون تغيير الراتب أو السجل.',
 'أتحقق من محتوى محرر المساعد عند التأكيد بالزر أو بالصوت.',
 async()=>{const p=await review();draft();confirmBtn().click();
   return [p,state(),document.getElementById('dheeban-text-in').value];},[true,[3000,null,0],'توقف، أحتاج للمراجعة']);
test(145,'تزامن الاستماع مع الضغط على زر تأكيد الراتب',
 'لا يعتمد الزر التعديل ولا تقبله إعادة الضغط بعد انتهاء الاستماع.',
 'أستهلك المراجعة المقطوعة عند وجود جلسة ميكروفون نشطة.',
 async()=>{const p=await review();dheebanIsListening=true;confirmBtn().click();dheebanIsListening=false;
   return [p,await accept(),state()];},[true,false,[3000,null,0]]);
test(146,'استبدال بطاقة الاعتماد بنسخة مشابهة قبل الأمر الصوتي',
 'ترفض عبارة التأكيد إذا كان الزر الأصلي قد انفصل رغم بقاء نسخة مطابقة ظاهرة.',
 'ربطت المراجعة بعنصر الزر الأصلي داخل ساحة النتائج.',
 async()=>{const p=await review();const b=confirmBtn();b.replaceWith(b.cloneNode(true));
   await processDheebanUserCommand('أكد التعديل',null,true);return [p,state()];},[true,[3000,null,0]]);
test(147,'إعادة إلحاق زر تأكيد قديم أثناء مراجعة راتب آخر',
 'لا يستطيع الزر القديم اعتماد قيمة ٥٢٠٠ من المراجعة الجديدة.',
 'أقارن مرجع الزر الذي ضغطه المستخدم مع المرجع الذي أنشأته المراجعة الحالية.',
 async()=>{const first=await review();const old=confirmBtn();const second=await review('عدل راتب سالم إلى ٥٢٠٠');
   confirmBtn().after(old);old.click();return [first,second,state()];},[true,true,[3000,null,0]]);
test(148,'إخفاء زر الاعتماد مع استمرار شغل حيزه في الصفحة',
 'حتى مع وجود مستطيل للزر لا يحق له حفظ راتب وهو غير مرئي.',
 'أفحص الرؤية الفعلية للزر واتصاله بالبطاقة قبل التنفيذ.',
 async()=>{const p=await review();const b=confirmBtn();b.style.visibility='hidden';const laidOut=!!b.getClientRects().length;
   b.click();return [p,laidOut,state()];},[true,true,[3000,null,0]]);
test(149,'تحوّل صلاحية المالك إلى مدير مخوّل لنفس الشركة',
 'يحتاج المدير إلى مراجعة جديدة رغم امتلاكه حق تعديل الراتب.',
 'ثبّتُّ الدور والشركة المفوّضة عند بدء المراجعة وأعدت فحصهما عند الحفظ.',
 async()=>{const p=await review();authSession.role='company_admin';authSession.tenantId=db.id;
   return [p,await accept(),state()];},[true,false,[3000,null,0]]);
test(150,'تغير نسخة مخزن الشركات دون تعديل صف الراتب',
 'لا تُحفظ المعاينة القديمة بعد تسجيل إصدار أحدث للمخزن.',
 'أربط الاعتماد بإصدار مخزن الشركات وقت تكوين المراجعة.',
 async()=>{const p=await review();changedVersion();return [p,await accept(),state()];},[true,false,[3000,null,0]]);
test(151,'تراجع ساعة الجهاز أثناء عرض بطاقة الحذف',
 'إذا عاد الوقت قبل إنشاء المراجعة لا يُنقل السند إلى السلة.',
 'تحققت من الحد الأدنى لعمر المراجعة إلى جانب مهلة الثلاث دقائق.',
 async()=>{const p=await review('احذف السند الأخير');const now=Date.now;Date.now=()=>now()-60000;
   try{return [p,await accept(),db.trips.length,db.softDeletedRecords.length];}finally{Date.now=now;}},[true,false,1,0]);
test(152,'قفل اليوم المالي الحالي في أثناء المراجعة',
 'يُرفض تعديل الراتب عند إقفال يوم الرياض قبل الضغط على الاعتماد.',
 'أعدت التحقق من حالة اليوم في لحظة الحفظ.',
 async()=>{const p=await review();db.dailyJournals[zimamRiyadhDay()]={closed:true};
   return [p,await accept(),state()];},[true,false,[3000,null,0]]);
test(153,'استبدال الكيان النشط بشركة أخرى تحمل نسخة الجداول نفسها',
 'لا تُنفذ المراجعة على جدول منسوخ لشركة ثانية ولو تطابقت التفاصيل.',
 'أعيد فحص هوية الشركة الفعلية والمخزن النشط إلى جانب بيانات الموظف.',
 async()=>{const p=await review();db={...db,id:'other',employees:structuredClone(db.employees)};
   saasStore.activeTenantId=db.id;saasStore.tenants[db.id]=db;return [p,await accept(),state()];},[true,false,[3000,null,0]]);
test(154,'معرّف رحلة رقمي مسجل نصياً في فاتورة',
 'يحظر حذف الرحلة ٧١ عندما تذكرها الفاتورة بالمعرّف النصي نفسه.',
 'أقارن معرفات الفواتير والرحلات بعد تحويل الاثنين إلى نصوص.',
 async()=>{db.clientInvoices=[{tripIds:['71']}];return [await review('احذف السند الأخير'),await accept(),db.trips.length];},[false,false,1]);
test(155,'ظهور فاتورة تربط معرّفاً رقمياً بسند نصي بعد مراجعة السعر',
 'تبقى قيمة الطن ٨٠ بعد ربط الفاتورة الجديدة وقبل اعتماد ٩٠.',
 'أعدت فحص علاقات الفواتير عند الاعتماد كما عند العرض.',
 async()=>{db.trips[0].id='71';const p=await review('خل سعر الطن ٩٠ للسند ١٧١');db.clientInvoices.push({tripIds:[71]});
   return [p,await accept(),db.trips[0].unitPrice];},[true,false,80]);
test(156,'تكرار الراتب المحفوظ ثم محاولة التراجع عن تغيير لم يحصل',
 'لا يظهر اعتماد جديد لنفس الراتب ولا تعيد محاولة التراجع الراتب القديم.',
 'أرفض القيم المطابقة وأبطل مرجع التراجع السابق كيلا يستعيد تعديلاً آخر.',
 async()=>{const p=await review();const ok=await accept();const again=await review();
   if(again)await accept();return [p,ok,again,undoLastVoiceEdit().ok,state()];},[true,true,false,false,[4200,null,1]]);
test(157,'إعادة الوجهة نفسها بعد تعديل راتب سابق',
 'لا تسجل الوجهة المطابقة تعديلاً وهمياً ولا تربط تراجعها بالراتب.',
 'أستبعد طلبات تغيير الوجهة المطابقة وأزيل مرجع التراجع القديم.',
 async()=>{await review();const ok=await accept();const again=await review('عدل وجهة للسند ١٧١ إلى حائل');
   if(again)await accept();return [ok,again,undoLastVoiceEdit().ok,state(),db.trips[0].dest];},[true,false,false,[4200,null,1],'حائل']);
test(158,'استحداث ملف سائق بعد حفظ الراتب ثم التراجع',
 'يُرفض التراجع بعد تغيّر ربط الموظف بالسائق دون إفساد الراتب المحفوظ.',
 'تحققت قبل التراجع من جدولَي الموظفين والسائقين حتى لو تأثر أحدهما فقط.',
 async()=>{await review();const ok=await accept();db.drivers.push(driver());return [ok,undoLastVoiceEdit().ok,state()];},[true,false,[4200,3100,1]]);
test(159,'تراجع بالزر بعد دخول مسودة جديدة في حقل المساعد',
 'لا يفقد الموظف راتبه المحفوظ إذا بدأت كتابة أمر آخر قبل الضغط على التراجع.',
 'أطبّق فحص المقاطعة نفسه عند التراجع بالزر.',
 async()=>{await review();const ok=await accept();draft();undoBtn().click();return [ok,state()];},[true,[4200,null,1]]);
test(160,'تغيّر نسخة مخزن الشركات قبل التراجع عن نقل سند للسلة',
 'يبقى السند في السلة بعد ورود نسخة مخزن أحدث ولو لم تختلف صفوف الرحلات.',
 'أقارن إصدار المخزن وقت الحفظ بإصداره عند طلب استعادة السند.',
 async()=>{await review('احذف السند الأخير');const ok=await accept();changedVersion();
   return [ok,undoLastVoiceEdit().ok,db.trips.length,db.softDeletedRecords.length];},[true,false,0,1]);
module.exports=cases;
