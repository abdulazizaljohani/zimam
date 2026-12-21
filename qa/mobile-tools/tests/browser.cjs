'use strict';
// Repository test runs exclusively on a synthetic origin served in memory.
// No listening port, production URL, credentials or requests beyond approved local assets.
const {chromium}=require('playwright');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const dir=process.argv[2];
const root=path.resolve(__dirname,'../../../tools');
const site='https://zimam-labs.test/';
const types={'.html':'text/html; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.svg':'image/svg+xml'};
async function open(browser,width,route='',init=null) {
  const ctx=await browser.newContext({isMobile:true,hasTouch:true,viewport:{width,height:800},locale:'ar-SA',serviceWorkers:'block',acceptDownloads:false});
  const page=await ctx.newPage(),faults=[];
  page.setDefaultTimeout(3500);
  page.on('pageerror',e=>faults.push(e.message));
  page.on('console',m=>{if(m.type()==='error')faults.push(m.text().slice(0,120))});
  await ctx.routeWebSocket('**/*',s=>{faults.push('websocket');s.close()});
  await ctx.route('**/*',r=>{
    const req=r.request(),url=new URL(req.url()),file=url.pathname.endsWith('/')?url.pathname+'index.html':url.pathname;
    const p=path.resolve(root,'.'+file);
    if(req.method()!=='GET'||url.origin+'/'!==site||req.postData()||!p.startsWith(root+path.sep)||!fs.existsSync(p)||!types[path.extname(file)]){
      faults.push('unexpected request '+req.resourceType());return r.abort()
    }
    return r.fulfill({body:fs.readFileSync(p),contentType:types[path.extname(file)]});
  });
  if(init)await init(ctx);
  await page.goto(site+route);
  const fit=async()=>{
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true,'overflow '+width+' '+route);
    assert.deepEqual(faults,[]);
    assert.deepEqual(await page.evaluate(()=>[localStorage.length,sessionStorage.length]),[0,0]);
  };
  const shot=async label=>{await fit();await page.screenshot({path:path.join(dir,label+'-'+width+'.png'),animations:'disabled'})};
  await fit();
  return {page,ctx,shot,fit,$:selector=>page.locator(selector),faults};
}
async function money(browser,w) {
  const {page,ctx,shot,fit,$}=await open(browser,w);
  try {
    await shot('home');await $('#demo').tap();await $('#report').waitFor();
    await shot('demo');
    const report=()=>$('#summary').innerText();
    assert.match(await report(),/16,400\.00/);assert.match(await report(),/240\.00/);assert.match(await report(),/00071، 00072/);
    await $('[data-result=weight] summary').tap();await $('[data-result=weight] .provenance').first().waitFor();assert.match(await $('[data-result=weight]').innerText(),/صف 4/);
    await shot('proof');await $('#reset').tap();
    if(w!==360)return;
    const file=async (kind,f)=>$('#'+kind+' input[type=file]').setInputFiles(f);
    await file('tickets',path.join(dir,'training.xlsx'));
    await $('#scan:enabled').waitFor();await $('#complete').check();await shot('map');await $('#scan').tap();
    assert.match(await report(),/1,290\.01/);assert.match(await report(),/240\.00/);
    await shot('excel');
    await $('#reset').tap();await file('tickets',path.join(dir,'computed.xlsx'));await $('#message').filter({hasText:'صيغة'}).waitFor();
    assert.match(await $('#message').innerText(),/صيغة/);assert(!await $('#report').isVisible());
    const csv=(s,name)=>({name,mimeType:'text/csv',buffer:Buffer.from(s)});
    await file('tickets',csv('رقم خاص,أجرة السند,الحالة\n00071,18.35,مسلم','training.csv'));
    await $('#tickets select[data-column=ref]').selectOption('0');
    await file('bills',csv('رقم السند,وزن الفاتورة\n0073,26000','bill.csv'));
    await $('#scan:enabled').waitFor();await $('#single').check();await $('#scan').tap();
    assert.match(await report(),/18\.35/);assert.match(await report(),/لا مبلغ مؤكد/);
    await $('#reset').tap();await $('#paste summary').tap();
    await $('#wayText').fill('رقم السند,صافي كجم,سعر الطن,السماح كجم\n٠٠٠٧٣,٢٨٠٠٠,١٠,٠');
    await $('#invText').fill('رقم السند,وزن الفاتورة\n00073,27000');
    await $('#readText').tap();await $('#single').check();await $('#scan').tap();
    assert.match(await report(),/10\.00/);
    await page.reload();assert.equal(await $('#wayText').inputValue(),'');assert(!await $('#report').isVisible());await fit();
  }finally{await ctx.close()}
}
module.exports={open};
if(require.main===module)(async()=>{
 const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH});
 try{for(const w of [360,390,320,768]){await money(browser,w);console.log('PASS money',w)}}finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
