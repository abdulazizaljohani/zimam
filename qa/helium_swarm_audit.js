'use strict';
// Synthetic, offline checks for the existing Zimam entry. No API, user files or shared profile.
// node qa/helium_swarm_audit.js [checkout] [private-output-directory]
// The 25 cases below are separate from the historical Activity and field matrices.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { createHash } = require('node:crypto');
const { execFileSync } = require('node:child_process');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require('playwright');
const root = path.resolve(process.argv[2] || '.');
const out = path.resolve(process.argv[3] || fs.mkdtempSync(path.join(os.tmpdir(),'zimam-synthetic-')));
const pathIn = file => path.join(root,file);
const sha = data => createHash('sha256').update(data).digest('hex');
const entry = 'https://abdulazizaljohani.github.io/zimam/';
const home = entry+'?v=9.0&ota=6ba90632';
const html = fs.readFileSync(pathIn('index.html'));
const src = html.toString('utf8');
assert(html.equals(fs.readFileSync(pathIn('docs/index.html'))),'HTML mirror differs');
assert(!out.startsWith(root+path.sep) && out!==root,'Keep evidence outside the application tree');
fs.mkdirSync(out,{recursive:true});
const readBlock = (start,end) => {
  const i=src.indexOf(start),j=src.indexOf(end,i);
  assert(i>=0 && j>i && src.lastIndexOf(start)===i);
  return sha(src.slice(i,j));
};
const gate=readBlock('      function zimamLedgerGate(t={})','      function zimamApprovedTrip');
const scope=readBlock('  function scope(tenant={})','  // Do not pass an invalid value');
assert.equal(gate,'73253a7330c36868acabdc87af7f9e9e20dbc29e2d16b1ec65785ea026f2fac3');
assert.equal(scope,'ef56808e240d2949f859d32f908ae01d5f50dff0b65e0f8c7b0a920ea8398bff');
const hook='      // Wire Command Palette Listeners';
assert.equal(src.split(hook).length,2);
// The finance-only page exposes three pure local functions. UI pages get byte-exact HTML.
const unitHtml=src.replace(hook,
  'window.__qa25={finance:zimamFinance,xml:inv=>getV17Modules().zatcaP2.buildZatcaPhase2InvoicePackage({},inv),'+
  'wps:rows=>getV17Modules().fleetTwin.exportMudadWpsCsv(rows,{name:"QA",month:"2026-12"})};\n'+hook);
const git=(...args)=>execFileSync('git',['-C',root,...args],{encoding:'utf8'}).trim();
const report={synthetic:true,entry:home,provider:'disconnected',started:new Date().toISOString(),
  revision:git('rev-parse','HEAD'),dirty:!!git('status','--porcelain'),sha256:sha(html),
  scriptSha256:sha(fs.readFileSync(__filename)),gate,scope,rows:[]};
