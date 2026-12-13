'use strict';
// node qa/portal-mobile.cjs [index.html]
// Exercise the shipped UI in a new mobile context. All routes are intercepted.
// No provider cookies, user profile, network connection, GPS or real account.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const {chromium} = require('playwright');

const file = path.resolve(process.argv[2] || 'index.html');
const html = fs.readFileSync(file,'utf8');
const manifest = JSON.parse(fs.readFileSync(path.join(path.dirname(file),'manifest.json'),'utf8'));
const app = 'https://abdulazizaljohani.github.io/zimam/';
const portal = 'https://sactracking.com/live';
const bookmark = app + '?v=9.0&ota=6ba90632';
const shortcut = app + '?view=fleet-map';
const other = app + '?view=other&next=https%3A%2F%2Finvalid.example%2F';
const update = 'https://api.github.com/repos/abdulazizaljohani/zimam/commits?per_page=1';
const widths = [320,360,390,430,768];
const deadline = 4000;
const horizon = deadline + 700;

(async()=>{
  const browser = await chromium.launch({headless:true,
    executablePath:process.env.CHROMIUM_PATH || (fs.existsSync('/usr/bin/chromium')?'/usr/bin/chromium':undefined),
    args:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND']});
  try{
    const context = await browser.newContext({locale:'ar-SA',timezoneId:'Asia/Riyadh',
      hasTouch:true,isMobile:true,viewport:{width:390,height:844},serviceWorkers:'block',permissions:[]});
    context.setDefaultTimeout(8500);
    const errors=[], visits=[];
    let count=0,openedPages=0;
    const pass=label=>{
      assert.deepEqual(errors,[]);
      console.log('PASS',++count,label);
    };
    context.on('page',page=>{
      openedPages++;
      page.on('pageerror',e=>errors.push(e.name));
      page.on('dialog',async dialog=>{
        if(dialog.type()==='confirm'&&/خريطة|التتبّع|التتبع/.test(dialog.message()))return dialog.accept();
        errors.push('Unexpected dialog');
        await dialog.dismiss();
      });
    });
    await context.routeWebSocket('**/*',ws=>{errors.push('Unexpected socket');ws.close()});
    await context.route('**/*',async route=>{
      const req=route.request(),url=req.url(),headers=await req.allHeaders();
      if(req.method()!=='GET'||req.postData()!==null||headers.cookie||headers.authorization||
         headers['x-zimam-company']||headers['api-key']||headers['x-api-key'])
        errors.push('Unexpected method, payload or private header');
      if([app,bookmark,shortcut,other].includes(url))return route.fulfill({body:html,contentType:'text/html; charset=utf-8'});
      if(url===update)return route.fulfill({json:[]});
      if(url===portal&&req.isNavigationRequest()&&req.resourceType()==='document'){
        if(headers.referer||headers.origin)errors.push('Map address received referrer or origin');
        // Chromium may add fetch metadata after Playwright interception. Check the
        // committed page's window.top in every case, and reject a frame if present.
        if('sec-fetch-dest' in headers&&headers['sec-fetch-dest']!=='document')
          errors.push('Non-top-level request to the provider');
        visits.push(url);
        return route.fulfill({body:'<!doctype html><title>Offline route assertion</title>',
          headers:{'X-Frame-Options':'DENY'},contentType:'text/html'});
      }
      if(/sactracking|qoyod/i.test(url)||['document','xhr','fetch','eventsource'].includes(req.resourceType()))
        errors.push('Unexpected network request: '+req.resourceType());
      return route.abort();
    });
    const open=async url=>{
      const p=await context.newPage();
      await p.bringToFront();
      await p.goto(url,{timeout:45000});
      return p;
    };
    const detached=async p=>{
      assert.equal(await p.locator('#zl-entry').getAttribute('data-active'),'false');
      assert(!await p.locator('#zo-view').isVisible());
      assert(!await p.locator('#zo-auto').isChecked());
      assert.equal(await p.locator('#zo-map [data-zo-point]').count(),0);
      assert.equal(await p.locator('#zl-code').inputValue(),'');
    };
    const checkLink=async(p,selector,target)=>{
      const link=p.locator(selector);
      assert.equal(await link.count(),1);
      assert.equal(await link.getAttribute('href'),portal);
      assert.equal(await link.getAttribute('target'),target);
      const rel=(await link.getAttribute('rel')).split(/\s+/);
      assert(rel.includes('noopener')&&rel.includes('noreferrer'));
      assert.equal(await link.getAttribute('referrerpolicy'),'no-referrer');
      assert.equal(await p.locator('iframe[src*="sactracking"]').count(),0);
      for(const width of widths){
        await p.setViewportSize({width,height:844});
        await link.waitFor();
        await link.scrollIntoViewIfNeeded();
        await link.tap({trial:true});
        assert(await link.evaluate(a=>{
          const box=a.getBoundingClientRect();
          return box.left>=-1&&box.right<=innerWidth+1&&box.height>=40&&box.width>=40&&
            a.scrollWidth<=a.clientWidth+1&&document.documentElement.scrollWidth<=innerWidth+1;
        }),selector+' overflow or small target at '+width);
      }
      await p.setViewportSize({width:390,height:844});
    };
    const openFromHome=async p=>{
      await checkLink(p,'#zt-home','_blank');
      const before=visits.length,here=p.url();
      const [popup]=await Promise.all([context.waitForEvent('page'),p.locator('#zt-home').tap()]);
      await popup.waitForURL(portal);
      assert(await popup.evaluate(()=>window.opener===null&&document.referrer===''&&window===window.top));
      await popup.close();
      await p.bringToFront();
      assert.equal(p.url(),here);
      assert.deepEqual(visits.slice(before),[portal]);
      await detached(p);
    };
    const stay=async(p,n)=>{
      // Real elapsed time, since a delayed external visit must be ruled out.
      await p.waitForTimeout(horizon);
      assert.equal(visits.length,n);
      assert.equal(new URL(p.url()).origin,new URL(app).origin);
      assert(!await p.locator('#zt-cancel').isVisible());
    };
    assert(manifest.shortcuts?.some(x=>x.url==='./?view=fleet-map'&&new URL(x.url,app).href===shortcut));
    pass('The installed-app shortcut uses the original same-origin fleet route');

    const home=await open(app);
    await home.locator('#zt-home').waitFor();
    await stay(home,0);
    await detached(home);
    pass('Ordinary start does not call a provider or show invented fixes');
    await openFromHome(home);
    assert.deepEqual(visits,[portal]);
    pass('Home link works at five widths and one tap opens only the fixed isolated map');
    await home.locator('#zt-options').tap();
    await home.locator('#zo-control').waitFor();
    assert(await home.locator('#zt-open').isVisible());
    assert(!await home.locator('#zt-start').isChecked());
    assert.deepEqual(visits,[portal]);
    pass('The settings button opens existing tracking controls without launching the portal');
    await home.close();

    const voice=await context.newPage();
    await voice.addInitScript(()=>{
      window.confirm=()=>true;
      window.SpeechRecognition=window.webkitSpeechRecognition=class {
        start(){window.testRecognition=this;this.onstart?.()}
        abort(){} stop(){}
      };
    });
    for(const phrase of ['افتح التتبّع المباشر','حدّث الخريطة']){
      await voice.goto(app);
      await voice.locator('#dheeban-emblem-wrap').tap();
      await voice.waitForFunction(()=>!!window.testRecognition);
      assert.equal(await voice.evaluate(transcript=>{
        const recognizer=window.testRecognition;
        recognizer.onresult({resultIndex:0,results:[Object.assign([{transcript}],{isFinal:true})]});
        recognizer.onend();
        return recognizer.lang;
      },phrase),'ar-SA');
      await voice.waitForFunction(()=>document.activeElement.id==='zt-open');
      await voice.waitForFunction(()=>{
        const rect=document.getElementById('zt-open').getBoundingClientRect();
        return rect.top>56&&rect.bottom<innerHeight;
      });
      await detached(voice);
      assert.deepEqual(visits,[portal]);
      pass('Simulated Arabic speech focuses the company map without claiming a live fix '+phrase);
    }
    await voice.close();

    const panel=await open(shortcut);
    await panel.locator('#zo-control').waitFor();
    assert(!await panel.locator('#zt-start').isChecked());
    await stay(panel,1);
    pass('Manifest shortcut opens the fleet screen with automatic launch off by default');
    assert(!await panel.locator('#btn-sts-sync-live').isVisible());
    await panel.locator('#zr-data > summary').tap();
    assert(await panel.locator('#btn-sts-sync-live').isVisible());
    await panel.locator('#zr-data > summary').tap();
    pass('The direct phone shortcut prioritizes the company map and still provides access to the data tools');
    await checkLink(panel,'#zt-open','_self');
    assert.equal(panel.url(),shortcut);
    assert.equal(visits.length,1);
    const openedBefore=openedPages;
    for(let tap=1;tap<=2;tap++){
      const refresh=panel.locator('#zt-open');
      assert.match(await refresh.innerText(),/تحديث الخريطة/);
      await Promise.all([panel.waitForURL(portal),refresh.tap()]);
      assert.equal(context.pages().length,1);
      assert.equal(openedPages,openedBefore);
      assert.equal(visits.length,1+tap);
      assert(await panel.evaluate(()=>document.referrer===''&&window.opener===null&&window===window.top));
      await panel.goBack({timeout:20000});
      await panel.locator('#zo-control').waitFor();
      assert.equal(panel.url(),shortcut);
      await stay(panel,1+tap);
      await detached(panel);
      assert.equal(openedPages,openedBefore);
      pass(tap===1?'Refresh opens the exact provider route in place and Back restores the tracking panel':
        'A second tap makes a fresh request without extra tabs, automatic retries or a live status');
    }
    const manualVisits=visits.length;
    assert.deepEqual(visits,[portal,portal,portal]);
    await panel.locator('#zt-start').check();
    await panel.close();

    const skip=await open(app);
    await skip.locator('#zt-skip').tap({timeout:3000});
    await stay(skip,manualVisits);
    assert(await skip.locator('#zt-start').isChecked());
    await skip.close();
    pass('Skipping once prevents a visit without disabling the preference');

    const unsaved=await open(app);
    await unsaved.locator('#zt-cancel').waitFor({timeout:3000});
    await unsaved.evaluate(()=>{
      const original=Storage.prototype.removeItem;
      Storage.prototype.removeItem=function(key){
        if(key.startsWith('zimam.map.start.'))throw new Error('Storage unavailable');
        return original.call(this,key);
      };
    });
    await unsaved.locator('#zt-cancel').tap();
    assert.match(await unsaved.locator('#zt-explain').textContent(),/هذه المرة فقط/);
    await stay(unsaved,manualVisits);
    await unsaved.close();
    pass('Storage failure stops the current visit and warns that the preference could not be removed');

    const cancel=await open(app);
    const stop=cancel.locator('#zt-cancel');
    await stop.waitFor({timeout:3000});
    assert(await stop.isEnabled());
    assert((await stop.textContent()).trim()||await stop.getAttribute('aria-label'));
    await stop.tap();
    await stay(cancel,manualVisits);
    await cancel.close();
    const again=await open(app);
    await stay(again,manualVisits);
    await again.close();
    pass('A visible stop control cancels the pending visit and disables the next one');

    const opt=await open(shortcut);
    const choice=opt.locator('#zt-start');
    assert(!await choice.isChecked());
    await choice.check();
    await opt.close();
    const unrelated=await open(other);
    await stay(unrelated,manualVisits);
    await unrelated.close();
    pass('Unrelated launch parameters cannot select or redirect to any provider');

    const marked=await open(bookmark);
    await marked.locator('#zt-skip').waitFor({timeout:3000});
    await marked.evaluate(()=>location.hash='stay-here');
    await stay(marked,manualVisits);
    assert(!await marked.locator('#zt-dialog').isVisible());
    await marked.close();
    pass('A versioned mobile bookmark offers the countdown and a change of location cancels it');

    const launch=await open(app);
    await launch.locator('#zt-cancel').waitFor({timeout:3000});
    await launch.waitForFunction(()=>document.getElementById('zt-remain').textContent==='٣ ثوانٍ',{},{timeout:2400});
    await launch.waitForFunction(()=>document.getElementById('zt-remain').textContent==='ثانيتين',{},{timeout:1700});
    await launch.waitForFunction(()=>document.getElementById('zt-remain').textContent==='ثانية واحدة',{},{timeout:1500});
    pass('Countdown uses actual seconds with Arabic singular and plural units');
    assert.equal(visits.length,manualVisits,'The countdown should allow cancellation');
    await launch.waitForURL(portal,{timeout:6000});
    assert(await launch.evaluate(()=>document.referrer===''&&window.opener===null&&window===window.top));
    assert.deepEqual(visits.slice(manualVisits),[portal]);
    assert.equal(context.pages().length,1);
    pass('An opted-in fresh launch waits before opening the exact first-party route in the same tab');

    await launch.goBack({timeout:20000});
    await stay(launch,manualVisits+1);
    await detached(launch);
    pass('Phone Back returns to Zimam without a redirect loop or a false live status');

    // Replace only the test context's synthetic role. No access to real sessions.
    await launch.evaluate(()=>localStorage.setItem('zimam_auth_session_v85',JSON.stringify({
      role:'company_admin',userName:'QA restricted',allowedStations:['invoicing']
    })));
    await launch.close();
    const restricted=await open(app);
    await stay(restricted,manualVisits+1);
    assert(!await restricted.locator('#zt-home').isVisible());
    await restricted.goto(shortcut);
    assert(!await restricted.locator('#zt-open').isVisible());
    assert(!await restricted.locator('#zt-start').isVisible());
    assert.equal(visits.length,manualVisits+1);
    pass('A user without fleet rights cannot inherit the device preference or open the shortcut controls');
    console.log(count+' isolated mobile map launch checks passed');
  }finally{await browser.close()}
})().catch(e=>{console.error(e.stack);process.exitCode=1});
