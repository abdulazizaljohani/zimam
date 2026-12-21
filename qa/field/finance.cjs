'use strict';
module.exports=async({open,test,assert})=>{
  const p=await open({unit:true});
  await p.run(()=>{
    // New rows on every call. No real data is loaded or posted.
    window.fixture=(patch={},extra={})=>{
      const trip={id:'T-1',source:'مصنع أ',docNo:'00071',plateNo:'1234',client:'عميل الاختبار',
        driver:'سائق الاختبار',dest:'حائل',netQty:28,tareWt:12,grossWt:40,unit:'طن',unitPrice:10.25,
        auditStatus:'approved',auditedBy:'QA',auditedAt:'2026-12-01',delivered:true,loadingDate:'29/11/2026',
        unloadingDate:'01/12/2026',dieselLiters:100,dieselPricePerLiter:1.79,billingStatus:'بانتظار الفوترة',...patch};
      return {id:'QA',trips:[trip],clientInvoices:[],journalEntries:[],nextEntryNo:1,nextInvoiceNo:1,...extra};
    };
    window.fuel=(...rows)=>computeDieselRec(fixture({},{dieselPayments:rows.map(r=>({
      date:'01/12/2026',amountSar:179,method:'cash',pricePerLiter:1.79,...r}))}),'2026-12');
    window.plan=t=>planVoicePosting('generate_client_invoice',{clientName:'عميل الاختبار'},t);
    window.lock=patch=>{const t=fixture(patch);return validateTripsHardLockLocal(t.trips,'',t)};
    window.turn=(a,b)=>computeCrossBatchForensicAudit({id:'QA',trips:[
      fixture({loadingDate:'01/12/2026',...a}).trips[0],
      fixture({id:'T-2',docNo:'00072',loadingDate:'01/12/2026',...b}).trips[0]
    ]}).filter(x=>x.type==='IMPOSSIBLE_TURNAROUND').length;
    window.wps=(row,meta={})=>getV17Modules().fleetTwin.exportMudadWpsCsv([row],meta).split('\r\n')[1];
    window.pay=(patch={},amount='250.00',installment={},advance={})=>{
      const t=fixture({},{employees:[{name:'سائق س',roleType:'driver',driverId:'D1',baseSalary:1000,...patch}],
        drivers:[{id:'D1',name:'سائق س'}],driverAdvances:[{driverId:'D1',driverName:'سائق س',amount,
          installmentPlan:{schedule:[{monthKey:'2026-12',amountSar:amount,paid:false,...installment}]},...advance}]});
      return computePayrollSummary(t,'2026-12').rows[0];
    };
  });
  const check=(id,title,fn,expected,arg)=>test(id,title,'logic',async()=>{
    const v=await p.run(fn,arg);
    if(expected instanceof RegExp)assert.match(v,expected);else assert.deepEqual(v,expected);
    return v;
  });
  await p.run(()=>{
    window.analytics=(queryType,month)=>{
      const t=fixture({netRevenue:999},{
        clientInvoices:[{invoiceNo:'I',tripIds:['T2']}],
        dieselPayments:[{date:'01/12/2026',truckCode:'1234',amountSar:17},
          {date:'01/12/2026',truckCode:'1234',amountSar:1800,cancelled:true}],
        invoices:[{date:'01/12/2026',truck:'1234',net:383,companyId:'OTHER'}],
        trucks:[{code:'1234'},{code:'7777',tenantId:'OTHER'}]
      });
      t.trips.push(...[{id:'T2',docNo:'00072'},{cancelled:true},{tenantId:'other'},{isDraft:true},
        {auditStatus:'pending_audit'},{delivered:false},{docNo:'00553'},{docNo:'٠٠٥٥٣'}]
        .map((patch,i)=>({...t.trips[0],id:'CASE'+i,docNo:'A-'+i,...patch})));
      return window.__ZIMAM_MUTATION_ENGINE__.runLiveVoiceAnalyticsQuery(t,{queryType,month}).rows;
    };
  });
  await check('VOICE-REV','التحليل الصوتي يعرض السند المتاح دون المفوتر وبقيمته المحسوبة لا المبلغ المخزّن القديم',
    ()=>analytics('unbilled_revenue').map(r=>[r[0],r.at(-1)]),[['00071',287]]);
  await check('VOICE-MONTH','تحليل العملاء في شهر التسليم يجمع السندين المؤهلين فقط',
    ()=>analytics('top_clients','2026-12').map(r=>r.slice(1)),[[2,56,574]]);
  await check('VOICE-MONTH-OLD','حساب شهر التحميل لا يكرر الرحلات المسلّمة في الشهر التالي',
    ()=>analytics('top_clients','2026-11'),[]);
  await check('VOICE-FLEET','ربحية اللوحة لا تجمع مصروف شركة أخرى أو ديزل ملغى',
    ()=>analytics('truck_profitability').map(r=>r.slice(1)),[[2,574,17,0,557]]);

  await check(1,'تحويل أطنان عشرية وطرح الفارغ',()=>{
    const a=zimamScan.parse('سند ميزان\nالوزن القائم ٣٢٫٤٥٠ طن\nالفارغ ١٣٫٢٠٠ طن').data;
    return zimamScan.plan(a,'sample').item.calculatedKg;
  },19250);
  await check(2,'رفض تجميع آحاد غير صحيح',()=>zimamScan.parse('سند ميزان\nالفارغ ١٬٠٠ كجم').data.tareKg??null,null);
  await check(3,'رفض كسر الكيلو الصحيح',()=>zimamScan.parse('سند ميزان\nالقائم 19.250 kg').data.grossKg??null,null);
  await check(4,'عبور منتصف الليل بالرياض',()=>zimamRiyadhDay('2026-11-30T21:00:00Z'),'2026-12-01');
  await check(5,'يوم غير موجود',()=>zimamRiyadhDay('٣١/١١/٢٠٢٦'),'');
  await check(6,'تفريغ قبل التحميل',()=>zimamDeliveryDay(fixture({loadingDate:'2026-12-01T10:15:00+03:00',
    unloadingDate:'2026-12-01T09:50:00+03:00'}).trips[0]),'');
  await check(7,'التحميل والتسليم في شهرين',()=>['2026-11-29','2026-12-01'].map(d=>zimamDailyTrips(fixture(),d).length),[0,1]);
  await check(8,'مسودة معتمدة ظاهرًا',()=>zimamDailyTrips(fixture({isDraft:true}),'2026-12-01').length,0);
  await check(9,'حجب الملغى عن اليوم',()=>zimamDailyTrips(fixture({cancelled:true}),'2026-12-01').length,0);
  await check(10,'عزل السند المكرّر للمراجعة',()=>{
    const t=fixture();t.trips.push({...t.trips[0],id:'T-2'});return zimamDailyTrips(t,'2026-12-01').length;
  },0);
  await check(11,'دفع نقدي مطابق للوقود',()=>{const r=fuel({});return [r.cashSar,r.paidLiters,r.varianceSar]},[179,100,0]);
  await check(12,'تقسيم الدفعة بين البنك والنقد',()=>{
    const d=fuel({amountSar:89.5},{amountSar:89.5,method:'حوالة بنكية'});return [d.bankSar,d.cashSar,d.varianceLiters];
  },[89.5,89.5,0]);
  await check(13,'استبعاد إيصال الشهر السابق',()=>fuel({date:'30/11/2026'}).status,/لا توجد دفعات/);
  await check(14,'فرق يزيد عن الهامش',()=>{const d=fuel({amountSar:240});return [d.varianceSar,/مراجعة/.test(d.status)]},[61,true]);
  await check(15,'وسيلة غير معروفة تبقى منفصلة',()=>{
    const d=fuel({method:'غير معروف'});return [d.bankSar,d.cashSar,d.unknownSar,d.totalPaidSar,/مراجعة/.test(d.status)];
  },[0,0,179,179,true]);
  await check(16,'استبعاد دفعة ملغاة',()=>fuel({status:'ملغاة'}).totalPaidSar,0);
  await check(17,'رحلة شركة أخرى في ملف مختلط',()=>computeDieselRec(fixture({companyId:'OTHER'})).tripLiters,0);
  await check(18,'قفل فاتورة سليمة',()=>lock({}).ok,true);
  await check(19,'مرجع آلي مؤقت',()=>lock({docNo:'WB-1212-456'}).status,'missing_document');
  await check(20,'سند سبق ربطه بفاتورة',()=>lock({clientInvoiceId:'I'}).status,'already_invoiced');
  await check(21,'قفل عدم التسليم',()=>lock({delivered:false}).status,'missing_delivery');
  await check(22,'قفل المراجعة البشرية',()=>lock({auditStatus:'pending_audit'}).status,'human_audit_required');
  await check(23,'رفض السعر النصي قبل التخطيط',()=>lock({unitPrice:'غير محدد'}).status,'missing_price');
  await check(24,'رفض اللانهاية',()=>lock({unitPrice:Infinity}).status,'missing_price');
  await check(25,'تاريخ بلا وقت ليس دليل تعاقب',()=>turn({},{}),0);
  await check('TIME1','تحميلان بلا وقت تفريغ',()=>turn({loadingTime:'07:30'},{loadingTime:'08:30'}),0);
  await check('TIME2','تعاقب بوقتين موثقين',()=>turn({loadingTime:'07:30',unloadingTime:'08:20'},
    {loadingTime:'08:30',unloadingTime:'10:00'}),1);
  await check('TIME3','وقت مستحيل لا يطلق تحذيرًا',()=>turn({loadingTime:'26:00',unloadingTime:'28:00'},
    {loadingTime:'29:00',unloadingTime:'29:15'}),0);
  await check('TIME4','فاصل كاف موثق',()=>turn({loadingTime:'01:00',unloadingTime:'02:00'},
    {loadingTime:'12:00',unloadingTime:'13:00'}),0);
  for(const [id,label,patch] of [
    ['CANCEL','ملغاة',{isCanceled:true}],['AR','ملغاة بالحالة',{status:'ملغاة'}],
    ['REV','معكوسة',{lifecycleStage:'REVERSED'}],['DRAFT','مسودة',{isDraft:true}],
    ['FOREIGN','شركة أخرى',{tenant_id:'OTHER'}],['MIX','معرفا شركة متعارضان',{companyId:'QA',company_id:'OTHER'}],
    ['OPEN','غير مسلمة',{delivered:false}],['WAIT','قيد المراجعة',{auditStatus:'pending_audit'}]
  ]){
    await check('G-'+id,'منع الفوترة والمقاييس والصوت عند رحلة '+label,change=>{
      const t=fixture(change),m=getUnifiedCompanyMetrics(t);
      return [validateTripsHardLockLocal(t.trips,'',t).ok,plan(t).ok,m.tripsCount,m.readyToInvoiceVouchers.length,m.grossRevenueExVat];
    },[false,false,0,0,0],patch);
  }
  await check('G-DELETE','علامة حذف محلية تمنع الظهور',()=>{
    const t=fixture({},{deletedTombstones:[{table:'trips',recordId:'T-1'}]});
    return [plan(t).ok,getUnifiedCompanyMetrics(t).tripsCount];
  },[false,0]);
  await check('G-DUP','مرجع عربي مكرر بعد التطبيع',()=>{
    const t=fixture();t.trips.push({...t.trips[0],id:'T-2',sourceDocNo:'٠٠٠٧١'});
    return [getUnifiedCompanyMetrics(t).grossRevenueExVat,validateTripsHardLockLocal(t.trips,'',t).ok,plan(t).ok,computeDieselRec(t).tripLiters];
  },[0,false,false,0]);
  await check('G-PENDING','سجل غير معتمد لا يزيل أصلًا معتمدًا ولا يسمح باحتسابه مرتين',()=>{
    const t=fixture(),original=t.trips[0];
    const pending={...original,id:'T-2',auditStatus:'pending_audit'};
    t.trips.unshift(pending);
    return [zimamDailyTrips(t,'2026-12-01').map(r=>r.id),getUnifiedCompanyMetrics(t).tripsCount,
      plan(t).sumGross,validateTripsHardLockLocal([original],'',t).ok,validateTripsHardLockLocal([pending],'',t).ok];
  },[['T-1'],1,330.05,true,false]);
  await check('G-CONFLICT','اعتماد نسختين متطابقتين يحجب السندين عن كل حساب',()=>{
    const t=fixture(),copy={...t.trips[0],id:'T-2',auditStatus:'pending_audit'};
    t.trips.push(copy);
    const before=zimamDailyTrips(t,'2026-12-01').length;
    copy.auditStatus='approved';
    return [before,zimamDailyTrips(t,'2026-12-01').length,plan(t).ok,validateTripsHardLockLocal([copy],'',t).ok];
  },[1,0,false,false]);
  await check('G-AUDIT','ثبات مراجعة الفاتورة عند وجود نسخة معلّقة أو ملغاة أو من شركة أخرى',()=>{
    const client='عميل الاختبار',date='02/12/2026',entryNo=61,invoiceNo='I-61';
    const iv={invoiceNo,date,entryNo,clientName:client,tripsCount:1,tripIds:['T-1'],lifecycleStage:'POSTED',
      totalTons:27,cargoValueNet:276.75,vatAmount:41.51,totalWithVat:318.26,discount:0};
    const journalEntries=[['11030155',318.26,0],['601010002',0,276.75],['23050002',0,41.51]].map(
      ([accountCode,debit,credit])=>({entryNo,date,accountCode,debit,credit,vendor:client,status:'معتمد ✓'}));
    return [{auditStatus:'pending_audit'},{cancelled:true},{companyId:'OTHER'},{}].map(patch=>{
      const t=fixture({sourceDocNo:'00071',lockedByInvoiceNo:invoiceNo,netRevenue:287,pricingBasis:'بالطن'},
        {clientInvoices:[iv],journalEntries});
      t.trips.push({...t.trips[0],id:'other',lockedByInvoiceNo:'',...patch});
      const r=makeInvoiceWeightReader(t)(iv);return [r.state,r.delta??null];
    });
  },[['short',1025],['short',1025],['short',1025],['unknown',null]]);
  await check('G-CLIENT','مرجع مكرر لا يختفي بتصفية العميل',()=>{
    const t=fixture();t.trips.push({...t.trips[0],id:'T-2',client:'عميل آخر'});
    return [plan(t).ok,validateTripsHardLockLocal(t.trips.slice(0,1),'',t).ok];
  },[false,false]);
  await check('G-SOURCE','نفس الرقم من مصنعين مختلفين',()=>{
    const t=fixture();t.trips.push({...t.trips[0],id:'T-2',source:'مصنع ب'});
    return [plan(t).lines?.length,computeDieselRec(t).tripLiters,getUnifiedCompanyMetrics(t).grossRevenueExVat,
      computeCrossBatchForensicAudit(t).filter(r=>r.type==='DUPLICATE_DV').length];
  },[2,200,574,0]);
  await check('G-ZERO','الأصفار الأولى تميّز رقم السند',()=>{
    const t=fixture();t.trips.push({...t.trips[0],id:'T-2',docNo:'71'});return plan(t).lines.length;
  },2);
  await check('G-PAID','عدم احتساب السند المرتبط حتى مع غياب علامة القفل',()=>{
    const t=fixture({},{clientInvoices:[{invoiceNo:'I-1',tripIds:['T-1'],lifecycleStage:'POSTED'}]});
    return [plan(t).ok,validateTripsHardLockLocal(t.trips,'',t).ok,getUnifiedCompanyMetrics(t).readyToInvoiceVouchers.length];
  },[false,false,0]);
  await check('G-TOTAL','استبعاد الإيراد من شركة مختلفة',()=>{
    const t=fixture({isDraft:true},{clientInvoices:[{companyId:'OTHER',cargoValueNet:9999}]});return getUnifiedCompanyMetrics(t).grossRevenueExVat;
  },0);
  await check('G-PRICE','الأسعار غير القابلة للدفع',()=>[0,-50,'NaN',NaN,' ','1e3',true,'Infinity'].map(unitPrice=>lock({unitPrice}).ok),Array(8).fill(false));
  await check('G-ARPRICE','قبول سعر عربي صالح وتطابق المسارات',()=>{
    const t=fixture({unitPrice:'١٠٫٢٥'});return [plan(t).sumGross,getUnifiedCompanyMetrics(t).grossRevenueExVat];
  },[330.05,287]);
  await check('G-REVIEW','خلط صالح وغير صالح دون تغيير البيانات',()=>{
    const t=fixture();t.trips.push({...t.trips[0],id:'T-2',docNo:'777',canceled:true},{...t.trips[0],tenantId:'OTHER',id:'X'});
    const prior=JSON.stringify(t),result=plan(t);return [result.lines?.length,result.sumGross,JSON.stringify(t)===prior];
  },[1,330.05,true]);
  await check('D-MIX','تحويل وقود ملغى ووسيلة مجهولة ودفعة دخيلة',()=>{
    const d=fuel({method:'bank',amountSar:50},{amountSar:25},{method:'غير نقدي',amountSar:4},
      {method:'bank',isCancelled:true},{company_id:'OTHER'},{isDraft:true});
    return [d.bankSar,d.cashSar,d.unknownSar,d.totalPaidSar];
  },[50,25,4,79]);
  await check('D-MONEY','تجميع الإيصالات بالهللة مع الكسور العربية',()=>{
    const d=fuel({amountSar:'٨٩٫٥٠'},{amountSar:'89.50',method:'bank'});return [d.totalPaidSar,d.varianceSar,d.paidLiters];
  },[179,0,100]);
  await check('COMPANY1','اختيار معرّف غير موجود يعيد مؤشرات فارغة واضحة',()=>{
    const prev=[db.trips,db.profile];try{
      db.trips=fixture().trips;db.profile={name:'المنشأة المصطنعة'};
      const m=getUnifiedCompanyMetrics('QA-MISSING-COMPANY');
      return [m.tripsCount,m.grossRevenueExVat,m.readyToInvoiceCount,m.invoicesCount,
        m.companyName!=='المنشأة المصطنعة'&&(!m.companyName||m.invalidCompany===true)];
    }finally{[db.trips,db.profile]=prev}
  },[0,0,0,0,true]);
  await check('COMPANY2','عند غياب الاختيار تبقى الشركة النشطة',()=>{
    const prev=db.trips;try{db.trips=fixture().trips;return getUnifiedCompanyMetrics().tripsCount}finally{db.trips=prev}
  },1);
  await check('COMPANY3','إدخال فارغ صراحة أو رقم غير صالح لا يستدعي مؤشرات أخرى',()=>{
    const prev=db.trips;try{db.trips=fixture().trips;return [' ',0,999999].map(k=>getUnifiedCompanyMetrics(k).tripsCount)}finally{db.trips=prev}
  },[0,0,0]);
  await check('PAY9','قسطان ومجموع هللات دقيق',()=>{
    const advance=(id,n)=>({id,driverName:'ألف',amount:n,installmentPlan:{schedule:[{monthKey:'2026-12',amountSar:n,paid:false}]}});
    const tenant=fixture({},{employees:[{name:'ألف',baseSalary:'٢٬٠٠٠٫٠٢',transportAllowance:50}],
      driverAdvances:[advance('1','0.01'),advance('2','١٢٫٢١')]});
    const h=computePayrollSummary(tenant,'2026-12');return [h.totals.netPayable,h.totals.advancesDed,!!h.reviewRequired];
  },[2037.8,12.22,false]);
  await check('PAY10','خصم مبهم عند تطابق الأسماء يتطلب مراجعة دون تطبيقه',()=>{
    const t=fixture({},{employees:[{name:'س',baseSalary:1000},{name:'س',baseSalary:500}],
      driverAdvances:[{driverName:'س',amount:250,installmentPlan:{schedule:[{monthKey:'2026-12',amountSar:250,paid:false}]}}]});
    const h=computePayrollSummary(t,'2026-12');return [h.totals.netPayable,h.reviewRequired];
  },[1500,true]);
  await check('PAY11','صافي مدخل غير متوافق يظل للمراجعة',()=>{
    const r=pay({netSalary:990});return [r.netPayable,r.reviewRequired];
  },[750,true]);
  await check('PAY12','منع ترحيل قسط أكبر من أصل السلفة',()=>!!pay({},250,{},{amount:125}).reviewRequired,true);
  await check('PAY13','قيد متوازن وتحديث القسط مرة واحدة فقط',()=>{
    const t=fixture({},{employees:[{name:'أ',baseSalary:1000,transportAllowance:70}],
      driverAdvances:[{driverName:'أ',amount:250,installmentPlan:{schedule:[{monthKey:'2026-12',amountSar:250,paid:false}]}}]});
    const run=()=>window.__ZIMAM_MUTATION_ENGINE__.UniversalVoiceMutationPlanner.postMonthlyPayroll(t,{monthKey:'2026-12'});
    const a=run(), b=run(), lines=t.journalEntries;
    return [a.ok,b.duplicatePeriod,lines.find(x=>x.accountCode==='11020004')?.credit,
      lines.find(x=>x.accountCode==='11040001')?.credit,Math.round(lines.reduce((s,r)=>s+r.debit-r.credit,0)*100)===0,
      t.driverAdvances[0].deductedAmount,t.driverAdvances[0].remainingAmount,computePayrollSummary(t,'2026-12').totals.netPayable];
  },[true,true,820,250,true,250,0,820]);
  await check('PAY14','فشل قيد تجريبي يبقي القسط مستحقًا',()=>{
    const t=fixture({},{employees:[{name:'أ',baseSalary:1000}],
      driverAdvances:[{driverName:'أ',amount:250,installmentPlan:{schedule:[{monthKey:'2026-12',amountSar:250,paid:false}]}}]});
    const result=window.__ZIMAM_MUTATION_ENGINE__.UniversalVoiceMutationPlanner.postMonthlyPayroll(t,{monthKey:'2026-12'},{ledgerCascade:()=>({ok:false,msg:'توقف اختباري'})});
    return [result.ok,t.driverAdvances[0].installmentPlan.schedule[0].paid,t.journalEntries.length];
  },[false,false,0]);
  await check('PAY15','القيمة غير الصالحة تحجب المسير وتمنع قيدًا جزئيًا',()=>{
    const t=fixture({},{employees:[{name:'أ',baseSalary:1000},{name:'ب',baseSalary:'غير متاح'}]});
    const result=window.__ZIMAM_MUTATION_ENGINE__.UniversalVoiceMutationPlanner.postMonthlyPayroll(t,{monthKey:'2026-12'});
    return [result.ok,t.journalEntries.length];
  },[false,0]);

  await check('PAY16','اختيار الاستحقاق المحاسبي لا ينشئ حركة مصرف أو صندوق',()=>{
    const t=fixture({},{employees:[{name:'أ',baseSalary:1000}]});
    const r=window.__ZIMAM_MUTATION_ENGINE__.UniversalVoiceMutationPlanner.postMonthlyPayroll(t,{monthKey:'2026-12',settlementMode:'accrual'});
    return [r.ok,t.journalEntries.some(j=>['11010001','11020004'].includes(j.accountCode)),t.journalEntries.some(j=>j.accountCode==='22020001'&&j.credit>=1000)];
  },[true,false,true]);
  await check('PAY17','المسير البرمجي يحترم رقم قيد موجود',()=>{
    const t=fixture({},{employees:[{name:'أ',baseSalary:1000}],journalEntries:[{entryNo:1,debit:10,credit:0},{entryNo:1,credit:10,debit:0}]});
    const r=window.__ZIMAM_MUTATION_ENGINE__.UniversalVoiceMutationPlanner.postMonthlyPayroll(t,{monthKey:'2026-12'});
    return [r.ok,t.journalEntries.length,t.nextEntryNo];
  },[false,2,1]);
  await check('DIESEL-SCOPE','رفض اقتراح ديزل عندما لا توجد اللوحة إلا في شركة أخرى',()=>{
    const t=fixture({},{trucks:[{plateNo:'1234',tenantId:'OTHER'}]});
    const r=planVoicePosting('add_expense_or_diesel_by_voice',{recordType:'diesel',liters:10.5,plate:'1234'},t);
    return r.ok;
  },false);
  await check('DIESEL-RETRY','الملغى لا يحجب التعبئة الصحيحة والشركة الأخرى لا تكرر اللوحة',()=>{
    const t=fixture({},{trucks:[{plateNo:'1234'},{plateNo:'1234',tenantId:'OTHER'}],
      dieselPayments:[{date:'17/12/2026',cancelled:true,amountSar:18.80,station:'محطة وقود',truckCode:'1234'}]});
    const r=planVoicePosting('add_expense_or_diesel_by_voice',{recordType:'diesel',liters:10.5,plate:'1234'},t);
    return [r.ok,r.total];
  },[true,18.8]);
  await check('TOTAL-DISCOUNT','الإيراد المجمع بعد خصم مرحّل وتوزيع ضريبي موثق',()=>{
    const t=fixture({netQty:1,unitPrice:10.03,invoiceDiscountSar:.5,netRevenue:9.53,vatAmount:1.43,grossAmount:10.96,lockedByInvoiceNo:'I'});
    t.trips.push({...t.trips[0],id:'II',docNo:'00072'});const m=getUnifiedCompanyMetrics(t);
    return [m.grossRevenueExVat,m.totalVat15,m.grossRevenueWithVat,m.readyToInvoiceCount];
  },[19.06,2.86,21.92,0]);

  await check('PAY1','قسط الشهر الحالي فقط',()=>{const r=pay();return [r.advancesDed,r.netPayable]},[250,750]);
  await check('PAY2','لا تكرار للقسط المسدد',()=>pay({},250,{paid:true}).netPayable,1000);
  await check('PAY3','عدم سحب قسط الشهر المقبل',()=>pay({},250,{monthKey:'2027-01'}).netPayable,1000);
  await check('PAY4','مراجعة القسط فوق أجر الموظف',()=>{
    const r=pay({},1350);return [r.netPayable,r.advancesDed,r.reviewRequired,r.excessDeductionSar];
  },[0,1000,true,350]);
  await check('PAY5','تجاوز الخصومات بلا سلفة مجدولة',()=>{
    const r=pay({advancesAndDeductions:'١٬٢٥٠٫٠٠'},250,{paid:true});return [r.netPayable,r.reviewRequired];
  },[0,true]);
  await check('PAY6','لا خلط لهوية سائق له نفس الاسم',()=>pay({},500,{},{driverId:'D2'}).netPayable,1000);
  await check('PAY7','سلفة ملغاة أو أجنبية',()=>[pay({},500,{},{companyId:'B'}),pay({},500,{},{cancelled:true})].map(x=>x.netPayable),[1000,1000]);
  await check('PAY8','الحفاظ على التزام الدفع عند نقص الأجر',()=>{
    const t=fixture({},{employees:[{name:'ألف',baseSalary:100},{name:'باء',baseSalary:5000}],
      driverAdvances:[{driverName:'ألف',amount:150,installmentPlan:{schedule:[{monthKey:'2026-12',paid:false,amountSar:150}]}}]});
    const result=window.__ZIMAM_MUTATION_ENGINE__.UniversalVoiceMutationPlanner.postMonthlyPayroll(t,{monthKey:'2026-12'});
    return [result.ok,t.driverAdvances[0].installmentPlan.schedule[0].paid,t.journalEntries.length];
  },[false,false,0]);
  await check(73,'خصم عشري نصي في مُدد',()=>wps({basicSalary:2000,totalDeductions:'450.00',netSalary:'1550.00'}).split(',').slice(8,10),['450.00','1550.00']);
  await check('WPS1','ألوف وكسور محلية دون فقد هللة',()=>wps({basicSalary:'٣٬٠٠٠٫٥٠',housingAllowance:'1,000.50',
    tripBonuses:'٢٫٠٥',totalDeductions:'٤٥٠٫١٠',netSalary:'٣٬٥٥٢٫٩٥'}).split(',').slice(5,10),['3000.50','1000.50','2.05','450.10','3552.95']);
  await check('WPS2','حجب تجميع أو مبلغ غير صحيح قبل إخراج الملف',()=>{
    return ['١٬٠٠','1.001','NaN',Infinity,'نص'].map(n=>{
      try{wps({basicSalary:2000,totalDeductions:n});return false}catch(e){return !(e instanceof TypeError)&&/مبلغ|صالح|مراجع|استقطاع|خصم/.test(e.message)}
    });
  },[true,true,true,true,true]);
  await check('WPS3','منع تصدير صافي سالب أو مناقض للحساب',()=>{
    return [-1,999].map(netSalary=>{try{wps({basicSalary:1000,totalDeductions:100,netSalary});return false}catch{return true}});
  },[true,true]);
  await check('WPS4','تصدير القسط عبر واجهة التطبيق نفسها',()=>{
    const prev=[db.employees,db.driverAdvances];try{
      db.employees=[{name:'سائق',baseSalary:1000}];db.driverAdvances=[{driverName:'سائق',amount:200,
        installmentPlan:{schedule:[{monthKey:'2026-12',amountSar:200,paid:false}]}}];
      return window.__ZIMAM_OS_V17__.exportMudadCsv('2026-12').split('\r\n')[1].split(',').slice(8,10);
    }finally{[db.employees,db.driverAdvances]=prev}
  },['200.00','800.00']);
  await check('CSV1','وسوم اختبار نصية خاملة في CSV',()=>['=QA','+QA','-QA','@QA',' \t=QA'].map(name=>
    wps({name,basicSalary:1,netSalary:1}).split(',')[0]),["'=QA","'+QA","'-QA","'@QA","' \t=QA"]);
  await check('CSV2','اقتباس حقول نصية بفاصلة وعلامات اقتباس',()=>wps({name:'اسم, "اختبار"',basicSalary:1,netSalary:1}).startsWith('"اسم, ""اختبار"""'),true);
  await p.run(()=>{
    window.compareFile=async(data,name='q.csv',price=1234.56)=>{
      const loc={id:'QA',clientInvoices:[{invoiceNo:'QA-001',date:'01/12/2026',totalWithVat:price,remainingBalance:price,paidAmount:0,lifecycleStage:'POSTED'}]};
      const prior=JSON.stringify(loc);
      const read=await zimamReadQoyodFile(new File([data],name,{type:'text/csv'}),'QA');
      const r=zimamCompareQoyod(read,loc).rows[0];
      if(prior!==JSON.stringify(loc))throw Error('Ledger modified');
      return r;
    };
    window.qfile=(status='Unpaid',paid='0',due='1234.56')=>'id,reference,issueDate,total,status,paid,dueAmount\n42,QA-001,2026-12-01,١٬٢٣٤٫٥٦,'+[status,paid,due].join(',');
  });
  await check(67,'مبلغ قيود بالأرقام العربية',async()=>{const r=await compareFile(qfile());return [r.totalHalalas,r.status]},[123456,'unpaid']);
  await check(68,'مطابقة قيود بالهللة مع ثبات الدفتر',async()=>{const r=await compareFile(qfile());return [r.match,r.deltaHalalas]},['matched',0]);
  await check(69,'فرق هللة عن الإجمالي المحلي',async()=>{const r=await compareFile(qfile(),'q.csv',1234.55);return [r.match,r.deltaHalalas]},['difference',1]);
  await check(70,'سداد جزئي موثق يحتاج مراجعة',async()=>(await compareFile(qfile('partial','100','1134.56'))).match,'review');
  await check(71,'ذكر المدفوع والمتبقي المفقودين',async()=>{
    const r=await compareFile(qfile('partial','',''));return [r.match,/المدفوع/.test(r.label),/المتبقي/.test(r.label)];
  },['review',true,true]);
  await check(72,'تعطيل طلب قيود بلا بوابة',async()=>{
    const r=await window.__ZIMAM_QOYOD__.callQoyodRestEndpoint();return r.code||r.error||r.status;
  },'server_required');
  await check('Q1','قبول CSV بمرجع فريد دون رقم داخلي',async()=>{
    const row=await compareFile('reference,issueDate,total,status\nQA-001,2026-12-01,1234.56,Unpaid');
    return [row.match,row.reference,row.deltaHalalas];
  },['matched','QA-001',0]);
  await check('Q2','رفض مرجع مكرر بالأرقام العربية دون معرّف',async()=>{
    try{await compareFile('reference,issueDate,total,status\nQA-001,2026-12-01,1234.56,Unpaid\nQA-٠٠١,2026-12-01,1234.56,Unpaid');return false}
    catch(e){return /مكرر/.test(e.message)}
  },true);
  await check('Q3','تمييز المرجع عن رقم ربط قديم',async()=>{
    const snapshot=await zimamReadQoyodFile(new File(['reference\tissueDate\ttotal\tstatus\nQA-001\t2026-12-01\t1234.56\tunpaid'],'q.tsv'),'QA');
    const r=zimamCompareQoyod(snapshot,{id:'QA',clientInvoices:[{qoyodRemoteId:'1',invoiceNo:'OTHER',date:'01/12/2026',totalWithVat:1234.56}]});
    return [r.rows[0].match,r.rows[0].localHalalas];
  },['missing',null]);
  await check('Q4','سداد جزئي ينقصه المتبقي فقط',async()=>{
    const r=await compareFile(qfile('partial','10',''));return [r.match,/المتبقي/.test(r.label),/المدفوع/.test(r.label)];
  },['review',true,false]);
  await check('Q5','مرجع شركة أخرى مرفوض',async()=>{
    try{await compareFile('reference,issueDate,total,status,companyId\nQA-001,2026-12-01,1234.56,Unpaid,B');return false}
    catch(e){return /الشركة/.test(e.message)}
  },true);
  await check('Q6','المرجع لا يبرر قبول معرّف غير صحيح',async()=>{
    try{await compareFile('id,reference,issueDate,total,status\nx,QA-001,2026-12-01,1234.56,Unpaid');return false}
    catch(e){return /معر/.test(e.message)}
  },true);
  await p.run(()=>{
    window.invoiceDocument=(lines,discountSar=0,extra={})=>{
      const pkg=getV17Modules().zatcaP2.buildZatcaPhase2InvoicePackage({},{
        invoiceNo:'INV-TEST',lines,discountSar,...extra
      });
      if(!pkg.ok)throw Error('Stopped '+JSON.stringify(pkg.validation?.errors||pkg.msg||pkg.error));
      const xml=new DOMParser().parseFromString(pkg.xml,'application/xml');
      if(xml.querySelector('parsererror'))throw Error('Invalid XML');
      return xml;
    };
    window.xmlSummary=(...args)=>{
      const xml=invoiceDocument(...args);
      const amt=(node,key)=>Math.round(Number(node.getElementsByTagNameNS('*',key)[0].textContent)*100);
      const items=[...xml.getElementsByTagNameNS('*','InvoiceLine')];
      const total=k=>items.reduce((s,l)=>s+amt(l,k),0);
      return [items.length,total('LineExtensionAmount'),total('TaxAmount'),total('RoundingAmount'),
        amt(xml,'TaxAmount'),amt(xml,'TaxExclusiveAmount'),amt(xml,'PayableAmount')];
    };
  });
  await check('XML1','ضريبة سطرين بثلاث هللات لكل سطر',()=>xmlSummary([{netAmount:0.03},{netAmount:0.03}]),[2,6,1,7,1,6,7]);
  await check('XML2','تقريب نصف هللة عند 30 هللة',()=>xmlSummary([{qty:1,unitPrice:0.30}]),[1,30,5,35,5,30,35]);
  await test('XML3','مطابقة السطور وخصم المستند والضريبة والمستحق بالهللة','logic',async()=>{
    const data=await p.run(()=>{
      const root=invoiceDocument([{netAmount:10.03},{netAmount:10.03}],1).documentElement;
      // A descendant search can confuse the header with a line's TaxAmount.
      const all=(e,key)=>Array.from(e.children).filter(x=>x.localName===key);
      const one=(e,key)=>{
        const nodes=all(e,key);
        if(nodes.length!==1)throw Error('Expected one '+key+' under '+e.localName);
        return nodes[0];
      };
      const cents=(e,key)=>{
        const n=one(e,key);
        if(n.getAttribute('currencyID')!=='SAR'||!/^\d+\.\d{2}$/.test(n.textContent))throw Error('Bad amount '+key);
        return Number(n.textContent.replace('.',''));
      };
      const tax=one(root,'TaxTotal'),group=one(tax,'TaxSubtotal'),legal=one(root,'LegalMonetaryTotal');
      const allowance=one(root,'AllowanceCharge'),code=one(allowance,'TaxCategory');
      return {
        lines:all(root,'InvoiceLine').map(line=>{
          const t=one(line,'TaxTotal');
          return [cents(line,'LineExtensionAmount'),cents(t,'TaxAmount'),cents(t,'RoundingAmount')];
        }),
        indicator:one(allowance,'ChargeIndicator').textContent,discount:cents(allowance,'Amount'),
        category:one(code,'ID').textContent,rate:Number(one(code,'Percent').textContent),
        subtotal:cents(legal,'LineExtensionAmount'),allowances:cents(legal,'AllowanceTotalAmount'),
        taxable:cents(group,'TaxableAmount'),categoryTax:cents(group,'TaxAmount'),vat:cents(tax,'TaxAmount'),
        net:cents(legal,'TaxExclusiveAmount'),gross:cents(legal,'TaxInclusiveAmount'),due:cents(legal,'PayableAmount')
      };
    });
    // ZATCA XML v1.2 BR-KSA-51 is per line. BR-CO-10..17 apply the allowance
    // once at document level. No prepayment, surcharge or payable rounding here.
    function reconcile(v){
      assert.deepEqual([v.indicator,v.discount,v.category,v.rate],['false',100,'S',15]);
      assert.deepEqual(v.lines.map(l=>l[0]),[1003,1003]);
      for(const [net,tax,gross] of v.lines)assert.equal(gross,net+tax,'BR-KSA-51');
      const sum=i=>v.lines.reduce((s,l)=>s+l[i],0);
      assert.equal(v.subtotal,sum(0));
      assert.equal(v.allowances,v.discount);
      assert.equal(v.taxable,v.subtotal-v.allowances);
      assert.equal(v.net,v.taxable);
      assert.equal(v.categoryTax,Math.floor((v.taxable*15+50)/100));
      assert.equal(v.vat,v.categoryTax);
      assert.equal(sum(1),v.vat); // Zimam's cumulative allocation, independently checked against the category.
      assert.equal(v.gross,v.net+v.vat);
      assert.equal(v.due,v.gross);
      assert.deepEqual([v.lines.length,sum(0),sum(1),sum(2)-v.discount,v.vat,v.net,v.due],
        [2,2006,286,2192,286,1906,2192]);
    }
    reconcile(data);
    const offset=structuredClone(data);
    offset.lines[0][2]--;offset.lines[1][2]++; // Totals still match, individual lines do not.
    assert.throws(()=>reconcile(offset),/BR-KSA-51/);
    assert.throws(()=>reconcile({...data,due:data.due-data.discount}),assert.AssertionError);
    return data;
  });
  await check('XML4','عينة 137 سطرًا ومجموع مستقل',()=>xmlSummary(Array.from({length:137},()=>({unitPrice:0.07,qty:1}))),[137,959,144,1103,144,959,1103]);
  await check('XML5','رأس يناقض مجموع السطور يمنع إصدار الحزمة',()=>{
    try{xmlSummary([{netAmount:100}],0,{vatAmount:14.99,totalWithVat:114.99});return false}catch(e){return !/Invalid XML/.test(e.message)}
  },true);
  await check('XML6','مطابقة المخطط الصوتي مع XML',()=>{
    const t=fixture({netQty:1,unitPrice:0.03});t.trips.push({...t.trips[0],id:'T-2',docNo:'002'});
    const r=plan(t);return [r.sumVat,r.sumGross,xmlSummary(r.lines)];
  },[0.01,0.07,[2,6,1,7,1,6,7]]);
  await check('XML7','منع قيم سطر غير قابلة للحساب',()=>['غير محدد',Infinity,-1,0].map(unitPrice=>{
    try{xmlSummary([{unitPrice,qty:1}]);return false}catch(e){return !/Invalid XML/.test(e.message)}
  }),[true,true,true,true]);
  await test('FIN-ERR','عدم حدوث أخطاء عرض في الفحص المالي','logic',async()=>assert.deepEqual(p.errors,[]));
  await p.close();
  for(const [id,label] of [
    ['ONE','اقتراح وجهة لسند واحد لا يعتمد المعلّق ولا يعدّل شركة أخرى'],
    ['SKIP','استبعاد السند من الاختيار لا يعتمد السندات الأخرى'],
    ['STALE','تغيّر بيانات السند قبل تأكيد الاقتراح يبطل الإجراء'],
    ['EMPTY','غياب مصدر موثوق للوجهة لا يختلق مدينة ولا يعدّل السند']
  ])await test('G-FIX-'+id,label,'logic',async()=>{
    const page=await open({unit:true});
    try{
      const outcome=await page.run(id=>{
        const row={id:'T1',docNo:'001',source:'مصنع',client:'منشأة الاختبار',dest:'',unit:'طن',netQty:1,unitPrice:12,
          auditStatus:'approved',delivered:true,loadingDate:'16/12/2026',unloadingDate:'17/12/2026'};
        db.trips=id==='EMPTY'?[row]:[row,{...row,id:'T2',docNo:'002',auditStatus:'pending_audit'},
          {...row,id:'T3',docNo:'003',dest:'حائل'},{...row,id:'T4',companyId:'other',auditStatus:'pending_audit'}];
        db.contractRates=[];
        const staged=resolveInvoiceLockSmartly(db.trips,row.client);
        if(id==='STALE')row.dest='الرياض';
        const before=JSON.stringify(db.trips),others=JSON.stringify(db.trips.slice(1));
        const result=applyStagedInvoiceLockFix(id==='SKIP'?'exclude_and_issue':'assign_and_issue');
        return [!!staged.stagedResolution,db.trips[0].dest,JSON.stringify(db.trips.slice(1))===others,
          JSON.stringify(db.trips)===before,db.clientInvoices.length,db.journalEntries.length,!!result.ok,db.trips[0].fieldSources?.dest??null];
      },id);
      assert.deepEqual(outcome,[true,id==='ONE'?'حائل':id==='STALE'?'الرياض':'',true,id!=='ONE',0,0,['ONE','SKIP'].includes(id),id==='ONE'?'suggested':null]);
      assert.deepEqual(page.errors,[]);return outcome;
    }finally{await page.close()}
  });

};
