'use strict';
// node qa/sync-isolation.cjs [index.html]
// Isolated VM with synthetic companies, in-memory storage, HTTP and timer doubles.
const fs = require('node:fs'), vm = require('node:vm'), assert = require('node:assert/strict');
const file = process.argv[2] || 'index.html';
const html = fs.readFileSync(file, 'utf8');
function section(start, end) {
  const i = html.indexOf(start), j = html.indexOf(end, i + start.length);
  assert(i > -1 && j > i, start);
  return html.slice(i, j);
}
const source = new vm.Script([
  section('// ZIMAM-FINANCIAL-INPUTS-BEGIN','// ZIMAM-FINANCIAL-INPUTS-END'),
  section('      function saveAuthSession(', '      // ================= ZIMAM v15.0: ZimamCoreDB'),
  section('      function getRecKeyLocal(', '      function softDeleteRecordLocal('),
  section('      const V10_MERGE_COLS = ', '      function renderV10All('),
  ...['toAsciiDigits','zimamRiyadhDay','zimamDeliveryDay','normalizePlantNameAr','zimamLedgerGate','postingUnits','stripHeavyImagesFromTenant',
      'stripHeavyImagesForLocalStorageCopy','recordDheebanAction','planVoicePosting','persistVoicePosting'].map(
    name => section('      function ' + name + '(', '\n      }') + '\n      }'),
  ...(html.includes('function buildFleetPosting(') ? [section('      function buildFleetPosting(', '\n      }')+'\n      }'] : []),
  section('      async function executeDheebanToolCall(', '\n      }') + '\n      }'
].join('\n'));

