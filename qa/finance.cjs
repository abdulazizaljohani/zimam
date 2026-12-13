'use strict';
const assert = require('node:assert/strict');

// The runner opens the complete application in a fresh, network-isolated browser per scenario.
const scenario = (id, title, expected, fix, exercise, answer) => ({
  id, title, expected, fix,
  async test(page) {
    const actual = await page.evaluateInApp(exercise);
    assert.deepEqual(actual, answer);
  }
});

module.exports = [
  scenario(61, 'تسليم بوقت أسبق رغم تطابق يوم الرياض عند عبور السنة',
    'يُقبل التسليم بعد منتصف الليل السعودي وتُستبعد الحركة المعكوسة والتاريخ غير الكبيس من الملخص والفوترة.',
    'قارنت لحظتَي التحميل والتفريغ عند وجود توقيتين صريحين بعد التحقق من اليوم في الرياض.',
    () => {
      const base = {delivered:true,auditStatus:'approved',client:'مدار',dest:'الرياض',netQty:30,unitPrice:100,
        loadingDate:'2026-12-31T21:45:00Z',unloadingDate:'2027-01-01T00:46:00+03:00'};
      const trips = [{...base,docNo:'001'},{...base,docNo:'002',unloadingDate:'2027-01-01T00:44:00+03:00'},
        {...base,docNo:'003',loadingDate:'٢٩/٠٢/٢٠٢٦'}];
      return [zimamDailyTrips({trips},'2027-01-01').map(t=>t.docNo),validateTripsHardLockLocal(trips.slice(1,2)).status,
        z21DeskQuery({trips},'ملخص اليوم','2027-01-01').items[1][1]];
    }, [['001'],'missing_delivery','3,000 ر.س']),

  scenario(62, 'خلط سند مؤقت بأرقام عربية وسندين مفوترين من إصدار قديم',
    'من أربع رحلات تتأهل واحدة فقط لفاتورة جديدة ويصنّف التقرير سندين مفوترين ويحجب الرقم المؤقت.',
    'وحّدت قراءة أرقام السندات العربية واللاتينية وفحصت حالة الفوترة ومعرّف الفاتورة في التقرير وقفل الاعتماد.',
    () => {
      const base = {delivered:true,auditStatus:'approved',client:'مدار',dest:'حائل',netQty:30,unitPrice:100,
        loadingDate:'2026-12-01',unloadingDate:'2026-12-01'};
      const trips = [{...base,docNo:'WB-٠٠٢-١٢٣٤٥٦'},{...base,docNo:'002',billed:true},
        {...base,docNo:'003',clientInvoiceId:'I-01'},{...base,docNo:'004'}];
      const m=getUnifiedCompanyMetrics({trips});
      return [m.readyToInvoiceVouchers.map(t=>t.docNo),m.invoicedCount,trips.map(t=>validateTripsHardLockLocal([t]).ok)];
    }, [['004'],2,[false,false,false,true]]),

  scenario(63, 'مطابقة استهلاك الوقود بين شهرين مع رحلة معلّقة ومسودة مكلّفة',
    'ينحصر إجمالي اللترات في ٩٠ ويتطابق مع مجموع الشهرين. يدخل مبلغ ٨٠ في يناير بتوقيت الرياض.',
    'طبقت شرط اعتماد التسليم على إجمالي الوقود كما في الشهر المحدد واستبعدت استهلاك المسودات.',
    () => {
      const tr={docNo:'RT-100',delivered:true,auditStatus:'approved',loadingDate:'2026-12-30',unloadingDate:'2026-12-31',dieselLiters:50,dieselPricePerLiter:2};
      const t={trips:[tr,{...tr,docNo:'RT-101',unloadingDate:'2026-12-31T21:00Z',dieselLiters:40},
        {...tr,docNo:'X',auditStatus:'pending_audit'},{...tr,docNo:'Y',isDraft:true,dieselLiters:900}],
        dieselPayments:[{date:'2026-12-31T21:00Z',amountSar:80,pricePerLiter:2}]};
      const all=computeDieselRec(t),dec=computeDieselRec(t,'2026-12'),jan=computeDieselRec(t,'2027-01');
      return [all.tripLiters,dec.tripLiters+jan.tripLiters,jan.varianceLiters,all.varianceSar,dec.totalPaidSar,jan.totalPaidSar];
    }, [90,90,0,-100,0,80]),

  scenario(64, 'تجزئة دفعة ديزل إلى مئات الإيصالات مع سعرين مختلفين',
    'لا يتغير التقدير البالغ ١٢٥ لتراً عند التجزئة ويظل الفرْق صفراً في إجابة المساعد.',
    'جمعت اللترات بسعر كل دفعة قبل التقريب، وفصلت لترات النقد والبنك في التصدير.',
    () => {
      const t={trips:[{docNo:'1850',loadingDate:'2026-12-01',unloadingDate:'2026-12-01',delivered:true,auditStatus:'approved',dieselLiters:125}],
        dieselPayments:Array.from({length:300},()=>({date:'2026-12-01',amountSar:1,pricePerLiter:3,method:'cash'}))};
      t.dieselPayments.push({date:'2026-12-02',amountSar:50,pricePerLiter:2,method:'حوالة'});
      const r=computeDieselRec(t,'2026-12');
      return [r.paidLiters,r.cashSar,r.bankSar,r.varianceLiters,z21DeskQuery(t,'فرق الديزل','2026-12-03').items[3][1]];
    }, [125,300,50,0,'0 لتر']),

  scenario(65, 'إسناد العمولات عند تطابق أسماء سائقين وغياب معرّفات قديمة',
    'يحصل صاحب المعرّف المطابق على ١٠٠ فقط، ويحتفظ الاسم الملتبس ببدله ٢٥، ويأخذ الاسم الفريد ٥٠.',
    'أعطيت الأولوية للمعرّف الصريح وقصرت المطابقة بالاسم على نتيجة واحدة عندما يغيب المعرّف.',
    () => {
      const t={employees:[{name:'حسن',driverId:'C'},{name:'حسن',tripBonus:25},{name:'ناصر'}].map(e=>({...e,roleType:'driver',baseSalary:1000})),
        drivers:[{name:'سامي',earnedCommissionsSar:700},{name:'حسن',id:'B',earnedCommissionsSar:600},
          {name:'حسن',id:'C',earnedCommissionsSar:100},{name:'ناصر',earnedCommissionsSar:50}]};
      return [computePayrollSummary(t).rows.map(e=>e.tripAllow),z21DeskQuery(t,'الموظفين','2026-12-13').items[5][1]];
    }, [[100,25,50],'3,175 ر.س']),

  scenario(66, 'تطابق احتساب التأمينات في المسير والتصدير مع جنسيات عربية وإنجليزية',
    'تنطبق نسب البرنامج للمقيم على «غير سعودي» وNon-Saudi، وتُحترم إشارة false النصية والشريحة السعودية الجديدة.',
    'استبدلت البحث الجزئي عن كلمة سعودي بفحص القيمة الكاملة والعلم الصريح في مساري الحساب والتصدير.',
    () => {
      const employees=[{nationality:'غير سعودي'},{nationality:'Non-Saudi'},{nationality:'مقيم',isSaudi:'false'},
        {nationality:'سعودية',saudiGosiTier:'new_1275'}].map(x=>({...x,baseSalary:4000}));
      const desk=computePayrollSummary({employees}),file=getV17Modules().fleetTwin.calculateSaudiGosiAndPayroll(employees);
      return [desk.rows.map(r=>r.gosi),file.rows.map(r=>r.employerGosi),file.rows.map(r=>r.employeeGosi)];
    }, [[80,80,80,510],[80,80,80,510],[0,0,0,390]]),

  scenario(67, 'قيدان يلغيان فرق بعضهما بالهللة مع توازن الإجمالي',
    'تتوقف مراجعة الربح عند وجود فرق هللة في كل قيد أو سطر مزدوج، وتعود بعد تصحيح الطرفين.',
    'تحققت من الفرق لكل رقم قيد بالهللات ومن صلاحية كل طرف مع إبقاء فحص المجموع العام.',
    () => {
      const t={journalEntries:[{entryNo:1,accountCode:'11010001',debit:100},{entryNo:1,accountCode:'601010002',credit:99.99},
        {entryNo:2,accountCode:'11010001',debit:200},{entryNo:2,accountCode:'601010002',credit:200.01}]};
      const run=()=>computeTrialBalanceAndIncomeStatementLocal(t).isBalanced;
      const out=[run(),z21DeskQuery(t,'كم الربح','2026-12-13').title];
      t.journalEntries[1].credit=100; t.journalEntries[3].credit=200;
      out.push(run()); t.journalEntries.push({entryNo:3,accountCode:'11010001',debit:5,credit:5}); out.push(run());
      return out;
    }, [false,'أوقف المراجعة',true,false]),

  scenario(68, 'مطابقة الربح الصوتي مع قائمة الدخل بعد مردودات وفروع حسابات جديدة',
    'تتطابق الإيرادات ١٢٠٠ والمصروفات الصافية ١٠٠ والربح ١١٠٠ بين قائمة الدخل وقراءة المساعد.',
    'جمعت فروع حسابات 601 و53 و603 بنفس اتجاه القيود المستخدم في حساب الربح الصوتي واحتسبت عكس المصروف.',
    () => {
      const journalEntries=[['601010002',0,1000],['601090001',0,200],['53099999',120,0],['60399999',10,0],
        ['53020006',0,30],['11010001',1100,0]].map(([accountCode,debit,credit])=>({entryNo:7,accountCode,debit,credit}));
      const t={journalEntries},r=computeTrialBalanceAndIncomeStatementLocal(t);
      return [r.isBalanced,r.incomeStatement.netRevenue,r.incomeStatement.totalExpenses,r.incomeStatement.accountingNetIncome,
        z21DeskQuery(t,'كم الربح','2026-12-13').items[2][1]];
    }, [true,1200,100,1100,'1,100 ر.س']),

  scenario(69, 'ترحيل رصيد افتتاحي محفوظ بالنموذج ورصيد قديم دائن عبر حدّ الشهر',
    'يبدأ كشف ديسمبر برصيد ٤٥٠ وينتهي عند ٤٢٥ بعد السداد، ويطابق جواب المساعد مع عزل عميل الاسم المشابه.',
    'قرأت amountSar من النموذج واحتفظت بدعم amount السابق بما فيه الرصيد الدائن والصفر الصريح.',
    () => {
      const clientName='المسار',t={clientOpeningBalances:{
        a:{clientName,date:'01/01/2026',amountSar:500},b:{clientName,date:'2026-11-30',amount:-50},
        c:{clientName,date:'2026-11-25',amountSar:0,amount:300},d:{clientName:'المسار الجديد',date:'2026-11-25',amountSar:9000}},
        clientPayments:[{clientName,date:'2026-11-30T21:00:00Z',amountSar:25}]};
      const st=computeClientStmt(t,clientName,{fromDate:'١/١٢/٢٠٢٦'});
      return [st.openingBalance,st.totalCredit,st.netBalance,st.ledger.length,z21DeskQuery(t,'كشف حساب المسار','2026-12-13').items[2][1]];
    }, [450,25,425,1,'425 ر.س']),

  scenario(70, 'ظهور فواتير وإشعارات صادرة من مسارين في الجدول بعد عكس فاتورة أخرى',
    'يعرض الجدول أربع حركات ويستبعد المعكوسة ويجمع الإشعارين المدينين مع الفاتورة ثم يخصم الدائن.',
    'وحّدت تفسير نوع الإشعار الصغير والكبير واستبعدت المعكوسة وأعدت حالة وجود الحركات التي يقرأها الجدول.',
    () => {
      const base={clientName:'الجسر',date:'2026-12-01'};
      db.clientInvoices=[{...base,invoiceNo:'A-10',totalWithVat:500},{...base,invoiceNo:'A-11',totalWithVat:700,lifecycleStage:'REVERSED'}];
      db.creditNotes=[['debit_note',100],['DEBIT_NOTE',20],['credit_note',10]].map(([noteType,totalWithVat],i)=>
        ({...base,noteType,totalWithVat,noteNo:'N-'+i,originalInvoiceNo:'A-10'}));
      activeStmtClient=base.clientName; renderClientInvoiceView(false);
      const rows=[...document.querySelectorAll('#client-stmt-table tbody tr')];
      const r=computeClientStmt(db,base.clientName);
      return [rows.length,rows.at(-1)?.lastElementChild.textContent,r.totalDebit,r.totalCredit,r.netBalance];
    }, [4,'610.00',620,10,610]),

  scenario(71, 'أعمار ديون من فواتير عربية قديمة ومدفوعة ومؤجلة خارج نهاية الكشف',
    'يبقى المستحق ٧٥ في فئة أكثر من ٩٠ يوماً، وتُستبعد الفاتورة المسددة بالكامل واللاحقة للحد الزمني.',
    'وحّدت احتساب المتبقي لجدول الأعمار والفواتير المفتوحة وطبقت حد تاريخ الكشف وتطبيع يوم الرياض.',
    () => {
      const clientName='القطاع',base={clientName,date:'٠١/٠١/٢٠٢٠',totalWithVat:100};
      const t={clientInvoices:[{...base,invoiceNo:'A',creditNotesTotal:15,paidAmount:10},{...base,invoiceNo:'B',paidAmount:100},
        {...base,invoiceNo:'C',date:'2026-12-31T21:00:00Z'}]};
      const st=computeClientStmt(t,clientName,{toDate:'2026-12-31'});
      return [st.aging.b90_plus,st.aging.b0_30,st.openInvoices.map(r=>r.invoiceNo),st.ledger.length];
    }, [75,0,['A'],2]),

  scenario(72, 'تخصيص حوالة فعلية بالنموذج لفواتير مستوردة بترتيب مختلط',
    'تأخذ الأقدم ٦٠ بعد الإشعار ويذهب ٢٠ للثانية ولا تمس الحوالة فاتورة مسددة. يبقى القيد متوازناً.',
    'ربطت التخصيص بقائمة المتبقي الفعلي مرتبة بيوم الفاتورة، مع استبعاد الفواتير المسددة ومنع التخصيص المكرر.',
    () => {
      const clientName='القطاع',base={clientName,totalWithVat:100};
      db.clientInvoices=[{...base,invoiceNo:'A',date:'2026-09-05',creditNotesTotal:40},
        {...base,invoiceNo:'B',date:'2026-09-09'},{...base,invoiceNo:'C',date:'2026-09-03',lifecycleStage:'PAID',paidAmount:100}];
      activeStmtClient=clientName; renderClientInvoiceView(false);
      document.getElementById('cpay-amt').value='80';
      document.getElementById('cpay-ref').value='QA-72';
      document.getElementById('btn-add-cpay').click();
      return [db.clientPayments[0]?.allocations?.map(a=>[a.invoiceNo,a.amount]),
        db.clientInvoices.map(r=>r.paidAmount||0),computeTrialBalanceAndIncomeStatementLocal(db).isBalanced];
    }, [[['A',60],['B',20]],[60,20,100],true]),

  scenario(73, 'طلب إشعار مدين أو دائن صوتياً دون تحديد السند',
    'يرفض المساران الطلب الناقص دون فك القفل أو إصدار إشعار إلغاء كامل أو تغيير تسلسل الأرقام.',
    'أزلت التحويل التلقائي من طلب ناقص إلى إلغاء كامل وطالبت برقم السند أو معرّفه.',
    async () => {
      const out=[];
      for (const domainAction of ['debit_note','credit_note']) {
        const t={clientInvoices:[{invoiceNo:'I',clientName:'البدر',cargoValueNet:100,totalWithVat:115}],
          trips:[{id:'T',lockedByInvoiceNo:'I'}],nextEntryNo:9,nextCreditNoteNo:3};
        const before=JSON.stringify(t);
        const r=await getV17Modules().voiceOs.executeVoiceToolCall(t,'post_ledger_credit_notes_and_subcontractors',
          {invoiceNo:'I',domainAction,newUnitPrice:120});
        out.push([r.ok,JSON.stringify(t)===before]);
      }
      return out;
    }, [[false,true],[false,true]]),

  scenario(74, 'تعارض أرقام السند والفاتورة واتجاه فرق السعر في الأداة الصوتية',
    'تُرفض خمسة أوامر تتعارض فيها المعرّفات أو الإشارة أو السعر أو تكرّر رقم السند، دون تغيير البيانات.',
    'حصرت المطابقة في سند وحيد مقفل بالفاتورة وجمعت شروط الهوية وراجعت اتجاه الفرق وصيغة المبلغ.',
    async () => {
      const out=[];
      for (const patch of [{tripId:'T2'},{tripId:'T1',docNo:'02'},{tripId:'T1',newUnitPrice:90},
          {tripId:'T1',newUnitPrice:'١٢٠ ألف'},{docNo:'01'}]) {
        const base={lockedByInvoiceNo:'I',netQty:1,unitPrice:100,netRevenue:100,docNo:'01'};
        const t={clientInvoices:[{invoiceNo:'I',clientName:'البدر',cargoValueNet:200,totalWithVat:230}],
          trips:[{...base,id:'T1'},{...base,id:'T2',lockedByInvoiceNo:'J',docNo:'02'},{...base,id:'T3'}]};
        const before=JSON.stringify(t);
        const r=await getV17Modules().voiceOs.executeVoiceToolCall(t,'post_ledger_credit_notes_and_subcontractors',
          {invoiceNo:'I',domainAction:'debit_note',newUnitPrice:120,...patch});
        out.push(!r.ok&&JSON.stringify(t)===before);
      }
      return out;
    }, [true,true,true,true,true]),

  scenario(75, 'رفع سعر سند مفوتر بالصوت ثم تخفيضه وفشل الترحيل اللاحق',
    'تبقى الفاتورة الأصلية ١١٥، والرصد بعد الإشعارين ١٢٦٫٥٠ ويطابق القيد والكشف، ولا يُستهلك رقم عند الفشل.',
    'فصلت الإشعار عن أصل الفاتورة وحدّثت المتبقي بالفرق فقط، وأخّرت تحريك عداد الإشعارات حتى نجاح الترحيل.',
    async () => {
      const t={clientInvoices:[{clientName:'السهل',invoiceNo:'I',cargoValueNet:100,totalWithVat:115,date:'2026-12-01'}],
        trips:[{id:'T',lockedByInvoiceNo:'I',netQty:1,unitPrice:100,driverCommission:10}],nextEntryNo:20,nextCreditNoteNo:5};
      const issue=(domainAction,newUnitPrice,deps)=>getV17Modules().voiceOs.executeVoiceToolCall(t,
        'post_ledger_credit_notes_and_subcontractors',{invoiceNo:'I',tripId:'T',domainAction,newUnitPrice},deps);
      const d=await issue('debit_note',120), c=await issue('credit_note',110);
      const before=JSON.stringify(t),failure=await issue('debit_note',140,{ledgerCascade:()=>({ok:false})});
      const st=computeClientStmt(t,'السهل');
      return [d.ok,c.ok,failure.ok,JSON.stringify(t)===before,t.clientInvoices[0].totalWithVat,
        t.clientInvoices[0].remainingBalance,st.netBalance,st.ledger.length,t.nextCreditNoteNo,computeTrialBalanceAndIncomeStatementLocal(t).isBalanced];
    }, [true,true,false,true,115,126.5,126.5,3,7,true])
];
