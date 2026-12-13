'use strict';
const assert = require('node:assert/strict');

// All scenarios run in a fresh, network-isolated browser. Keep the real review
// card, persistence, accounting helpers and rendering path enabled.
const scenarios = [];
function scenario(id, title, expected, fix, run, verify) {
  scenarios.push({id, title, expected, fix, async test(page) {
    await page.evaluateInApp(() => {
      setVoiceEngine('text_only');
      const trip = (id, docNo, client) => ({
        id, docNo, client, source:'المصنع الأول', plateNo:'TEST01', dest:'بريدة', receiver:'مستلم مستقل',
        netQty:15.25, unitPrice:80, netRevenue:1220, vatAmount:183, grossAmount:1403,
        delivered:true, loadingDate:'2026-11-29', unloadingDate:'2026-11-30',
        auditStatus:'pending_audit', billingStatus:'بانتظار التسعير والفوترة'
      });
      Object.assign(db, {
        trips:[trip('t1','WB-1010','النور'),trip('t2','WB-2010','الرياض'),trip('t3','WB-3010','الرياض للنقل')],
        employees:[
          {id:'e1',name:'سالم',baseSalary:3000,roleType:'driver',driverId:'d1'},
          {id:'e2',name:'سالم حسن',baseSalary:4000,roleType:'admin'}
        ],
        drivers:[{id:'d1',name:'سالم',basicSalary:3000}],
        softDeletedRecords:[], clientInvoices:[], dailyJournals:{}, dheebanActionLog:[]
      });
      window.review = async (utterance, topic='trips') => {
        const proposal = prepareVoiceEditProposal(utterance,topic);
        if (!directEditProposals.has(proposal)) return false;
        return !!(await presentVoiceEditProposalCard(proposal)).proposalPending;
      };
      window.persisted = () => JSON.parse(localStorage.getItem(SAAS_STORE_KEY)).tenants[db.id];
      window.rejectEdit = async (utterance,topic) => {
        const before = JSON.stringify([db.employees,db.drivers,db.trips,db.softDeletedRecords]);
        const proposed = await review(utterance,topic);
        const approval = await applyConfirmedVoiceEdit();
        return [proposed,approval.ok,before===JSON.stringify([db.employees,db.drivers,db.trips,db.softDeletedRecords])];
      };
    });
    const result = await page.evaluateInApp(run);
    if (verify) verify(result);
    else assert.deepEqual(result,[false,false,true], 'عُرض تعديل ملتبس أو سُمح باعتماده أو تبدلت البيانات');
  }});
}
scenario(21,'راتب بالهللات مع سائق مرتبط وزميل اسمه أطول',
  'بعد «عدّل راتب سالم إلى ٣٬٥٠٠٫٧٥ ريال» يتغير الموظف وسائقه المرتبط إلى ٣٥٠٠٫٧٥ ويبقى راتب سالم حسن ٤٠٠٠ حتى بعد قراءة التخزين.',
  'فصلت المبلغ المجمع والكسور العربية عن الاسم وطابقت الاسم كاملاً ورابط السائق.',
  async () => {
    const proposed = await review('عدّل راتب سالم إلى ٣٬٥٠٠٫٧٥ ريال','hr');
    const before = db.employees[0].baseSalary;
    const saved = await applyConfirmedVoiceEdit();
    const d = persisted();
    return [proposed,before,saved.ok,d.employees[0].baseSalary,d.employees[1].baseSalary,d.drivers[0].basicSalary];
  }, out=>assert.deepEqual(out,[true,3000,true,3500.75,4000,3500.75]));
scenario(22,'تشابه أسماء الموظفين بعد التشكيل',
  'يرفض تعديل اسم سالم عند وجود سالم وسَالِم ولا يتغير راتب أو ملف سائق.',
  'تُفحص فرادة الاسم بعد إزالة التشكيل وقبل عرض الاعتماد.',
  () => { db.employees.push({id:'e3',name:'سَالِم',baseSalary:4100}); return rejectEdit('عدل راتب سالم إلى ٥٠٠٠','hr'); });
