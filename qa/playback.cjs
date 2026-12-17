'use strict';
const assert = require('node:assert/strict');

// Exercise the UI and the actual app, replacing only the OS speech provider.
async function provider(page, voices = [{lang:'ar-SA',localService:true}]) {
  await page.evaluate(v => {
    class Speech extends EventTarget {
      voices = v;
      queue = [];
      cancelCount = 0;
      paused = false;
      resume() { this.paused = false; }
      getVoices() { return this.voices; }
      speak(u) { this.queue.push(u); }
      cancel() { this.cancelCount++; }
      supply(list) {
        this.voices = list;
        this.dispatchEvent(new Event('voiceschanged'));
      }
    }
    Object.defineProperty(window,'speechSynthesis',{value:new Speech(), configurable:true});
    window.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
  }, voices);
}

module.exports = [
  {id:76, title:'أول تشغيل ثم صوت وكتابة بالتناوب',expected:'يظهر الرد كتابة عند أول تشغيل، وبعد اختيار «مع المايك» تُنطق إجابة سؤال المايك وحدها، ويستمر عرض الردّ المكتوب بعد الانتقال للكتابة.',
   fix:'أضفت الردّ المكتوب افتراضيًا وحافظت على اختيار قراءة ردود المايك فقط من شريط الصوت.',
   test:async page => {
    await provider(page);
    assert.deepEqual(await page.evaluateInApp(async()=>{
      await processDheebanUserCommand('تسمعني',null,true);
      return [document.getElementById('zimam-speech-output').value,speechSynthesis.queue.length,
        !!document.getElementById('dheeban-agent-transcript').textContent];
    }),['written',0,true]);
    await page.locator('#zimam-speech-output').selectOption('auto');
    const result = await page.evaluateInApp(async () => {
      await processDheebanUserCommand('تسمعني',null,false);
      const typed = speechSynthesis.queue.length;
      await processDheebanUserCommand('تسمعني',null,true);
      const spoken = speechSynthesis.queue.length;
      await processDheebanUserCommand('تسمعني',null,false);
      return [typed,spoken,speechSynthesis.queue.length,!!document.querySelector('#dheeban-agent-transcript').textContent];
    });
    assert.deepEqual(result,[0,1,1,true]);
   }},
  {id:77,title:'تخفيف الصوت بلهجة محلية ثم إعادة تحميل التطبيق',expected:'يحفظ التطبيق وضع الصوت الهادئ ونسبة ٤٥٪ ويقرأ الرد التالي بها بعد إعادة التحميل.',
   fix:'وحّدت نتيجة أمر «وطي الصوت» مع وضع المحرّك وحفظت مستوى الصوت واستعدته عند الإقلاع.',
   test:async page => {
    await provider(page);
    const initial = await page.evaluateInApp(async () => {
      const r = await processDheebanUserCommand('وطي الصوت',null,true);
      return [r.voiceMode,r.volumePct,speechSynthesis.queue[0]?.volume];
    });
    await page.reload({waitUntil:'load'});
    await provider(page);
    const next = await page.evaluateInApp(async () => {
      await speakAssistantReply('اختبار الحفظ');
      return [getAssistantVoiceMode(),getAssistantVolumePct(),speechSynthesis.queue[0]?.volume];
    });
    assert.deepEqual([initial,next],[['soft',45,0.45],['soft',45,0.45]]);
   }},
  {id:78,title:'كتم من أداة المساعد أثناء النطق مع محاولة إعادة قسرية',expected:'يُوقف وضع silent_text الصوت الجاري ويمنع تكراره حتى بعد فتح الصفحة من جديد.',
   fix:'ربطت أسماء الكتم المختلفة بحالة واحدة تتقدّم على طلب التكرار وتُحفظ عند الانتقال إلى صفحة جديدة.',
   test:async page => {
    await provider(page);
    const before = await page.evaluateInApp(async () => {
      setAssistantVoiceMode('loud');
      await speakAssistantReply('أقرأ النتيجة');
      const cancels = speechSynthesis.cancelCount;
      const mode = await executeDheebanToolCall('set_assistant_voice_mode',{mode:'silent_text'});
      const stopped = speechSynthesis.cancelCount > cancels;
      await speakAssistantReply('لا تقرأ هذا','','',true);
      return [mode.silentSwitch,stopped,speechSynthesis.queue.length];
    });
    await page.reload({waitUntil:'load'});
    assert.deepEqual([before,await page.evaluateInApp(() => getAssistantVolumePct())],[[true,true,1],0]);
   }},
  {id:79,title:'صوت سعودي خارجي ينافس صوتًا عربيًا محليًا مع مستوى ٧٪',expected:'ينطق الصوت العربي المحلي بنسبة ٧٪، وتحمل الجملة لغة الصوت الفعلية دون إرسالها للخارج.',
   fix:'قدّمت الأصوات العربية المحلية على البعيدة، وطبّقت النسبة المختارة دون حد أدنى قسري قدره ٢٠٪.',
   test:async page => {
    await provider(page,[{lang:'ar-SA',localService:false},{lang:'en-US',localService:true},{lang:'ar_EG',localService:true}]);
    assert.deepEqual(await page.evaluateInApp(async () => {
      setAssistantVolumePct(7);
      await speakAssistantReply('تم فتح السجل');
      const u = speechSynthesis.queue[0];
      return [u.voice.localService,u.lang,u.volume];
    }),[true,'ar-EG',0.07]);
   }},
  {id:80,title:'تأخر قائمة الأصوات وتكرار إشعار الجاهزية',expected:'ينتظر المساعد القائمة عند بدء التشغيل، ثم يختار الصوت السعودي المحلي مرة واحدة.',
   fix:'أضفت انتظارًا محدودًا لإشعار voiceschanged وألغيت المؤقت والمستمع فور اختيار الصوت.',
   test:async page => {
    await provider(page,[]);
    assert.deepEqual(await page.evaluateInApp(async () => {
      setAssistantVoiceMode('loud');
      await speakAssistantReply('جاهز');
      const immediate = speechSynthesis.queue.length;
      speechSynthesis.supply([{lang:'ar',localService:true},{lang:'ar-SA',localService:true}]);
      speechSynthesis.supply([{lang:'ar-EG',localService:true}]);
      await new Promise(resolve=>setTimeout(resolve,850));
      return [immediate,speechSynthesis.queue.length,speechSynthesis.queue[0]?.voice?.lang];
    }),[0,1,'ar-SA']);
   }},
  {id:81,title:'وصول الأصوات بعد مقاطعة الرد ببدء طلب جديد',expected:'تُلغى القراءة المعلّقة ويُنطق الطلب الأخير وحده حتى بعد انقضاء مهلة الطلب الأول.',
   fix:'ربطت اكتشاف الصوت بدورة الطلب وألغيت مستمع الجاهزية والمؤقت عند المقاطعة.',
   test:async page => {
    await provider(page,[]);
    assert.deepEqual(await page.evaluateInApp(async () => {
      setAssistantVoiceMode('loud');
      await speakAssistantReply('رد قديم');
      bargeInStopDheebanAudio();
      activeTurnId++;
      await speakAssistantReply('الرد الأحدث');
      speechSynthesis.supply([{lang:'ar',localService:true}]);
      await new Promise(resolve=>setTimeout(resolve,850));
      return speechSynthesis.queue.map(u=>u.text);
    }),['الرد الأحدث']);
   }},
  {id:82,title:'إذن نطق خارجي مقيّد برد واحد بعد تبدل الطلب',expected:'لا يصل نص إلى الصوت الخارجي تلقائيًا، ولا يمكن زر قديم أو نقرة مكررة من إرسال نص آخر.',
   fix:'عند توفر صوت بعيد فقط جعلت الإذن خاصًا بالرد الحالي وتحققت من دورة الطلب واتصال الزر بالصفحة.',
   test:async page => {
    await provider(page,[{lang:'ar-SA',localService:false}]);
    assert.deepEqual(await page.evaluateInApp(async () => {
      setAssistantVoiceMode('loud');
      await speakAssistantReply('الأول');
      const previous = document.querySelector('#zimam-speech-notice button');
      activeTurnId++;
      await speakAssistantReply('الثاني');
      previous?.click();
      const count = speechSynthesis.queue.length;
      const allow = document.querySelector('#zimam-speech-notice button');
      allow?.click(); allow?.click();
      activeTurnId++;
      await speakAssistantReply('الثالث');
      return [count, speechSynthesis.queue.map(u=>u.text)];
    }),[0,['الثاني']]);
   }},
  {id:83,title:'قراءة طويلة مع تكرار تسليم الرد وتأخر نهاية المقطع السابق',expected:'يُقرأ النص الكامل بالتسلسل في مقاطع قصيرة دون نطق مزدوج أو تجاوز كلمات أو إعادة تشغيل بعد النهاية.',
   fix:'قسّمت الردود الطويلة عند حدود الكلمات، وربطت كل حدث نهاية بمقطعه ومنعت البدء المكرر للرد الجاري.',
   test:async page => {
    await provider(page);
    const result = await page.evaluateInApp(async () => {
      const text = Array.from({length:80},(_,i)=>'رحلة رقم '+i).join(' ');
      setAssistantVoiceMode('loud');
      await speakAssistantReply(text);
      await speakAssistantReply(text);
      const queue = speechSynthesis.queue, start = queue.length;
      for (let i=0;i<queue.length && i<30;i++) {
        queue[i].onend(); queue[i].onend();
      }
      return [start,queue.length>3,queue.every(u=>u.text.length<=170),queue.map(u=>u.text).join(' ')===text];
    });
    assert.deepEqual(result,[1,true,true,true]);
   }},
  {id:84,title:'تعطّل محرك النطق بعد استئنافه وانتهاء حدث متأخر',expected:'يستأنف المتصفح المتوقف، ويُبقي النص الكامل وإرشاد تثبيت الصوت العربي عند الفشل، ولا يقرأ بقية المقاطع.',
   fix:'عالجت أخطاء النطق في الرسالة الحالية وأوقفت طابور المقاطع مع إبقاء النص والسبب ظاهريْن.',
   test:async page => {
    await provider(page);
    const result = await page.evaluateInApp(async () => {
      setAssistantVoiceMode('loud');
      speechSynthesis.paused=true;
      const msg='تم التنفيذ '.repeat(40).trim();
      await speakAssistantReply(msg);
      const first=speechSynthesis.queue[0];
      first.onerror({error:'synthesis-failed'});
      first.onend();
      return [speechSynthesis.paused,speechSynthesis.queue.length,
        document.getElementById('dheeban-agent-transcript').textContent===msg,
        document.getElementById('zimam-speech-notice')?.textContent.includes('صوت عربي')];
    });
    assert.deepEqual(result,[false,1,true,true]);
   }},
  {id:85,title:'تزامن رد قديم ورد جديد مع تشغيل الميكروفون',expected:'لا يقاطع أي رد مرحلة الاستماع أو يغيّر شارتها، ثم تُقرأ الإجابة الصحيحة فقط بعد إغلاق المايك.',
   fix:'أضفت فحصًا لحالة الميكروفون مع رقم الطلب قبل تحديث الشارة والنص وبدء النطق لتجنّب التقاط صوت المساعد.',
   test:async page => {
    await provider(page);
    const result = await page.evaluateInApp(async () => {
      setAssistantVoiceMode('loud');
      activeTurnId++;
      dheebanIsListening=true;
      setDheebanVisualState('listening','استماع');
      await speakAssistantReply('السابق','','',true,activeTurnId-1);
      await speakAssistantReply('متزامن');
      const stage=document.querySelector('#dheeban-emblem-wrap').dataset.dheebanState;
      dheebanIsListening=false;
      await speakAssistantReply('مكتمل');
      return [stage,speechSynthesis.queue.map(u=>u.text)];
    });
    assert.deepEqual(result,['listening',['مكتمل']]);
   }}
];
