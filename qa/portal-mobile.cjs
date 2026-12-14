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
const portal = 'https://sactracking.com/';
const bookmark = app + '?v=9.0&ota=6ba90632';
const shortcut = app + '?view=fleet-map';
const other = app + '?view=other&next=https%3A%2F%2Finvalid.example%2F';
const update = 'https://api.github.com/repos/abdulazizaljohani/zimam/commits?per_page=1';
const widths = [320,360,390,430,768];
// Produced by checking #zt-start on 84bfafd in a clean, synthetic default profile.
const oldPreference = 'zimam.map.start.v1.6668b47624ecf4f9bc11ecc79581d5d445a232f93eff9407cf4771c383a4a732';
const retired = '#zt-start,#zt-dialog,#zt-cancel,#zt-skip,#zo-auto,#zo-poll';
const horizon = 4700; // Exceeds the old 4-second countdown.

(async()=>{
  const browser = await chromium.launch({headless:true,
    executablePath:process.env.CHROMIUM_PATH || (fs.existsSync('/usr/bin/chromium')?'/usr/bin/chromium':undefined),
    args:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND']});
  try{
    const defaults={locale:'ar-SA',timezoneId:'Asia/Riyadh',serviceWorkers:'block',permissions:[]};
    const context=await browser.newContext({...defaults,hasTouch:true,isMobile:true,viewport:{width:390,height:844}});
    const desktop=await browser.newContext({...defaults,viewport:{width:1366,height:900}});
    const errors=[];
    let count=0,openedPages=0,loads=0;
    const pass=label=>{
      assert.deepEqual(errors,[]);
      console.log('PASS',++count,label);
    };
    for(const profile of [context,desktop]){
      profile.setDefaultTimeout(8500);
      profile.on('page',page=>{
        openedPages++;
        page.on('pageerror',e=>errors.push(e.name));
        page.on('dialog',async dialog=>{
          errors.push('Unexpected dialog');
          await dialog.dismiss();
        });
      });
      await profile.routeWebSocket('**/*',ws=>{errors.push('Unexpected socket');ws.close()});
      await profile.route('**/*',async route=>{
        const req=route.request(),url=req.url(),headers=await req.allHeaders();
        if(req.method()!=='GET'||req.postData()!==null||headers.cookie||headers.authorization||
           headers['x-zimam-company']||headers['api-key']||headers['x-api-key'])
          errors.push('Unexpected method, payload or private header');
        if([app,bookmark,shortcut,other].includes(url)&&req.isNavigationRequest()&&req.resourceType()==='document'){
          loads++;
          return route.fulfill({body:html,contentType:'text/html; charset=utf-8'});
        }
        if(url===update&&req.resourceType()==='fetch')return route.fulfill({json:[]});
        // Block the optional spreadsheet script. Nothing else may leave the page,
        // including provider navigation, tile images, form posts or SDK requests.
        if(url!=='https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js'||req.resourceType()!=='script')
          errors.push('Unexpected network request: '+req.resourceType());
        return route.abort();
      });
    }
    const open=async(url,profile=context)=>{
      const p=await profile.newPage();
      await p.bringToFront();
      await p.goto(url,{timeout:45000});
      return p;
    };
    const detached=async p=>{
      assert.equal(await p.locator('#zl-entry').getAttribute('data-active'),'false');
      assert(!await p.locator('#zo-view').isVisible());
      assert.equal(await p.locator(retired).count(),0);
      assert.equal(await p.locator('#zo-map [data-zo-point]').count(),0);
      assert.equal(await p.locator('#zl-code').inputValue(),'');
    };
    const settingsOnly=async p=>{
      const link=p.locator('#zl-modal #zl-login-t');
      assert.equal(await p.locator('a[href*="sactracking"]').count(),1);
      assert.equal(await link.getAttribute('href'),portal);
      assert.equal(await link.getAttribute('target'),'_blank');
      const rel=(await link.getAttribute('rel')).split(/\s+/);
      assert(rel.includes('noopener')&&rel.includes('noreferrer'));
      assert.equal(await link.getAttribute('referrerpolicy'),'no-referrer');
      assert.equal(await p.locator('iframe[src*="sactracking"]').count(),0);
      assert.equal(await link.isVisible(),false);
    };
    const checkButton=async(p,selector)=>{
      const button=p.locator(selector);
      assert.equal(await button.count(),1);
      assert(await button.evaluate(el=>el.matches('button[type="button"]')&&!el.hasAttribute('href')&&
        !el.hasAttribute('target')&&!el.closest('a,form')));
      await settingsOnly(p);
      if(selector==='#zt-home'){
        assert.equal((await button.innerText()).trim(),'تحديث');
        assert.equal((await p.locator('#zt-options').innerText()).trim(),'تتبّع المركبات');
        assert.equal(await p.locator('#zt-quick #zt-options, #zt-quick #zt-home').count(),2);
      }
      const touch=p.context()===context;
      for(const width of touch?widths:[1366]){
        await p.setViewportSize({width,height:touch?844:900});
        await button.waitFor();
        await button.scrollIntoViewIfNeeded();
        await button[touch?'tap':'click']({trial:true});
        assert(await button.evaluate(a=>{
          const box=a.getBoundingClientRect();
          return box.left>=-1&&box.right<=innerWidth+1&&box.height>=40&&box.width>=40&&
            a.scrollWidth<=a.clientWidth+1&&document.documentElement.scrollWidth<=innerWidth+1;
        }),selector+' overflow or small target at '+width);
        if(selector!=='#zt-home')continue;
        const mic=p.locator('#zimam-morph-voice-slot');
        const quick=p.locator('#zt-quick');
        await p.locator('#zt-options')[touch?'tap':'click']({trial:true});
        await p.locator('#dheeban-emblem-wrap')[touch?'tap':'click']({trial:true});
        const [m,q]=await Promise.all([mic.boundingBox(),quick.boundingBox()]);
        assert(m&&q&&m.width&&q.width&&m.height&&q.height);
        const overlap=Math.min(m.y+m.height,q.y+q.height)-Math.max(m.y,q.y);
        assert(overlap>=0.75*Math.min(m.height,q.height)&&
          (m.x+m.width<=q.x+1||q.x+q.width<=m.x+1),
          'Tracking and mic must be beside one another at '+width+' '+JSON.stringify({m,q}));
      }
      if(touch)await p.setViewportSize({width:390,height:844});
    };
    const stay=async(p,here)=>{
      // Wait past the retired countdown, even when an earlier opt-in exists.
      const before=loads;
      await p.waitForTimeout(horizon);
      assert.equal(loads,before);
      assert.equal(p.url(),here);
      assert.equal(await p.locator(retired).count(),0);
      assert.deepEqual(errors,[]);
    };
    const refreshTwice=async(p,selector,here)=>{
      const openedBefore=openedPages, loadedBefore=loads;
      const home=selector!=='#zt-open';
      const refresh=p.locator(selector);
      const status=p.locator(home?'#zh-time':'#zo-control #sts-conn-diag-box');
      for(let tap=1;tap<=2;tap++){
        assert.equal(p.url(),here);
        assert.equal((await refresh.innerText()).trim(),home?'تحديث':'تحديث الخريطة');
        await refresh.tap();
        await status.waitFor();
        assert.match(await status.innerText(),home?/غير مرتبط.*لا توجد قراءة/:/غير مرتبط.*ربط التتبّع/);
        assert.equal(await p.locator('dialog[open]').count(),0);
        assert.equal(await p.locator('#zh-map').isVisible(),home);
        assert.equal(await p.locator('#zo-control').isVisible(),!home);
        assert.equal(await p.evaluate(()=>document.body.dataset.activeView),home?'home':'section');
        assert.equal(context.pages().length,1);
        assert.equal(openedPages,openedBefore);
        assert.equal(loads,loadedBefore);
        assert(await p.evaluate(()=>window.opener===null&&window===window.top));
        await detached(p);
        if(tap===2)await stay(p,here);
        assert.equal(openedPages,openedBefore);
        assert.equal(p.url(),here);
        assert(!await p.locator('#zl-modal').isVisible());
        pass(selector+' stays in place on tap '+tap+' with an inline unlinked status');
      }
    };
    const expire=async(p,here)=>{
      // Simulate revocation while references to the previously active controls
      // are still held. CSS hiding alone cannot authorize those stale clicks.
      const openedBefore=openedPages,loadedBefore=loads;
      await p.evaluate(()=>{
        const nodes=['zt-home','zh-refresh','zh-surface','zh-expand','zt-options','zt-open','zl-entry','zl-open-t','zl-login-t']
          .map(id=>document.getElementById(id));
        window.dispatchEvent(new StorageEvent('storage',{key:'zimam_auth_session_v85',newValue:'{}'}));
        for(const node of nodes)node.click();
      });
      await p.evaluate(()=>new Promise(resolve=>
        requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
      assert.equal(await p.locator('#zh-map:visible,#zt-quick:visible,#zo-control:visible,#zl-modal[open]').count(),0);
      assert.equal(await p.locator('#zh-time').textContent(),'');
      assert(await p.locator('#zl-login-t').evaluate(a=>a.hidden));
      assert.equal(await p.evaluate(()=>document.body.dataset.activeView),here===app?'home':'section');
      assert.equal(p.url(),here);
      assert.equal(openedPages,openedBefore);
      assert.equal(loads,loadedBefore);
      pass('Stale controls cannot refresh or open a portal after session revocation on '+(here===app?'home':'the shortcut'));
    };
    assert(manifest.shortcuts?.some(x=>x.url==='./?view=fleet-map'&&new URL(x.url,app).href===shortcut));
    pass('The installed-app shortcut uses the original same-origin fleet route');

    const wide=await open(app,desktop);
    await checkButton(wide,'#zt-home');
    for(const selector of ['#zh-refresh','#zh-surface']){
      if(selector==='#zh-surface')await wide.reload();
      await checkButton(wide,selector);
      await wide.locator('#zh-time').getByText(/^غير مرتبط$/).waitFor();
      await wide.locator(selector).click();
      assert(await wide.locator('#zh-map').isVisible());
      assert.match(await wide.locator('#zh-time').innerText(),/غير مرتبط.*لا توجد قراءة/);
      assert.equal(wide.url(),app);
      assert(!await wide.locator('#zl-modal').isVisible());
      await detached(wide);
    }
    await desktop.close();
    pass('Desktop keeps refresh beside the microphone and clicking the map refreshes in place');

    const home=await context.newPage();
    // Keep the observer across navigation so a map tap cannot silently start the mic.
    await home.exposeFunction('unexpectedMic',()=>errors.push('Map control activated the microphone'));
    await home.addInitScript(()=>{
      window.SpeechRecognition=window.webkitSpeechRecognition=class {
        start(){window.unexpectedMic()}
        stop(){} abort(){}
      };
      if(navigator.mediaDevices)navigator.mediaDevices.getUserMedia=async()=>{
        await window.unexpectedMic();
        throw new Error('No real microphone');
      };
    });
    await home.goto(app);
    await home.locator('#zt-home').waitFor();
    await stay(home,app);
    await detached(home);
    pass('Ordinary start does not call a provider or show invented fixes');
    await checkButton(home,'#zt-home');
    pass('Refresh and tracking controls stay beside the microphone at five touch widths');
    await checkButton(home,'#zh-refresh');
    await checkButton(home,'#zh-surface');
    await refreshTwice(home,'#zt-home',app);
    // Reset the first button's feedback before checking the independent map control.
    await home.reload();
    await home.locator('#zh-time').getByText(/^غير مرتبط$/).waitFor();
    await refreshTwice(home,'#zh-refresh',app);
    await expire(home,app);
    await home.reload();
    await home.locator('#zt-options').tap();
    await home.locator('#zo-control').waitFor();
    assert(await home.locator('#zt-open').isVisible());
    assert.equal(await home.evaluate(()=>document.activeElement.id),'zt-open');
    pass('Tracking controls open without activating the microphone or contacting the portal');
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
      pass('Simulated Arabic speech focuses the company map without claiming a live fix '+phrase);
    }
    await voice.close();

    const panel=await open(shortcut);
    await panel.locator('#zo-control').waitFor();
    assert.equal(await panel.evaluate(()=>document.activeElement.id),'zt-open');
    await stay(panel,shortcut);
    pass('Manifest shortcut opens the fleet screen without contacting the provider');
    assert(!await panel.locator('#btn-sts-sync-live').isVisible());
    await panel.locator('#zr-data > summary').tap();
    assert(await panel.locator('#btn-sts-sync-live').isVisible());
    await panel.locator('#zr-data > summary').tap();
    pass('The direct phone shortcut prioritizes the company map and still provides access to the data tools');
    await checkButton(panel,'#zt-open');
    await refreshTwice(panel,'#zt-open',shortcut);
    await expire(panel,shortcut);
    await panel.close();

    // Seed the genuine historical opt-in before app scripts on every fresh launch.
    const launch=await context.newPage();
    await launch.addInitScript(({app,key})=>{
      if(location.origin===new URL(app).origin)localStorage.setItem(key,'1');
    },{app,key:oldPreference});
    for(const url of [app,bookmark,other,shortcut]){
      await launch.goto(url);
      await launch.locator(url===shortcut?'#zo-control':'#zt-home').waitFor();
      await stay(launch,url);
      assert.equal(launch.url(),url);
      await detached(launch);
      pass('Old opt-in cannot initiate external navigation on '+(new URL(url).search||'canonical home'));
    }

    // Replace only the test context's synthetic role. No access to real sessions.
    await launch.evaluate(()=>localStorage.setItem('zimam_auth_session_v85',JSON.stringify({
      role:'company_admin',userName:'QA restricted',allowedStations:['invoicing']
    })));
    await launch.close();
    const restricted=await open(app);
    await stay(restricted,app);
    assert(!await restricted.locator('#zh-map').isVisible());
    assert(!await restricted.locator('#zh-refresh').isVisible());
    assert(!await restricted.locator('#zt-home').isVisible());
    assert(!await restricted.locator('#zt-options').isVisible());
    await restricted.goto(shortcut);
    assert(!await restricted.locator('#zt-open').isVisible());
    assert(!await restricted.locator('#zo-control').isVisible());
    assert(await restricted.locator('#zl-login-t').evaluate(a=>a.hidden));
    await stay(restricted,shortcut);
    pass('A user without fleet rights cannot inherit the device preference or open the shortcut controls');
    console.log(count+' isolated mobile map launch checks passed');
  }finally{await browser.close()}
})().catch(e=>{console.error(e.stack);process.exitCode=1});
