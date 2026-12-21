'use strict';
// Run from the project root. Serve only the tested application bytes in RAM,
// in a new disposable context per viewport. No live API or microphone.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const {chromium} = require('playwright');
const root = 'https://abdulazizaljohani.github.io/zimam/';
const saved = root+'?v=9.0&ota=6ba90632';
const source = fs.readFileSync(process.argv[2] || 'index.html');
const sizes = [[320,640],[360,800],[390,844],[430,844],[768,900],[1280,800]];

async function check(browser,width,height,demo) {
  const phone = width < 768, narrow = width < 1024;
  const url = demo ? saved+'&demo=fleet' : width===360 ? root : saved;
  const ctx = await browser.newContext({viewport:{width,height},isMobile:narrow,hasTouch:true,
    locale:'ar-SA',timezoneId:'Asia/Riyadh',permissions:[],serviceWorkers:'block'});
  const errors=[];
  try {
    ctx.setDefaultTimeout(15000);
    await ctx.routeWebSocket('**/*',s=>{ errors.push('socket'); s.close() });
    await ctx.route('**/*',r=>{
      const req=r.request(),u=req.url();
      if(req.method()==='GET' && u===url && req.isNavigationRequest())
        return r.fulfill({body:source,contentType:'text/html; charset=utf-8'});
      if(req.method()==='GET' && u==='https://api.github.com/repos/abdulazizaljohani/zimam/commits?per_page=1')
        return r.fulfill({json:[]});
      if(req.method()!=='GET' || ![root+'manifest.json?v=22.0.0',root+'zimam.svg'].includes(u))
        errors.push(req.resourceType());
      return r.abort();
    });
    // A previously saved floating button position must not cover a map or a result.
    await ctx.addInitScript(()=>localStorage.setItem('zimam_right_drawer_top_pct','50.00'));
    const page=await ctx.newPage(),get=id=>page.locator('#'+id);
    page.on('pageerror',e=>errors.push(e.message));
    const reply=await page.goto(url,{timeout:45000});
    assert.ok(source.equals(await reply.body()));
    await get('btn-mic-tilt-to-text').waitFor();
    const fit=async()=>{
      const size=await page.evaluate(()=>[document.dir,document.documentElement.scrollWidth,innerWidth]);
      assert.equal(size[0],'rtl');
      assert.ok(size[1]<=size[2]+1,'horizontal overflow '+size);
    };
    const target=async (id,locator=get(id))=>{
      const box=await locator.evaluate(e=>{
        const r=e.getBoundingClientRect(),cx=r.x+r.width/2,cy=r.y+r.height/2;
        return {x:r.x,y:r.y,w:r.width,h:r.height,right:r.right,bottom:r.bottom,
          reachable:cy>=innerHeight || e.contains(document.elementFromPoint(cx,cy))};
      });
      const label=id+' '+JSON.stringify(box);
      assert.ok(box.x>=-1 && box.right<=width+1,label);
      assert.ok(box.w>=44 && box.h>=44,label);
      assert.ok(box.reachable,label);
      return box;
    };
    await fit();
    const launcher=get('zimam-edge-swipe-handle');
    if(phone) {
      const button=await target('zimam-edge-swipe-handle');
      const adjacent=await target(demo?'z-demo-exit':'btn-header-company-switch');
      const edge=await page.locator('header.zimam-solid-topbar').boundingBox();
      assert.ok(button.bottom<=edge.y+edge.height);
      assert.ok(await launcher.evaluate(e=>!!e.closest('header') && getComputedStyle(e).position!=='fixed'));
      assert.ok(button.x>=adjacent.right);
      assert.equal(await launcher.getAttribute('aria-expanded'),'false');
      await launcher.tap();
      await page.locator('#zimam-edge-drawer.open').waitFor();
      assert.equal(await launcher.getAttribute('aria-expanded'),'true');
      await page.waitForFunction(()=>document.getElementById('zimam-edge-drawer').getBoundingClientRect().right<=innerWidth+1);
      // Wait for the transform to finish before measuring the 44px close target.
      await get('zimam-edge-drawer').evaluate(e=>Promise.all(e.getAnimations().map(a=>a.finished)));
      await target('btn-close-gear-menu');
      await get('btn-close-gear-menu').tap();
      await page.waitForFunction(()=>document.getElementById('zimam-edge-drawer').getBoundingClientRect().left>=innerWidth-1);
      assert.equal(await launcher.getAttribute('aria-expanded'),'false');
    } else {
      assert.equal(await launcher.isVisible(),false);
      await page.locator('.zimam-right-nav-item:visible').first().waitFor();
    }
    if(narrow) {
      for(const id of ['btn-open-cmd-palette','dheeban-workspace-status-btn','zimam-speaker-test','zimam-speech-output',
        'btn-awn-alerts-popover','btn-mic-tilt-to-text','zh-refresh','zh-expand',demo?'zh-choose':'zh-source',
        ...(demo?[]:['zm-money','zm-diesel','zm-driver'])]) await target(id);
    }
    await get('btn-mic-tilt-to-text').tap();
    await page.waitForFunction(()=>document.activeElement.id==='dheeban-text-in');
    await get('zimam-mic-text-morph-host').evaluate(e=>Promise.all(e.getAnimations().map(a=>a.finished)));
    const input=await target('dheeban-text-in');
    if(narrow) {
      const host=await get('zimam-mic-text-morph-host').boundingBox();
      assert.ok(input.w>=host.width-24 && input.h>=52,'writing area must occupy its own row');
      const [mic,send,upload]=await Promise.all(['dheeban-emblem-wrap','btn-dheeban-send','zimam-single-upload-btn'].map(id=>target(id)));
      assert.ok([mic,send,upload].every(b=>b.y>=input.bottom),'buttons over input');
      assert.ok(upload.right<=send.x && send.right<=mic.x,'overlapping actions');
    }
    await get('dheeban-text-in').fill(demo?'فرق فاتورة الرحلة ٠٠٠٧٣':'عطني رحلات شاحنه ١٢٣٤ من القصيم لحايل في ديسمبر');
    if(demo) await get('dheeban-text-in').press('Enter');
    else await get('btn-dheeban-send').tap();
    await get('dheeban-result-stage').waitFor();
    await page.waitForFunction(()=>!document.getElementById('dheeban-text-in').value);
    if(demo) {
      const result=(await get('dheeban-result-stage').innerText()).replace(/[٠-٩]/g,c=>c.charCodeAt(0)&15);
      assert.match(result,/00073/);
      assert.match(result,/240[٫.]00 ر\.س قبل الضريبة/);
    }
    if(phone) {
      const dismiss=page.locator('#awn-action-stage button[aria-label="إغلاق النتيجة"]');
      await dismiss.scrollIntoViewIfNeeded();
      await target('close result',dismiss);
      await dismiss.tap();
      await get('dheeban-result-stage').waitFor({state:'hidden'});
    }
    await fit();
    assert.deepEqual(errors,[]);
    console.log('PASS',width+'x'+height,demo?'synthetic 00073: SAR 240':'local search',Math.round(input.w)+'x'+Math.round(input.h));
  } finally {
    await ctx.close();
  }
}

(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH ||
    (fs.existsSync('/usr/bin/chromium')?'/usr/bin/chromium':undefined),
    args:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND']});
  try {
    for(const [w,h] of sizes) {
      await check(browser,w,h,false);
      if(w<768)await check(browser,w,h,true);
    }
  } finally { await browser.close() }
})().catch(e=>{ console.error(e); process.exitCode=1 });