scenario(23,'تطابق الاسم وتعارض رابط الموظف بالسائق',
  'يرفض تعديل راتب سالم عندما يشير معرّف السائق في الموظف لشخص آخر، حتى لو تطابق الاسمان.',
  'أضفت تحققاً من علاقة الموظف والسائق عند تشابه الاسمين.',
  () => { db.employees[0].driverId='d2'; return rejectEdit('عدل راتب سالم إلى ٥٠٠٠','hr'); });
scenario(24,'تصحيح شفهي بمبلغين متعارضين',
  'لا يقبل «عدل راتب سالم إلى ٥٠٠٠ أو ٦٠٠٠» ولا يحفظ أول مبلغ سمعه.',
  'ألزمت محلل الراتب بمطابقة عبارة كاملة وبمبلغ واحد.',
  () => rejectEdit('عدل راتب سالم إلى ٥٠٠٠ أو ٦٠٠٠','hr'));
scenario(25,'اعتماد بعد انقضاء مهلة المراجعة',
  'يعرض التعديل أولاً ثم يرفضه بعد ١٨١ ثانية ويحفظ قيمة الراتب السابقة.',
  'ربطت صلاحية بطاقة الاعتماد بوقت الإنشاء وباليوم المالي في الرياض.',
  async () => {
    const proposed = await review('عدل راتب سالم إلى ٥٠٠٠','hr');
    const now = Date.now;
    Date.now=()=>now()+181000;
    try {return [proposed,(await applyConfirmedVoiceEdit()).ok,db.employees[0].baseSalary];}
    finally { Date.now = now; }
  }, out=>assert.deepEqual(out,[true,false,3000]));
scenario(26,'سحب صلاحية المستخدم والبطاقة معروضة',
  'بعد تحول دور صاحب الجلسة إلى سائق لا ينفذ اعتماد الراتب ولا يسجل نجاحاً.',
  'أعدت فحص الهوية والصلاحيات عند التنفيذ حتى لو بقي كائن الجلسة نفسه.',
  async () => {
    const proposed = await review('عدل راتب سالم إلى ٥٠٠٠','hr');
    authSession.role='driver';
    return [proposed,(await applyConfirmedVoiceEdit()).ok,db.employees[0].baseSalary,db.dheebanActionLog.length];
  }, out=>assert.deepEqual(out,[true,false,3000,0]));
scenario(27,'حذف مكرر غير موجود رغم تشابه اللوحة والحمولة',
  'لا يُعرض أي حذف عند تطابق اللوحة والوزن واختلاف أرقام السندات.',
  'أزلت الرجوع إلى أول سند عند فشل البحث عن مكرر.',
  () => rejectEdit('احذف السند المكرر'));
scenario(28,'تطابق الرقم واللوحة والوزن عبر مصنعين',
  'لا يعتبر السند مكرراً عندما يختلف المصنع فقط.',
  'أدخلت المصدر والعميل وتاريخ التحميل ضمن هوية السند المكرر.',
  () => { db.trips.push({...db.trips[0],id:'t4',source:'المصنع الثاني'}); return rejectEdit('احذف السند المكرر'); });
scenario(29,'حذف سند محدد من وسط السجل ثم تراجع مزدوج',
  'ينقل السند ٢٠١٠ فقط إلى السلة ويعيده لموضعه الأصلي بالتراجع وينظف السلة في التخزين ويرفض التراجع الثاني.',
  'جعلت الحذف يعتمد على رقم فريد وربطت استرجاع الرحلات باسترجاع السلة ضمن عملية واحدة.',
  async () => {
    const proposed=await review('احذف السند رقم ٢٠١٠');
    const result=await applyConfirmedVoiceEdit();
    const saved=persisted();
    const undo=undoLastVoiceEdit(),replay=undoLastVoiceEdit();
    const after=persisted();
    return [proposed,result.ok,saved.trips.map(t=>t.id),saved.softDeletedRecords[0]?.recordKey,undo.ok,replay.ok,after.trips.map(t=>t.id),after.softDeletedRecords.length];
  }, out=>assert.deepEqual(out,[true,true,['t1','t3'],'t2',true,false,['t1','t2','t3'],0]));
