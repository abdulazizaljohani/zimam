'use strict';
// Default: intercept the real URLs with the checked-out bytes. --live: anonymous GETs to
// the existing Pages site only, without fulfilling, patching or scripting any response.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {createHash} = require('node:crypto');
const {chromium} = require('playwright');
const live = process.argv.includes('--live');
const out = process.env.ZIMAM_QA_OUT;
assert(out, 'Set ZIMAM_QA_OUT to a private output directory outside the repo');
fs.mkdirSync(out, {recursive:true});
const hash = bytes=>createHash('sha256').update(bytes).digest('hex');
const body = fs.readFileSync('index.html');
assert(body.equals(fs.readFileSync('docs/index.html')));
const expected = hash(body);
const base = 'https://abdulazizaljohani.github.io/zimam/';
const entry = '?v=9.0&ota=6ba90632';
const demo = entry+'&demo=fleet';
const info = {live, expected, checkedAt:new Date().toISOString(), pages:[]};
const digits = text=>text.replace(/[٠-٩۰-۹]/g,x=>x.charCodeAt(0)&15);

async function check(browser,name,suffix,width,action){
  const url = base+suffix, viewport = {width,height:width===360?800:844};
  const ctx = await browser.newContext({viewport,locale:'ar-SA',timezoneId:'Asia/Riyadh',
    hasTouch:true,isMobile:true,serviceWorkers:'block',acceptDownloads:true});
  const p = await ctx.newPage(), $ = id=>p.locator('#'+id);
  const record = {name, url, viewport, reads:[], versionChecksBlocked:0, errors:[]};
  info.pages.push(record);
  const reject = message=>record.errors.push(message);
  ctx.on('page',()=>reject('unexpected window'));
  p.on('pageerror',e=>reject(e.name+' '+e.message.slice(0,80)));
  p.on('console',m=>{if(/violates.*content security policy/i.test(m.text()))reject('CSP violation')});
  p.setDefaultTimeout(12000);
  await ctx.routeWebSocket('**/*',ws=>{reject('unexpected socket');ws.close()});
  await ctx.route('**/*',async r=>{
    const req = r.request(), headers = await req.allHeaders(), u = req.url();
    if(req.method()!=='GET'||req.postData()||Object.keys(headers).some(k=>/^(?:cookie|authorization|x-(?:zimam|goog|api-key))/.test(k))){
      reject('unexpected verb or credentials');return r.abort();
    }
    if(u==='https://api.github.com/repos/abdulazizaljohani/zimam/commits?per_page=1'&&!suffix.includes('demo=')){
      record.versionChecksBlocked++;return r.abort();
    }
    const files = {[url]:'index.html',[base+'manifest.json?v=22.0.0']:'manifest.json',[base+'zimam.svg']:'zimam.svg'};
    if(!Object.hasOwn(files,u)){reject('unapproved destination '+req.resourceType());return r.abort()}
    record.reads.push(files[u]);
    if(live)return r.continue();
    return r.fulfill({path:files[u],contentType:files[u]==='index.html'?'text/html; charset=utf-8':undefined});
  });
  async function shot(label){
    const file=name+'-'+label+'-'+width+'.png';
    await p.screenshot({path:path.join(out,file),animations:'disabled'});
  }
  async function fit(id){
    const size=await $(id).evaluate(e=>{
      const r=e.getBoundingClientRect();
      return [r.left,r.right,r.width,e.scrollWidth-e.clientWidth];
    });
    assert(size[0]>=-1&&size[1]<=width+1&&size[2]>0&&size[3]<=1,id+' '+size);
  }
  async function ask(text){
    if(!await $('dheeban-text-in').isVisible())await $('btn-mic-tilt-to-text').tap();
    await $('dheeban-text-in').fill(text);
    await $('btn-dheeban-send').tap();
  }
  async function audit(){
    await $('dheeban-result-stage').waitFor();
    const words=digits(await $('dheeban-result-stage').innerText());
    for(const term of ['00073','240','144','PRO-TRN-1'])assert(words.includes(term),'missing '+term);
    assert.match(words,/المفوتر أقل من السند بـ 240[٫.]00 ر\.س قبل الضريبة/);
    record.invoice={trip:'00073',gapSAR:240,litres:144,claim:'PRO-TRN-1'};
    await shot('invoice');
  }
  async function home(){
    const counts=()=>p.evaluate(()=>{
      const book=window.__ZIMAM_OS_V21__.getActiveDb();
      return ['employees','drivers','trucks','trips','clientInvoices','journalEntries'].map(k=>book[k].length);
    });
    await $('zh-source').waitFor();
    const before=await counts();
    assert.deepEqual(before,[0,0,0,0,0,0]);
    assert.equal(await $('dheeban-conn-label').innerText(),'المساعد المحلي');
    await fit('zh-map');
    await shot('home');
    await $('dheeban-workspace-status-btn').tap();
    await $('zc-panel').waitFor();
    assert.equal(await $('zc-written').isChecked(),true);
    assert.equal(await $('zc-size').inputValue(),'22');
    await $('zc-size').selectOption('26');
    assert.equal(await $('zc-size').inputValue(),'26');
    assert((await p.locator('#zc-mic option').count())>10);
    assert.match(await $('zc-note').innerText(),/ChatGPT.*متوقف/);
    for(const id of ['zc-key','zc-pair','zc-retry','dheeban-key-vault-in','dheeban-relay-url-in','zimam-record-once']){
      assert.equal(await $(id).isVisible(),false,id);
    }
    await fit('zc-panel');await fit('zc-note');
    await shot('settings');
    await $('btn-close-dheeban-conn').tap();
    record.settings={written:true,fontChoices:[22,26],externalAI:false};
    await $(name==='entry'?'zt-home':width===360?'zh-refresh':'zh-source').tap();
    await $('zl-modal').waitFor();
    assert.match(await $('zl-intro').innerText(),/التتبّع المباشر غير متصل/);
    assert.match(await $('zl-status').innerText(),/المعاينة فقط/);
    assert.equal(await $('zl-demo').getAttribute('href'),demo+'&view=fleet-map');
    for(const id of ['zl-code','zl-url','zl-pair']){
      assert.equal(await $(id).isVisible(),false,id);assert.equal(await $(id).isDisabled(),true,id);
    }
    assert.equal(await $('zl-login-q').isVisible(),false);
    await $('zl-login-t').tap();await $('zl-rate').waitFor();
    const modes=await p.locator('#zl-rate option').evaluateAll(items=>items.map(x=>x.value));
    assert.deepEqual(modes,['once','0','15','30','60','120']);
    assert.equal(await $('zl-rate').inputValue(),'once');
    for(const [mode,re] of [['0',/بدون قراءة تلقائية/],['15',/240/],['60',/60/],['once',/قراءة واحدة/]]){
      await $('zl-rate').selectOption(mode);
      assert.match(digits(await $('zl-cost').innerText()),re);
    }
    await fit('zl-rate');await fit('zl-modal');
    await shot('tracking');
    await $('zl-close').tap();
    record.tracking={preview:true,modes};
    await ask('اعرض العمال');await $('zc-local').waitFor();
    assert.match(digits(await $('zc-local-count').innerText()),/0 سجل/);
    await fit('zc-local');
    await shot('workers');
    await ask('أضف موظف سمير اختبار');
    await $('voice-action-review').waitFor();
    const review=await $('voice-action-review').innerText();
    for(const term of ['الفائدة','المخاطر','البديل'])assert(review.includes(term));
    assert.deepEqual(await counts(),before);
    await shot('review');
    await ask('إلغاء');
    await $('voice-action-review').waitFor({state:'hidden'});
    assert.deepEqual(await counts(),before);
    record.localAssistant={roster:true,reviewBenefitsRisksAlternative:true,cancelUnchanged:true};
  }
  try{
    const res=await p.goto(url,{waitUntil:'domcontentloaded',timeout:60000});
    record.http=res.status();record.sha256=hash(await res.body());
    assert.equal(record.http,200,url);
    assert.equal(record.sha256,expected,url+' served bytes');
    assert.equal(await p.locator('html').getAttribute('dir'),'rtl');
    assert.equal(await p.locator('html').getAttribute('data-zimam-public'),'local');
    assert.equal(await p.locator('meta[name=zimam-release]').getAttribute('content'),'22-assistant-local');
    if(action==='home')await home();
    else if(action==='shortcut'){
      await $('zt-open').waitFor();
      await $('zt-open').tap();await $('zl-rate').waitFor();
      assert.match(await $('zl-intro').innerText(),/التتبّع المباشر غير متصل/);
      assert.equal(await $('zl-code').isVisible(),false);
      assert.equal(await $('zl-rate').inputValue(),'once');
      await shot('settings');
      await $('zl-close').tap();
      record.previewInPlace=true;
    }
    else if(action==='files'){
      await p.locator('[data-book=full]').waitFor({timeout:22000});
      const [file]=await Promise.all([p.waitForEvent('download',{timeout:90000}),p.locator('[data-book=full]').tap()]);
      await file.saveAs(path.join(out,'company.xlsx'));
      record.workbook=hash(fs.readFileSync(path.join(out,'company.xlsx')));
    }else if(action==='map'){
      await p.locator('#zo-rollup .zo-k strong').first().waitFor({timeout:22000});
      assert.equal(digits(await p.locator('#zo-rollup .zo-k strong').first().innerText()).trim(),'300');
      record.simulatedPoints=await p.locator('#zo-map [data-zo-point]').count();
      assert.equal(record.simulatedPoints,300);
      assert.match(await $('z-demo-bar').innerText(),/تجرب|تدريب|محاكاة|وهمي/);
      await shot('map');
    }else{
      await $('z-demo-trips').waitFor({timeout:22000});
      assert.equal(digits(await p.locator('#z-demo-trips b').innerText()).replace(/[,٬]/g,''),'6000');
      if(action==='typed')await ask('فرق فاتورة الرحلة ٠٠٠٧٣');
      else await $('z-demo-audit').tap();
      await audit();
      if(action==='typed'){
        const bar=$('zimam-honest-search-bar');
        await bar.waitFor();
        assert.match(await bar.innerText(),/الجداول التي راجعتها/);
        assert.match(await bar.innerText(),/Helium غير متصل/);
        const sources=el=>el.locator('[data-source-table]').evaluateAll(xs=>xs.map(x=>x.dataset.sourceTable));
        record.invoiceSources=await sources(bar);
        assert(record.invoiceSources.includes('trips')&&record.invoiceSources.includes('clientInvoices'));
        assert(!record.invoiceSources.includes('archiveTrips'));
        // Search the complete moving training archive, independent of today's month.
        await ask('عطني رحلات شاحنه ١٢٣٤ من القصيم لحايل');
        await $('zd-sources').waitFor();
        assert.equal(await $('zd-search').inputValue(),'1234 القصيم إلى حائل');
        assert.deepEqual(await sources($('zd-sources')),['archiveTrips']);
        const trips=await p.locator('#zd-list summary').allTextContents();
        assert(trips.length>0&&trips.every(t=>t.startsWith('القصيم إلى حائل1234')));
        record.directionalTrips=trips.length;
        await shot('route');
        await $('zd-close').tap();
        assert(!await bar.isVisible());
      }
    }
    assert.deepEqual(record.errors,[]);
    assert.equal(ctx.pages().length,1);assert.equal(p.url(),url);
    assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'horizontal overflow');
    record.status='PASS';
    console.log('PASS',name,width,record.http,record.sha256);
  }catch(e){
    await shot('failure').catch(()=>{});
    record.status='FAIL';
    console.error(name,width,record.errors);
    throw e;
  }finally{
    await ctx.close();
    fs.writeFileSync(path.join(out,'pages.json'),JSON.stringify(info,null,2)+'\n');
  }
}
(async()=>{
  const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH,args:['--disable-background-networking']});
  info.chromium=browser.version();
  try{
    for(const test of [
      ['fresh','?release='+expected.slice(0,16),360,'home'],
      ['canonical','',390,'home'],['entry',entry,360,'home'],
      ['shortcut','?view=fleet-map',390,'shortcut'],
      ['demo',demo,360,'button'],['typed',demo,390,'typed'],
      ['demo-map',demo+'&view=fleet-map',360,'map'],['files',demo+'&view=files',390,'files']
    ])await check(browser,...test);
  }finally{await browser.close()}
})().catch(e=>{console.error(e.stack?.slice(0,800));process.exitCode=1});