const fixtures=path.join(out,'fixtures');
execFileSync('python3',[path.join(__dirname,'field','fixtures.py'),fixtures]);
const tests=[];
const add=(title,kind,check,width=360)=>tests.push({title,kind,check,width});
const file=(src,name=src,mimeType='application/pdf')=>({name,mimeType,buffer:fs.readFileSync(path.join(fixtures,src))});
const at=(p,id)=>p.locator('#'+id);
const shot=async(p,name)=>{await p.screenshot({path:path.join(out,name+'.png'),animations:'disabled'});return name+'.png'};
const snapshot=p=>p.evaluate(()=>{
  const d=window.__ZIMAM_OS_V21__.getActiveDb();
  return JSON.stringify([d.id,d.trips,d.clientInvoices,d.journalEntries,d.invoices,d.driverAdvances,d.dieselPayments]);
});
async function upload(p,payload) {
  const [chooser]=await Promise.all([p.waitForEvent('filechooser'),at(p,'zimam-single-upload-btn').tap()]);
  assert.equal(await chooser.element().getAttribute('id'),'dheeban-file-in');
  await chooser.setFiles(payload);
}
async function send(p,value) {
  if(!await at(p,'dheeban-text-in').isVisible())await at(p,'btn-mic-tilt-to-text').tap();
  await at(p,'dheeban-text-in').fill(value);
  await at(p,'btn-dheeban-send').tap();
}
async function sources(p,names,container='#zimam-honest-search-bar') {
  const box=p.locator(container);
  await box.waitFor();
  assert.equal(await box.getAttribute('aria-busy'),'false');
  const rows=await box.locator('[data-source-table]').evaluateAll(values=>values.map(e=>e.dataset.sourceTable));
  for(const name of names)assert(rows.includes(name),'Missing source '+name+' in '+rows);
  assert.equal(rows.length,new Set(rows).size);
  assert.match(await box.innerText(),/جداول|الجدول|المصادر/);
  assert(await p.evaluate(()=>window.qaSearchStates.includes('جاري البحث')),'Search status not observable');
  return rows;
}
async function runCase(browser,test,index) {
  const {title,kind,width,check}=test;
  const id='H'+String(index+1).padStart(2,'0');
  const unit=kind==='finance',demo=kind.startsWith('demo'),errors=[],writers=[];
  const row={id,title,kind,viewport:width+'x800',blockedVersionChecks:0};
  const context=await browser.newContext({viewport:{width,height:800},isMobile:true,hasTouch:true,
    locale:'ar-SA',timezoneId:'Asia/Riyadh',serviceWorkers:'block',acceptDownloads:false});
  const p=await context.newPage();
  p.setDefaultTimeout(6500);
  p.on('pageerror',e=>errors.push(e.message));
  await context.routeWebSocket('**/*',ws=>{errors.push('Unexpected WebSocket');ws.close()});
  await context.route('**/*',async route=>{
    const req=route.request(),url=new URL(req.url());
    if(req.method()!=='GET')writers.push(req.method());
    if(req.method()==='GET'&&url.origin+url.pathname===entry&&req.isNavigationRequest())
      return route.fulfill({contentType:'text/html; charset=utf-8',body:unit?unitHtml:html});
    if(req.method()==='GET'&&url.origin===new URL(entry).origin&&/^\/zimam\/vendor\/pdfjs\/pdf(?:\.worker)?\.min\.mjs$/.test(url.pathname)){
      const name=url.pathname.slice('/zimam/'.length);
      const bytes=fs.readFileSync(pathIn('docs/'+name));
      if(!bytes.equals(fs.readFileSync(pathIn(name))))errors.push('PDF mirror differs');
      return route.fulfill({contentType:'text/javascript',body:bytes});
    }
    // The ordinary Pages entry schedules one anonymous version GET after 2.5s.
    // Record and abort only that exact check. Training must never initiate it.
    if(!demo&&req.resourceType()==='fetch'&&req.method()==='GET'&&!req.postData()&&
        req.url()==='https://api.github.com/repos/abdulazizaljohani/zimam/commits?per_page=1'){
      const headers=await req.allHeaders();
      if(Object.keys(headers).some(k=>/^(?:cookie|authorization|x-(?:zimam|goog|api-key|openai))/i.test(k)))
        errors.push('Credentials on update check');
      row.blockedVersionChecks++;
      return route.abort();
    }
    // No fall-through to the network. Reject any other data transfer, including a same-path fetch.
    if(['fetch','xhr','eventsource'].includes(req.resourceType()))errors.push('Unexpected '+req.resourceType());
    return route.abort();
  });
  try {
    await p.clock.setFixedTime(new Date('2026-12-17T09:00:00Z'));
    await p.addInitScript(kind=>{
      window.qaSearchStates=[];
      document.addEventListener('DOMContentLoaded',()=>{
        const bar=document.getElementById('zimam-honest-search-bar');
        const track=()=>{
          const title=document.getElementById('zimam-honest-search-title');
          if(bar.getClientRects().length&&title?.textContent.includes('جاري البحث'))window.qaSearchStates.push('جاري البحث');
        };
        new MutationObserver(track).observe(bar,{attributes:true,childList:true,subtree:true,characterData:true});
      });
      if(kind==='mock-ocr')window.TextDetector=class {
        async detect(){return [{rawValue:'WEIGHBRIDGE\nTicket No: 00071\nPlate: 1234\nDate: 17/12/2026\nGross Weight: 40000 kg\nTare Weight: 12000 kg\nNet Weight: 28000 kg'}]}
      };
      if(kind==='demo-asr'){
        window.confirm=m=>/بدء الاستماع/.test(m);
        window.SpeechRecognition=window.webkitSpeechRecognition=class {
          start(){window.qaSpeech=this;this.onstart?.()}
          stop(){}abort(){}
        };
      }
    },kind);
    const response=await p.goto(home+(demo?'&demo=fleet':''),{timeout:30000});
    if(!unit)assert.equal(sha(await response.body()),report.sha256);
    if(demo)await at(p,'z-demo-trips').waitFor({timeout:16000});
    row.evidence=await check(p);
    assert.deepEqual(errors,[]);assert.deepEqual(writers,[]);
    if(!unit)assert(await p.evaluate(()=>document.documentElement.dir==='rtl'&&document.documentElement.scrollWidth<=innerWidth+1),'RTL or viewport overflow');
    row.status='PASS';
  } catch(err) {
    row.status='FAIL';
    row.error=String(err.message).replace(/\x1B\[[0-9;]*m/g,'').slice(0,400);
    if(!unit)await shot(p,'failure-'+id).catch(()=>{});
  } finally {
    row.writeAttempts=writers.length;
    await context.close();
    report.rows.push(row);
    console.log(id,row.status,title,row.error||'');
  }
}

// Independent oracle in integer halalas. Read the serialized XML, not the app's summary.
async function tax(p,lines,amounts,discount=0) {
  const result=await p.evaluate(({lines,discount})=>{
    const pkg=window.__qa25.xml({invoiceNo:'SYN-25',lines,discountSar:discount/100});
    if(!pkg.ok)throw Error(pkg.msg||'XML rejected');
    const doc=new DOMParser().parseFromString(pkg.xml,'application/xml');
    if(doc.querySelector('parsererror'))throw Error('Invalid XML');
    const amount=(el,name)=>{
      const field=el.getElementsByTagNameNS('*',name)[0],value=field.textContent;
      if(!/^\d+\.\d{2}$/.test(value)||field.getAttribute('currencyID')!=='SAR')throw Error(name+': '+value);
      return Number(value.replace('.',''));
    };
    const line=[...doc.getElementsByTagNameNS('*','InvoiceLine')].map(el=>
      ['LineExtensionAmount','TaxAmount','RoundingAmount'].map(k=>amount(el,k)));
    const totals=['TaxExclusiveAmount','TaxAmount','TaxInclusiveAmount','PayableAmount'].map(k=>amount(doc,k));
    const legal=doc.getElementsByTagNameNS('*','LegalMonetaryTotal')[0];
    const taxGroup=doc.getElementsByTagNameNS('*','TaxSubtotal')[0];
    const category=el=>[el.getElementsByTagNameNS('*','ID')[0].textContent,Number(el.getElementsByTagNameNS('*','Percent')[0].textContent)];
    const allowances=[...doc.documentElement.children].filter(el=>el.localName==='AllowanceCharge').map(el=>[
      el.getElementsByTagNameNS('*','ChargeIndicator')[0].textContent,
      amount(el,'Amount'),...category(el.getElementsByTagNameNS('*','TaxCategory')[0])]);
    return {line,totals,allowances,header:[amount(legal,'LineExtensionAmount'),amount(legal,'AllowanceTotalAmount'),
      amount(taxGroup,'TaxableAmount'),amount(taxGroup,'TaxAmount'),...category(taxGroup.getElementsByTagNameNS('*','TaxCategory')[0])]};
  },{lines,discount});
  const subtotal=amounts.reduce((a,b)=>a+b,0),net=subtotal-discount;
  const vat=n=>Math.floor((n*15+50)/100);
  const v=vat(net);
  assert.deepEqual(result.totals,[net,v,net+v,net+v]);
  assert.deepEqual(result.header,[subtotal,discount,net,v,'S',15]);
  assert.deepEqual(result.allowances,discount?[['false',discount,'S',15]]:[],'BR-CO-11 document allowance');
  assert.equal(result.line.length,amounts.length);
  let sum=0,prior=0;
  for(const [i,amount] of amounts.entries()){
    sum+=amount;
    const current=sum-Math.floor((2*sum*discount+subtotal)/(2*subtotal));
    const lineVat=vat(current)-vat(prior);
    // BR-KSA-51. The document allowance affects the invoice total once, outside the line.
    assert.deepEqual(result.line[i],[amount,lineVat,amount+lineVat]);
    prior=current;
  }
  const grossLines=result.line.reduce((n,line)=>n+line[2],0);
  assert.equal(grossLines-discount,result.totals[3]);
  return {lineCount:amounts.length,discount,grossLines,totalsHalalas:result.totals};
}
const finance=(title,fn)=>add(title,'finance',fn);
finance('ضريبة مئة سطر صغير لا تضيع عند التقريب',p=>
  tax(p,Array.from({length:100},()=>({netAmount:'٠٫٠٣'})),Array(100).fill(3)));
finance('تقريب نصف الهللة عند احتساب الكمية والسعر ثم الضريبة',p=>
  tax(p,[{qty:'٠٫٥',unitPrice:'٠٫١٩'},{qty:'۲٫۰۰۰',unitPrice:'٠٫١٠'}],[10,20]));
finance('تطابق خصم المستند والسطور حسب BR-CO-11 وBR-KSA-51',async p=>{
  const a=Array.from({length:101},(_,i)=>(i*7)%89+1);
  const example=await tax(p,[{netAmount:'10.03'},{netAmount:'10.03'}],[1003,1003],100);
  const batch=await tax(p,a.map(n=>({netAmount:(n/100).toFixed(2)})),a,57);
  return {example,batch};
});
finance('حجب ضريبة رأس بفارق هللة وسعر مخالف وخصم زائد',async p=>{
  const flags=await p.evaluate(()=>[
    {lines:[{netAmount:'10'}],vatAmount:'١٫٤٩'},
    {lines:[{qty:'1',unitPrice:'0.57',netAmount:'0.56'}]},
    {lines:[{netAmount:'1'}],discountSar:'1.01'}
  ].map(inv=>window.__qa25.xml(inv).ok));
  assert.deepEqual(flags,[false,false,false]);return flags;
});
finance('منع سعر مشتق من الكمية ينتج مبلغًا مختلفًا عند تدوينه بأربع خانات',async p=>{
  const flags=await p.evaluate(()=>['0.04','0.05'].map(netAmount=>
    window.__qa25.xml({lines:[{qty:250,netAmount}]}).ok));
  // 250 x 0.0002 is 0.05, it cannot document 0.04.
  assert.deepEqual(flags,[false,true]);return flags;
});
const wps=(p,row)=>p.evaluate(row=>{
  try{return window.__qa25.wps([row]).split('\r\n')[1].split(',').slice(5,10)}
  catch(e){if(!/مراجعة|مبلغ|خصم/.test(e.message))throw e;return 'review'}
},row);
finance('مراجعة حماية الأجور بالكسور العربية والفارسية',async p=>{
  const result=await wps(p,{basicSalary:'٣٬٠٠٠٫٥٠',housingAllowance:'۵۰۰٫۰۵',tripBonuses:'٠٫٠١',
    absences:'١٫٥٠',employeeGosi:'٩٫٠٢',netSalary:'٣٬٤٩٠٫٠٤'});
  assert.deepEqual(result,['3000.50','500.05','0.01','10.52','3490.04']);return result;
});
finance('احتساب السلفة المسجلة بالريال ومنع تناقض حقلي الصافي',async p=>{
  const row={basicSalary:'١٠٠٠',advancesSar:'٢٤٫٥٠'};
  const result=await wps(p,row);
  assert.deepEqual(result,['1000.00','0.00','0.00','24.50','975.50']);
  assert.equal(await wps(p,{...row,netSalary:975.5,netPayable:999}),'review');
  return result;
});
finance('الكسور الزائدة والتجميع غير الصحيح والصافي السالب توقف المسير',async p=>{
  const bad=['١.٢٣٤','۱٬۲۳','-١',' ','١٠٠٠٫٠١'];
  for(const value of bad)assert.equal(await wps(p,{basicSalary:1000,otherDeductions:value}),'review');
  assert.equal(await wps(p,{basicSalary:1000,netSalary:-1}),'review');
  return {rejected:bad.length+1};
});
finance('مراجعة تجاوز نصف الأجر بهللة في الحساب والتصدير',async p=>{
  const result=await p.evaluate(()=>[500,500.01].map(otherDeductions=>
    window.__qa25.finance.payroll({employees:[{baseSalary:1000,otherDeductions}]},'2026-12').reviewRequired));
  assert.deepEqual(result,[false,true]);
  assert.equal(await wps(p,{basicSalary:1000,totalDeductions:500.01}),'review');
  assert.equal((await wps(p,{basicSalary:1000,totalDeductions:500}))[4],'500.00');return result;
});
finance('حد مراجعة قرض صريح من صاحب العمل وسلفة مصنفة على حدة',async p=>{
  const result=await p.evaluate(()=>[100,100.01].map(employerLoanDeduction=>{
    const a=window.__qa25.finance.payroll({employees:[{baseSalary:1000,advancesSar:5,employerLoanDeduction}]},'2026-12');
    return [a.reviewRequired,a.rows[0].netSalary];
  }));
  assert.deepEqual(result,[[false,895],[true,894.99]]);
  assert.equal(await wps(p,{basicSalary:1000,employerLoanDeduction:'١٠٠٫٠١'}),'review');return result;
});
finance('عجز فردي لا يموله راتب زميل ولا يسوّى القسط',async p=>{
  const result=await p.evaluate(()=>{
    const part={monthKey:'2026-12',amountSar:900,paid:false};
    const t={employees:[{baseSalary:500,driverId:'D1'},{baseSalary:5000,driverId:'D2'}],
      driverAdvances:[{id:'A',driverId:'D1',amount:900,installmentPlan:{schedule:[part]}}]};
    const a=window.__qa25.finance.payroll(t,'2026-12');
    let stopped=false;try{a.settle(1)}catch{stopped=true}
    return [a.reviewRequired,...a.rows.map(r=>r.netSalary),stopped,part.paid];
  });
  assert.deepEqual(result,[true,0,5000,true,false]);return result;
});
finance('منع التسوية الجزئية عند تغيّر القسط الثاني بعد المعاينة',async p=>{
  const result=await p.evaluate(()=>{
    const advances=['A','B'].map(id=>({id,driverId:'D',amount:100,
      installmentPlan:{schedule:[{monthKey:'2026-12',paid:false,amountSar:10}]}}));
    const a=window.__qa25.finance.payroll({employees:[{baseSalary:1000,driverId:'D'}],driverAdvances:advances},'2026-12');
    advances[1].installmentPlan.schedule[0].amountSar=20;
    let stopped=false;try{a.settle(2)}catch{stopped=true}
    return [a.reviewRequired,stopped,...advances.map(x=>x.installmentPlan.schedule[0].paid)];
  });
  assert.deepEqual(result,[false,true,false,false]);return result;
});
finance('تحييد مؤشرات الصيغة بعد علامات الاتجاه والمسافات في CSV',async p=>{
  const values=['=QA','+QA','-QA','@QA','\t=QA','\u061c=QA','\u2060+QA','＠QA','＝QA','＋QA','－QA'];
  const result=await p.evaluate(values=>values.map(name=>window.__qa25.wps([{name,basicSalary:1}]).split('\r\n')[1].split(',')[0]),values);
  assert.deepEqual(result,values.map(s=>"'"+s));return {protected:result.length};
});
finance('اقتباس CSV يحفظ الفواصل والسطر والأصفار والرقم السالب العددي',async p=>{
  const values=['سجل, "تجريبي"\nفقط','00073','الحقل @QA',-7,0];
  const result=await p.evaluate(values=>values.map(window.__qa25.finance.csv),values);
  assert.deepEqual(result,['"سجل, ""تجريبي""\nفقط"','00073','الحقل @QA','-7','0']);return result;
});

const scanFields=['docNo','plate','date','printedKg'];
async function scan(p,payload){
  const before=await snapshot(p);
  await upload(p,payload);
  await at(p,'scan-docNo').waitFor({timeout:12000});
  const pic=p.locator('#zimam-scan-review img');
  assert(await pic.evaluate(async e=>{await e.decode();return e.naturalWidth>300&&e.naturalHeight>200}));
  const tags=()=>p.evaluate(keys=>keys.map(k=>{
    const tag=document.getElementById('scan-source-'+k);
    const field=document.getElementById('scan-'+k);
    if(field.getAttribute('aria-describedby')!==tag.id||!tag.innerText)throw Error('Missing label '+k);
    return [field.value,tag.dataset.fieldSource];
  }),scanFields);
  const close=async()=>{
    assert.equal(await snapshot(p),before);
    await p.locator('#zimam-scan-review [aria-label="إغلاق"]').tap();
    assert.equal(await snapshot(p),before);
  };
  return {tags,close};
}
const fromText=origin=>['00071','1234','2026-12-17','28000'].map(s=>[s,origin]);
add('PDF نصي ASCII85 وFlate ومراجعة أربعة حقول قبل أي حفظ','file',async p=>{
  const pdf=file('text.pdf');
  assert(/ASCII85Decode[\s/]+FlateDecode/.test(pdf.buffer.toString('latin1')));
  const {tags,close}=await scan(p,pdf);
  assert.deepEqual(await tags(),fromText('pdf_text'));
  await at(p,'scan-plate').fill('1240');
  const result=await tags(),expected=fromText('pdf_text');expected[1]=['1240','manual'];
  assert.deepEqual(result,expected);await shot(p,'pdf-review');await close();return result;
});
add('صفحة PDF مصورة لا تورث حقول الصفحة النصية السابقة','file',async p=>{
  const {tags,close}=await scan(p,file('mixed.pdf'));
  assert.deepEqual(await tags(),fromText('pdf_text'));
  await at(p,'scan-page').selectOption('2');
  await p.waitForFunction(()=>document.querySelector('#scan-docNo')?.value==='');
  assert(await at(p,'scan-save').isDisabled());
  const result=await tags();assert.deepEqual(result,scanFields.map(()=>['','empty']));
  await at(p,'scan-docNo').fill('٠٠٠٧٣');assert.equal((await tags())[0][1],'manual');
  await close();return result;
},390);
add('مصدر حقول صورة OCR محاكى لا يساوي إدخالًا يدويًا','mock-ocr',async p=>{
  const {tags,close}=await scan(p,file('ticket.png','ticket.png','image/png'));
  const result=await tags();assert.deepEqual(result,fromText('ocr'));await close();return result;
});
add('رفض ملف متنكر ونوع مخالف وPDF تالف دون تغيير الدفتر','file',async p=>{
  const before=await snapshot(p),warnings=[];
  for(const bad of [file('ticket.png','synth.pdf'),file('ticket.png','ticket.png'),file('damaged.pdf'),file('truncated.pdf')]){
    if(warnings.length)await p.reload();
    await upload(p,bad);
    const warning=p.locator('#zimam-file-message:visible,#scan-error:visible').first();
    await warning.waitFor();
    const msg=await warning.innerText();
    assert.match(msg,/غير|تالف|ناقص|مرفوض|امتداد|تعذ|تطابق|صيغة|نوع|صالح/);
    assert.equal(await at(p,'scan-save').isVisible(),false);
    assert.equal(await snapshot(p),before);warnings.push(msg.slice(0,100));
  }
  return warnings;
});
add('CSV صالح يفرّق المستورد والمحسوب والافتراضي واليدوي دون اعتماد رحلة','file',async p=>{
  const before=await snapshot(p);
  await upload(p,file('derived.csv','derived.csv','text/csv'));
  const accept=p.locator('[data-smart-file-proposal=commit_matched_erp]').first();
  await accept.waitFor();assert.equal(await snapshot(p),before);
  await accept.tap();
  await p.waitForFunction(()=>window.__ZIMAM_OS_V21__.getActiveDb().trips.length===1);
  await p.reload();
  const result=await p.evaluate(()=>{
    const os=window.__ZIMAM_OS_V21__,db=os.getActiveDb(),t=db.trips[0];
    os.openSplitScreenVoucherModal(t.id);
    return [t.docNo,t.fieldSources.source,t.fieldSources.netQty,t.fieldSources.cementType,t.auditStatus,t.delivered,
      db.clientInvoices.length,db.journalEntries.length];
  });
  assert.deepEqual(result,['00073','imported','calculated','default','pending_audit',false,0,0]);
  await at(p,'mdl-f-driver').fill('عامل تجريبي');
  assert.equal(await p.locator('label[for=mdl-f-driver] [data-field-source]').getAttribute('data-field-source'),'manual');
  return result;
});
const demoRoute='عطني رحلات شاحنه ١٢٣٤ من القصيم لحايل في ديسمبر';
async function routeCheck(p,name){
  await at(p,'zd-archive').waitFor();
  assert.equal(await at(p,'zd-search').inputValue(),'1234 القصيم إلى حائل 2026-12');
  const headings=await p.locator('#zd-list summary').allTextContents();
  assert.equal(headings.length,1);assert.match(headings[0],/^القصيم إلى حائل1234 .*2026-12-17.*00071/);
  const tables=await sources(p,['archiveTrips'],'#zd-sources');
  assert.deepEqual(tables,['archiveTrips']);
  assert(await at(p,'zd-sources').evaluate(e=>e.getBoundingClientRect().top<innerHeight&&e.scrollWidth<=e.clientWidth+1));
  return {headings,tables,shot:await shot(p,name)};
}
add('طلب القصيم إلى حائل كتابة مع حالة البحث ومصدر الأرشيف','demo',async p=>{
  await send(p,demoRoute);return routeCheck(p,'route-360');
});
add('لهجة محلية وأرقام فارسية من مدخل صوت محاكى دون عكس الاتجاه','demo-asr',async p=>{
  await at(p,'dheeban-emblem-wrap').tap();await p.waitForFunction(()=>window.qaSpeech);
  await p.evaluate(()=>{
    const r=window.qaSpeech;
    const transcript='يا ذيبان ورني رحلات التريلا رقم ۱۲۳۴ من القصيم إلى حايل خلال شهر ديسمبر ٢٠٢٦';
    r.onresult({resultIndex:0,results:[Object.assign([{transcript}],{isFinal:true})]});r.onend();
  });
  return routeCheck(p,'route-asr-390');
},390);
add('تحديد المسار العكسي لا يعيد سند الاتجاه الأمامي','demo',async p=>{
  await send(p,'طلع لي رحلات الشاحنة ١٢٣٤ من حايل للقصيم في ديسمبر ٢٠٢٦');
  await at(p,'zd-archive').waitFor();
  const search=await at(p,'zd-search').inputValue();
  assert.equal(search,'1234 حائل إلى القصيم 2026-12');
  const rows=await p.locator('#zd-list summary').allTextContents();
  assert(rows.every(s=>s.startsWith('حائل إلى القصيم1234')&&!s.includes('00071')));
  if(!rows.length)assert.match(await at(p,'zd-count').innerText(),/لا نتائج/);
  return {search,count:rows.length};
});
add('الاتجاه الملتبس يطلب تحديد الانطلاق ولا يفتح سجلًا عشوائيًا','demo',async p=>{
  const before=await snapshot(p);
  await send(p,'عطني رحلات شاحنة ١٢٣٤ بين القصيم وحايل في ديسمبر');
  await p.waitForFunction(()=>/الانطلاق|حدّد الاتجاه/.test(document.getElementById('dheeban-agent-transcript').textContent));
  assert(!await at(p,'zd-archive').isVisible());
  assert.equal(await p.locator('[data-source-table]').count(),0);
  assert.equal(await snapshot(p),before);
  return at(p,'dheeban-agent-transcript').innerText();
});
add('فرق الفاتورة ٠٠٠٧٣ يظل ٢٤٠ ريالًا وتظهر الجداول المقروءة','demo',async p=>{
  const before=await snapshot(p);
  await send(p,'فرق فاتورة الرحلة ٠٠٠٧٣');
  await at(p,'dheeban-result-stage').waitFor();
  const result=(await at(p,'dheeban-result-stage').innerText()).replace(/[٠-٩۰-۹]/g,c=>String(c.charCodeAt(0)&15));
  assert.match(result,/00073/);assert.match(result,/المفوتر أقل من السند بـ 240[٫.]00 ر\.س قبل الضريبة/);
  const tables=await sources(p,['trips','clientInvoices','dieselPayments','proformaInvoices']);
  assert(!tables.some(t=>['employees','archiveTrips','tiresAndParts'].includes(t)));
  assert.equal(await snapshot(p),before);
  return {gapSar:240,tables,shot:await shot(p,'invoice-390')};
},390);
add('كشف الشركة الاصطناعية باتجاه واحد والأحدث أولًا عبر بوابة الدفتر','seeded',async p=>{
  await p.evaluate(()=>{
    const key='zimam_saas_v61_clean',store=JSON.parse(localStorage.getItem(key)),db=store.tenants[store.activeTenantId];
    db.name='منشأة وهمية للتدريب';
    db.profile={...db.profile,name:db.name};
    const trip=(n,extra={})=>({docNo:'000'+n,id:'QA-'+n,plateNo:'1234',source:'القصيم',dest:'حائل',
      auditStatus:'approved',loadingDate:'01/12/2026',unloadingDate:'02/12/2026',delivered:true,...extra});
    db.trips=[trip(71),trip(72,{source:'حائل',dest:'القصيم'}),trip(73,{unloadingDate:'17/12/2026'}),
      trip(74,{isDraft:true}),trip(75,{companyId:'SYN-OTHER'}),trip(76,{delivered:false}),
      trip(77,{cancelled:true}),trip(78),trip(78,{id:'duplicate'}),trip(79,{plateNo:'12345'})];
    localStorage.setItem(key,JSON.stringify(store));
  });
  await p.reload();const before=await snapshot(p);
  await send(p,'أبي جدول رحلات الشاحنة ١٢٣٤ من القصيم لحايل في ديسمبر');
  await at(p,'zc-local').waitFor();
  const docs=await p.locator('#zc-local-rows [data-route-doc]').evaluateAll(el=>el.map(x=>x.dataset.routeDoc));
  assert.deepEqual(docs,['00073','00071']);
  const tables=await sources(p,['trips','clientInvoices']);
  assert(!tables.includes('archiveTrips')&&!tables.includes('employees'));
  assert.equal(await snapshot(p),before);
  await p.waitForFunction(()=>{
    const rect=document.getElementById('zimam-honest-search-bar').getBoundingClientRect();
    const table=document.querySelector('.zc-route-table');
    return rect.top>=50&&rect.bottom<innerHeight&&table&&table.scrollWidth<=table.clientWidth+1;
  });
  await shot(p,'ledger-route-360');
  // Reload the same app with synthetic inputs. Prove the opposite direction
  // positively even if the demo month has zero reverse trips for this plate.
  await p.reload();
  await send(p,'عطني رحلات شاحنه ١٢٣٤ حايل → القصيم في ديسمبر');
  await at(p,'zc-local').waitFor();
  const reverse=await p.locator('#zc-local-rows [data-route-doc]').evaluateAll(el=>el.map(x=>x.dataset.routeDoc));
  assert.deepEqual(reverse,['00072']);
  assert.equal(await snapshot(p),before);
  return {docs,reverse,tables};
});

(async()=>{
  assert.equal(tests.length,25);
  const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||
    (fs.existsSync('/usr/bin/chromium')?'/usr/bin/chromium':undefined),
    args:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND']});
  report.browser=browser.version();
  try{
    let next=0;
    const worker=async()=>{while(next<tests.length){const index=next++;await runCase(browser,tests[index],index)}};
    await Promise.all([worker(),worker(),worker()]);
  }finally{
    await browser.close();
    report.finished=new Date().toISOString();
    report.rows.sort((a,b)=>a.id.localeCompare(b.id));
    report.totals=Object.fromEntries(['PASS','FAIL','BLOCKED'].map(status=>[status,report.rows.filter(r=>r.status===status).length]));
    fs.writeFileSync(path.join(out,'audit.json'),JSON.stringify(report,null,2)+'\n');
    const cells=r=>[r.id,r.title,r.kind,r.viewport,r.status,r.error||JSON.stringify(r.evidence)]
      .map(s=>s.replace(/[\r\n\t]+/g,' ').replace(/^(\s*[=+@-])/,"'$1")).join('\t');
    fs.writeFileSync(path.join(out,'audit.tsv'),'\uFEFFID\tالتحقق\tالمسار\tالعرض\tالنتيجة\tالدليل\n'+report.rows.map(cells).join('\n')+'\n');
    console.log(report.totals);
    if(report.totals.PASS!==25)process.exitCode=1;
  }
})().catch(e=>{console.error(e);process.exitCode=1});
