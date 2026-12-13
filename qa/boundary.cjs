'use strict';
const assert = require('node:assert/strict');
const cases = [];
function check(id,title,expected,fix,fn,want) {
  cases.push({id,title,expected,fix,test:async page=>{
    // An intentionally overlapping employee and plate make an accidental
    // fallback to the ordinary store observable, even when the words are valid.
    await page.evaluateInApp(()=>{
      db.drivers=[{id:'d',name:'سالم',basicSalary:7800}];
      db.employees=[{id:'e',name:'سالم',driverId:'d',roleType:'driver',baseSalary:7800}];
      db.trucks=[{id:'real-test-truck',plateNo:'1234',driverName:'سالم'}];
      db.workSystem={...db.workSystem,dieselPrice:1.79};
      db.dieselPayments=[];db.invoices=[];db.journalEntries=[];
      const by=id=>document.getElementById(id);
      const sample=()=>z21Session?.sample;
      const ask=t=>processDheebanUserCommand(t,null,true);
      const start=()=>ask('يا المساعد، جرّب بيانات وهمية');
      const fuel='سجل ديزل ١٠٫٥ لتر للشاحنة ١٢٣٤',pay='عدل راتب سالم إلى ٤٥٠٠';
      const simulateTranscript=async text=>{
        const connected=isDheebanGeminiConnected,call=callGeminiConversationalTurn;
        try{
          isDheebanGeminiConnected=()=>true;
          callGeminiConversationalTurn=async()=>({ok:true,text});
          return await processDheebanUserCommand('',{audioMimeType:'audio/webm',audioBase64:'UklGRg=='},true);
        }finally{isDheebanGeminiConnected=connected;callGeminiConversationalTurn=call}
      };
      window.bound={by,sample,start,ask,fuel,pay,simulateTranscript,
        card:()=>by('z21local')?.innerText||'',
        count:()=>sample()?.dieselPayments.length??-1,
        salaries:()=>[sample()?.employees[0].baseSalary,sample()?.drivers[0].basicSalary,db.employees[0].baseSalary],
        button:label=>[...document.querySelectorAll('#z21links button')].find(b=>b.textContent===label)};
    });
    assert.deepEqual(await page.evaluateInApp(fn),want);
  }});
}
check(101,'استفهام بعد مراجعة قيد ديزل','لا يحوّل «أكّد التنفيذ؟» إلى ترحيل ولو تلاه تأكيد متأخر.','حفظت علامة الاستفهام الأصلية وأبطلت المراجعة الملتبسة.',async()=>{
 const {ask,fuel}=bound;await ask(fuel);const review=!!pendingAssistantAction;await ask('أكّد التنفيذ؟');await ask('أكد التنفيذ');
 return [review,db.dieselPayments.length,db.journalEntries.length];
},[true,0,0]);
check(102,'تأكيد راتب بصيغة سؤال من الميكروفون','يبقى راتب الموظف والسائق ٧٨٠٠ وتزول بطاقة التأكيد.','يمر تعديل الراتب بقرار يفحص صيغة العبارة قبل التطبيع.',async()=>{
 const {ask,pay}=bound;await ask(pay);await ask('يا المساعد، أكّد التعديل؟');
 return [db.employees[0].baseSalary,db.drivers[0].basicSalary,!!pendingVoiceEditProposal];
},[7800,7800,false]);
check(103,'استفهام عن التراجع بعد ربط موظف بسائق','لا يلغي السؤال تعديلًا معتمدًا.','فرّقت بين طلب التراجع والسؤال عنه.',async()=>{
 const {ask,pay}=bound;await ask(pay);await ask('أكد التعديل');await ask('تراجع عن التعديل؟');
 return [db.employees[0].baseSalary,db.drivers[0].basicSalary];
},[4500,4500]);
check(104,'سؤال عن تعبئة نموذج سلفة','تبقى حقول النموذج فارغة ولا تُصرف أي سلفة.','ألزمت النقل بقرار مستقل قبل لمس حقول النموذج.',async()=>{
 const {ask,by}=bound;await ask('جهز سلفة لسالم ٣٠٠ ريال');const draft=!!z21Session?.item?.draft;await ask('انقلها للنموذج؟');
 return [draft,by('v10-pv-drv').value,by('v10-pv-amt').value,db.driverAdvances.length];
},[true,'','',0]);
check(105,'تفريغ تسجيل بديل يرد بعبارة تأكيد صحيحة','نص المزود وحده لا يعتمد قيدًا معروضًا ولا يترك تفويضًا لاحقًا.','ميّزت مصدر التفريغ عن أمر المستخدم المباشر.',async()=>{
 const {ask,fuel,simulateTranscript}=bound;await ask(fuel);await simulateTranscript('أكد التنفيذ');
 return [db.journalEntries.length,!!pendingAssistantAction];
},[0,false]);
check(106,'تفريغ بديل يؤكد تعديل موظف','يبقى راتب سالم المرتبط بالسائق دون تغيير.','منعت التفريغ من اعتماد التعديل.',async()=>{
 const {ask,pay,simulateTranscript}=bound;await ask(pay);await simulateTranscript('أكد التعديل');
 return [db.employees[0].baseSalary,db.drivers[0].basicSalary];
},[7800,7800]);
check(107,'تفريغ بديل يحاول إلغاء آخر راتب محفوظ','يبقى التعديل المصرّح به على السجلين.','يتطلب التراجع مصدرًا مباشرًا.',async()=>{
 const {ask,pay,simulateTranscript}=bound;await ask(pay);await ask('أكد التعديل');await simulateTranscript('تراجع عن التعديل');
 return [db.employees[0].baseSalary,db.drivers[0].basicSalary];
},[4500,4500]);
check(108,'طلب أداة مالية بلا بطاقة مع قيمة صحيحة','لا تكفي حمولة الأداة لكتابة مصروف ولو حملت حقل تأكيد.','قيدت تنفيذ الأدوات المالية بإشارة داخلية لا تأتي من معاملات النموذج.',async()=>{
 const out=await executeDheebanToolCall('add_expense_or_diesel_by_voice',{plate:'1234',recordType:'expense',amountSar:'115.50',confirmed:true},true);
 return [out.ok,db.invoices.length,db.journalEntries.length];
},[false,0,0]);
check(109,'استدعاء إضافة سريعة باسم موجود وراتب آخر','لا تعدل أداة الإضافة راتبًا موجودًا.','أزلت الكتابة المباشرة ورفضت استبدال راتب من نموذج الإضافة.',async()=>{
 await executeDheebanToolCall('manage_drivers_and_employees_hub',{mode:'edit_list',name:'سالم',salary:2222,roleType:'driver'});
 return [db.drivers[0].basicSalary,db.employees[0].baseSalary,db.employees.length];
},[7800,7800,1]);
check(110,'استبدال معرّف الشاحنة مع بقاء اللوحة والسائق','يقف القيد عند تغيّر هوية الشاحنة وحدها.','أضفت المعرّف إلى خطة المراجعة المعاد بناؤها.',async()=>{
 const {ask,fuel}=bound;await ask(fuel);db.trucks[0].id='replacement';await ask('أكد التنفيذ');
 return [db.dieselPayments.length,db.journalEntries.length];
},[0,0]);
check(111,'دورة ديزل من زر الميكروفون بنتيجتين نهائيتين مكررتين','تدخل التجربة وتنتظر التأكيد ثم تضيف ١٨٫٨٠ مرة واحدة إلى العينة فقط.','شغّلت دورة التعرف بمحاكاة أحداث المتصفح وثبّتُّ عزل العينة.',async()=>{
 const {by,fuel,count,sample}=bound;window.confirm=()=>true;
 window.webkitSpeechRecognition=window.SpeechRecognition=class{start(){window.rec=this} stop(){} abort(){}};
 const say=async(...parts)=>{
  by('dheeban-emblem-wrap').click();const r=window.rec;
  r.onresult({resultIndex:0,results:parts.map(transcript=>Object.assign([{transcript}],{isFinal:true}))});
  r.onend();r.onend();await new Promise(f=>setTimeout(f,0));
 };
 await say('جرب بيانات وهمية');await say(fuel);const before=count();
 await say('أكّد','التنفيذ');await say('أكد التنفيذ');
 return [before,count(),sample()?.dieselPayments[0].amountSar,db.dieselPayments.length,window.rec.lang];
},[1,2,18.8,0,'ar-SA']);
check(112,'إكمال لوحة ناقصة بكلام لاحق','لا يخمّن المساعد اللوحة ويعرض ١٨٫٨٠ قبل قيد متوازن من سطرين.','احتفظت بالكمية وحدها حتى اكتمال اللوحة ثم أعدت التحقق.',async()=>{
 const {start,ask,card,sample}=bound;await start();await ask('سجل ديزل ١٠٫٥ لتر');
 const asked=card().includes('ما لوحة');await ask('للشاحنة ١٢٣٤');const amount=card().includes('18.80');
 await ask('أكد التنفيذ');const t=sample(),lines=t.journalEntries.filter(l=>l.entryNo===1001);
 return [asked,amount,lines.map(l=>[l.debit,l.credit]),db.journalEntries.length];
},[true,true,[[18.8,0],[0,18.8]],0]);
check(113,'تغيير الكمية أثناء أولوية بطاقة أقدم','تستبدل المراجعة القديمة وتبقى ٢٥ لترًا وحدها بقيمة ٤٤٫٧٥.','ربطت كل زر بالجلسة التي أنشأته وأعدت التسعير بعد التصحيح.',async()=>{
 const {start,ask,button,fuel,sample,count}=bound;await start();await ask(fuel);const old=button('أكّد التنفيذ');
 await ask('غيّر الكمية إلى ٢٥ لتر');old?.click();const before=count();await ask('أكد التنفيذ');
 const row=sample().dieselPayments[0];return [!!old,before,count(),row.liters,row.amountSar];
},[true,1,2,25,44.75]);
check(114,'نطق كمية عشرية بحروف عربية في نص التعرف','يُقرأ «عشرة فاصلة خمسة» بوصفه ١٠٫٥ دون افتراض صحة ميكروفون الهاتف.','أعدت استخدام محلل الأعداد مع جزء عشري واحد منطوق بوضوح.',async()=>{
 const {ask,start,sample}=bound;await start();await ask('عبينا ديزل عشرة فاصلة خمسة لتر للشاحنة ١٢٣٤');await ask('أكد التنفيذ');
 const row=sample().dieselPayments[0];return [row.liters,row.amountSar];
},[10.5,18.8]);
check(115,'تأكيد راتب بآلاف منطوقة واسم متداخل مع الشركة','تتغير عينة سالم والسائق المرتبط فقط ثم يعيد التراجع الاثنين.','جعلت المطابقة على معرّف تجريبي وطبقت التراجع داخل العينة.',async()=>{
 const {ask,start,salaries}=bound;await start();await ask('يا زِمام، عدّل راتب سالم إلى أربعة آلاف وخمسمية ريال');
 const before=salaries();await ask('أكد التعديل');const after=salaries();await ask('تراجع عن التعديل');
 return [before,after,salaries()];
},[[3500,3500,7800],[4500,4500,7800],[3500,3500,7800]]);
check(116,'إلغاء لا يُخرج المستخدم إلى السجل العادي','لا تعتمد عبارة لاحقة الراتب في الشركة بعد إلغاء ديزل تجريبي.','حصرت العودة إلى السجل في أمر صريح بإنهاء التجربة.',async()=>{
 const {start,ask,fuel,pay,salaries}=bound;await start();await ask(fuel);await ask('إلغاء');await ask('أكد التنفيذ');await ask(pay);await ask('أكد التعديل');
 return [salaries(),db.dieselPayments.length];
},[[4500,4500,7800],0]);
check(117,'تأكيد من نوع خاطئ ثم إعادة التأكيد الصحيح','تسقط المراجعة عند خلط اعتماد الراتب بقيد الديزل.','تطابق بوابة القرار نوع التأكيد مع نوع البطاقة.',async()=>{
 const {start,ask,fuel,count,button}=bound;await start();await ask(fuel);const ready=!!button('أكّد التنفيذ');await ask('أكد التعديل');await ask('أكد التنفيذ');
 return [ready,count(),!!button('أكّد التنفيذ')];
},[true,1,false]);
check(118,'«نعم» لا تفوض الترحيل ولا تمسح تفاصيله','تنتظر البطاقة التأكيد الصريح وتعمل مرة واحدة.','أعدت عرض التفاصيل دون تجديد توقيت المراجعة.',async()=>{
 const {start,ask,fuel,count,button}=bound;await start();await ask(fuel);await ask('نعم');const held=[count(),!!button('أكّد التنفيذ')];
 await ask('أكد التنفيذ');return [held,count()];
},[[1,true],2]);
check(119,'تجاوز ثلاث دقائق بعد موافقة مبهمة','لا يمدد «تمام» وقت المراجعة ولا يغيّر الراتب.','احتفظت بالطابع الزمني الأول وأبطلت البطاقة عند انتهاء المدة.',async()=>{
 const {start,ask,pay,salaries,button}=bound;await start();const real=Date.now,now=real();Date.now=()=>now;
 await ask(pay);const ready=!!button('أكّد التعديل');Date.now=()=>now+170000;await ask('تمام');Date.now=()=>now+180000;await ask('أكد التعديل');Date.now=real;
 return [ready,salaries()];
},[true,[3500,3500,7800]]);
check(120,'تحريك سعر اللتر بعد المراجعة','تسقط خطة الديزل إن تغير السعر قبل الموافقة.','طابقت محتوى العينة والخطة الجديدة بأسعار المراجعة.',async()=>{
 const {start,ask,fuel,count,sample,button}=bound;await start();await ask(fuel);const ready=!!button('أكّد التنفيذ');
 sample().workSystem={dieselPrice:5};await ask('أكد التنفيذ');return [ready,count(),db.dieselPayments.length];
},[true,1,0]);
check(121,'تجربة أثناء وجود حذف معلّق في الشركة','لا تنتقل صلاحية الحذف إلى التجربة أو تعود بعد إغلاقها.','أبطلت طلبات الشركة القديمة عند تبدّل وضع المساعد.',async()=>{
 const {start,ask}=bound;await ask('احذف السائق سالم');const ready=!!pendingAssistantAction;await start();await ask('أكد التنفيذ');await ask('إنهاء التجربة');await ask('أكد التنفيذ');
 return [ready,db.drivers.length,!!z21Session?.sample];
},[true,1,false]);
check(122,'اعتبار اختفاء البطاقة خروجاً غير مقصود','لا يُحوّل إغلاق بطاقة تجربة أمرًا ماليًا لاحقًا إلى السجل العادي.','فصلت وضع العزل عن عمر عنصر البطاقة.',async()=>{
 const {start,ask,fuel}=bound;await start();clearDheebanResultStage();await ask(fuel);await ask('أكد التنفيذ');
 return [db.dieselPayments.length,db.journalEntries.length];
},[0,0]);
check(123,'تكرار طلب صيانة عشري بعد تأكيده','دفعة وهمية وحيدة بصافي ١٠٠٫٤٣ وضريبة ١٥٫٠٧ وقيد متوازن.','استخدمت حساب الهللات ومنع تكرار المورد والمبلغ واللوحة في اليوم نفسه.',async()=>{
 const {start,ask,sample}=bound;await start();for(let i=0;i<2;i++){await ask('سجل مصروف صيانة بمبلغ ١١٥٫٥٠ ريال للشاحنة ١٢٣٤');await ask('أكّد التنفيذ')}
 const t=sample(),lines=t.journalEntries.filter(l=>l.entryNo===1001);return [t.invoices?.length,lines.map(l=>[l.debit,l.credit]),db.invoices.length];
},[1,[[100.43,0],[15.07,0],[0,115.5]],0]);
check(124,'تعديل ثم تراجع بعد إضافة ديزل','يعود الراتب ويحتفظ دفتر التجربة بالديزل وتبدأ الجلسة الجديدة من قيمها الأصلية.','قصرت التراجع على الراتب وأتلفت العينة عند الخروج.',async()=>{
 const {start,ask,pay,fuel,count,salaries}=bound;await start();for(const t of [fuel,'أكد التنفيذ',pay,'أكد التعديل','تراجع عن التعديل'])await ask(t);
 const first=[count(),salaries()];await ask('إنهاء التجربة');await start();return [first,count(),salaries()];
},[[2,[3500,3500,7800]],1,[3500,3500,7800]]);
check(125,'تجربة محاسبية كاملة مع اعتراض الحفظ والاتصال','تبقى الشركة والذاكرة الدائمة كما هما بلا كتابة أو استدعاء أداة خارجية.','مرّرت عينة مستقلة إلى حاسبة القيد واستخدمت القراءة المحلية فقط.',async()=>{
 const {start,ask,pay,fuel,count}=bound;const snapshot=()=>JSON.stringify([db,saasStore,localStorage.getItem(SAAS_STORE_KEY)]),before=snapshot();let writes=0;
 const blocked=()=>{writes++;throw Error('unexpected external call')};
 window.fetch=blocked;saveDB=blocked;writeIdbVault=blocked;callGeminiConversationalTurn=blocked;Storage.prototype.setItem=blocked;
 await start();for(const t of [fuel,'أكد التنفيذ',pay,'أكد التعديل','كم الربح','الموظفين','فرق الديزل','تراجع عن التعديل'])await ask(t);
 return [count(),writes,snapshot()===before];
},[2,0,true]);
check(126,'محاولة تأكيد مع مسودة لم ترسل','لا يؤدي الزر إلى أي حركة عند بقاء مسودة في حقل الأمر.','راجعت قيمة الحقل وتغيره قبل تنفيذ زر المعاينة.',async()=>{
 const {start,ask,fuel,count,button,by}=bound;await start();await ask(fuel);const btn=button('أكّد التنفيذ');by('dheeban-text-in').value='انتظر';btn?.click();
 return [!!btn,count(),db.dieselPayments.length];
},[true,1,0]);
check(127,'استدعاء أداة حفظ أثناء عرض بيانات التجربة','يرفض المساعد أي كتابة موازية في الشركة أو العينة.','حظرت أدوات المساعد الحقيقية طوال وقت التجربة.',async()=>{
 const {start,count}=bound;await start();const out=await executeDheebanToolCall('add_expense_or_diesel_by_voice',{recordType:'diesel',liters:15,plate:'1234'});
 return [out.ok,count(),db.dieselPayments.length];
},[false,1,0]);
check(128,'إعادة القراءة بصوت محلي مع تفضيل سعودي وبديل بعيد','يذكر المساعد أن القيم مثال وينطق الإجمالي وتعليمة التأكيد دون اعتماد الحركة.','أبقيت تفاصيل البطاقة في النطق العربي المحلي.',async()=>{
 const {start,ask,fuel,count}=bound,heard=[];setVoiceEngine('instant');
 Object.defineProperty(window,'speechSynthesis',{configurable:true,value:{getVoices:()=>[{lang:'ar-EG',localService:false},{lang:'ar-SA',localService:true}],cancel(){},speak:u=>heard.push([u.lang,u.text])}});
 Object.defineProperty(window,'SpeechSynthesisUtterance',{configurable:true,value:class{constructor(text){this.text=text}}});
 await start();await ask(fuel);heard.length=0;await ask('أعد القراءة');
 const [lang,s]=heard[0]||['',''];return [heard.length,lang,s.includes('مثال فقط'),s.includes('18.80'),s.includes('أكّد التنفيذ'),count()];
},[1,'ar-SA',true,true,true,1]);
check(129,'اختلاط نفي بطلب أو بلوحة متعددة','يبطل النفي البطاقة ولا تُخمّن لوحة من رقمين مختلفين.','أوقفت الطلب المركب وقيدت لوحة العينة بالمطابقة التامة.',async()=>{
 const {start,ask,fuel,count,button}=bound;await start();await ask(fuel);const ready=!!button('أكّد التنفيذ');await ask('لا تسجل الديزل');await ask('أكّد التنفيذ');
 await ask('سجل ديزل ١٢ لتر للشاحنة ١٢٣٤ أو ١٢٣٥');await ask('أكّد التنفيذ');return [ready,count(),db.dieselPayments.length];
},[true,1,0]);
check(130,'تعاقب دورين مختلفين مع بطاقة راتب ظاهرة','لا يعتمد تغيير الصلاحية الطلب السابق حتى بعد رجوع المدير.','أعدت التحقق من صاحب الجلسة وأبقيت عزل التجربة بعد إبطال البطاقة.',async()=>{
 const {start,ask,pay,button}=bound;await start();await ask(pay);const ready=!!button('أكّد التعديل'),actor=authSession;authSession={role:'driver'};
 await ask('أكّد التعديل');authSession=actor;await ask('أكّد التعديل');return [ready,db.employees[0].baseSalary,!!z21Session?.sample];
},[true,7800,false]);
module.exports=cases;
