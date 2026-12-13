'use strict';
const assert = require('node:assert/strict');
const cases = [];
function test(id, title, expected, fix, exercise, answer) {
  cases.push({id,title,expected,fix,test: async page => {
    await page.evaluateInApp(() => {
      setAwnSpotlightActive(true);
      setWorkspaceControlState('dock');
      window.openRoster = (employees, drivers = []) => {
        db.employees = employees;
        db.drivers = drivers;
        renderProactiveDriversEmployeesCard('menu');
        document.querySelector('[data-awn-hr-act="open_edit_list"]')?.click();
        return [...document.querySelectorAll('#dheeban-result-stage [data-awn-del-emp]')];
      };
    });
    assert.deepEqual(await page.evaluateInApp(exercise),answer);
  }});
}

test(131,'تخطي اسم فارغ يغيّر ترتيب قائمة الموظفين',
  'يُعرض اسم سالم مع رقم سجله الصحيح ولا يُمس السجل المخفي، وتستعيده عملية التراجع بعد الحذف المؤكد.',
  'ربطت كل صف بمصدره أثناء إعداد الكشف، ثم استخدمت المعاينة والتأكيد والتراجع المعتادة.',
  async () => {
    const [button] = openRoster([{id:'E0',name:''},{id:'E1',name:'سالم'},{id:'E2',name:'خالد'}]);
    button.click();
    const ids=()=>db.employees.map(e=>e.id);
    const result=[button.dataset.awnDelEmp,ids(),!!document.querySelector('#voice-action-review')?.textContent.includes('سالم')];
    await processDheebanUserCommand('أكّد التنفيذ',null,true);
    result.push(ids());
    await processDheebanUserCommand('تراجع عن التعديل',null,true);
    return [...result,ids()];
  },['E1',['E0','E1','E2'],true,['E0','E2'],['E0','E1','E2']]);

test(132,'سائق بلا سجل موظف بعد اسمين متطابقين',
  'لا يظهر زر حذف موظف بجوار السائق أو الاسم المكرر، ويبقى الزر الخاص بالاسم الفريد.',
  'فصلت مصدر سجلات السائقين عن الموظفين وفحصت الاسم في الجدول قبل حذف التكرار من العرض.',
  () => {
    const b=openRoster([{id:'A',name:'ناصر'},{id:'B',name:'ناصر'},{id:'C',name:'أحمد'}],[{id:'D',name:'قاسم'}]);
    return b.map(e=>[e.dataset.awnDelEmp,e.parentElement.querySelector('strong').textContent]);
  },[['C','أحمد']]);

test(133,'معرّفات موظفين متكررة بين رقم ونص ومعرّفات ناقصة',
  'يظهر زر واحد للسجل ذي المعرّف الفريد مع بقاء جميع الأسماء في الكشف.',
  'وحّدت تمثيل المعرّف النصي قبل عدّ التكرار واستبعدت القيم الفارغة من الحذف.',
  () => {
    const b=openRoster([{id:1,name:'حسن'},{id:'1',name:'حسين'},{name:'سامي'},{id:'  ',name:'ليث'},{id:7,name:'فهد'}]);
    return [b.map(e=>e.dataset.awnDelEmp),db.customSheets.find(s=>s.id==='HR-SHEET-LIVE').rows.length];
  },[['7'],5]);

test(134,'تكرار رقم الموظف بعد فتح معاينة الحذف',
  'لا يُحذف أي من الموظفين عندما يحمل سجل جديد الرقم نفسه قبل التأكيد.',
  'أعدت التحقق من تفرد الرقم عند إعادة بناء خطة الحذف للتأكيد.',
  async () => {
    const [b]=openRoster([{id:'3',name:'فارس'}]);
    b.click();
    const shown=!!document.querySelector('#voice-action-review');
    db.employees.push({id:3,name:'حمد'});
    const out=await processDheebanUserCommand('أكّد التنفيذ',null,true);
    return [shown,out.ok,db.employees.map(e=>e.name)];
  },[true,false,['فارس','حمد']]);

test(135,'استبدال الموظف بعد ظهور القائمة وقبل الضغط على حذف',
  'يفقد زر الحذف القديم صلاحيته رغم إعادة استخدام رقم الموظف.',
  'قارنت السجل المعروض ومحتواه بالسجل الحي قبل إنشاء المعاينة.',
  async () => {
    const [b]=openRoster([{id:'E',name:'سمير'}]);
    db.employees[0]={id:'E',name:'سليمان'};
    b.click();
    const review=!!document.querySelector('#voice-action-review');
    await processDheebanUserCommand('أكد التنفيذ',null,true);
    return [review,db.employees.map(e=>e.name)];
  },[false,['سليمان']]);

test(136,'تغيير دور المستخدم بعد فتح قائمة الأسماء',
  'يمتنع المستخدم الميداني عن حذف الموظف من قائمة المدير ولا يبقى أمر قابل للتأكيد عند العودة.',
  'ربطت القائمة بصلاحية حساب المدير والشركة واليوم المالي وفحصتها عند الضغط.',
  async () => {
    const [b]=openRoster([{id:'E',name:'منصور'}]);
    const admin=authSession;
    authSession={role:'driver',tenantId:db.id,allowedStations:['driver_portal']};
    b.click();
    const review=!!document.querySelector('#voice-action-review');
    authSession=admin;
    await processDheebanUserCommand('أكد التنفيذ',null,true);
    return [review,db.employees.map(e=>e.id)];
  },[false,['E']]);

