'use strict';
// Run against an isolated HTML copy. No devices, credentials, company data or network.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const {chromium} = require('playwright');
const src = fs.readFileSync(process.argv[2] || 'index.html', 'utf8');
const hook = '      // Wire Command Palette Listeners';
assert.equal(src.split(hook).length, 2);
const html = src.replace(hook, 'window.runPlaybackCheck = fn => eval("(" + fn + ")")();\n' + hook);
const url = 'https://zimam.test/zimam/';
(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || (fs.existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined),
    headless:true
  });
  try {
    const page = await browser.newPage({viewport:{width:320,height:745},locale:'ar-SA',serviceWorkers:'block'});
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.route('**/*', r => r.request().url() === url ?
      r.fulfill({body:html,contentType:'text/html; charset=utf-8'}) : r.abort());
    await page.goto(url, {waitUntil:'load', timeout:90000});
    const run = fn => page.evaluate(s => window.runPlaybackCheck(s), fn.toString());
    const check = async (title, fn, expected) => {
      assert.deepEqual(await run(fn), expected, title);
      console.log('PASS', title);
    };
    await run(() => {
      window.by = id => document.getElementById(id);
      window.outputCheck = by('zimam-speaker-test');
      window.notice = by('zimam-speaker-test-msg');
      window.remote = {lang:'ar-SA',localService:false};
      window.local = {lang:'ar-SA',localService:true};
      const s = window.synthMock = Object.assign(new EventTarget(), {
        queue:[],voices:[local],getVoices(){return this.voices},
        speak(u){this.queue.push(u)},cancel(){},resume(){this.paused=false},
        fire(i=-1){this.queue.at(i).onstart();this.queue.at(i).onend()}
      });
      Object.defineProperty(window,'speechSynthesis',{value:s,configurable:true});
      Object.defineProperty(window,'SpeechSynthesisUtterance',{configurable:true,value:class {
        constructor(t){this.text=t}
      }});
    });
    for(const width of [320,360,390,768]){
      await page.setViewportSize({width,height:745});
      const r=await page.locator('#zimam-speaker-test').boundingBox();
      assert(r && r.x>=0 && r.x+r.width<=width,'متاح على عرض '+width);
    }
    await page.locator('#zimam-speaker-test').click();
    await check('اختبار السماعة بالنقر المباشر بلا تشغيل المايك أو قراءة السجلات', () => {
      const u=synthMock.queue[0];u.onstart();
      const started=notice.textContent.includes('بدأ');
      u.onend();
      return [u.text.includes('تجربة صوت المساعد'),u.voice===local,dheebanIsListening,started,notice.textContent.includes('انتهى')];
    },[true,true,false,true,true]);
    await check('الاختبار يحترم الكتم', () => {
      setVoiceEngine('text_only');outputCheck.click();
      return [getVoiceEngine(),notice.textContent.includes('مكتوم'),synthMock.queue.length];
    },['text_only',true,1]);
    await check('الاختبار لا يقاطع الاستماع', () => {
      setVoiceEngine('auto');dheebanIsListening=true;outputCheck.click();
      const out=[dheebanIsListening,notice.textContent.includes('الميكروفون'),synthMock.queue.length];
      dheebanIsListening=false;return out;
    },[true,true,1]);
    await check('لا مشاركة ضمنية مع صوت بعيد، والإذن لجملة الاختبار فقط', () => {
      synthMock.voices=[remote];outputCheck.click();
      const count=synthMock.queue.length,permit=notice.querySelector('button');
      permit.click();permit.click();synthMock.fire();outputCheck.click();
      return [count,synthMock.queue.length,synthMock.queue.at(-1).voice===remote,!!notice.querySelector('button')];
    },[1,2,true,true]);
    await check('عندما لا يعلن النظام الأصوات، ينتظر الإذن ولا يقرأ تلقائيًا', async () => {
      const old=notice.querySelector('button');synthMock.voices=[];
      await speakAssistantReply('إجابة عادية','','',true);
      old.click();
      await new Promise(resolve=>setTimeout(resolve,900));
      return [synthMock.queue.length,!!by('zimam-speech-notice').querySelector('button')];
    },[2,true]);
    await check('رفض التشغيل التلقائي يتيح إعادة النطق فقط دون إعادة تنفيذ', async () => {
      synthMock.voices=[local];const before=JSON.stringify(db);
      await speakAssistantReply('أعد تشغيل هذا الرد فقط','','',true);
      const u=synthMock.queue.at(-1),turn=activeTurnId;
      u.onerror({error:'not-allowed'});
      const button=by('zimam-speech-notice').querySelector('button');
      button.click();button.click();u.onend();
      const replay=synthMock.queue.at(-1);
      synthMock.fire();
      return [replay!==u,replay.text===u.text,turn===activeTurnId,JSON.stringify(db)===before,synthMock.queue.length];
    },[true,true,true,true,4]);
    await check('صمت المحرك بلا أي حدث ثم إلغاء الطلب القديم', async () => {
      const original=window.setTimeout;
      let expire;
      window.setTimeout=(fn,ms,...a)=>ms===5000?(expire=fn,900000000):original(fn,ms,...a);
      try { outputCheck.click();expire(); } finally { window.setTimeout=original; }
      const retry=notice.querySelector('button'),old=synthMock.queue.at(-1);
      const stalled=notice.textContent.includes('لم يبدأ');
      bargeInStopDheebanAudio();activeTurnId++;retry.click();old.onstart();old.onend();
      return [stalled,notice.textContent,synthMock.queue.length];
    },[true,'',5]);
    await check('مراجعة مالية تنتظر محليًا حتى مع السماح باختبار صوت خارجي', async () => {
      synthMock.voices=[remote];setVoiceEngine('instant');
      await processDheebanUserCommand('ملخص اليوم',null,true);
      await new Promise(resolve=>setTimeout(resolve,1650));
      const before=synthMock.queue.length;
      const warned=by('z21-speaker-msg').textContent.includes('محلي');
      synthMock.voices=[local];
      by('z21links').querySelector('button').click();
      return [before,!!warned,synthMock.queue.length,synthMock.queue.at(-1).voice===local];
    },[5,true,6,true]);
    await check('تأخر تشغيل الصوت المحلي لا يعيد قراءة مبلغ بعد تبدّل بياناته', async () => {
      const n=synthMock.queue.length;
      db.clientInvoices=[{clientName:'اسم اختبار',totalWithVat:9123}];
      await processDheebanUserCommand('كشف حساب اسم اختبار',null,true);
      const u=synthMock.queue.at(-1);
      db.clientPayments=[{clientName:'اسم اختبار',amountSar:200}];
      u.onend();u.onend();by('z21links').querySelector('button').click();
      return [synthMock.queue.length-n,!!z21Session];
    },[1,false]);
    await check('المقاطعة بالكتم تلغي المقاطع المتبقية وتمنع الأحداث المتأخرة', async () => {
      const n=synthMock.queue.length;
      await speakAssistantReply('كلام للتجربة '.repeat(50),'','',true);
      const u=synthMock.queue.at(-1);u.onstart();
      setVoiceEngine('text_only');u.onend();u.onerror({error:'interrupted'});
      return [synthMock.queue.length-n,by('zimam-speech-notice').textContent];
    },[1,'']);
    assert.deepEqual(errors,[]);
  } finally { await browser.close(); }
})().catch(err=>{console.error(err);process.exitCode=1});
