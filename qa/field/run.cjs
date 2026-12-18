'use strict';
// Run from the repository root. Each subject must be an entire checkout, not a URL.
// No real accounts, external HTTP requests, microphone, provider or shared browser.
const {chromium}=require('playwright');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {createHash}=require('node:crypto'),assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const root=path.resolve(process.argv[2]||'.');
const out=path.resolve(process.argv[3]||fs.mkdtempSync(path.join(os.tmpdir(),'zimam-field-')));
const only=process.argv[4]?.split(',');
const body=fs.readFileSync(path.join(root,'docs/index.html'));
assert(body.equals(fs.readFileSync(path.join(root,'index.html'))),'Deployment mirror differs');
const hook='      // Wire Command Palette Listeners';
const source=body.toString('utf8');
assert.equal(source.split(hook).length,2);
// Only isolated logic tests request this probe. Browser journeys receive the exact original bytes.
const probe=source.replace(hook,'window.__fieldTest=(fn,x)=>eval("("+fn+")")(x);\n'+hook);
const entry='https://abdulazizaljohani.github.io/zimam/';
const route='?v=9.0&ota=6ba90632';
const sha=b=>createHash('sha256').update(b).digest('hex');
const rows=[],names=new Set();
fs.mkdirSync(out,{recursive:true});
let revision=null,currentSuite='';
const groups=['finance','server','gps','interface','speech','documents','imports','journey','payroll','workbook','field'];
if(only)for(const key of only)assert(groups.includes(key),'Unknown test group '+key);
try{revision=execFileSync('git',['-C',root,'rev-parse','HEAD'],{encoding:'utf8',stdio:['ignore','pipe','ignore']}).trim()}catch{}
const runnerHash=sha(Buffer.concat(fs.readdirSync(__dirname).filter(f=>/\.(cjs|py)$/.test(f)).sort()
  .map(f=>Buffer.concat([Buffer.from(f+'\0'),fs.readFileSync(path.join(__dirname,f))]))));