test(137,'إلغاء حذف موظف سائق ثم تأكيد متأخر',
  'تظهر معاينة الموظف فقط ويمنع الإلغاء أي تغيير فيه أو في سجل السائق المرتبط.',
  'مررت الاختيار إلى مسار التأكيد الذي يستهلك طلب الحذف عند الإلغاء.',
  async () => {
    const [b]=openRoster([{id:'E',name:'خالد',roleType:'driver',driverId:'D'}],[{id:'D',name:'خالد'}]);
    b.click();
    const shown=!!document.querySelector('#voice-action-review');
    await processDheebanUserCommand('إلغاء الحذف',null,true);
    await processDheebanUserCommand('أكد التنفيذ',null,true);
    return [shown,db.employees.length,db.drivers.length];
  },[true,1,1]);

test(138,'تكرار التأكيد بعد حذف موظف يحمل رقماً عددياً',
  'يبقى الموظف حتى التأكيد ثم يسجّل النظام عملية حذف واحدة ويحفظ الموظف الآخر.',
  'تستخدم المعاينة مرجع الموظف الفعلي بعد التحقق من رقمه، وتُستهلك مرة واحدة.',
  async () => {
    const [b]=openRoster([{id:8,name:'ماجد'},{id:9,name:'عادل'}]);
    b.click();
    const initial=db.employees.length;
    await Promise.all([processDheebanUserCommand('أكّد التنفيذ',null,true),processDheebanUserCommand('أكّد التنفيذ',null,true)]);
    const stored=loadSaasStore();
    return [initial,db.employees.map(x=>x.id),stored.tenants[db.id].employees.map(x=>x.id),
      (db.dheebanActionLog||[]).filter(x=>x.actionType==='sovereign_delete_employee').length];
  },[2,[9],[9],1]);

test(139,'إلغاء الحذف بالزر ثم وصول نقرة تأكيد قديمة وأمر صوتي متأخر',
  'تبقى الموظفة في الذاكرة والتخزين مع سجل إجراءات فارغ، حتى بعد إعادة الضغط على زر التأكيد المنفصل وإرسال التأكيد بالصوت.',
  'أبطلت الطلب المعلّق عند الإلغاء وربطت التأكيد ببطاقة المراجعة الحالية.',
  async () => {
    db.employees=[{id:'E139',name:'نورة',baseSalary:4300}];
    db.dheebanActionLog=[];
    saveDB(true);
    const [b]=openRoster(db.employees);
    b.click();
    const [approve,cancel]=document.querySelectorAll('#voice-action-review button');
    cancel?.click();
    await new Promise(resolve=>setTimeout(resolve,0));
    approve?.click();
    const late=await processDheebanUserCommand('أكد التنفيذ',null,true);
    const stored=JSON.parse(localStorage.getItem(SAAS_STORE_KEY)).tenants[db.id];
    const state=t=>[t.employees.map(e=>e.id),t.dheebanActionLog.length];
    return [!!cancel,approve?.isConnected,late.ok,state(db),state(stored)];
  },[true,false,false,[['E139'],0],[['E139'],0]]);

test(140,'نفاد مساحة الحفظ أثناء اعتماد حذف موظف ثم إعادة التأكيد',
  'تُرفض الكتابة بعد تجهيز الحذف وتسجيله، فيعود الموظف بكامل بياناته ويخلو سجل الإجراءات ولا تتغيّر النسخة المحفوظة.',
  'استعملت مسار الحفظ المؤكد الذي يستعيد السجل وسجل الإجراءات عند فشل الكتابة ويمنع تكرار الطلب.',
  async () => {
    db.employees=[{id:'E140',name:'ليان',baseSalary:4150,roleType:'admin'}];
    db.dheebanActionLog=[];
    saveDB(true);
    const before=localStorage.getItem(SAAS_STORE_KEY);
    const [b]=openRoster(db.employees);
    const original=Storage.prototype.setItem;
    let attempted=false,approved;
    Storage.prototype.setItem=function(k,v) {
      if(k===SAAS_STORE_KEY) {
        const next=JSON.parse(v).tenants[db.id];
        attempted=next.employees.length===0 && next.dheebanActionLog[0]?.actionType==='sovereign_delete_employee';
        throw new DOMException('full','QuotaExceededError');
      }
      return original.call(this,k,v);
    };
    try {
      b.click();
      approved=await processDheebanUserCommand('أكد التنفيذ',null,true);
    } finally { Storage.prototype.setItem=original; }
    const retry=await processDheebanUserCommand('أكد التنفيذ',null,true);
    return [attempted,approved.ok,retry.ok,db.employees,db.dheebanActionLog,before===localStorage.getItem(SAAS_STORE_KEY)];
  },[true,false,false,[{id:'E140',name:'ليان',baseSalary:4150,roleType:'admin'}],[],true]);

module.exports=cases;