scenario(30,'رقم منطوق واحد يطابق بادئتين مختلفتين',
  'يرفض حذف ٢٠١٠ عند وجود WB-2010 وXT-2010 معاً ويترك السلة فارغة.',
  'منعت الاعتماد إذا طابق اللاحق الرقمي أكثر من سند.',
  () => {db.trips[2].docNo='XT-2010'; return rejectEdit('احذف السند رقم ٢٠١٠');});
scenario(31,'فاتورة مرتبطة بالسند دون علامة قفل على الرحلة',
  'يمتنع عن حذف السند الأخير عندما يرتبط بفاتورة من خلال معرّف الرحلة فقط.',
  'يفحص مرجع الرحلة في الفواتير أيضاً عند الحذف والتعديل.',
  () => {db.clientInvoices=[{invoiceNo:'INV1',tripIds:['t1']}];return rejectEdit('احذف السند الأخير');});
scenario(32,'تسعير مجموعة فيها يوم تفريغ مقفل',
  'عند قفل يوم تفريغ سند واحد من سندين للعميل نفسه يرفض كامل المجموعة ويحافظ على السعرين.',
  'يفحص التواريخ والأقفال لكل سند في المجموعة قبل أي كتابة.',
  () => {
    db.trips[1].client='النور'; db.trips[1].unloadingDate='2026-12-01';
    db.dailyJournals['2026-12-01']={closed:true};
    return rejectEdit('خل سعر الطن ٨٥ لكل ردود النور');
  });
scenario(33,'اسم العميل مدينة وجزء من اسم عميل آخر',
  'تسعير الرياض بـ٨٥٫٥٠ يغير سندها وحده ويُبقي الوجهة والمستلم والمراجعة البشرية ويحفظ صافي ١٣٠٣٫٨٨ وضريبة ١٩٥٫٥٨.',
  'فصلت اسم العميل عن الوجهة وأعدت حساب المبالغ بالهللات دون اعتماد بشري تلقائي.',
  async () => {
    const proposed = await review('خل سعر الطن ٨٥٫٥٠ لكل ردود الرياض');
    const saved = await applyConfirmedVoiceEdit();
    const rows = persisted().trips, target=rows[1];
    return [proposed,saved.ok,rows.map(t=>t.unitPrice),target.dest,target.receiver,target.auditStatus,target.netRevenue,target.vatAmount,target.grossAmount];
  }, out=>assert.deepEqual(out,[true,true,[80,85.5,80],'بريدة','مستلم مستقل','pending_audit',1303.88,195.58,1499.46]));
scenario(34,'تغيير الوجهة بأمر يحتوي رقم سند وأسماء مدن',
  'ينقل وجهة ٢٠١٠ إلى عنيزة مع بقاء السعر ٨٠ والمستلم والسندات المجاورة كما كانت.',
  'أفصل حقل القيمة عن رقم السند ولا أكتب اسم المدينة في حقل المستلم.',
  async () => {
    const proposed=await review('عدل موقع التنزيل للسند رقم ٢٠١٠ إلى عنيزة');
    const saved=await applyConfirmedVoiceEdit();
    return [proposed,saved.ok,db.trips.map(t=>t.dest),db.trips.map(t=>t.unitPrice),db.trips[1].receiver];
  }, out=>assert.deepEqual(out,[true,true,['بريدة','عنيزة','بريدة'],[80,80,80],'مستلم مستقل']));
scenario(35,'عميل غير مسجل مع طلب جماعي صريح',
  'إذا لم تُعرف هوية «المسار» فلا يمتد تسعير ردوده إلى جميع الرحلات المفتوحة.',
  'ألغيت توسيع النطاق التلقائي عند تعذّر مطابقة العميل.',
  () => rejectEdit('خل سعر الطن ٨٥ لكل ردود المسار'));
scenario(36,'تراجع بعد تعديل راتب آخر في جدول الموظفين',
  'يحمي راتباً عُدّل لاحقاً ويوقف استعادة نسخة قديمة من الجدول.',
  'أقارن الحالة الحالية بما حُفظ بعد الأمر قبل السماح بالتراجع.',
  async () => {
    await review('عدل راتب سالم إلى ٥٠٠٠','hr');
    const saved=await applyConfirmedVoiceEdit();
    db.employees[1].baseSalary=6500;
    return [saved.ok,undoLastVoiceEdit().ok,db.employees.map(x=>x.baseSalary)];
  }, out=>assert.deepEqual(out,[true,false,[5000,6500]]));
