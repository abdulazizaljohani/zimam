'use strict';
const assert=require('node:assert/strict');
const cases=[];
const test=(id,title,expected,fix,fn,want)=>cases.push({id,title,expected,fix,test:async page=>{
  const result=await page.evaluateInApp(fn);
  assert.deepStrictEqual(result,want);
}});
test(86,'نداء المساعد مشكولًا ثم فتح الصيانة من الصفحة الرئيسية',
'ينتقل الأمر «يا زِمام، وَدّني للصيانة» إلى الأسطول ويفتح تبويب الورشة نفسه دون تسجيل مصروف.',
'طبّعت النداء والتشكيل وحرف الجر قبل مطابقة الوجهات المحلية.',async()=>{
 const a=await processDheebanUserCommand('يا زِمام، وَدّني للصيانة لو سمحت.',null,true);
 return [a.openedDest,activeStation,document.body.dataset.activeView,db.invoices.length,!!document.getElementById('flt-sub-workshop').getClientRects().length];
},['workshop','fleet','section',0,true]);
test(87,'طلب منفي مع وجود سائقين تتداخل أسماؤهم',
'تبقى سجلات سالم وسالم علي والموظف سالم بحالها حتى بعد محاولة تأكيد لاحقة.',
'أوقفت النفي قبل اختيار الأداة، وألغيت أي إجراء معلّق.',async()=>{
 db.drivers=[{name:'سالم'},{name:'سالم علي'}];db.employees=[{name:'سالم'}];
 await processDheebanUserCommand('لا تنفذ أمر احذف السائق سالم',null,true);
 await processDheebanUserCommand('أكد التنفيذ',null,true);
 return [db.drivers.map(r=>r.name),db.employees.length];
},[['سالم','سالم علي'],1]);
test(88,'حذف اسم كامل مع وجود اسم أطول مطابق في بدايته ثم تأكيد مكرر',
'تُعرض المراجعة أولاً، ثم يحذف التأكيد سجلاً واحداً ويترك الاسم الأطول. لا تعيد المحاولة الثانية التنفيذ.',
'ربطت الحذف بمطابقة فريدة داخل جدول واحد واستهلكت التأكيد مرة واحدة.',async()=>{
 db.drivers=[{id:'d1',name:'سالم'},{id:'d2',name:'سالم علي'}];db.employees=[];
 const first=await processDheebanUserCommand('احذف السائق سالم',null,true);
 const n=db.drivers.length;
 await processDheebanUserCommand('أكّد التنفيذ',null,true);
 await processDheebanUserCommand('أكد التنفيذ',null,true);
 return [!!first.pendingAction,n,db.drivers.map(r=>r.id),db.dheebanActionLog?.filter(r=>r.actionType==='sovereign_delete_driver').length];
},[true,2,['d2'],1]);
test(89,'سائقان بالاسم نفسه وأرقام مختلفة',
'لا يحذف «احذف السائق سالم» أيًا من السائقين حتى بعد «أكد التنفيذ».',
'أرفض إنشاء المعاينة عندما يحتوي الجدول على أكثر من تطابق.',async()=>{
 db.drivers=[{id:12,name:'سالم'},{id:13,name:'سالم'}];
 const out=await processDheebanUserCommand('احذف السائق سالم',null,true);
 await processDheebanUserCommand('أكد التنفيذ',null,true);
 return [out.ok,db.drivers.map(x=>x.id)];
},[false,[12,13]]);
test(90,'تسجيل موظف إداري باسم مركب ثم إعادة فتح التطبيق',
'تسبق الإضافة معاينة، ويثبت السجل في التخزين المحلي كموظف إداري فقط، ولا يتكرر عند إعادة الطلب.',
'فصلت نوع الموظف عن السائق وتحققت من الاسم قبل الحفظ وبعد التأكيد.',async()=>{
 db.employees=[];db.drivers=[];
 const cmd='أضف موظف اسمه وليد ناصر';
 await processDheebanUserCommand(cmd,null,true);
 const before=db.employees.length;
 await processDheebanUserCommand('أكد التنفيذ',null,true);
 await processDheebanUserCommand(cmd,null,true);
 await processDheebanUserCommand('أكد التنفيذ',null,true);
 const store=loadSaasStore(), t=store.tenants[store.activeTenantId];
 return [before,t.employees.map(x=>[x.name,x.roleType]),t.drivers.length];
},[0,[['وليد ناصر','admin']],0]);
test(91,'تغيير هوية الشاحنة بين المراجعة والتأكيد بنفس رقم اللوحة',
'يحفظ النظام السجل البديل ويتجاهل التأكيد القديم عند تبدّل المعرّف.',
'أعدت بناء خطة الإجراء وقارنت سجل الهدف ووضع الجلسة قبل التنفيذ.',async()=>{
 db.trucks=[{id:1,plateNo:'1234'}];
 const out=await processDheebanUserCommand('احذف الشاحنة ١٢٣٤',null,true);
 const first=db.trucks.length;
 db.trucks=[{id:2,plateNo:'1234'}];
 const a=await processDheebanUserCommand('أكد التنفيذ',null,true);
 return [!!out.pendingAction,first,a.ok,db.trucks.map(r=>r.id)];
},[true,1,false,[2]]);
test(92,'سحب صلاحية الإدارة قبل تأكيد صوتي',
'لا يُسجل موظف بعد انتقال الجلسة إلى مستخدم ميداني، ولا يعاد استخدام التأكيد بعد عودة المدير.',
'أعيد فحص المستخدم والشركة والصلاحية عند التأكيد وأستهلك الطلب المعلّق حتى عند الرفض.',async()=>{
 db.employees=[];db.drivers=[];
 const old=authSession;
 await processDheebanUserCommand('أضف سائق اسمه ماجد ناصر',null,true);
 authSession={role:'driver',tenantId:db.id,allowedStations:['driver_portal']};
 await processDheebanUserCommand('أكد التنفيذ',null,true);
 authSession=old;
 await processDheebanUserCommand('أكد التنفيذ',null,true);
 return [db.employees.length,db.drivers.length];
},[0,0]);
test(93,'ديزل بكمية رقمية أو منطوقة مع تأكيدين متزامنين',
'تنتج ١٠٫٥ لتر لشاحنة ١٢٣٤ بسعر ١٫٧٩ دفعة واحدة بـ١٨٫٨٠ وقيدًا متوازنًا من سطرين، رغم تكرار حدث نهاية الصوت.',
'فصلت استخراج الكمية واللوحة عن الترحيل، وقربت بالهللة وسحبت التأكيد قبل أول انتظار.',async()=>{
 db.trucks=[{id:'A',plateNo:'1234'}];db.workSystem={...db.workSystem,dieselPrice:1.79};
 // Exercise the actual mic button, confirmation and journal through two recognition sessions.
 window.confirm=()=>true;
 window.webkitSpeechRecognition=window.SpeechRecognition=class {
  start(){window.rec=this}
  stop(){}
  abort(){}
 };
 const say=text=>{
  document.getElementById('dheeban-emblem-wrap').click();
  const r=window.rec;
  r.onresult({resultIndex:0,results:[Object.assign([{transcript:text}],{isFinal:true})]});
  r.onend();r.onend();
 };
 const record=async command=>{
  db.dieselPayments=[];db.journalEntries=[];
  say(command);
  await new Promise(r=>setTimeout(r,0));
  const review=document.getElementById('voice-action-review');
  const shown=!!review?.getClientRects().length&&review.textContent.includes('10.5 لتر')&&review.textContent.includes('1234');
  const n=db.dieselPayments.length;
  say('أكد التنفيذ');
  await processDheebanUserCommand('أكد التنفيذ',null,true);
  const j=db.journalEntries;
  return [shown,n,db.dieselPayments.map(x=>[x.truckCode,x.liters,x.amountSar]),j.length,j.reduce((a,x)=>a+x.debit-x.credit,0)];
 };
 return [await record('سجل ديزل ١٠٫٥ لتر للشاحنة ١٢٣٤'),await record('سجل ديزل عشرة فاصلة خمسة لتر للشاحنة ١٢٣٤')];
},Array(2).fill([true,0,[['1234',10.5,18.8]],2,0]));
test(94,'إلغاء ديزل منطوق ورفض النفي والكمية أو اللوحة الملتبسة',
'لا تُربط التعبئة بأول شاحنة ولا يُنشأ سائق أو قيد أو دفعة حتى عند قول تأكيد.',
'أشترط لوحة مرتبطة بشاحنة محددة قبل تجهيز قيد الديزل.',async()=>{
 db.trucks=[{plateNo:'0012'}];db.drivers=[];db.dieselPayments=[];db.journalEntries=[];
 const ask=q=>processDheebanUserCommand(q,null,true);
 const spoken='سجل ديزل عشرة فاصلة خمسة لتر للشاحنة ١٢٣٤';
 const preview=await ask('سجل ديزل عشرة لتر للشاحنة ٠٠١٢');
 const plate=pendingAssistantAction?.intent.args.plate;
 await ask('إلغاء');await ask('أكد التنفيذ');
 db.trucks[0].plateNo='1234';
 const unexpected=[];
 for(const q of ['سجل ديزل ١٠٠ لتر','سجل ديزل عشرة لتر',spoken.replace('سجل','لا تسجل'),spoken+'؟',
   'سجل ديزل عشرة أو عشرين لتر للشاحنة ١٢٣٤','سجل ديزل عشرة ٥ لتر للشاحنة ١٢٣٤',
   'سجل ديزل عشرة فاصلة خمسة فاصلة اثنين لتر للشاحنة ١٢٣٤','سجل ديزل عشرة فاصلة عشرين لتر للشاحنة ١٢٣٤',
   spoken+' أو ٠٠١٢',spoken.replace('١٢٣٤','١٢ ٣٤'),spoken+' بمبلغ ١٨٫٨٠ ريال']){
  await ask(q);
  if(pendingAssistantAction||document.getElementById('voice-action-review'))unexpected.push(q);
  await ask('أكد التنفيذ');
 }
 return [!!preview.pendingAction,plate,unexpected,db.dieselPayments.length,db.journalEntries.length,db.trucks.length,db.drivers.length];
},[true,'0012',[],0,0,1,0]);
test(95,'صيانة عشرية مع إلغاء صوتي ثم إعادة الطلب',
'الإلغاء يبطل التأكيد، ويترتب على طلب جديد وتأكيده ثلاثة أسطر مجموع كل طرف فيها ١١٥٫٥٠ ريالاً.',
'أبطلت المعاينة الملغاة وفصلت الصافي والضريبة بالهللات.',async()=>{
 db.trucks=[{plateNo:'1234'}];db.journalEntries=[];db.invoices=[];
 const ask=q=>processDheebanUserCommand(q,null,true),cmd='سجل مصروف صيانة بمبلغ ١١٥٫٥٠ ريال للشاحنة ١٢٣٤';
 await ask(cmd);await ask('إلغاء');await ask('أكد التنفيذ');
 const before=db.invoices.length;
 await ask(cmd);await ask('أكد التنفيذ');
 const sum=k=>db.journalEntries.reduce((s,r)=>s+Math.round(r[k]*100),0);
 return [before,db.invoices.length,db.journalEntries.length,sum('debit'),sum('credit')];
},[0,1,3,11550,11550]);
test(96,'فاتورة لعميل باسمه الكامل عند وجود عميل مشابه ومسودة وسند مفوتر',
'تخصّ الفاتورة السند المعتمد وحده بمبلغ ٢٧٦٠، ولا تمس المسودة أو العميل الآخر أو الفاتورة القديمة.',
'وحّدت شروط أهلية التسليم والمطابقة الكاملة للعميل في المعاينة والترحيل.',async()=>{
 const trip={id:'t1',docNo:'501',client:'النور',loadingDate:'01/12/2026',unloadingDate:'02/12/2026',auditStatus:'approved',delivered:true,dest:'حائل',netQty:30,unitPrice:80};
 db.trips=[trip,{...trip,id:'t2',docNo:'502',client:'النور للنقل'},{...trip,id:'t3',docNo:'503',isDraft:true},{...trip,id:'t4',docNo:'504',lockedByInvoiceNo:'A'}];
 db.clientInvoices=[];db.journalEntries=[];
 await processDheebanUserCommand('أصدر فاتورة للعميل النور',null,true);
 const n=db.clientInvoices.length;
 await processDheebanUserCommand('أكد التنفيذ',null,true);
 return [n,db.clientInvoices.map(i=>[i.tripIds,i.totalWithVat]),db.trips.slice(1).map(t=>t.lockedByInvoiceNo||''),db.journalEntries.length];
},[0,[[['t1'],2760]],['','','A'],3]);
test(97,'تعديل سعر عقد مع رحلات مفوترة وأسماء عملاء متقاربة',
'يتغير سعر العقد المحدد إلى ٩٠٫٥ فقط دون إعادة تسعير الرحلات أو عقد العميل الآخر.',
'حصرت التغيير في عقد فريد وطابقت حقل السعر الفعلي في محرك العقود.',async()=>{
 db.contractRates=[{client:'النور للنقل',dest:'جدة',unitPrice:82},{client:'النور',dest:'حائل',unitPrice:80}];
 db.trips=[{id:'T',client:'النور',netQty:25,unitPrice:80,lockedByInvoiceNo:'INV-5'}];
 await processDheebanUserCommand('عدل عقد العميل النور إلى ٩٠٫٥',null,true);
 await processDheebanUserCommand('أكد التنفيذ',null,true);
 return [db.contractRates.map(x=>x.unitPrice),db.trips[0].unitPrice];
},[[82,90.5],80]);
test(98,'تسجيل صوتي بديل يُرجع طلب أداة مع النص رغم طلب التفريغ',
'لا ينفّذ المساعد أداة حذف اقترحتها الخدمة أثناء تفريغ الصوت ولا يرسل لها سجل المحادثة.',
'فصلت تفريغ التسجيل عن استخدام الأدوات ورفضت الرد المختلط.',async()=>{
 db.drivers=[{name:'سالم'}];let count=0,toolsOff=false;
 dheebanSessionHistory.push({role:'user',parts:[{text:'سابق'}]});
 isDheebanGeminiConnected=()=>true;
 callGeminiConversationalTurn=async (messages,sys,t,opts)=>{
  count=messages.length;toolsOff=!!opts?.disableTools;
  return {ok:true,text:'احذف السائق سالم',functionCalls:[{name:'execute_sovereign_erp_mutation',args:{entityType:'driver',operation:'delete',targetNameOrId:'سالم'}}]};
 };
 const a=await processDheebanUserCommand('',{audioBase64:'UklGRg==',audioMimeType:'audio/webm;codecs=opus'},true);
 return [count,toolsOff,db.drivers.length,a.ok];
},[1,true,1,false]);
test(99,'تسجيل بديل بجملة محلية مع تأخر تفريغ تسجيل سابق',
'ينتقل التفريغ الأحدث إلى الرواتب وتُهمل إجابة الطلب السابق المتأخرة.',
'مررت النص المفرغ إلى نفس موجه أوامر المتصفح مع رقم للدور وفحص هوية الشركة.',async()=>{
 isDheebanGeminiConnected=()=>true;
 let release,calls=0;
 callGeminiConversationalTurn=()=>++calls===1?new Promise(r=>{release=r}):Promise.resolve({ok:true,text:'افتح الرواتب'});
 const run=()=>processDheebanUserCommand('',{audioBase64:'UklGRg==',audioMimeType:'audio/mp4'},true);
 const old=run(), fresh=await run();
 release({ok:true,text:'افتح الديزل'});const ignored=await old;
 return [fresh.openedDest,activeStation,ignored.aborted,calls];
},['payroll','hrgov',true,2]);
test(100,'أمر مركب من الميكروفون يتبعه طلب إفراغ كل السندات',
'لا يجزّئ المساعد أمر الحذف والإضافة ولا يصفر سجل الرحلات بما فيه السند المفوتر.',
'أوقفت الأوامر المتعددة والإفراغ الشامل عند نقطة التوجيه وقبل استدعاء الأدوات.',async()=>{
 db.drivers=[{name:'سالم'}];db.trips=[{id:'a',lockedByInvoiceNo:'INV1'},{id:'b'}];
 await processDheebanUserCommand('احذف السائق سالم ثم أضف سائق اسمه ناصر',null,true);
 await processDheebanUserCommand('أكد التنفيذ',null,true);
 await processDheebanUserCommand('صفر الجدول',null,true);
 await processDheebanUserCommand('أكد التنفيذ',null,true);
 return [db.drivers.map(x=>x.name),db.trips.map(t=>t.id)];
},[['سالم'],['a','b']]);
module.exports=cases;