const report={entry:entry+route,revision,runnerHash,sha256:sha(body),node:process.version,started:new Date().toISOString(),rows};
function record(id,title,mode,status,evidence) {
  if(typeof id==='number')id='A'+String(id).padStart(3,'0');
  if(names.has(id))throw Error('Duplicate test id '+id);
  names.add(id);
  rows.push({id,suite:currentSuite,title,mode,status,evidence:evidence??''});
  console.log(status,id,title,status==='FAIL'?evidence:'');
}
const test=async(id,title,mode,fn)=>{
  try {const evidence=await fn();record(id,title,mode,'PASS',evidence)}
  catch(e){record(id,title,mode,'FAIL',String(e.message||e).replace(/\x1B\[[0-9;]*m/g,'').slice(0,450))}
};
const blocked=(id,title,reason)=>record(id,title,'field','BLOCKED',reason);
function save(){
  report.finished=new Date().toISOString();
  rows.sort((a,b)=>a.id.localeCompare(b.id,'en',{numeric:true}));
  report.totals=Object.fromEntries(['PASS','FAIL','BLOCKED'].map(s=>[s,rows.filter(r=>r.status===s).length]));
  fs.writeFileSync(path.join(out,'matrix.json'),JSON.stringify(report,null,2)+'\n');
  const safe=v=>String(typeof v==='object'?JSON.stringify(v):v).replace(/[\t\n\r]+/g,' ').replace(/^(\s*[=+\-@])/,"'$1");
  fs.writeFileSync(path.join(out,'matrix.tsv'),'\uFEFF'+['ID\tSuite\tTest\tMode\tStatus\tEvidence',...rows.map(r=>Object.values(r).map(safe).join('\t'))].join('\n')+'\n');
}
(async()=>{
  const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||
    (fs.existsSync('/usr/bin/chromium')?'/usr/bin/chromium':undefined),
    args:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND']});
  report.browser=browser.version();
  async function open({unit=false,privateGateway=false,width=360,height=800,suffix=route,demo=false,init,clock='2026-12-17T09:00:00Z',touch=width<=500}={}){
    const origin=privateGateway?'https://zimam.test/zimam/':entry;
    const p=await browser.newPage({viewport:{width,height},isMobile:touch,hasTouch:touch,locale:'ar-SA',
      timezoneId:'Asia/Riyadh',serviceWorkers:'block',acceptDownloads:true});
    p.setDefaultTimeout(4200);
    p.errors=[];p.assets=[];
    p.on('pageerror',e=>p.errors.push(e.message));
    await p.context().routeWebSocket('**/*',ws=>ws.close());
    await p.context().route('**/*',r=>{
      const req=r.request(),u=new URL(req.url());
      if(req.method()==='GET'&&u.origin+u.pathname===origin&&req.isNavigationRequest())
        return r.fulfill({contentType:'text/html; charset=utf-8',body:unit?probe:body});
      if(req.method()==='GET'&&u.origin===new URL(origin).origin&&/^\/zimam\/vendor\/pdfjs\/pdf(?:\.worker)?\.min\.mjs$/.test(u.pathname)){
        const local=u.pathname.slice('/zimam/'.length),file=path.join(root,'docs',local);
        if(!fs.existsSync(file))return r.abort();
        const bytes=fs.readFileSync(file);p.assets.push(local);
        if(!bytes.equals(fs.readFileSync(path.join(root,local))))p.errors.push('Vendor mirror differs');
        return r.fulfill({contentType:'text/javascript; charset=utf-8',body:bytes});
      }
      if(req.method()!=='GET')p.errors.push('Unexpected request '+req.method()+' '+u.pathname);
      return r.abort();
    });
    if(clock)await p.clock.setFixedTime(new Date(clock));
    if(init)await init(p);
    const response=await p.goto(origin+suffix+(demo?'&demo=fleet':''),{timeout:30000});
    if(!unit)assert.equal(sha(await response.body()),report.sha256);
    else {
      p.run=(fn,arg)=>p.evaluate(([src,x])=>window.__fieldTest(src,x),[String(fn),arg]);
      assert(await p.evaluate(()=>!!window.__fieldTest),'Cannot access isolated logic '+p.errors);
    }
    p.shot=async name=>{await p.screenshot({path:path.join(out,name+'.png'),animations:'disabled'});return name+'.png'};
    return p;
  }
  try {
    for(const suite of groups.filter(k=>k!=='field')){
      currentSuite=suite;
      if(only&&!only.includes(suite))continue;
      try{await require('./'+suite+'.cjs')({test,open,root,out,sha,route,entry,assert,blocked,browser})}
      catch(e){record('SETUP-'+suite,'تعذر إكمال المجموعة',suite,'FAIL',String(e.stack||e).slice(0,800))}
      finally {
        for(const c of browser.contexts())await c.close();
        save();
      }
    }
    if(!only||only.includes('field')){
      currentSuite='field';
      blocked(50,'اللمس ورفع مستند على هاتف أندرويد','يلزم جهاز فعلي بعرض 360 أو 390، محاكاة اللمس منفصلة.');
      blocked(74,'جهازا تتبع حقيقيان مع انقطاع 60 ثانية','يلزم جهاز على مركبة متحركة وآخر على متوقفة وقراءات مأذونة.');
      blocked(75,'قيود للقراءة فقط في منشأة اختبار','يلزم تفويض اختبار مؤقت وثلاث فواتير، منها فرق هللة وسداد جزئي.');
      blocked(100,'تتبّع وسند وفاتورة ومطابقة ميدانية واحدة','يلزم ربط الأدلة المأذونة ذاتها، سير البيانات المصطنعة اختبار آخر.');
      blocked('F-REMOTE','انتقال صورة من جهاز السائق إلى جهاز المالك','الطابور محلي في ملف المتصفح نفسه. يلزم نقل مأذون مستقل وأجهزة حقيقية.');
      blocked('F-SHEETS','مزامنة الجداول مع خدمة خاصة مأذونة','اختبار العزل والاسترجاع بمحاكاة فقط. لم تُرسل بيانات إلى مزوّد.');
      blocked('F-MIC','ميكروفون أندرويد وسط ضوضاء الكابينة','يلزم إملاء واستعلام وأمر ديزل على مرحلتين وتأكيد بشري.');
      blocked('F-XML','قبول مستند ضريبي لدى زاتكا','تُقاس حسابات XML محليًا فقط، دون توقيع أو اعتماد حي.');
      blocked('F-WPS','قبول ملف حماية الأجور لدى مُدد','فحص CSV محلي، دون رفع أي ملف أو تشغيل دفع.');
    }
    if(!only)for(let i=1;i<=100;i++)assert(names.has('A'+String(i).padStart(3,'0')),'Missing Activity check '+i);
  }finally{
    await browser.close();
    save();
    console.log(out,report.sha256,report.totals);
    if(report.totals.FAIL||!rows.length)process.exitCode=1;
  }
})().catch(e=>{console.error(e);process.exitCode=1});
