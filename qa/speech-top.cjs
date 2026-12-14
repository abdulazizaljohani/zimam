'use strict';
// node qa/speech-top.cjs [index.html] [optional screenshot directory]
// Simulated Android speech events. The browser, network and speech services receive no audio.
const {chromium} = require('playwright');
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const html = fs.readFileSync(process.argv[2] || 'index.html','utf8');
const hook = '      // Wire Command Palette Listeners';
const url = 'https://zimam.test/zimam/';
const pics = process.argv[3];
assert.equal(html.split(hook).length, 2);
if (pics) fs.mkdirSync(pics,{recursive:true});

(async()=>{
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH ||
    (fs.existsSync('/usr/bin/chromium')?'/usr/bin/chromium':undefined)});
  try {
    const page = await browser.newPage({isMobile:true,hasTouch:true,serviceWorkers:'block',
      locale:'ar-SA',timezoneId:'Asia/Riyadh',viewport:{width:360,height:780},
      userAgent:'Mozilla/5.0 (Linux; Android 14; TEST) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.0.0 Mobile Safari/537.36'});
    const errors = [];
    page.on('pageerror',e=>errors.push(e.message));
    const pass = title=>{assert.deepEqual(errors,[]); console.log('PASS',title)};
    const run = fn=>page.evaluate(s=>window.inZimam(s),fn.toString());
    const shot = async name=>{if(pics)await page.screenshot({path:path.join(pics,name+'.png'),animations:'disabled'})};
    page.setDefaultTimeout(6000);
    await page.route('**/*',r=>r.request().url()===url ?
      r.fulfill({contentType:'text/html; charset=utf-8',body:html.replace(hook,
        'window.inZimam = fn=>eval("("+fn+")")();\n'+hook)}) : r.abort());
    await page.goto(url,{timeout:30000});
    await run(()=>{
      window.confirm = ()=>true;
      awnVoiceOutputEngine='text_only';
      window.SpeechRecognition=window.webkitSpeechRecognition=class {
        start(){window.rec=this; this.onstart?.()}
        abort(){} stop(){}
        emit(rows){this.onresult?.({resultIndex:rows.length-1,results:rows.map(([transcript, isFinal])=>
          Object.assign([{transcript}],{isFinal}))})}
      };
      const original=processDheebanUserCommand;
      window.commands=[];
      processDheebanUserCommand=(...args)=>{commands.push(args[0]);return original(...args)};
    });
    const words=page.locator('#dheeban-user-transcript'), mic=page.locator('#dheeban-emblem-wrap');
    const field=page.locator('#dheeban-text-in');
    const emit=rows=>page.evaluate(rows=>window.rec.emit(rows),rows);
    const inspect=async (phase, text)=>{
      assert.equal(await words.count(),1);
      assert.equal(await words.textContent(),text);
      assert.equal(await words.getAttribute('data-phase'),phase);
      await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
      const result=await words.evaluate(box=>{
        const rect=box.getBoundingClientRect(), mic=document.getElementById('dheeban-emblem-wrap').getBoundingClientRect();
        return {large:parseFloat(getComputedStyle(box).fontSize)>=24,above:rect.height>0 && rect.bottom<=mic.top,
          visible:rect.top>=0 && rect.bottom<=innerHeight && rect.left>=-.1 && rect.right<=innerWidth+.1,
          tail:box.scrollHeight-box.clientHeight-box.scrollTop<=1,wraps:box.scrollWidth<=box.clientWidth+1};
      });
      assert.deepEqual(result,{large:true,above:true,visible:true,tail:true,wraps:true});
    };
    assert.equal(await words.isVisible(),false);
    await mic.tap();
    assert(await page.evaluate(()=>window.rec.lang==='ar-SA' && window.rec.interimResults));
    await emit([['ورني',false]]);
    await inspect('partial','ورني');
    await emit([['ورّني',true],['رحلات الشاحنة ١٢٣٤',false]]);
    await inspect('partial','ورّني رحلات الشاحنة ١٢٣٤');
    await shot('01-listening');
    await emit([['ورّني',true],['رحلات الشاحنة ١٢٣٥',false]]);
    await inspect('partial','ورّني رحلات الشاحنة ١٢٣٥');
    assert.deepEqual(await run(()=>commands),[]);
    pass('Corrected interim snapshots in large type above the mic with zero dispatch');
    const long='ورّني رحلات شهر نوفمبر حسب السائق وكمية الديزل والمسافة '.repeat(6)+'للشاحنة ١٢٣٤';
    for(const [width,height] of [[320,640],[390,844],[1280,800],[360,780]]){
      await page.setViewportSize({width,height});
      await emit([[long,false]]);
      await inspect('partial',long);
    }
    await shot('02-long');
    pass('Long commands wrap and follow the latest words at four viewport sizes');
    await emit([['ملخص',true],['اليوم',true]]);
    await page.evaluate(()=>{window.rec.onend();window.rec.onend()});
    await inspect('final','ملخص اليوم');
    assert.deepEqual(await run(()=>commands),['ملخص اليوم']);
    assert(await page.locator('#dheeban-agent-transcript').isVisible());
    await shot('03-final');
    pass('Local summary keeps the original words after sending once');
    await mic.tap();
    assert.equal(await words.textContent(),'');
    await emit([['مؤقت',false]]);
    await page.locator('#zimam-mic-discard').tap();
    await emit([['تأخر',true]]);
    assert.equal(await words.textContent(),'');
    await mic.tap();
    await emit([['غير كامل',false]]);
    await page.evaluate(()=>window.rec.onend());
    assert.equal(await words.textContent(),'');
    assert.match(await page.locator('#dheeban-agent-transcript').textContent(),/لم يكتمل/);
    assert.deepEqual(await run(()=>commands),['ملخص اليوم']);
    pass('Cancellation, late events and incomplete dictation leave no residual words');
    const draft='ورّني جدول <b>الرحلات</b> والديزل';
    await field.fill(draft);
    await inspect('draft',draft);
    assert.equal(await words.locator('b').count(),0);
    await field.fill('ملخص اليوم');
    await field.press('Enter');
    await inspect('final','ملخص اليوم');
    assert.deepEqual(await run(()=>commands),['ملخص اليوم','ملخص اليوم']);
    await run(()=>resetWorkspaceToInitialHeroState());
    assert.equal(await words.textContent(),'');
    assert.equal(await field.inputValue(),'');
    pass('Typed input stays literal, and workspace reset clears the display');
    await mic.tap();
    await emit([['الطلب السابق',false]]);
    await run(()=>{authSession={...authSession}; rec.emit([['الطلب السابق',true]])});
    assert.equal(await words.textContent(),'');
    assert.deepEqual(await run(()=>commands),['ملخص اليوم','ملخص اليوم']);
    pass('A session change cancels recognition and clears the old words');
  } finally {await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
