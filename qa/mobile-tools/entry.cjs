'use strict';
// Run from the repository root with ZIMAM_QA_OUT outside the checkout.
// The default serves the committed assets in memory. --live permits anonymous
// GETs to the existing GitHub Pages app only. No service or provider requests.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {chromium}=require('playwright'),{createHash}=require('node:crypto');
const live=process.argv.includes('--live'),out=process.env.ZIMAM_QA_OUT;
assert(out&&!path.resolve(out).startsWith(process.cwd()+path.sep),'Set ZIMAM_QA_OUT outside the repository');
fs.mkdirSync(out,{recursive:true});
const base='https://abdulazizaljohani.github.io/zimam/';
const root=fs.readFileSync('index.html');
const sha=x=>createHash('sha256').update(x).digest('hex');
const allow=new Set(['index.html','manifest.json','zimam.svg',...fs.readdirSync('tools',{recursive:true})
  .map(f=>'tools/'+f).filter(f=>fs.statSync(f).isFile())]);
const types={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.svg':'image/svg+xml','.mjs':'text/javascript; charset=utf-8','.json':'application/json'};
const known=new Map([...allow].map(n=>[n,fs.readFileSync(n)]));
for(const [name,bytes] of known)assert(bytes.equals(fs.readFileSync(path.join('docs',name))),'mirror '+name);
const urls={money:'tools/',diesel:'tools/diesel/',driver:'tools/driver/'};
const results=[];
async function run(b,width,suffix,kind){
  const href=base+suffix;
  const ctx=await b.newContext({viewport:{width,height:800},isMobile:true,hasTouch:true,locale:'ar-SA',
    timezoneId:'Asia/Riyadh',serviceWorkers:'block',acceptDownloads:false});
  const p=await ctx.newPage(),$=q=>p.locator(q);
  const rec={width,href,kind,live,entry:sha(root),versionProbesBlocked:0,reads:[],errors:[],tools:[]};
  results.push(rec);
  const shot=label=>p.screenshot({path:path.join(out,kind+'-'+label+'-'+width+'.png'),animations:'disabled'});
  p.setDefaultTimeout(12000);
  const reject=reason=>rec.errors.push(reason);
  p.on('pageerror',e=>reject(e.message.slice(0,120)));
  p.on('console',m=>{if(/content security policy|refused to (?:frame|load|execute)/i.test(m.text()))reject('CSP '+m.text().slice(0,110))});
  ctx.on('page',()=>reject('unexpected window'));
  await ctx.routeWebSocket('**/*',ws=>{reject('websocket');ws.close()});
  await ctx.route('**/*',async r=>{
    const req=r.request(),url=req.url(),headers=await req.allHeaders();
    if(req.method()!=='GET'||req.postData()||Object.keys(headers).some(h=>/^(?:cookie|authorization|x-api-key|x-zimam)/i.test(h))){
      reject('nonanonymous request');return r.abort()
    }
    if(url==='https://api.github.com/repos/abdulazizaljohani/zimam/commits?per_page=1'){
      rec.versionProbesBlocked++;return r.abort();
    }
    const route=url.split('?')[0].split('#')[0].slice(base.length);
    const file=route===''||route.endsWith('/')?route+'index.html':route;
    if(!url.startsWith(base)||!allow.has(file)||!types[path.extname(file)]){
      reject('unexpected '+req.resourceType());return r.abort()
    }
    if(file.startsWith('tools/')&&req.isNavigationRequest()&&headers.referer)reject('forwarded referrer');
    rec.reads.push(file);
    if(live)return r.continue();
    return r.fulfill({body:known.get(file),contentType:types[path.extname(file)]});
  });
  const clean=async()=>{
    assert.deepEqual(rec.errors,[]);
    assert.equal(ctx.pages().length,1);
    assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'home overflow');
  };
  const book=()=>p.evaluate(()=>JSON.stringify(globalThis.__ZIMAM_OS_V21__?.getActiveDb?.()?.journalEntries??null));
  try{
    const response=await p.goto(href);
    assert.equal(response.status(),200);
    const direct=kind.startsWith('driver-');
    assert.equal(sha(await response.body()),sha(known.get(direct?'tools/driver/index.html':'index.html')));
    if(kind==='training'){
      await $('#z-demo-trips').waitFor({timeout:24000});
      assert(!await $('#zm-tools').isVisible());
      assert(!await $('#zm-help-bar').isVisible());
      assert.equal(await $('#zm-mount iframe').count(),0);
      assert(!rec.reads.some(f=>f.startsWith('tools/')));
      await $('#z-demo-exit').tap();await $('#zm-tools').waitFor();
      assert.equal(p.url(),base+'?v=9.0&ota=6ba90632');
      await $('#zm-driver').tap();
      const driver=p.frameLocator('#zm-mount iframe');
      await driver.locator('body[data-ready=true]').waitFor();
      assert.equal(await driver.locator('#description').inputValue(),'');
      await $('#zm-back').tap();await $('#zm-mount iframe').waitFor({state:'detached'});
      rec.tools.push('exit-to-driver');
    }else if(direct){
      const lang=kind.slice(7);
      await $('body[data-ready=true]').waitFor();
      assert.equal(await $('html').getAttribute('lang'),lang);
      assert.equal(await $('html').getAttribute('dir'),lang==='bn'?'ltr':'rtl');
      assert.equal(await $('.top a').evaluate(e=>e.href),base);
      assert.equal(await $('#description').inputValue(),'');
      await $('#sample').tap();await $('#review').tap();
      assert.match(await $('#money').innerText(),/300\.00/);
      assert.match(await $('#proof').innerText(),/دون ترجمة/);
      await shot('review');
      await $('.top a').tap();await $('#zm-tools').waitFor();
      assert.equal(p.url(),base);
    }else{
      await $('#zh-source').waitFor();await $('#zm-tools').waitFor();
      assert.equal(await $('#zm-tools a').count(),3);
      assert.equal(await $('html').getAttribute('dir'),'rtl');
      assert(!rec.reads.some(f=>f.startsWith('tools/')),'tools preloaded');
      const original=await book();
      await shot('home');
      for(const [name,route] of Object.entries(urls)){
        const link=$('#zm-'+name),box=await link.boundingBox();
        assert(box&&box.width>=60&&box.height>=48&&box.x>=0&&box.x+box.width<=width+1&&box.y+box.height<=800,JSON.stringify({name,box}));
        assert.equal(await link.evaluate(a=>a.href),base+route);
        if(width===390&&name==='money'){await link.focus();await p.keyboard.press('Enter')}
        else await link.tap();
        await $('#zm-panel[open]').waitFor();
        const f=p.frameLocator('#zm-mount iframe'),child=q=>f.locator(q);
        await child('body[data-ready=true]').waitFor();
        assert(!await $('#zm-fallback').isVisible());
        assert(!await child('.top').isVisible());
        assert(await child('body').evaluate(e=>e.ownerDocument.documentElement.scrollWidth<=e.clientWidth+1),'child overflow');
        const before=rec.reads.length;
        if(name==='money'){
          await child('#demo').tap();await child('#report').waitFor();
          const t=await child('#summary').innerText();assert.match(t,/16,400\.00/);assert.match(t,/240\.00/);
          assert.match(t,/00071، 00072/);assert.match(t,/تدريب/);
          await shot(name);
          await child('[data-result=weight] summary').tap();
          await child('[data-result=weight] .provenance').first().waitFor();
          if(!live&&kind==='main'){
            // Repeat through the real parent frame with local synthetic files.
            await child('#reset').tap();
            const file=(id,data)=>child('#'+id+' input[type=file]').setInputFiles({
              name:id+'.csv',mimeType:'text/csv',buffer:Buffer.from(data)
            });
            await file('tickets','المصدر,رقم السند,صافي كجم,سعر الطن,السماح كجم\nتدريب,٠٠٠٧٣,30000,100,100');
            await file('bills','المصدر,رقم السند,الوزن المفوتر كجم\nتدريب,00073,27500');
            await child('#scan:enabled').tap();
            assert.match(await child('#summary').innerText(),/240\.00/);
            assert.equal(await child('[data-result=duplicate]').count(),0);
          }
        }else if(name==='diesel'){
          await child('#demo').tap();await child('#results').waitFor();
          for(const [id,re] of [['headline',/23 لتر/],['actual',/68 لتر/],['mid',/45 لتر/],['cost',/37\.59/],['kind',/تدريب/]])
            assert.match(await child('#'+id).innerText(),re);
          await shot(name);
        }else{
          await shot(name);
          if(!live&&kind==='main'){
            // A generated image exercises preview only. No camera or file outside this page.
            const url=await p.evaluate(()=>{const c=document.createElement('canvas');c.width=60;c.height=42;return c.toDataURL('image/png')});
            await child('#gallery').setInputFiles({name:'training.png',mimeType:'image/png',buffer:Buffer.from(url.split(',')[1],'base64')});
            await child('#attached').waitFor();
            assert((await child('#picture').getAttribute('src')).startsWith('blob:'));
          }
          await child('#manual').tap();
          const t='انفجر كفر على طريق القصيم. دفعت ٣٠٠ ريال، مو ٣٠';
          await child('#description').fill(t);
          assert(await child('#checkAmount').isVisible());assert.equal(await child('#value').inputValue(),'');
          await child('#category').selectOption('tyre');await child('#review').tap();
          assert.match(await child('#formError').innerText(),/المبلغ غير واضح/);
          await child('#value').fill('٣٠٠');await child('#review').tap();
          assert.equal(await child('#quoted').innerText(),t);
          await child('#ack').tap();await child('#done').waitFor();
          await shot('driver-review');
        }
        assert.equal(rec.reads.length,before,'unexpected reads while using '+name);
        assert.equal(p.url(),href);await clean();
        if(name==='diesel'&&width===390)await p.keyboard.press('Escape');
        else await $('#zm-back').tap();
        await $('#zm-mount iframe').waitFor({state:'detached'});
        assert(!await $('#zm-panel').isVisible());
        assert.equal(await book(),original,'tool changed the journal');
        rec.tools.push(name);
      }
      await $('#zm-driver').tap();
      await p.frameLocator('#zm-mount iframe').locator('body[data-ready=true]').waitFor();
      assert.equal(await p.frameLocator('#zm-mount iframe').locator('#description').inputValue(),'');
      await $('#zm-back').tap();await $('#zm-mount iframe').waitFor({state:'detached'});
      await $('#zh-source').tap();await $('#zl-modal').waitFor();
      assert.match(await $('#zl-intro').innerText(),/التتبّع المباشر غير متصل/);
      await $('#zl-close').tap();assert.equal(p.url(),href);
    }
    await clean();rec.result='PASS';console.log('PASS',kind,width,rec.tools.join(','),rec.reads.length,'asset reads');
  }catch(e){rec.result='FAIL';await shot('failed').catch(()=>{});console.error(kind,width,rec.errors);throw e}
  finally{await ctx.close();fs.writeFileSync(path.join(out,'entry.json'),JSON.stringify(results,null,2)+'\n')}
}
(async()=>{
  const b=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH});
  try{
    for(const entry of [[360,'','main'],[390,'?v=9.0&ota=6ba90632','saved'],[360,'?release='+sha(root).slice(0,16),'fresh'],
      [320,'','narrow'],[768,'','tablet'],[360,'tools/driver/?lang=ur','driver-ur'],[390,'tools/driver/?lang=bn','driver-bn'],
      [360,'?v=9.0&ota=6ba90632&demo=fleet','training']]){
      await run(b,...entry);
    }
  }finally{await b.close()}
})().catch(err=>{console.error(err);process.exitCode=1});
