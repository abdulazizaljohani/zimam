'use strict';
// Uses ONLY generated in-memory stores. Never point these checks at a browser profile.
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const file=process.argv[2]||'index.html',src=fs.readFileSync(file,'utf8');
assert.equal(src,fs.readFileSync('docs/index.html','utf8'));
for(const m of src.matchAll(/<script([^>]*)>([\s\S]*?)<\/script>/gi))if(!m[1].includes('text/plain'))new vm.Script(m[2]);
const mock=new Map();
const c={window:{},console,TextEncoder,Date,Intl,SCHEMA_VERSION:'18.0.0',SCHEMA_VERSION_KEY:'schema',SAAS_STORE_KEY:'store',PREV_SAAS_STORE_KEY:'previous',LEGACY_STORE_KEY:'legacy',CLOUD_SYNC_URL_KEY:'sync',AUTH_SESSION_STORAGE_KEY:'auth',DEFAULT_DIESEL_PRICE_2026:1.79,writeIdbVault:()=>{},localStorage:{getItem:k=>mock.get(k)??null,setItem:(k,v)=>mock.set(k,String(v)),removeItem:k=>mock.delete(k)},toAsciiDigits:x=>String(x??'').replace(/[٠-٩]/g,v=>'٠١٢٣٤٥٦٧٨٩'.indexOf(v)),money:v=>Number(v).toFixed(2),toNum:v=>Number(v)||0,nowDate:()=> '13/12/2026'};
vm.createContext(c);
vm.runInContext(src.split('// ZIMAM-FINANCIAL-INPUTS-BEGIN')[1].split('// ZIMAM-FINANCIAL-INPUTS-END')[0],c);
function load(name,pad='      '){
 const i=src.indexOf(pad+'function '+name+'(');assert(i>=0,name);
 const end=src.indexOf('\n'+pad+'}',i)+2+pad.length;
 vm.runInContext(src.slice(i,end),c,{filename:name+'.js'});
}
for(const n of ['z21DeskAccess','z21DeskSample','z21Amount','z21DeskQuery','zimamRiyadhDay','zimamDeliveryDay','normalizePlantNameAr','zimamLedgerGate','zimamLedgerSnapshot','zimamApprovedTrip','zimamDailyTrips','zimamFuelEstimate','computeDieselRec','computeTrialBalanceAndIncomeStatementLocal','computePayrollSummary','normalizeArabicLogisticsEntity','cleanClient','computeClientStmt','getCleanSeed','createSecondaryBranchSeed','normalizeDB','normalizeDdMmYyyy','isGarbageXmlOrBinaryString','purgeXmlGarbageFromTenantLocal','deduplicateCompanyEntitiesAndContracts','loadSaasStore','loadAuthSession','getDefaultOwnerSession','getV17Modules','parseAnyDateMsLocal'])load(n);
for(const n of ['_ldgRound2','_ldgComputeAccountMap','computeOwnerCashVsProfitBridge'])load(n,'');
const a=src.indexOf('const ACCOUNT_CODES = {');
vm.runInContext(src.slice(a,src.indexOf('\n};',a)+3)+'\nconst ZIMAM_CHART_OF_ACCOUNTS=[];globalThis.__ZIMAM_LEDGER__={computeOwnerCashVsProfitBridge};',c);
const form=src.slice(src.indexOf('// ZIMAM LOCAL DESK v21.1 BEGIN'),src.indexOf('// ZIMAM LOCAL DESK v21.1 END'));
assert(!/\b(?:localStorage|indexedDB|saveDB|fetch|XMLHttpRequest|WebSocket|sendBeacon|issueDriverAdvanceLocal|commitVerifiedAttendance|processDheebanUserCommand|postBalancedV10Local)\b/.test(form));
assert.match(form,/scope\.sample\|\|!current/);
assert.match(src,/if \(!\/\^zimam-os-v\/i\.test\(k\)\) return;/);
assert.match(src,/reg\.scope === new URL\('\.\/', location\.href\)\.href/);
assert.match(src,/ks\.filter\(k => \/\^zimam-os-v\/i/);
const day='2026-12-13',sample=c.z21DeskSample(day),same=JSON.stringify(sample);
const q=(text,t=sample)=>c.z21DeskQuery(t,text,day);
assert.equal(q('ملخص اليوم').items[0][1],2);
assert.equal(q('ملخص اليوم').items[1][1],'4,960 ر.س');
assert.equal(q('فرق الديزل').items[3][1],'19 لتر');
assert.equal(q('فرق الديزل',{...sample,dieselPayments:[]}).items[3][1],'غير محسوم');
assert.equal(q('كم الربح').items[2][1],'4,684.09 ر.س');
assert.equal(q('كم الربح').items[3][1],'724.09 ر.س');
assert.equal(q('الموظفين').items[5][1],'7,390 ر.س');
assert.equal(q('كشف حساب المسار التجريبي').items[2][1],'4,704 ر.س');
assert.throws(()=>q('كشف حساب المسار'));
assert.equal(q('افتح السند ١٨٤١').items[2][1],'2,400 ر.س');
assert.throws(()=>q('افتح السند ١٨٤١',{...sample,trips:[...sample.trips,{docNo:'XT-1841'}]}),/أكثر/);
assert.equal(q('جهز سلفة لسالم ٣٠٠ ريال').draft.amount,300);
assert.throws(()=>q('لا تسجل سلفة لسالم ٣٠٠ ريال'));
assert.throws(()=>q('سجل سلفة لسالم ٣٠٠ ريال',{...sample,dailyJournals:{[day]:{closed:true}}}),/مقفل/);
assert.throws(()=>q('سجل سلفة لسالم ٣٠٠ ريال',{...sample,drivers:[{name:'سالم'},{name:'سالم'}]}));
assert.throws(()=>q('سجل سلفة لسالم ٣٠٠ ريال',{...sample,driverAdvances:[{date:day,driverName:'سالم',amount:300}]}),/مماثلة/);
assert.equal(q('كم الربح',{...sample,journalEntries:sample.journalEntries.slice(1)}).title,'أوقف المراجعة');
assert.equal(JSON.stringify(sample),same);
for(const role of ['driver','staff','client','focused_accountant','unknown'])assert(!c.z21DeskAccess({role},{id:'a'},'a'));
assert(!c.z21DeskAccess({role:'company_admin',tenantId:'b'},{id:'a'},'a'));
assert(!c.z21DeskAccess({role:'company_admin',tenantId:'a',allowedStations:['board']},{id:'a'},'a'));
assert(!c.z21DeskAccess({role:'super_admin',focusedAccountant:true},{id:'a'},'a'));
assert(c.z21DeskAccess({role:'super_admin'},{id:'a'},'a'));
assert(c.z21DeskAccess({role:'company_admin',tenantId:'a'},{id:'a'},'a'));
console.log('PASS: syntax, guarded access, demo isolation, customer match, actor, duplicate and day locks, payroll, receipts, diesel and balance.');
mock.set('legacy','persist-v45');mock.set('previous',JSON.stringify({activeTenantId:'older',tenants:{older:{trips:[{docNo:'old-1'}]}}}));
mock.set('vault','opaque-test-string');mock.set('auth',JSON.stringify({role:'company_admin',tenantId:'tenant_zimam_01'}));
const before=new Map(mock);c.saasStore=c.loadSaasStore();
for(const [k,v] of before)assert.equal(mock.get(k),v,k);
let client=c.saasStore.tenants.tenant_zimam_01;
client.profile.name='شركة تجريبية';client.clientOpeningBalances={z:{clientName:'المسار',date:day,amount:550}};
client.employees=[{name:'سالم',baseSalary:3500}];client.dailyJournals={[day]:{closed:true}};
client.journalEntries=sample.journalEntries;client.opaqueExtension={state:'kept'};client.unknownField='sentinel';
mock.set('store',JSON.stringify(c.saasStore));const frozen=new Map(mock);
for(const version of ['6.1','9.0','18.0.0','21.0.0']){
 mock.set('schema',version);c.saasStore=c.loadSaasStore();const who=c.loadAuthSession();
 assert.equal(c.db.profile.name,'شركة تجريبية');assert.equal(c.db.unknownField,'sentinel');
 assert.equal(c.db.opaqueExtension.state,'kept');
 assert(c.z21DeskAccess(who,c.db,c.saasStore.activeTenantId));
 assert.equal(q('كشف حساب المسار',c.db).items[2][1],'550 ر.س');assert.equal(q('الموظفين',c.db).items[5][1],'3,500 ر.س');
 assert.equal(q('كم الربح',c.db).items[2][1],'4,684.09 ر.س');
 assert.throws(()=>q('سجل سلفة لسالم ٣٠٠ ريال',c.db),/مقفل/);
 for(const [k,v] of frozen)if(k!=='schema')assert.equal(mock.get(k),v,k);
}
console.log('PASS: old v4.5/v5 stores retained verbatim; simulated existing local workspace reopened under v6.1/v9/v18/v21 with original profile, role, payroll, balances, opaque fields and locks intact.');

// Drive the same entry point used by the original microphone and keyboard with no storage or external requests.
assert.doesNotMatch(src,/z21dock|z21desk|mountZ21Desk|z21open|z21demo/);
assert.match(src,/aria-label="المساعد — اضغط للتحدث مباشرة"/);
assert.match(src,/<title>زِمام \|/);
assert.equal((src.match(/id="dheeban-text-in"/g)||[]).length,1);
assert.equal((src.match(/id="dheeban-emblem-wrap"/g)||[]).length,1);
assert.equal((src.match(/id="zimam-single-upload-btn"/g)||[]).length,1);
assert(src.split('\n').filter(line=>line.includes('ذيبان')).every(line=>line.includes('.replace(/')));
let shown='',buttons=[],heard='',transfers=0;
const input={value:'',addEventListener(){}};
const controls={isConnected:true,getClientRects:()=>[{}],append(b){buttons.push(b)}};
const beforeReview=JSON.stringify(c.db);
Object.assign(c,{
 authSession:{role:'company_admin',tenantId:c.db.id},dheebanIsListening:false,activeTurnId:0,awnVoiceVolumePct:80,
 document:{getElementById:id=>id==='z21links'?controls:id==='dheeban-text-in'?input:null,createElement:()=>({}),addEventListener(){}},
 window:{addEventListener(){},speechSynthesis:{cancel(){},getVoices:()=>[{lang:'ar-SA',localService:true}],speak:u=>{heard=u.text}},SpeechSynthesisUtterance:class{constructor(s){this.text=s}}},
 getVoiceEngine:()=> 'instant',clearPeekingIdleRetreatTimer(){},setAwnSpotlightActive(){},setWorkspaceControlState(){},bargeInStopDheebanAudio(){},
 updateDheebanCaption(){},setDheebanVisualState(){},esc:x=>String(x),openSectionView(){transfers++},
 clearDheebanResultStage(){c.z21Release();shown='';buttons=[]},
 renderDheebanStageCard(title,body){shown=title+body;buttons=[]}
});
for(const helper of ['privateCommand','zExplainPending','zReviewImpact','zReviewHtml'])load(helper);
vm.runInContext(form,c);
assert.equal(c.privateCommand('api_key=qa-placeholder'),true);
assert.equal(c.privateCommand('كم الربح'),false);
const lead=src.indexOf('      async function processDheebanUserCommand(');
vm.runInContext(src.slice(lead,src.indexOf('\n      }',lead)+8),c);
(async()=>{
 const ask=async(s,speech=false)=>assert.equal((await c.processDheebanUserCommand(s,null,speech)).reviewOnly,true);
 assert.equal(c.z21Route('افتح الصيانة',false,false),null);
 await ask('يا المساعد، جرب بيانات وهمية',true);
 assert.match(shown,/4,960/);assert.match(heard,/4,960/);
 await ask('افتح السند ١٨٤١');assert.match(shown,/2,400/);
 await ask('جهز سلفة لسالم ٣٠٠ ريال');assert.match(shown,/لم يُصرف/);
 assert(!buttons.some(b=>b.textContent.includes('النقل إلى')));
 await ask('أرسل الفاتورة للعميل');assert.match(shown,/غير متاح/);
 await ask('إنهاء التجربة');assert.equal(c.z21Session,null);assert.equal(shown,'');
 await ask('يا المساعد، كم الربح');assert.match(shown,/4,684.09/);assert(!shown.includes('ذيبان'));
 const previous=buttons.find(b=>b.textContent==='فتح دفتر الأستاذ');
 assert(previous);c.authSession={role:'driver'};previous.onclick();assert.equal(transfers,0);
 await ask('كم الربح');assert(!shown.includes('4,684.09'));
 assert.equal(JSON.stringify(c.db),beforeReview);
 console.log('PASS: original assistant text and simulated voice entry, sample isolation, readback, active role recheck, no separate UI.');
})().catch(e=>{console.error(e);process.exitCode=1});