scenario(37,'طلب تراجع بعد تبديل الشركة النشطة',
  'لا تُستعاد كشوف الشركة الأولى داخل الثانية حتى لو ظل المالك نفسه مسجلاً.',
  'ربطت التراجع بالجلسة والشركة الفعليتين وأبطله عند تبديل الشركة.',
  async () => {
    await review('عدل راتب سالم إلى ٥٠٠٠','hr');
    const saved=await applyConfirmedVoiceEdit();
    db={...db,id:'other',employees:[{name:'خالد',baseSalary:8100}]};
    saasStore.activeTenantId=db.id;saasStore.tenants[db.id]=db;
    return [saved.ok,undoLastVoiceEdit().ok,db.employees.map(x=>x.name)];
  }, out=>assert.deepEqual(out,[true,false,['خالد']]));
scenario(38,'تغيير السعر بعد العرض وقبل اعتماد مكرر',
  'إذا غيّر مستخدم السعر يدوياً بين المراجعة والاعتماد، يفشل الاعتمادان المتزامنان ويبقى السعر الجديد.',
  'أستهلك طلب الاعتماد مرة واحدة وأقارن نسخة السجل بحالة العرض قبل التنفيذ.',
  async () => {
    const proposed=await review('خل سعر الطن ٨٥ لكل ردود النور');
    db.trips[0].unitPrice=99;
    const results=await Promise.all([applyConfirmedVoiceEdit(),applyConfirmedVoiceEdit()]);
    return [proposed,results.map(x=>x.ok),db.trips[0].unitPrice];
  }, out=>assert.deepEqual(out,[true,[false,false],99]));
scenario(39,'امتلاء التخزين لحظة اعتماد الحذف',
  'عند فشل الكتابة تبقى الرحلات والسلة وسجل التنفيذ والنسخة المحفوظة دون تغيير ويعود الاعتماد بالفشل.',
  'أجّلت الحفظ إلى ما بعد تجهيز الحركة وسجلها، واستعدت القيم عند رفض التخزين المحلي للكتابة.',
  async () => {
    saveDB();
    const before=localStorage.getItem(SAAS_STORE_KEY);
    const proposed=await review('احذف السند الأخير');
    const original=Storage.prototype.setItem;
    Storage.prototype.setItem=function(k,v) {
      if(k===SAAS_STORE_KEY)throw new DOMException('full','QuotaExceededError');
      return original.call(this,k,v);
    };
    try {
      const saved=await applyConfirmedVoiceEdit();
      return [proposed,saved.ok,db.trips.length,db.softDeletedRecords.length,db.dheebanActionLog.length,before===localStorage.getItem(SAAS_STORE_KEY)];
    } finally { Storage.prototype.setItem=original; }
  }, out=>assert.deepEqual(out,[true,false,3,0,0,true]));
scenario(40,'حلقة تعديل صوتية كاملة بالواجهة الأصلية',
  'تظهر المراجعة قبل الحفظ، ينفذ «أكد التعديل» مرة واحدة، ثم يعيد «تراجع عن التعديل» القيمة المخزنة.',
  'ربطت التأكيد والتراجع الصريحين بنفس مسار الاعتماد المستخدم في بطاقة المساعد.',
  async () => {
    const ask=t=>processDheebanUserCommand(t,null,true);
    const proposed=await ask('عدل راتب سالم إلى ٥٠٠٠');
    const card=!!document.querySelector('[data-awn-confirm-edit]');
    const before=db.employees[0].baseSalary;
    await ask('أكد التعديل');await ask('أكد التعديل');
    const saved=db.employees[0].baseSalary;
    const edits=db.dheebanActionLog.filter(x=>x.actionType==='voice_edit_hr').length;
    await ask('تراجع عن التعديل');
    return [!!proposed?.proposalPending,card,before,saved,edits,db.employees[0].baseSalary];
  }, out=>assert.deepEqual(out,[true,true,3000,5000,1,3000]));
module.exports=scenarios;
