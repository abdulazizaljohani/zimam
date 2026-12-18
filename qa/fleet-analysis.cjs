'use strict';
// node qa/fleet-analysis.cjs [index.html] — in-memory fixtures, no browser, keys or network.
const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const src = fs.readFileSync(process.argv[2] || 'index.html','utf8');
const shared = src.split('// ZIMAM-FINANCIAL-INPUTS-BEGIN')[1].split('// ZIMAM-FINANCIAL-INPUTS-END')[0];
const code = shared + src.split('// ZIMAM-FLEET-ANALYTICS-BEGIN')[1]?.split('// ZIMAM-FLEET-ANALYTICS-END')[0];
assert(code && src.includes('// ZIMAM-FLEET-ANALYTICS-END'), 'fleet analytics module is missing');
const {analyze,plateKey,day} = vm.runInNewContext('"use strict";\n'+code+'\nzimamFleetAnalytics');
const t = '2026-12-13T11:00:00Z', now=Date.parse(t);
const gps = extras => ({plate:'٠١٢٣',observedAt:t,...extras});
const bill = extras => ({truckCode:'0123',date:'١٣/١٢/٢٠٢٦',liters:42,...extras});
const row = (extra={},db={})=>analyze([gps(extra)],db,now).rows[0];
const check = (label,test) => {test(); console.log('PASS',label);};
check('حفظ ترتيب الحروف والأصفار دون مطابقة الأرقام وحدها',()=>{
  assert.equal(plateKey('أ ب ز-۰۱۲۳'),plateKey('ا ب ز ٠١٢٣'));
  assert.equal(plateKey('ABC-١٢٣'),plateKey('abc 123'));
  assert.notEqual(plateKey('أ ب ز 0123'),plateKey('أ ز ب 0123'));
  assert.notEqual(plateKey('0123'),plateKey('123'));
  assert.notEqual(plateKey('ABC123'),plateKey('123'));
  for (const x of ['عام','<123>','',null,'غير معروف','AB|CD','x'.repeat(41)]) assert.equal(plateKey(x),'');
});
check('حدود اليوم في الرياض، وتواريخ باطلة ووقت محلي غامض وانحراف الساعة',()=>{
  assert.equal(day(Date.parse('2026-12-31T21:00:00Z')),'2027-01-01');
  assert.equal(day(Date.parse('2026-12-31T20:59:59.999Z')),'2026-12-31');
  const invalid=['2026-02-29T00:00:00Z','2026-02-30T03:04:05+03:00','2026-12-01','2026-12-12T23:00:00',
    '2026-12-12T23:00:00+35:00','2026-12-12T24:00:00Z','2026-12-13T11:05:01Z',undefined];
  assert.equal(analyze(invalid.map(observedAt=>gps({observedAt})),{},now).rejected,invalid.length);
  assert.equal(row({observedAt:'2026-12-13T14:05:00+03:00'}).ageMinutes,0);
  assert.throws(()=>analyze([],{},NaN));
});
check('الغياب ليس صفراً، ولا يحدد السكون حالة المحرك',()=>{
  const full=analyze([gps({speedKph:0})],{},now);
  const r=full.rows[0];
  for (const k of ['consumedLiters','fuelLiters','billedLiters','tankPct','distanceKm','utilizationPct','idleHrs','deltaLiters']) assert.equal(r[k],null,k);
  assert.equal(r.status,'unknown');
  assert.equal(full.totals.consumedLiters,null);
  assert.equal(full.totals.consumedCount,0);
  assert.equal(row({engineOn:true}).status,'unknown');
  assert.equal(row({speedKph:0,engineOn:true}).status,'idle');
  assert.equal(row({engineOn:false}).status,'parked');
  assert.equal(row({speedKph:14,engineOn:false}).status,'unknown');
  assert.equal(row({speedKph:14}).status,'moving');
});
check('العداد والوقود المتبقي والمستهلك والمشتريات مقادير مستقلة',()=>{
  const x=row({odometerKm:'١٢٣٬٤٥٦',distanceKm:'۱۲۵٫۵',engineHrs:8,idleHrs:2,
    consumedLiters:'٢٥٫١',fuelLiters:25,tankCapacityLiters:250},
    {dieselPayments:[bill({liters:'٣٦٫٢٥'})],workSystem:{dieselPrice:'١٫٧٩'}});
  assert.equal(x.odometerKm,123456);
  assert.equal(x.tankPct,10);
  assert.equal(x.litersPer100Km,20);
  assert.equal(x.billedLiters,36.25);
  assert.equal(x.deltaLiters,11.15);
  assert.equal(x.estimatedCostSar,44.93);
  assert.equal(x.utilizationPct,75);
  assert.equal(x.comparisonScope,'day');
  assert(x.alerts.some(a=>a.includes('الخزان')) && x.alerts.some(a=>a.includes('الضاغط')));
  const y=row({fuelLiters:100,distanceKm:20});
  assert.equal(y.consumedLiters,null);
  assert.equal(y.tankPct,null);
  assert.equal(y.litersPer100Km,null);
  assert.equal(y.estimatedCostSar,null);
});
check('سلامة القيم الصفرية وإسقاط القراءات غير الصالحة',()=>{
  const y=row({lat:0,lng:0,fuelLiters:0,tankCapacityLiters:300,distanceKm:0,consumedLiters:0,idleHrs:0,engineHrs:0});
  assert.equal(y.lat,0);assert.equal(y.lng,0);assert.equal(y.tankPct,0);
  assert.equal(y.consumedLiters,0);assert.equal(y.litersPer100Km,null);assert.equal(y.utilizationPct,null);
  const x=row({lat:16,lng:181,fuelLiters:301,tankCapacityLiters:300,speedKph:Infinity,distanceKm:-5,
    idleHrs:5,engineHrs:2,consumedLiters:'5 liters',stationaryDropLiters:'1,2,3',isLoaded:'false',engineOn:'true'});
  for(const k of ['lat','lng','fuelLiters','tankPct','speedKph','distanceKm','idleHrs','consumedLiters','stationaryDropLiters','isLoaded','engineOn']) assert.equal(x[k],null,k);
  assert(x.invalid && x.alerts.length);
});
check('عكس ترتيب اللقطات وتكرارها لا يضاعف المسافة أو اللترات',()=>{
  const shots=[
    gps({plate:'0123',distanceKm:15,consumedLiters:7}),
    gps({observedAt:'2026-12-13T13:59:00+03:00',distanceKm:13,consumedLiters:6}),
    gps({observedAt:'2026-12-13T14:00:00+03:00',distanceKm:'١٥',consumedLiters:'٧'}),
    gps({plate:'AB4',distanceKm:4}),gps({plate:'AB5',distanceKm:0,consumedLiters:0})];
  const x=analyze(shots,{},now);
  assert.deepEqual(x,analyze([...shots].reverse(),{},now));
  assert.equal(x.totals.vehicles,3);
  assert.equal(x.duplicates,2);
  assert.equal(x.totals.distanceKm,19);
  assert.equal(x.totals.consumedLiters,7);
  assert.equal(x.totals.consumedCount,2);
  assert.equal(x.totals.distanceCount,3);
});
check('حجب القيم المتعارضة حتى ترد قراءة أحدث',()=>{
  const shots=[gps({distanceKm:1}),gps({distanceKm:9})];
  const x=analyze(shots,{dieselPayments:[bill()]},now);
  assert.equal(x.conflicts,1);assert.equal(x.rows[0].status,'conflict');
  assert.equal(x.totals.distanceKm,null);assert.equal(x.rows[0].billedLiters,null);
  assert.deepEqual(x,analyze([...shots].reverse(),{dieselPayments:[bill()]},now));
  const settled=analyze([...shots,gps({observedAt:'2026-12-13T11:00:01Z',distanceKm:10})],{},now+1000);
  assert.equal(settled.conflicts,0);assert.equal(settled.totals.distanceKm,10);
});
check('فصل حالة الاتصال عن مجاميع اليوم',()=>{
  const x=analyze([gps({plate:'A1',observedAt:'2026-12-13T10:45:00Z',speedKph:20,distanceKm:5}),
    gps({plate:'A2',observedAt:'2026-12-13T10:44:59Z',speedKph:20,distanceKm:4}),
    gps({plate:'A3',observedAt:'2026-12-12T20:59:59Z',speedKph:20,distanceKm:35})],{},now);
  assert.equal(x.totals.stale,2);
  assert.equal(x.totals.moving,1);
  assert.equal(x.totals.distanceKm,9);
  assert.equal(x.totals.distanceCount,2);
});
check('مطابقة توقيت الرياض واستبعاد التعبئات اللاحقة',()=>{
  const p=[bill({date:'2026-12-12T21:00:00Z',liters:3}),bill({date:'2026-12-12T20:59:59Z'}),
    bill({date:'2026-12-13T11:00:01Z'}),bill({timestamp:'2026-12-13T14:00:01+03:00'}),
    bill({date:'2026-12-13T14:00:00+03:00',liters:4}),bill({date:'2026-02-30'}),bill({date:''})];
  const y=row({consumedLiters:10},{dieselPayments:p});
  assert.equal(y.billedLiters,7);assert.equal(y.deltaLiters,-3);
  assert.equal(y.comparisonScope,'throughObservation');
});
check('التعبئة التقديرية أو المبلغ المجرد لا يقارن بحساس الاستهلاك',()=>{
  for (const record of [bill({estimatedLiters:true}),bill({liters:undefined,amountSar:75,pricePerLiter:1.79})]){
    const y=row({consumedLiters:10},{dieselPayments:[record,bill({id:'x',liters:6})]});
    assert.equal(y.billedLiters,null);assert.equal(y.deltaLiters,null);assert(y.alerts.length);
  }
});
check('استبعاد الملغي والمحذوف والمعكوس من السجل ونسخته المتزامنة',()=>{
  const retired=[{isDraft:true},{_deleted:true},{is_deleted:true},{status:'ملغاة'},{lifecycleStage:'CANCELLED_BY_CN'},
    {status:'معكوس رقابياً'},{cancelledAt:t},{reversed:true},{status:'VOIDED'}].map((flags,i)=>bill({...flags,id:'f'+i}));
  const y=row({consumedLiters:10},{dieselPayments:[...retired,bill({entryNo:7}),bill({id:'d'}),bill({id:'x',liters:9})],
    dieselLogs:[bill({id:'f0'})],deletedTombstones:[{recordId:'d',table:'dieselPayments'}],
    journalEntries:[{entryNo:'٧',status:'معكوس رقابياً'}]});
  assert.equal(y.billedLiters,9);assert.equal(y.deltaLiters,-1);
});
check('التكرار والاختلاف بين دفتري الديزل',()=>{
  const x=row({consumedLiters:10},{dieselPayments:[bill({id:'a',entryNo:7}),bill({id:'b'})],
    dieselLogs:[bill({id:'remote',entryNo:'٧'}),bill({id:'b'})]});
  assert.equal(x.billedLiters,84);
  const y=row({},{dieselPayments:[bill({id:'b'})],dieselLogs:[bill({id:'b',liters:88})]});
  assert(y.billingConflict);assert.equal(y.billedLiters,null);
  const z=row({},{dieselPayments:[bill()],dieselLogs:[bill()]});
  assert(z.billingConflict);assert.equal(z.billedLiters,null);
});
check('رمز المركبة يكفي حين يطابق شاحنة واحدة فقط',()=>{
  const truck={plateNo:'0123',code:'TR-17'};
  const db={trucks:[truck],dieselPayments:[bill({truckCode:'tr17'})]};
  const x=analyze([gps({plate:'TR17'}),gps({plate:'0123'})],db,now);
  assert.equal(x.totals.vehicles,1);assert.equal(x.totals.billedLiters,42);assert(x.rows[0].registered);
  const y=row({},{...db,trucks:[truck,{plateNo:'0123',code:'xx'}]});
  assert(y.billingConflict);assert(!y.registered);assert.equal(y.billedLiters,null);
});
check('احتساب السندات المسلمة المعتمدة دون إنشاء تسليم أو طلب ديزل',()=>{
  const trip={plateNo:'0123',source:'أ',docNo:'A1',auditStatus:'approved',delivered:true,loadingDate:'12/12/2026',unloadingDate:'13/12/2026',dieselLiters:90};
  const trips=[trip,{...trip},{...trip,source:'ب'},{...trip,status:'ملغاة',docNo:'A2'},{...trip,docNo:'A3',delivered:false},
    {...trip,docNo:'A4',loadingDate:'14/12/2026'},{...trip,isDraft:true,docNo:'A5'},{...trip,docNo:'WB-9288-123'}];
  const x=row({distanceKm:50,consumedLiters:8},{trips});
  assert.equal(x.tripCount,2);assert.equal(x.billedLiters,null);assert.equal(x.deltaLiters,null);
});
check('عزل الشركة وعدم نقل الحقول الزائدة أو تعديل المصدر',()=>{
  const db={id:'A',trucks:[{plateNo:'0123',odometerKm:10}],dieselPayments:[bill({tenantId:'B'}),bill({companyId:'A',liters:9})],
    trips:[{plateNo:'0123',loadingDate:'13/12/2026'}],journalEntries:[]};
  const data=[gps({plate:'0123',tenantId:'A',odometerKm:30,distanceKm:50,secret:'hidden'}),gps({companyId:'B',plate:'0001'})];
  const deepFreeze=obj=>{for (const c of Object.values(obj)) if (c && typeof c==='object') deepFreeze(c);return Object.freeze(obj);};
  const snapshot=JSON.stringify([db,data]);const x=analyze(deepFreeze(data),deepFreeze(db),now);
  assert.equal(x.rows.length,1);assert.equal(x.rejected,1);assert.equal(x.totals.billedLiters,9);
  assert(!JSON.stringify(x).includes('hidden'));assert.equal(JSON.stringify([db,data]),snapshot);
});
check('هبوط المستوى إشارة فنية لا تنشئ عجزًا أو قيدًا ماليًا',()=>{
  const x=row({distanceKm:100,consumedLiters:50,stationaryDropLiters:35},{dieselPayments:[bill({liters:70})]});
  assert.equal(x.deltaLiters,20);
  assert(x.alerts.some(s=>s.includes('هبوط')));
  assert(!/سرقة|تلاعب|خصم|lossSar|chargedToDriver/.test(JSON.stringify(x)));
});
check('معرّفات المستأجر المتعارضة والحساسات غير المتسقة',()=>{
  const x=analyze([gps({companyId:'A',company_id:'B'}),gps({tenant_id:'B'}),gps({tenantId:'A',engineHrs:2,compressorHrs:3})],
    {id:'A',dieselLogs:[bill({company_id:'B'})]},now);
  assert.equal(x.rejected,2);assert.equal(x.rows[0].billedLiters,null);assert.equal(x.rows[0].compressorHrs,null);
  assert(x.rows[0].invalid);
});
check('ألف شاحنة بقراءات متكررة وحساب تغطية البيانات',()=>{
  const trucks=Array.from({length:1000},(_,i)=>({plateNo:'T-'+i,code:'F-'+i}));
  const readings=trucks.map((k,i)=>gps({plate:k.plateNo,distanceKm:i,consumedLiters:i%2?1:null}));
  const dieselPayments=trucks.map((k,i)=>bill({truckCode:k.code,id:String(i),liters:1.125}));
  const x=analyze([...readings,...readings],{trucks,dieselPayments},now);
  assert.equal(x.duplicates,1000);assert.equal(x.totals.vehicles,1000);
  assert.equal(x.totals.distanceKm,499500);assert.equal(x.totals.consumedCount,500);
  assert.equal(x.totals.consumedLiters,500);assert.equal(x.totals.billedLiters,1125);
});
