'use strict';
const assert = require('node:assert/strict');

// Inject deterministic browser boundary events. Leave the app's state, DOM, timers,
// callbacks, and cleanup paths in charge. Only the last test dispatches into the ERP.
async function setup(page, options = {}) {
  await page.evaluateInApp(({ fallback, disconnected, actual, deny, delay, throwing }) => {
    const recognizers = [], records = [], calls = [], streams = [], prompts = [], pending = [];
    window.confirm = text => { prompts.push(text); return !deny; };
    isDheebanGeminiConnected = () => !disconnected;
    const fakeSR = class {
      constructor() { recognizers.push(this); }
      start() { if (throwing) throw Error('failed to start'); }
      abort() { this.aborted = true; }
      stop() { this.stopped = true; }
      result(rows, resultIndex = 0) {
        this.onresult?.({
          resultIndex,
          results:rows.map(([transcript,isFinal=true])=>Object.assign([{transcript}],{isFinal}))
        });
      }
      end() { this.onend?.(); }
      error(error) { this.onerror?.({error}); }
    };
    window.webkitSpeechRecognition = window.SpeechRecognition = fallback ? undefined : fakeSR;
    window.MediaRecorder = class {
      static isTypeSupported(type) { return type === 'audio/mp4'; }
      constructor(stream,opts) { this.stream=stream;this.mimeType=opts?.mimeType;this.state='inactive';records.push(this); }
      start() { this.state='recording'; }
      stop() { this.state='inactive'; }
      chunk(data) { this.ondataavailable?.({data:new Blob([data],{type:this.mimeType})}); }
      end() { this.state='inactive'; return this.onstop?.(); }
    };
    const track = () => ({stops:0, stop(){ this.stops++; }});
    Object.defineProperty(navigator,'mediaDevices',{ value:{getUserMedia(){
      const tracks=[track(),track()];
      const stream={getTracks:()=>tracks, stopped:()=>tracks.map(t=>t.stops)};
      streams.push(stream);
      return delay ? new Promise(resolve=>pending.push(()=>resolve(stream))) : Promise.resolve(stream);
    }}});
    const noop=()=>{};
    const meter = {level:0};
    dheebanAudioCtx = {
      state:'running', createMediaStreamSource:()=>({connect:noop,disconnect:noop}),
      createAnalyser:()=>({disconnect:noop,frequencyBinCount:32,getByteFrequencyData:noop,
        getFloatTimeDomainData:buf=>buf.fill(meter.level)})
    };
    if (!actual) processDheebanUserCommand = async (text,audio,spoken)=>{calls.push({text,audio,spoken});};
    window.mic = {
      recognizers, records, streams, calls, prompts, pending, meter,
      tap:()=>handleCenterHelmMicTap(), cancel:()=>stopDheebanVoiceSession(false),
      sleep:ms=>new Promise(resolve=>setTimeout(resolve,ms)),
      idle:()=>!dheebanIsListening && !awnSpeechRec && !dheebanMediaRecorder && !awnSilenceTick &&
        !awnSilenceTimeout && !liveMicMeterTick && !dheebanMicStream && !liveMicMeterStream
    };
  }, options);
}
const run = (page,fn)=>page.evaluateInApp(fn);
const scenario = (id,title,expected,fix,test)=>({id,title,expected,fix,test});
module.exports = [
  scenario(1,'تكرار النتيجة النهائية مع إعادة إرسال المبلغ',
    'يمرّ «جهز سلفة لسالم ٣٠٠ ريال» مرة واحدة بلا مضاعفة، حتى لو تكرر حدث الإنهاء.',
    'نعيد تركيب الجملة من لقطة نتائج المتصفح كاملة ونغلق الجلسة قبل تمريرها.',async page=>{
      await setup(page);
      const out=await run(page,async()=>{
        await mic.tap(); const [s]=mic.recognizers;
        s.result([['جهز سلفة لسالم'],['٣٠٠ ريال',false]]);
        s.result([['جهز سلفة لسالم'],['٣٠٠ ريال']]);
        s.end();s.end();
        return [mic.calls,mic.idle()];
      });
      assert.deepEqual(out,[[{text:'جهز سلفة لسالم ٣٠٠ ريال',audio:null,spoken:true}],true]);
    }),
  scenario(2,'وصول تصحيح بعد عدة مقاطع بينها أداة نفي',
    'يصل النص «لا تحذف السند ١٨٤١» كاملاً مع تصحيح الرقم رغم تغيّر مؤشر النتيجة.',
    'تجميع المقاطع السابقة واللاحقة من اللقطة الأخيرة يحفظ النفي ولا يخلط الرقمين.',async page=>{
      await setup(page);
      const out=await run(page,async()=>{
        await mic.tap();const [s]=mic.recognizers;
        s.result([['لا'],['تحذف السند'],['١٨٤٠',false]]);
        s.result([['لا'],['تحذف السند'],['١٨٤١']],2);s.end();
        return mic.calls.map(c=>c.text);
      });
      assert.deepEqual(out,['لا تحذف السند ١٨٤١']);
    }),
  scenario(3,'رقم مؤقت بعد فعل نهائي عند قطع الكلام',
    'لا تصل الجملة إلى محرك التنفيذ إذا ظلّ رقم السند تخميناً مؤقتاً.',
    'يشترط الإرسال أن تكون كل المقاطع نهائية وغير فارغة، وإلا يعود المساعد للكتابة.',async page=>{
      await setup(page);
      const out=await run(page,async()=>{
        await mic.tap();const [s]=mic.recognizers;
        s.result([['عدّل السند'],['١٨',false]]);s.end();
        return [mic.calls.length,mic.idle(),currentWorkspaceControlState];
      });
      assert.deepEqual(out,[0,true,'dock']);
    }),
  scenario(4,'خطأ شبكة بعد التقاط موافقة محتملة',
    'يُلغى النص المؤقت «اعتمد» ولا يرسل أمر ولا يبدأ التسجيل البديل عند وصول الإنهاء.',
    'الخطأ بعد بدء النسخ يلغي الطلب، ويشترط التحويل للتسجيل عدم وجود كلام جزئي.',async page=>{
      await setup(page);
      const out=await run(page,async()=>{
        await mic.tap();const [s]=mic.recognizers;
        s.result([['اعتمد',false]]);s.error('network');s.end();
        return [mic.calls.length,mic.records.length,mic.idle()];
      });
      assert.deepEqual(out,[0,0,true]);
    }),
  scenario(5,'التبديل إلى لوحة الكتابة قبل انتهاء التعرف',
    'يبقى نموذج الكتابة ظاهراً ولا ينفذ النص النهائي الذي كان ينتظر حدث الإنهاء.',
    'نسحب ملكية الجلسة قبل إيقاف المتعرّف حتى لا ينفذ ردّ الإنهاء المتأخر.',async page=>{
      await setup(page);
      const out=await run(page,async()=>{
        await mic.tap();const [s]=mic.recognizers;
        s.result([['افتح الفواتير']]);zimamSetMicTextMorphMode('text');s.end();
        return [mic.calls.length,mic.idle(),currentWorkspaceControlState];
      });
      assert.deepEqual(out,[0,true,'dock']);
    }),
  scenario(6,'انتهاء جلسة ملغاة بينما الميكروفون الجديد يستمع',
    'يبقى متعرّف الجلسة الثانية ومؤقته نشطين ويصل الأمر الثاني وحده.',
    'نتحقق من هوية المتعرّف وصاحب الجلسة قبل أي تنظيف أو تمرير للنتيجة.',async page=>{
      await setup(page);
      const out=await run(page,async()=>{
        await mic.tap();const [first]=mic.recognizers;
        first.result([['ألغِ الفاتورة']]);abortCurrentTurn(false);
        await mic.tap();const second=mic.recognizers[1];
        first.end();const stillListening=dheebanIsListening&&awnSpeechRec===second&&!!awnSilenceTick;
        second.result([['ملخص اليوم']]);second.end();
        return [stillListening,mic.calls.map(c=>c.text),mic.idle()];
      });
      assert.deepEqual(out,[true,['ملخص اليوم'],true]);
    }),
  scenario(7,'انقضاء مهلة الصمت مع تخمين لم يثبت',
    'لا ينفذ أمر مؤقت حتى بعد مهلة الصمت ومهلة انتظار النتيجة النهائية، وتعود الموارد للخمول.',
    'نطلب من المتصفح إنهاء النسخ بعد الصمت ونضع حدّاً زمنياً للانتظار دون اعتماد التخمين.',async page=>{
      await setup(page);
      const out=await run(page,async()=>{
        await mic.tap();const [s]=mic.recognizers;
        s.result([['اعتمد تغيير الراتب',false]]);await mic.sleep(3650);
        return [mic.calls.length,mic.idle()];
      });
      assert.deepEqual(out,[0,true]);
    }),
  scenario(8,'تثبيت الرقم الصحيح بعد ضغط الميكروفون ثانية',
    'ننتظر التصحيح من ٣٠ إلى ٣٠٠، ونمرّر نتيجة واحدة حتى عند تكرار الإنهاء.',
    'طلب الإنهاء اليدوي يسمح بآخر نتيجة نهائية ويرفض ما بعدها.',async page=>{
      await setup(page);
      const out=await run(page,async()=>{
        await mic.tap();const [s]=mic.recognizers;
        s.result([['جهز سلفة لسالم ٣٠',false]]);await mic.tap();
        const pre=mic.calls.length;s.result([['جهز سلفة لسالم ٣٠٠']]);s.end();s.end();
        return [pre,mic.calls.map(c=>c.text),mic.idle()];
      });
      assert.deepEqual(out,[0,['جهز سلفة لسالم ٣٠٠'],true]);
    }),
  scenario(9,'منع المتصفح للخدمة رغم توفر جهاز التسجيل',
    'لا يجري الالتفاف على منع الخدمة بتشغيل مسجل آخر، وينتهي الاستماع مع إتاحة الكتابة.',
    'نفصل حالة رفض الصلاحية عن عطل الشبكة ونمنع التحويل عند الرفض.',async page=>{
      await setup(page);
      const out=await run(page,async()=>{
        await mic.tap();const [s]=mic.recognizers;s.error('service-not-allowed');s.end();await mic.sleep(0);
        return [mic.streams.length,mic.prompts.length,mic.idle(),currentWorkspaceControlState];
      });
      assert.deepEqual(out,[0,1,true,'dock']);
    }),
  scenario(10,'تأخر مسار قياس الصوت حتى بدء جلسة ثانية',
    'تُغلق مسارات القياس المتأخرة فوراً من دون استبدال المقياس الحالي أو تسريب مساراته.',
    'يحمل كل تشغيل للمقياس رقم مراجعة، وأي تدفق متأخر يفقد صلاحيته يُغلق عند وصوله.',async page=>{
      await setup(page,{delay:true});
      const out=await run(page,async()=>{
        await mic.tap();mic.recognizers[0].onstart();mic.cancel();
        await mic.tap();mic.recognizers[1].onstart();
        mic.pending[1]();await mic.sleep(0);mic.pending[0]();await mic.sleep(0);
        const owner=liveMicMeterStream===mic.streams[1];mic.cancel();
        return [owner,mic.streams.map(s=>s.stopped()),mic.idle()];
      });
      assert.deepEqual(out,[true,[[1,1],[1,1]],true]);
    }),
  scenario(11,'تبديل الشركة بين النطق والنتيجة النهائية',
    'لا ينتقل الأمر إلى شركة أخرى عندما تتغير قاعدة العمل قبل اكتمال التحويل.',
    'نربط الالتقاط بهوية قاعدة البيانات والحساب والشركة ونعيد التحقق قبل الإرسال.',async page=>{
      await setup(page);
      const out=await run(page,async()=>{
        await mic.tap();const [s]=mic.recognizers;
        s.result([['عدّل الراتب',false]]);
        db={...db,id:'different'};saasStore.activeTenantId=db.id;
        s.result([['عدّل الراتب إلى ٥٠٠٠']]);s.end();
        return [mic.calls.length,mic.idle()];
      });
      assert.deepEqual(out,[0,true]);
    }),
  scenario(12,'مغادرة الصفحة أثناء جلسة لها قياس حيّ',
    'يُطفأ الميكروفون والمقياس عند المغادرة ولا يُنفذ النص الذي يصل لاحقاً.',
    'نوقف الالتقاط على حدث مغادرة الصفحة وعند إخفائها ونلغي جميع الاستدعاءات المعلقة.',async page=>{
      await setup(page);
      const out=await run(page,async()=>{
        await mic.tap();const [s]=mic.recognizers;s.onstart();await mic.sleep(0);
        window.dispatchEvent(new PageTransitionEvent('pagehide',{persisted:true}));
        s.result([['افتح السند ١٨٤١']]);s.end();
        return [mic.calls.length,mic.streams[0].stopped(),mic.idle()];
      });
      assert.deepEqual(out,[0,[1,1],true]);
    }),
  scenario(13,'إنهاء تسجيل بديل يدوياً بلا نص مكتوب',
    'تضغط مرة أخرى فتصل المقاطع مجتمعة بالترتيب ونوع MP4 الصحيح، حتى عبر حد ٨١٩٢ بايت.',
    'صار الإنهاء يعتمد على حالة المسجل ويجمع المقاطع قبل الترميز، دون الاعتماد على ظهور نص.',async page=>{
      await setup(page,{fallback:true});
      const out=await run(page,async()=>{
        await mic.tap();const [rec]=mic.records;
        rec.chunk('ق'.repeat(4097));await mic.tap();rec.chunk('١٨٤١');await rec.end();
        const audio=mic.calls[0]?.audio;
        const valid=audio&&new TextDecoder().decode(Uint8Array.from(atob(audio.audioBase64),c=>c.charCodeAt(0)))==='ق'.repeat(4097)+'١٨٤١';
        return [mic.calls.length,audio?.audioMimeType,valid,mic.idle(),rec.stream.stopped()];
      });
      assert.deepEqual(out,[1,'audio/mp4',true,true,[1,1]]);
    }),
  scenario(14,'وصول إذن التسجيل بعد إلغاء الطلب',
    'لا يُنشأ مسجل بعد الإلغاء، وتُغلق كل المسارات الممنوحة متأخرة مرة واحدة.',
    'نفحص الجلسة فور عودة طلب جهاز الصوت ونغلق التدفق المتأخر قبل ربطه بالمسجل.',async page=>{
      await setup(page,{fallback:true,delay:true});
      const out=await run(page,async()=>{
        const starting=mic.tap();mic.cancel();mic.pending[0]();await starting;
        return [mic.records.length,mic.streams[0].stopped(),mic.idle()];
      });
      assert.deepEqual(out,[0,[1,1],true]);
    }),
  scenario(15,'وصول حدث إيقاف التسجيل القديم أثناء تسجيل ثانٍ',
    'يظل المسجل الثاني قيد العمل عند وصول نهاية الأول ولا يمكن للأول إرسال مقاطع ملغاة.',
    'يتحقق حدث الإيقاف من الجلسة دون تنظيف موارد مشتركة تخص طلباً أحدث.',async page=>{
      await setup(page,{fallback:true});
      const out=await run(page,async()=>{
        await mic.tap();const [first]=mic.records; first.chunk('old');mic.cancel();
        await mic.tap();const second=mic.records[1];await first.end();
        const current=second===dheebanMediaRecorder && dheebanMicStream===second.stream && !!awnSilenceTick;
        const stops=second.stream.stopped();mic.cancel();await second.end();
        return [current,stops,mic.calls.length,mic.idle()];
      });
      assert.deepEqual(out,[true,[0,0],0,true]);
    }),
  scenario(16,'خطأ مسجل بعد جمع جزء من الكلام',
    'لا يُرسل مقطع غير مكتمل عند تعطل المسجل حتى لو تبعه حدث الإنهاء المعتاد.',
    'لا تُرسل المقاطع إلا عند طلب إنهاء صريح أو صمت بعد كلام، ويُلغي الخطأ الجلسة.',async page=>{
      await setup(page,{fallback:true});
      const out=await run(page,async()=>{
        await mic.tap();const [r]=mic.records;r.chunk('partial');
        r.onerror?.({error:{name:'UnknownError'}});await r.end();
        return [mic.calls.length,mic.idle(),r.stream.stopped()];
      });
      assert.deepEqual(out,[0,true,[1,1]]);
    }),
  scenario(17,'فشل تشغيل المتعرّف داخل مراجعة محلية',
    'يبقى السجل المحلي في المراجعة بلا رفع صوت أو طلب إذن سحابي بعد فشل بدء التعرف.',
    'التحويل السحابي محظور طوال المراجعة المحلية وننظف مؤقت المتعرّف المعطّل.',async page=>{
      await setup(page,{throwing:true});
      const out=await run(page,async()=>{
        const review=z21Session={sample:null};await mic.tap();
        return [review===z21Session,mic.records.length,mic.prompts.length,mic.idle()];
      });
      assert.deepEqual(out,[true,0,1,true]);
    }),
  scenario(18,'تعطل الشبكة دون وجود خدمة موصولة',
    'لا يتم جمع صوت لا يمكن معالجته، وتُفتح الكتابة وتُلغى مؤقتات الانتظار.',
    'نراجع توافر خدمة متصلة قبل طلب صلاحية التسجيل البديل.',async page=>{
      await setup(page,{disconnected:true});
      const out=await run(page,async()=>{
        await mic.tap();const [s]=mic.recognizers;s.error('network');s.end();await mic.sleep(0);
        return [mic.streams.length,mic.prompts.length,currentWorkspaceControlState,mic.idle()];
      });
      assert.deepEqual(out,[0,1,'dock',true]);
    }),
  scenario(19,'صمت قصير داخل عبارة ثم صمت نهائي أثناء التسجيل',
    'لا يقطع الصمت القصير التسجيل، ويتوقف بعد صمت أطول من ١٫٨ ثانية ويرسل المقطعين مرة واحدة.',
    'يعاد ضبط مهلة الصمت عند عودة مستوى الصوت فوق العتبة، ونحمي الإرسال من تكرار حدث النهاية.',async page=>{
      await setup(page,{fallback:true});
      const out=await run(page,async()=>{
        await mic.tap();const [r]=mic.records;
        mic.meter.level=0.12;r.chunk('abc');await mic.sleep(300);
        mic.meter.level=0;await mic.sleep(360);const mid=r.state;
        mic.meter.level=0.08;r.chunk('def');await mic.sleep(300);
        mic.meter.level=0;await mic.sleep(2200);const end=r.state;
        await r.end();await r.end();
        return [mid,end,mic.calls.map(c=>atob(c.audio.audioBase64)),mic.idle()];
      });
      assert.deepEqual(out,['recording','inactive',['abcdef'],true]);
    }),
  scenario(20,'سلسلة أوامر من زر الميكروفون إلى السند التجريبي',
    'يُعرض تنبيه المزود مرة واحدة وتبدأ التجربة بالعربية السعودية وتبقى معزولة عند إعادة فتح الميكروفون من واجهة التحكم، ويظهر سند ١٨٤١ بقيمة ٢٤٠٠ دون مساس بسجلات الشركة.',
    'تستخدم أزرار الميكروفون المسار ذاته مع الإبقاء على جلسة المراجعة وخياراتها للأمر التالي.',async page=>{
      await setup(page,{actual:true,disconnected:true});
      const out=await run(page,async()=>{
        authSession={role:'super_admin'};const before=JSON.stringify(db);
        document.getElementById('dheeban-emblem-wrap').click();const [first]=mic.recognizers;
        first.result([['جرب بيانات وهمية']]);first.end();await mic.sleep(0);
        const sample=z21Session?.sample;
        await toggleDheebanVoiceMic();const second=mic.recognizers[1];
        second?.result([['افتح السند'],['١٨٤١']]);second?.end();await mic.sleep(0);
        return [mic.prompts.length,first.lang,!!sample&&sample===z21Session?.sample,document.getElementById('z21local')?.textContent.includes('2,400'),JSON.stringify(db)===before,mic.idle()];
      });
      assert.deepEqual(out,[1,'ar-SA',true,true,true,true]);
    })
];
