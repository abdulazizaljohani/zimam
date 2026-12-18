'use strict';
// Only an isolated local page. The .invalid URLs are markers for saved
// preferences. A real localStorage profile, credential or service is never used.
const {chromium} = require('playwright');
const fs = require('node:fs');
const assert = require('node:assert/strict');
const url = 'https://abdulazizaljohani.github.io/zimam/?v=9.0&ota=6ba90632';
const key = 'zimam_saas_v61_clean';
const name = 'منشأة اختبار محلية';
const company = {
  id:'qa-a',name,profile:{name},
  employees:[{id:'qa-1',name:'موظف تدريب',baseSalary:1000,roleType:'admin'}],
  journalEntries:[
    {entryNo:123,date:'12/12/2026',accountCode:'11010001',debit:15,credit:0},
    {entryNo:123,date:'12/12/2026',accountCode:'601010002',debit:0,credit:15}
  ],
  syncConfig:{autoSync:true,googleSheetWebAppUrl:'https://reports.invalid/sheet',
    customServerUrl:'https://company.invalid',supabaseUrl:'https://tables.invalid'}
};
const book = {activeTenantId:company.id,tenants:{
  'qa-a':company,
  'qa-b':{id:'qa-b',name:'منشأة ثانية',profile:{name:'منشأة ثانية'},
    employees:[{id:'qa-2',name:'موظف آخر',baseSalary:2000,roleType:'admin'}]}
}};
(async()=>{
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH,
    args:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND']});
  try{
    const ctx = await browser.newContext({viewport:{width:360,height:800},isMobile:true,
      hasTouch:true,locale:'ar-SA',timezoneId:'Asia/Riyadh',serviceWorkers:'block'});
    const page = await ctx.newPage(), errors=[];
    page.setDefaultTimeout(10000);
    page.on('pageerror',e=>errors.push(e.name));
    ctx.on('page',()=>errors.push('new window'));
    await ctx.routeWebSocket('**/*',socket=>{errors.push('unexpected socket');socket.close()});
    await ctx.route('**/*',async r=>{
      const req = r.request(), headers = await req.allHeaders();
      if(req.method()==='GET'&&!headers.authorization&&!headers.cookie&&!req.postData()){
        if(req.url()===url)return r.fulfill({body:fs.readFileSync('index.html'),contentType:'text/html;charset=utf-8'});
        if(req.url()==='https://api.github.com/repos/abdulazizaljohani/zimam/commits?per_page=1')return r.abort();
      }
      errors.push('unexpected '+req.method()+' '+req.resourceType());return r.abort();
    });
    await page.clock.install({time:new Date('2026-12-18T05:00:00Z')});
    await page.addInitScript(({url,key,book})=>{
      if(location.href!==url||window!==top)return;
      window.violations=[];
      addEventListener('securitypolicyviolation',e=>window.violations.push(e.violatedDirective));
      if(localStorage.getItem(key))return;
      localStorage.setItem(key,JSON.stringify(book));
      localStorage.setItem('zimam_cloud_relay_url','https://assistant.invalid/bridge');
    },{url,key,book});
    await page.goto(url);
    const el=id=>page.locator('#'+id);
    const ask=async text=>{
      if(!await el('dheeban-text-in').isVisible())await el('btn-mic-tilt-to-text').tap();
      await el('dheeban-text-in').fill(text);await el('btn-dheeban-send').tap();
    };
    for(let i=0;i<2;i++){
      await el('zh-source').waitFor();
      await el('dheeban-workspace-status-btn').tap();
      assert.match(await el('zc-note').innerText(),/متوقف/);
      assert.equal(await el('zc-pair').isVisible(),false);
      await el('btn-close-dheeban-conn').tap();
      await ask('اعرض العمال');await el('zc-local').waitFor();
      const names=await el('zc-local-rows').innerText();
      assert(names.includes('موظف تدريب')&&!names.includes('موظف آخر'));
      await page.clock.fastForward(65000);
      const check=await page.evaluate(key=>{
        const db=window.__ZIMAM_OS_V21__.getActiveDb(),saved=JSON.parse(localStorage.getItem(key));
        return {company:db.id,ledger:db.journalEntries.map(x=>[x.entryNo,x.debit,x.credit]),
          original:saved.tenants['qa-a'].syncConfig.googleSheetWebAppUrl,
          relay:localStorage.getItem('zimam_cloud_relay_url'),violations:window.violations};
      },key);
      assert.deepEqual(check,{company:'qa-a',ledger:[[123,15,0],[123,0,15]],
        original:'https://reports.invalid/sheet',relay:'https://assistant.invalid/bridge',violations:[]});
      assert.deepEqual(errors,[]);assert.equal(page.url(),url);
      if(!i)await page.reload();
    }
    console.log('PASS saved configuration stays dormant on open and reload, roster scoped, prior journal unchanged');
  }finally{await browser.close()}
})().catch(e=>{console.error(e.stack?.slice(0,600));process.exitCode=1});
