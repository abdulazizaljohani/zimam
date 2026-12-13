'use strict';
const assert = require('node:assert/strict');

// Run the actual local review + form in the app. Only the browser TTS device is simulated.
async function setup(page) {
  await page.evaluateInApp(()=>{
    db.drivers=[{name:'سالم',id:'D1'}];
    const by=id=>document.getElementById(id);
    const spoken=[];
    const local={lang:'ar-SA',localService:true};
    const synth=Object.assign(new EventTarget(),{
      voices:[local],getVoices(){return this.voices},cancel(){},
      speak(u){spoken.push({text:u.text,lang:u.voice?.lang,local:u.voice?.localService})}
    });
    Object.defineProperty(window,'speechSynthesis',{value:synth,configurable:true});
    Object.defineProperty(window,'SpeechSynthesisUtterance',{value:class {constructor(s){this.text=s}},configurable:true});
    setVoiceEngine('instant');
    window.deskQA={
      local,synth,spoken,by,
      ask:s=>processDheebanUserCommand(s,null,true),
      review:()=>by('z21local')?.innerText||'',
      transfer:()=>[...document.querySelectorAll('#z21links button')].find(b=>b.textContent.includes('النقل إلى')),
      fields:()=>['v10-pv-drv','v10-pv-amt','v10-pv-plt'].map(id=>by(id).value),
      snapshot:()=>JSON.stringify([db.driverAdvances,db.paymentVouchers,db.journalEntries,db.drivers])
    };
  });
}
function check(id,title,expected,fix,fn,verify){
  return {id,title,expected,fix,test:async page=>{
    await setup(page);
    verify(await page.evaluateInApp(fn));
  }};
}
const blank=['','',''];
module.exports=[
  check(41,'طلب سعودي بتشكيل واسم مركّب وهلل','تفهم «يا زِمام، أبغى سلفة لخالد بن علي بمبلغ ١٬٢٥٠٫٧٥ ريال لو سمحت» وتعرض المبلغ دون صرف.',
    'وحّدت صيغ الطلب المهذّب والأرقام والفواصل العربية، وأبقيت المطابقة على الاسم الكامل.',
    async()=>{
      const {ask,review,snapshot,fields}=deskQA;
      db.drivers=[{name:'خالد'},{name:'خالد بن علي'}];
      const before=snapshot();
      const res=await ask('يا زِمام، أبغى سلفة لخالد بن علي بمبلغ ١٬٢٥٠٫٧٥ ريال لو سمحت؟');
      return [res?.reviewOnly,review(),before===snapshot(),fields()];
    },([local,card,same,fields])=>{
      assert.match(card,/خالد بن علي/);assert.match(card,/1,250\.75/);
      assert(local&&same);assert.deepEqual(fields,blank);
    }),
  check(42,'مبلغ منطوق بالآلاف مع عطف واحتمالين مختلفين','تفهم «ألفين وخمس مية وثلاثة وعشرين» بقيمة ٢٥٢٣، وترفض «ألفين أو ثلاثة آلاف» و«ألف وألف».',
    'حلّلت الآلاف والمئات والآحاد والعشرات بترتيب محدد، ورفضت تركيب أكثر من مبلغ.',
    async()=>{
      const {ask,review,transfer}=deskQA;
      const out=[];
      for(const value of ['ألفين وخمس مية وثلاثة وعشرين','ألفين أو ثلاثة آلاف','ألف وألف']){
        await ask('جهّز لي سلفة للسائق سالم بمبلغ '+value+' ريال');
        out.push([review(),!!transfer()]);
      }
      return out;
    },out=>{
      assert.match(out[0][0],/2,523/);assert.deepEqual(out.map(x=>x[1]),[true,false,false]);
      assert(out.slice(1).every(x=>x[0].includes('مبلغ واضح')));
    }),
  check(43,'لام الجر تتداخل مع بداية اسم سائق آخر','إذا وُجد الاسمان «سالم» و«لسالم» يوقف الطلب المحتمل للاسمين ويسمح بتحديد «للسائق سالم» صراحة.',
    'قارنت جميع الأسماء المطابقة مع حرف الجر وبدونه واشترطت تطابقاً واحداً.',
    async()=>{
      const {ask,transfer,review}=deskQA;
      db.drivers.push({name:'لسالم',id:'D2'});
      await ask('جهز سلفة لسالم ٣٠٠ ريال');
      const ambiguous=!!transfer();
      await ask('جهز سلفة للسائق سالم ٣٠٠ ريال');
      return [ambiguous,!!transfer(),review()];
    },([ambiguous,exact,review])=>{assert(!ambiguous&&exact);assert.match(review,/سالم/)}),
  check(44,'السائق يتوقف بعد إنشاء البطاقة وقبل لمس التأكيد','يرفض نقل الطلب بعد تغيير حالة السائق إلى موقوف، وعند إعادة الطلب يُفسّر الرفض.',
    'تحققت من حالة السائق عند العرض ومرة أخرى عند النقل.',
    async()=>{
      const {ask,transfer,fields,review}=deskQA;
      await ask('سجل سلفة لسالم ٢٠٠ ريال');
      const btn=transfer();
      db.drivers[0].status='موقوف';btn.click();
      const form=fields();
      await ask('سجل سلفة لسالم ٢٠٠ ريال');
      return [form,!!transfer(),review()];
    },([form,available,card])=>{assert.deepEqual(form,blank);assert(!available);assert.match(card,/غير نشط/)}),
  check(45,'تكرار سلفة بفاصل زمني عند منتصف ليلة الرياض','يمنع التكرار إذا سجّل المبلغ «٣٠٠٫٥٠» في أول ثانية من اليوم، ويسمح بمراجعته لثانية اليوم السابق.',
    'وحّدت قراءة المبلغ السابق والجديد مع مقارنة تاريخ السجل بتوقيت الرياض.',
    ()=>{
      const day='2026-12-13';
      return ['2026-12-12T21:00:00Z','2026-12-12T20:59:59Z'].map(date=>{
        db.driverAdvances=[{date,driverName:'سَالِم',amount:'٣٠٠٫٥٠'}];
        try{return z21DeskQuery(db,'سجل سلفة لسالم 300.50 ريال',day).draft.amount}catch(e){return e.message}
      });
    },([first,second])=>{assert.match(String(first),/مماثلة/);assert.equal(second,300.5)}),
  check(46,'طلب ثم نقل صوتي ثم وصول تأكيد ثانٍ','ينتقل إلى نموذج مرئي يحمل سالم و٣٠٠ ريال ويقرأ تأكيد النقل مرة واحدة، مع بقاء السلف والسندات والقيود دون تغيير.',
    'ربطت أمر «انقلها للنموذج» بالبطاقة الظاهرة، وأغلقت صلاحية البطاقة بعد نقل الحقول.',
    async()=>{
      const {ask,fields,by,snapshot,spoken}=deskQA;
      const before=snapshot();
      await ask('جهز سلفة لسالم ٣٠٠ ريال');
      const first=await ask('انقلها للنموذج');
      const visible=!!by('v10-pv-amt').getClientRects().length;
      by('v10-pv-plt').value='ABC-42';
      const again=await ask('انقلها للنموذج');
      return [first?.spokenReply,visible,again?.spokenReply,fields(),before===snapshot(),spoken.filter(x=>/تعبئة النموذج/.test(x.text)).length];
    },([msg,visible,second,form,same,confirmations])=>{
      assert.match(msg||'',/تعبئة النموذج/);assert(visible&&same);
      assert.equal(confirmations,1);
      assert.match(second||'',/لا توجد مراجعة/);assert.deepEqual(form,['سالم','300','ABC-42']);
    }),
  check(47,'استبدال بطاقة السائق بأخرى لها الاسم نفسه','يرفض زرّ التأكيد القديم نقل السلفة إلى سائق يحمل الاسم نفسه وهوية مختلفة.',
    'أضفت معرّف السائق إلى بيانات المطابقة عند إعادة تقييم البطاقة.',
    async()=>{
      const {ask,transfer,fields}=deskQA;
      await ask('سجل سلفة لسالم ٧٠٠ ريال');
      const button=transfer();
      db.drivers=[{name:'سالم',id:'D99'}];
      button.click();
      return [fields(),!!z21Session,document.body.dataset.activeView];
    },result=>assert.deepEqual(result,[blank,false,'home'])),
  check(48,'إقفال المالية بين المعاينة والتأكيد الصوتي','يمتنع النقل بعد إقفال اليوم، ولا يعمل زر البطاقة القديم حتى بعد إعادة فتح اليوم.',
    'أعدت تنفيذ فحص الإقفال قبل النقل وألغيت صلاحية الطلب إذا تغيّر السجل.',
    async()=>{
      const {ask,transfer,fields,snapshot}=deskQA;
      const before=snapshot();
      await ask('جهز سلفة لسالم ١٠٠ ريال');
      const button=transfer();
      db.dailyJournals={[zimamRiyadhDay()]:{closed:true}};
      const reply=await ask('انقلها إلى نموذج السلفة');
      db.dailyJournals={};button.click();
      return [reply?.spokenReply,fields(),before===snapshot()];
    },([msg,form,same])=>{assert.match(msg||'',/لا توجد مراجعة/);assert.deepEqual(form,blank);assert(same)}),
  check(49,'موافقة عامة ثم إلغاء ثم تأكيد وصل متأخراً','تتطلب «موافق» طلباً صريحاً، و«ألغ السلفة» تُبطل أي نقل لاحق دون صرف.',
    'فصلت الموافقة المبهمة عن أمر النقل المحدد وربطت الإلغاء بحالة المراجعة.',
    async()=>{
      const {ask,fields,snapshot}=deskQA;
      const before=snapshot();
      await ask('جهز سلفة لسالم ٣٠٠ ريال');
      const yes=await ask('موافق');
      const cancelled=await ask('ألغ السلفة');
      const late=await ask('انقلها للنموذج');
      return [yes?.spokenReply,cancelled?.spokenReply,late?.spokenReply,fields(),before===snapshot()];
    },([yes,cancelled,late,form,same])=>{
      assert.match(yes||'',/انقلها للنموذج/);assert.match(cancelled||'',/أُلغيت/);
      assert.match(late||'',/لا توجد مراجعة/);assert.deepEqual(form,blank);assert(same);
    }),
  check(50,'تقاطع اسم السائق في التجربة والسجل الفعلي','عند طلب النقل في التجربة يرفض المساعد، ويبقى كشف العميل التجريبي مستقلاً عن رصيد الشركة.',
    'منعت النقل من نموذج التجربة وأبقيت مصدر الطلب التالي داخل العينة.',
    async()=>{
      const {ask,fields,review,transfer,snapshot}=deskQA;
      db.clientInvoices=[{clientName:'المسار التجريبي',totalWithVat:99999}];
      const before=snapshot();
      await ask('جرب بيانات وهمية');
      await ask('جهز سلفة لسالم ٣٠٠ ريال');
      const noButton=!transfer();
      const reply=await ask('انقلها للنموذج');
      await ask('كشف حساب المسار التجريبي');
      return [noButton,reply?.spokenReply,fields(),before===snapshot(),review()];
    },([noButton,msg,form,same,card])=>{
      assert.match(msg||'',/لن تُنقل/);assert(noButton&&same);assert.deepEqual(form,blank);
      assert.match(card,/4,704/);assert.doesNotMatch(card,/99,999/);
    }),
  check(51,'قائمة صلاحيات مشوّهة أثناء مراجعة مالية','إذا استُبدلت قائمة الأقسام بسلسلة نصية فيها أسماؤها، يتوقف النقل والقراءة ولو بقي دور المالك.',
    'اشترطت أن تكون قائمة الصلاحيات مصفوفة وأعدت فحصها عند كل إجراء على البطاقة.',
    async()=>{
      const {ask,transfer,fields,spoken}=deskQA;
      await ask('جهز سلفة لسالم ٣٠٠ ريال');
      const button=transfer();
      authSession.allowedStations='board,hrgov,scan,invoicing';
      button.click();spoken.length=0;
      const reply=await ask('ملخص اليوم');
      return [fields(),reply?.spokenReply,spoken.length];
    },([form,msg,count])=>{assert.deepEqual(form,blank);assert.match(msg||'',/المخوّل/);assert.equal(count,0)}),
  check(52,'وصول الأصوات العربية على دفعتين','لا يقرأ رصيد العميل بصوت بعيد، وعند وصول أصوات الجهاز يختار السعودي مرة واحدة رغم تكرار الحدث.',
    'أضفت انتظاراً محدوداً لحدث تحميل الأصوات مع تفضيل الصوت السعودي المحلي وإلغاء المستمع بعد الاختيار.',
    async()=>{
      const {ask,synth,spoken,local}=deskQA;
      db.clientInvoices=[{clientName:'عميل اختبار',totalWithVat:12250}];
      synth.voices=[{lang:'ar-SA',localService:false}];
      await ask('كشف حساب عميل اختبار');
      synth.dispatchEvent(new Event('voiceschanged'));
      const early=spoken.length;
      synth.voices.push({lang:'ar-EG',localService:true},local);
      for(let i=0;i<2;i++)synth.dispatchEvent(new Event('voiceschanged'));
      return [early,spoken];
    },([early,heard])=>{
      assert.equal(early,0);assert.equal(heard.length,1);
      assert(heard[0].local);assert.equal(heard[0].lang,'ar-SA');assert.match(heard[0].text,/12,250/);
    }),
  check(53,'تغيّر الرصيد قبل إعادة القراءة اليدوية','تمنع بطاقة قديمة قراءة الرصيد الأول بعد وصول تحصيل جديد وتعرض صافي الرصيد عند طلب كشف جديد.',
    'أعدت بناء الكشف من المصدر قبل النطق، وأغلقت البطاقة القديمة عند اختلاف المبلغ.',
    async()=>{
      const {ask,by,spoken}=deskQA;
      db.clientInvoices=[{clientName:'سحاب',totalWithVat:8700}];
      await ask('كشف حساب سحاب');
      db.clientPayments=[{clientName:'سحاب',amountSar:400}];
      by('z21links').querySelector('button').click();
      const stale=spoken.length,open=!!z21Session;
      await ask('كشف حساب سحاب');
      return [stale,open,spoken.map(x=>x.text)];
    },([stale,open,read])=>{
      assert.equal(stale,1);assert(!open);assert.equal(read.length,2);assert.match(read[1],/8,300/);
    }),
  check(54,'إعادة قراءة سند منطوق ثم إغلاق التجربة','يفهم «افتح لي السند رقم دبليو بي ١٨٤١» ويكرّر ٢٤٠٠ بصوت عربي محلي عام، ولا يعيدها بعد الخروج.',
    'وسّعت تعبيرات فتح السند وقراءة آخر نتيجة، وقبلت رمز اللغة العربية العام للأصوات المحلية.',
    async()=>{
      const {ask,synth,spoken}=deskQA;
      synth.voices=[{lang:'ar',localService:true}];
      await ask('تجربة زمام');
      spoken.length=0;
      await ask('افتح لي السند رقم دبليو بي ١٨٤١');
      await ask('اقرأ النتيجة مرة ثانية');
      await ask('إنهاء التجربة');
      const after=await ask('أعد القراءة');
      return [spoken.map(x=>x.text),after?.spokenReply];
    },([reads,msg])=>{
      assert.equal(reads.length,2);assert.equal(reads[0],reads[1]);
      assert.match(reads[0],/2,400/);assert.match(msg||'',/لا توجد مراجعة/);
    }),
  check(55,'تفعيل الكتم قبل الضغط على إعادة القراءة','يمتنع زر القراءة والأمر الصوتي عن نطق كشف السلف أثناء الكتم، وبعد رفعه يقرأ البطاقة مرة واحدة.',
    'وحّدت فحص الكتم للقراءة التلقائية واليدوية وإعادة القراءة الصوتية.',
    async()=>{
      const {ask,spoken,by}=deskQA;
      await ask('جهز سلفة لسالم ٢٥٠ ريال');
      setVoiceEngine('text_only');
      by('z21links').querySelector('button').click();
      await ask('اقرأ النتيجة');
      const muted=spoken.length;
      setVoiceEngine('instant');await ask('أعد القراءة');
      return [muted,spoken.map(x=>x.text)];
    },([muted,reads])=>{assert.equal(muted,1);assert.equal(reads.length,2);assert.equal(reads[0],reads[1])}),
  check(56,'وجود لوحة سابقة في نموذج السلفة أثناء النقل الصوتي','يحفظ اللوحة المكتوبة ويمنع إدراج السائق أو المبلغ، ولا يعيد تشغيل الطلب بعد مسح اللوحة.',
    'أعدت فحص خلو الحقول الثلاثة وأبطلت بطاقة النقل عند وجود إدخال سابق.',
    async()=>{
      const {ask,by,fields,transfer}=deskQA;
      await ask('جهز سلفة لسالم ٦٠٠ ريال');
      const old=transfer();
      by('v10-pv-plt').value='PLA-987';
      const result=await ask('انقلها للنموذج');
      const preserved=fields();by('v10-pv-plt').value='';old.click();
      return [result?.spokenReply,preserved,fields()];
    },([msg,preserved,end])=>{assert.match(msg||'',/إدخال سابق/);assert.deepEqual(preserved,['','','PLA-987']);assert.deepEqual(end,blank)}),
  check(57,'سحب الجلسة من تبويب آخر مع تأخر الصوت','بعد وصول حدث تغيير الجلسة يُمنع تشغيل الصوت المتأخر ويُرفض التأكيد القديم، ولا تُعرض البيانات مجدداً قبل التحديث.',
    'ربطت انتظار الصوت بدورة حياة بطاقة المراجعة مع إعادة فحص الجلسة وتغييرات التخزين.',
    async()=>{
      const {ask,synth,local,spoken,transfer,fields}=deskQA;
      synth.voices=[];
      await ask('جهز سلفة لسالم ٦٠٠ ريال');
      const old=transfer();
      window.dispatchEvent(new StorageEvent('storage',{key:AUTH_SESSION_STORAGE_KEY}));
      synth.voices=[local];synth.dispatchEvent(new Event('voiceschanged'));old.click();
      const reply=await ask('جهز سلفة لسالم ٦٠٠ ريال');
      return [spoken.length,fields(),reply?.spokenReply,!!z21Session];
    },([count,form,msg,open])=>{assert.equal(count,0);assert.deepEqual(form,blank);assert.match(msg||'',/حدّث الصفحة/);assert(!open)}),
  check(58,'رحلة تحمل معرّف فاتورة دون علامة الفوترة','في المثال اليومي مع ربط الرحلة الأولى بفاتورة، يبقى تسليمان بإيراد ٤٩٦٠ وتُحسب رحلة واحدة فقط للمطالبة.',
    'استبعدت معرّف الفاتورة من العدد الجاهز للمطالبة وأبقيت التسليم المعتمد ضمن الإيراد.',
    async()=>{
      const {ask,by}=deskQA;
      db.trips=z21DeskSample(zimamRiyadhDay()).trips;
      db.trips[0].clientInvoiceId='INV-19';
      await ask('ملخص اليوم');
      return [...by('z21local').querySelectorAll('strong')].map(x=>x.textContent);
    },rows=>assert.deepEqual(rows,['2','4,960 ر.س','1','1'])),
  check(59,'تساوي الإجمالي مع قيدين لا يتوازنان منفردين','يرفض إعلان الربح رغم تساوي المدين والدائن، ويُظهر ويقرأ عدد القيود المختلّة.',
    'عرضت عدد القيود غير المتوازنة في البطاقة والقراءة الصوتية من نتائج فحص كل قيد على حدة.',
    async()=>{
      const {ask,review,spoken}=deskQA;
      db.journalEntries=[
        {entryNo:'A',accountCode:'11010001',debit:850},
        {entryNo:'B',accountCode:'601010002',credit:850}
      ];
      await ask('كم الربح');
      return [review(),spoken[0]?.text];
    },([card,read])=>{assert.match(card,/أوقف المراجعة/);assert.match(read,/قيود غير متوازنة 2/);assert.doesNotMatch(card,/نتيجة القيود/)}),
  check(60,'سجل حضور يتضمن قيمة نصية سالبة ووقتاً عند حد اليوم','يحسب الحركة الموثقة فقط ويستبعد «false» النصية وحركة قبل منتصف الليل بتوقيت الرياض دون تغيير الرواتب.',
    'اشترطت قيمة تحقق منطقية صحيحة مع فلترة تاريخ الرياض قبل عرض عدد الحركات.',
    ()=>{
      const t=z21DeskSample('2026-12-13');
      t.attendanceLogs=[
        {verified:'false',timestamp:'13/12/2026 12:00'},
        {verified:true,timestamp:'2026-12-12T20:59:59Z'},
        {verified:true,timestamp:'2026-12-12T21:00:00Z'}
      ];
      const before=JSON.stringify(t);
      const card=z21DeskQuery(t,'الرواتب','2026-12-13');
      return [card.items[1][1],card.items[5][1],JSON.stringify(t)===before];
    },out=>assert.deepEqual(out,[1,'7,390 ر.س',true]))
];