const http = (body, ok=true) => ({ok, json:async () => body});
const reply = tenantData => http({ok:true,tenantData});
const clone = value => JSON.parse(JSON.stringify(value));
const make = id => ({
  id, companyCode:'C-'+id, name:'شركة '+id, syncConfig:{}, trips:[],
  employees:[{id:'E'+id, name:'موظف '+id}], journalEntries:[], trucks:[{plateNo:'0011'}]
});
function setup() {
  const a = make('A'), b = make('B');
  a.syncConfig.googleSheetWebAppUrl = 'https://sheet.invalid/A';
  const queued = new Set(), calls=[], cards=[], stores = new Map();
  const c = vm.createContext({
    saasStore:{activeTenantId:a.id, tenants:{A:a,B:b}, updatedAt:1}, db:a,
    zTraining:false, trainingId:"TRAINING-FLEET-300", z21ExternalChange:false, z21TrialActive:false, confirmedAssistantAction:Symbol('test-only'), activeTurnId:1, authSession:{role:'super_admin',userName:'اختبار'},
    cloudSyncTimer:null, location:{hostname:'example.github.io',protocol:'https:'},
    SAAS_STORE_KEY:'demo', SCHEMA_VERSION_KEY:'schema', SCHEMA_VERSION:'test',
    DEFAULT_DIESEL_PRICE_2026:1.79, nowDate:()=> '13/12/2026',
    setTimeout:fn=>{queued.add(fn);return fn;}, clearTimeout:fn=>queued.delete(fn),
    fetch:(url,opts)=>{calls.push([url, opts]);return Promise.resolve(reply({id:'A'}));},
    document:{getElementById:()=>null}, localStorage:{setItem:(k,v)=>stores.set(k,v)},
    writeIdbVault:async()=>{}, renderAll(){}, highlightDheebanAppIcon(){},
    buildProceduralActionButtonsHtml:()=>'', money:x=>Number(x).toFixed(2), esc:String,
    toast(){}, renderDheebanStageCard:(...values)=>cards.push(values)
  });
  source.runInContext(c);
  return {a,b,c,calls,cards,stores,
    swap(){c.db=b;c.saasStore.activeTenantId='B';},
    runTimers:()=>Promise.all([...queued].map(fn=>{queued.delete(fn);return fn();})),
    sync:()=>c.executeDheebanToolCall('sync_company_google_sheet_now',{},c.confirmedAssistantAction)};
}
const journal = entryNo => [
  {entryNo,date:'2026-11-30',accountCode:'53020006',debit:10,credit:0},
  {entryNo,date:'2026-11-30',accountCode:'11040004',debit:1.5,credit:0},
  {entryNo,date:'2026-11-30',accountCode:'11020004',debit:0,credit:11.5}
];
const tests = [];
const check=(title,fn)=>tests.push({title,fn});
check('التدريب يمنع جدولة الرفع ويرفض حفظ شركة غير تدريبية',async({c,calls,stores,runTimers})=>{
  c.zTraining=true;
  c.triggerBackgroundCloudSync();
  await runTimers();
  assert.equal(calls.length,0);
  assert.equal(c.saveDB(true),false);
  assert.equal(stores.size,0);
});
check('الاستضافة الخاصة دون إعداد مزامنة لا ترسل سجل الشركة تلقائياً', async ({c,a,calls})=>{
  a.syncConfig={};c.location.hostname='zimam.test';
  const result=await c.runLiveRecordSyncNow(true);
  assert.equal(result.direction,'local');assert.equal(calls.length,0);
});
check('عزل مؤقت الرفع عند التبديل لشركة بلا ربط', async ({c,swap,runTimers,calls})=>{
  c.triggerBackgroundCloudSync();swap();c.triggerBackgroundCloudSync();await runTimers();
  assert.equal(calls.length,0);
});
check('تبديل الرابط قبل انقضاء مهلة الرفع', async ({c,a,runTimers,calls})=>{
  c.triggerBackgroundCloudSync();a.syncConfig.googleSheetWebAppUrl='https://sheet.invalid/B';
  await runTimers();assert.equal(calls.length,0);
});
check('لقطة الرفع تطابق لحظة الحفظ', async ({c,a,runTimers,calls})=>{
  c.fetch=async (url,opts)=>{calls.push([url,opts]);return http({ok:true,tenantId:'A'});};
  c.triggerBackgroundCloudSync();a.employees[0].name='تعديل غير محفوظ';await runTimers();
  assert.equal(calls.length,1);
  const body=JSON.parse(calls[0][1].body);
  assert.equal(body.tenantId,'A');assert.equal(body.tenantData.employees[0].name,'موظف A');
  assert(a.lastCloudSyncConfirmedAt);
});
check('تبديل الشركة أثناء انتظار تأكيد الرفع', async ({c,swap,runTimers,a,b})=>{
  c.fetch=async ()=>{swap();return http({ok:true,tenantId:'A'});};
  c.triggerBackgroundCloudSync();await runTimers();
  assert(!b.lastCloudSyncConfirmedAt && !a.lastCloudSyncConfirmedAt);
});
check('رد متأخر للشركة السابقة بعد بدء السحب الصوتي', async ({c,swap,sync,b,stores,cards})=>{
  c.fetch=async ()=>{swap();return reply({id:'A',trips:[{id:'T1'}]});};
  await sync();assert.equal(b.trips.length,0);assert.equal(stores.size,0);assert.equal(cards.length,0);
});
check('رفض شركة مختلفة وهوية ناقصة ورد متضارب', async ({c,a})=>{
  for (const payload of [{id:'B'},{companyCode:'C-B'},{id:'A',companyCode:'C-B'},{}]) {
    c.fetch=async()=>reply({...payload,trips:[{id:'T1'}]});
    await c.runLiveRecordSyncNow();assert.equal(a.trips.length,0);
  }
});
check('يتقدم آخر طلب عند وصول الردود بعكس ترتيبها', async ({c,a})=>{
  let release;
  c.fetch=()=>new Promise(resolve=>{release=resolve;});
  const late=c.runLiveRecordSyncNow(true);
  c.fetch=async()=>reply({id:'A',trips:[{id:'new'}]});
  await c.runLiveRecordSyncNow();
  release(reply({id:'A',trips:[{id:'stale'}]}));await late;
  assert.deepEqual(clone(a.trips),[{id:'new'}]);
});
check('إيقاف السحب عند حفظ تعديل محلي أثناء الانتظار', async ({c,a})=>{
  c.fetch=async()=>{c.saasStore.updatedAt++;return reply({id:'A',trips:[{id:'stale'}]});};
  await c.runLiveRecordSyncNow();assert.equal(a.trips.length,0);
});
check('قيد مصروف صوتي يبقى كاملاً بعد سحب جزئي ثم قراءة الحفظ', async ({c,a,stores})=>{
  const out=await c.executeDheebanToolCall('add_expense_or_diesel_by_voice',{recordType:'expense',plate:'0011',amountSar:'11.50'},c.confirmedAssistantAction);
  assert.equal(out.ok,true);assert.equal(a.journalEntries.length,3);
  const expected=JSON.parse(stores.get('demo')).tenants.A.journalEntries;
  assert.equal(expected.length,3);
  c.fetch=async()=>reply({id:'A',trips:[{id:'T1'}]});
  await c.runLiveRecordSyncNow();
  const saved=JSON.parse(stores.get('demo')).tenants.A;
  assert.deepEqual(saved.journalEntries,expected);assert.equal(saved.trips.length,1);
});
check('ضم قيد كامل مرة واحدة مع حفظ ترتيب أسطر القيد السابق', ({c,a})=>{
  a.journalEntries=journal(11);
  const delta={id:'A',journalEntries:[...journal(11).reverse(),...journal(12)]};
  assert.equal(c.mergeTenantRecordsLocal(delta),true);
  assert.equal(c.mergeTenantRecordsLocal(delta),false);
  assert.deepEqual(clone(a.journalEntries),[...journal(11),...journal(12)]);
});
check('رفض القيد الناقص أو المتعارض أو المقفل قبل تغيير أي جدول', ({c,a})=>{
  a.journalEntries=journal(11);
  for (const rows of [journal(12).slice(0,2),journal(11).map(r=>({...r,statement:'تعارض'})),journal(12)]) {
    if (rows.length===3 && rows[0].entryNo===12) a.dailyJournals={'2026-11-30':{closed:true}};
    const before=clone(a);
    c.mergeTenantRecordsLocal({id:'A',trips:[{id:'T1'}],journalEntries:rows});
    assert.deepEqual(clone(a),before);
  }
});
check('صيانة صفوف محلية متكررة وعديمة المعرّف مع تحديث مستقل', ({c,a})=>{
  a.trips=[{id:'T',name:'أ'},{id:'T',name:'ب'},{name:'ج'}];
  c.mergeTenantRecordsLocal({id:'A',trips:[{id:'X'}]});
  assert.deepEqual(clone(a.trips),[{id:'T',name:'أ'},{id:'T',name:'ب'},{name:'ج'},{id:'X'}]);
});
check('رفض حذف بعيد يتعارض مع سجل محلي نشط', ({c,a})=>{
  const before=clone(a);
  c.mergeTenantRecordsLocal({id:'A',softDeletedRecords:[{collection:'employees',recordKey:'EA'}]});
  assert.deepEqual(clone(a),before);
});
check('استرجاع الجداول عند فشل الحفظ المحلي بعد السحب', async ({c,a,sync})=>{
  const before=clone(a);
  c.fetch=async()=>reply({id:'A',trips:[{id:'T1'}]});
  c.localStorage.setItem=()=>{throw Error('quota');};
  const out=await sync();
  assert.equal(out.ok,false);assert.deepEqual(clone(a),before);
});
check('لا إعلان نجاح صوتي عند خطأ الشبكة أو رفض الخدمة أو غياب البيانات', async ({c,sync})=>{
  for (const fn of [()=>http({},false),()=>{throw Error('offline');},()=>http({ok:false,tenantData:{id:'A'}}),()=>http({ok:true})]) {
    c.fetch=fn;
    const out=await sync();
    assert.equal(out.ok,false);assert.equal(out.googleSheetSynced,false);
  }
});
check('نجاح السحب لا يثبت رفع تعديلات إلى جداول جوجل', async ({sync,calls})=>{
  const out=await sync();
  assert.equal(out.ok,true);assert.equal(out.direction,'pull');
  assert.match(out.spokenReply,/استلام/);assert.doesNotMatch(out.spokenReply,/تم ترحيل/);
  assert.equal(calls.length,1);assert.match(calls[0][0],/tenantId=A/);
});
(async()=>{
  let count=0;
  for (const {title,fn} of tests) {
    try {await fn(setup());count++;console.log('PASS',title);}
    catch(err) {console.error('FAIL',title,err.message.slice(0,160));}
  }
  console.log(count+'/'+tests.length,file);
  if (count!==tests.length) process.exitCode=1;
})().catch(error=>{console.error(error);process.exitCode=1;});
