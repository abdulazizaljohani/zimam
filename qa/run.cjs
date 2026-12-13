'use strict';
// node qa/run.cjs [path/to/index.html] [group or comma-separated IDs] [report.json]
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const { chromium }=require('playwright');
const [file='index.html',filter='',output]=process.argv.slice(2);
const groups=['capture','edits','desk','finance','playback','commands'];
const selected=filter.split(',');
if(filter)groups.push('boundary','roster','editguard');
const all=filter==='all';
const cases=groups.filter(g=>!filter||all||selected.includes(g)||selected.some(x=>Number(x))).flatMap(g=>{
  if(filter && !fs.existsSync(path.join(__dirname,g+'.cjs')))return [];
  return require('./'+g+'.cjs').map(t=>({...t,group:g}));
}).filter(t=>!filter||all||selected.includes(t.group)||selected.includes(String(t.id)));
if(!cases.length||new Set(cases.map(t=>t.id)).size!==cases.length||
  ((!filter||all)&&(cases.length!==(all?160:100)||cases.some((t,i)=>t.id!==i+1))))throw Error('Check case IDs and groups');
const source=fs.readFileSync(file,'utf8');
const anchor='      // Wire Command Palette Listeners';
if(source.split(anchor).length!==2)throw Error('Missing or duplicated test hook anchor');
// Only this in-memory copy exposes the main closure to the runner.
const html=source.replace(anchor,'      window.__qa = (code, arg) => eval("("+code+")")(arg);\n'+anchor);
const url='https://zimam.test/zimam/?v=9.0&ota=6ba90632';
const sha256=crypto.createHash('sha256').update(source).digest('hex');
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||(fs.existsSync('/usr/bin/chromium')?'/usr/bin/chromium':undefined),headless:true});
 const report={sha256,started:new Date().toISOString(),browser:browser.version(),results:[]};
 let cursor=0;
 async function worker(){
  while(cursor<cases.length){
   const {id,title,expected,fix,test,group}=cases[cursor++];
   const start=Date.now(),errors=[];
   const page=await browser.newPage({locale:'ar-SA',timezoneId:'Asia/Riyadh',serviceWorkers:'block',viewport:{width:390,height:844}});
   let error=null, timer;
   try{
    page.setDefaultTimeout(4500);
    page.on('pageerror',e=>errors.push(e.message));
    await page.route('**/*',route=>route.request().url()===url?
       route.fulfill({contentType:'text/html; charset=utf-8',body:html}):route.abort());
    page.evaluateInApp=(fn,arg)=>page.evaluate(([code,arg])=>window.__qa(code,arg),[fn.toString(),arg]);
    await page.goto(url,{waitUntil:'load',timeout:45000});
    if(!await page.evaluate(()=>!!window.__qa))throw Error('App boot failed '+errors.join(' / '));
    await Promise.race([test(page),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Timeout: '+id)),40000)})]);
    if(errors.length)throw Error(errors.join(' / '));
   }catch(e){error=String(e.message||e).slice(0,650)}
   finally{clearTimeout(timer);await page.close()}
   const row={id,group,title,expected,fix,ok:error===null,ms:Date.now()-start,error};
   report.results.push(row);
   console.log((row.ok?'PASS':'FAIL'),id,title,error||'');
  }
 }
 try{await Promise.all(Array.from({length:Number(process.env.WORKERS||3)},worker))}finally{await browser.close()}
 report.results.sort((a,b)=>a.id-b.id);
 report.passed=report.results.filter(t=>t.ok).length;
 report.finished=new Date().toISOString();
 if(output)fs.writeFileSync(output,JSON.stringify(report,null,2)+'\n');
 console.log(report.passed+'/'+report.results.length,sha256);
 if(report.passed!==cases.length)process.exitCode=1;
})().catch(e=>{console.error(e);process.exitCode=1});
