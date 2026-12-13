'use strict';
// node qa/voice-input.cjs [index.html] [optional screenshot directory]
// Android-sized Chromium, emulated speech events and fake microphone. No live user,
// hardware, credentials, speech providers or GPS service are touched.
const {chromium}=require('playwright');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const html=fs.readFileSync(process.argv[2]||'index.html','utf8');
const anchor='      // Wire Command Palette Listeners';
const url='https://zimam.test/zimam/';
const pics=process.argv[3];
if(pics)fs.mkdirSync(pics,{recursive:true});
assert.equal(html.split(anchor).length,2);

(async()=>{
 const browser=await chromium.launch({
  executablePath:process.env.CHROMIUM_PATH||(fs.existsSync('/usr/bin/chromium')?'/usr/bin/chromium':undefined),headless:true
 });
 try{
  const p=await browser.newPage({locale:'ar-SA',timezoneId:'Asia/Riyadh',hasTouch:true,isMobile:true,serviceWorkers:'block',
   userAgent:'Mozilla/5.0 (Linux; Android 14; TEST) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.0.0 Mobile Safari/537.36',
   viewport:{width:360,height:840}});
  const errors=[];
  p.on('pageerror',e=>errors.push(e.message));
  p.setDefaultTimeout(5500);
  await p.route('**/*',r=>r.request().url()===url?
   r.fulfill({contentType:'text/html; charset=utf-8',body:html.replace(anchor,
    'window.inZimam = fn=>eval("("+fn+")")();\n'+anchor)}):r.abort());
  await p.goto(url,{timeout:45000});
  const run=fn=>p.evaluate(code=>window.inZimam(code),String(fn));
  const screen=async name=>{if(pics)await p.screenshot({path:path.join(pics,name+'.png'),animations:'disabled'})};
  const mic=p.locator('#dheeban-emblem-wrap'),alt=p.locator('#zimam-record-once'),discard=p.locator('#zimam-mic-discard');
  const caption=()=>p.locator('#dheeban-agent-transcript').innerText();
  let passed=0;
  function test(name){assert.deepEqual(errors,[]);console.log('PASS',++passed,name)}
  await run(()=>{
   const t=window.trace={streams:[],prompts:[],records:[],calls:[],recognizers:[],target:'private',enabled:true,
    allow:true,level:0.04};
   window.confirm=msg=>{t.prompts.push(msg);return t.allow};
   window.SpeechRecognition=window.webkitSpeechRecognition=class{
    constructor(){t.rec=this;t.recognizers.push(this)}
    start(){if(t.reject)throw new DOMException('Permission denied','NotAllowedError');this.onstart?.()}
    stop(){this.stopped=true}
    abort(){}
    result(text,final=true){this.onresult?.({results:[Object.assign([{transcript:text}],{isFinal:final})],resultIndex:0})}
   };
   const noop=()=>{};
   dheebanAudioCtx={state:'running',createMediaStreamSource:()=>({connect:noop,disconnect:noop}),
    createAnalyser:()=>({frequencyBinCount:32,disconnect:noop,getFloatTimeDomainData:a=>a.fill(t.level),
      getByteFrequencyData:view=>view.fill(15)})};
   window.MediaRecorder=class {
    static isTypeSupported(type){return type==='audio/webm;codecs=opus'}
    constructor(stream,opts){this.stream=stream;this.mimeType=opts.mimeType;t.records.push(this);t.record=this}
    start(){this.state='recording'}
    stop(){
     if(this.stream.track.stops)throw Error('Encoder tracks stopped too early');
     this.state='inactive';
     this.ondataavailable?.({data:new Blob(['unit'],{type:this.mimeType})});
     if(!t.deferStop)queueMicrotask(()=>this.onstop?.());
    }
   };
   Object.defineProperty(navigator,'mediaDevices',{value:{getUserMedia(){
    const track={stops:0,stop(){this.stops++}};
    const s={track,getTracks:()=>[track]};t.streams.push(s);
    if(t.delay)return new Promise(resolve=>{t.resolve=()=>resolve(s)});
    return Promise.resolve(s)
   }}});
   isDheebanGeminiConnected=()=>t.enabled;
   if(typeof hasZimamTranscriber==='function')hasZimamTranscriber=()=>t.enabled;
   else window.hasZimamTranscriber=()=>t.enabled;
   if(typeof zimamVoiceRoute==='function')zimamVoiceRoute=()=>t.target;
   else window.zimamVoiceRoute=()=>t.target;
   if(typeof zimamVoiceTarget==='function')zimamVoiceTarget=()=>t.target;
   else window.zimamVoiceTarget=()=>t.target;
   processDheebanUserCommand=async(text,audio,voice)=>{t.calls.push({text,audio,voice})};
   t.idle=()=>!dheebanIsListening&&!micCapture&&!awnSpeechRec&&!dheebanMediaRecorder&&!liveMicMeterTick&&!dheebanMicStream&&!awnSilenceTimeout&&!awnSilenceTick;
   t.tenant=()=>JSON.stringify(db);
   t.original=t.tenant();
  });
  await screen('01-voice-controls');
  await mic.tap();await p.waitForTimeout(130);
  assert.deepEqual(await run(()=>[trace.rec.lang,trace.streams.length,dheebanIsListening,document.getElementById('zimam-live-audio-bars').hidden]),['ar-SA',0,true,true]);
  assert(await discard.isVisible());
  await screen('02-browser-recognition');
  test('mobile recognition uses no secondary getUserMedia stream');
  for(const width of [320,360,390,430]){
   await p.setViewportSize({width,height:840});await p.waitForTimeout(280);
   const fit=await p.evaluate(()=>[...document.querySelectorAll('#zimam-mic-discard,#btn-mic-tilt-to-text,#zimam-morph-voice-slot,#zimam-single-upload-btn,#dheeban-emblem-wrap')].every(el=>{
    const b=el.getBoundingClientRect();return b.width>0&&b.left>=-.5&&b.right<=innerWidth+.5
   }));
   assert(fit,'mic focus width '+width);
  }
  test('mic, cancel and controls fit at 320, 360, 390 and 430 CSS pixels');
  await run(()=>{const r=trace.rec;r.result('سجل ديزل عشرة',false);r.result('سجل ديزل عشرة لتر للشاحنة ١٢٣٤');r.onend();r.onend()});
  assert.deepEqual(await run(()=>[trace.calls.length,trace.calls[0].text,trace.idle()]),[1,'سجل ديزل عشرة لتر للشاحنة ١٢٣٤',true]);
  test('final transcript is dispatched exactly once through the visible control');
  await mic.tap();await run(()=>{trace.rec.onerror({error:'no-speech'});trace.rec.onend()});
  assert.match(await caption(),/تسجيل بديل/);
  assert(await alt.isVisible());assert.equal(await run(()=>trace.streams.length),0);
  await screen('03-no-speech');
  test('no-speech leaves an actionable message and never uploads automatically');
  await run(()=>trace.allow=false);await alt.tap();
  assert.deepEqual(await run(()=>[trace.prompts.at(-1).includes('OpenAI'),trace.streams.length,trace.idle()]),[true,0,true]);
  test('fallback names the selected service and respects refusal');
  await run(()=>trace.allow=true);await alt.tap();
  await p.waitForTimeout(270);await screen('04-recording');
  assert.deepEqual(await run(()=>[trace.records.length,trace.record.state,trace.streams.length]),[1,'recording',1]);
  await mic.tap();await p.waitForTimeout(100);
  await run(()=>trace.record.onstop());
  assert.deepEqual(await run(()=>[trace.calls.length,trace.calls[1]?.audio?.audioMimeType,trace.calls[1]?.voice,trace.streams[0].track.stops,trace.idle()]),[2,'audio/webm',true,1,true]);
  test('explicit recording bypasses a broken recognizer, flushes the encoder first and dispatches once');
  await alt.tap();await discard.tap();await run(()=>trace.record.onstop());
  assert.deepEqual(await run(()=>[trace.calls.length,trace.idle(),trace.streams.at(-1).track.stops]),[2,true,1]);
  test('cancel prevents a late encoder callback from uploading');
  await run(()=>trace.delay=true);await alt.tap();await discard.tap();await run(()=>trace.resolve());
  assert.deepEqual(await run(()=>[trace.calls.length,trace.records.length,trace.streams.at(-1).track.stops,trace.idle()]),[2,2,1,true]);
  test('permission arriving after cancellation immediately closes the track');
  await run(()=>{trace.delay=false;trace.deferStop=true});await alt.tap();await mic.tap();
  await run(()=>{trace.target='gemini';return trace.record.onstop()});
  assert.match(await caption(),/تغيّر/);
  assert.deepEqual(await run(()=>[trace.calls.length,trace.idle()]),[2,true]);
  test('provider change while encoding expires consent');
  await run(()=>{trace.deferStop=false;trace.reject=true;trace.before=trace.streams.length});
  await mic.tap();assert.match(await caption(),/إذن/);
  assert.deepEqual(await run(()=>[trace.idle(),trace.streams.length===trace.before]),[true,true]);
  test('synchronous permission rejection cannot switch routes');
  await run(()=>{trace.reject=false;trace.before=trace.prompts.length;z21TrialActive=true});await alt.tap();
  assert.match(await caption(),/المراجعة المحلية/);
  await run(()=>{z21TrialActive=false;z21Session={sample:null}});await alt.tap();
  assert.deepEqual(await run(()=>[trace.before===trace.prompts.length,trace.calls.length,trace.idle()]),[true,2,true]);
  await run(()=>{z21Session=null;trace.enabled=false});await alt.tap();
  assert.match(await caption(),/إعدادات الربط/);
  test('local reviews, trial and missing transcriber never prompt for audio');
  await run(()=>{trace.enabled=true;trace.level=0});await alt.tap();await p.waitForTimeout(790);await mic.tap();
  assert.deepEqual(await run(()=>[trace.calls.length,trace.idle()]),[2,true]);
  test('a silent PCM stream cannot dispatch on manual stop');
  await run(()=>trace.level=.04);await mic.tap();
  await run(()=>{const old=authSession.role;authSession.role='different';trace.rec.result('أكد التنفيذ');trace.rec.onend();authSession.role=old});
  assert.deepEqual(await run(()=>[trace.calls.length,trace.idle()]),[2,true]);
  test('in-place permission change invalidates the pending recognition');
  await mic.tap();await run(()=>{trace.rec.result('تأكيد',false);document.getElementById('btn-mic-tilt-to-text').click();trace.rec.onend()});
  assert.deepEqual(await run(()=>[currentWorkspaceControlState,trace.calls.length,trace.idle(),trace.original===trace.tenant()]),['dock',2,true,true]);
  test('switching to typing cancels interim speech and leaves business data untouched');
  await p.waitForTimeout(180);await mic.focus();
  await p.keyboard.down('Space');await p.keyboard.down('Space');await p.keyboard.up('Space');
  assert.deepEqual(await run(()=>[dheebanIsListening,!!trace.rec.stopped,trace.calls.length]),[true,false,2]);
  test('holding Space starts listening once without stopping the recognizer on repeat');
  await p.waitForTimeout(300);
  await run(()=>{trace.before=trace.recognizers.length;trace.rec.result('تأكيد',false)});
  const b=await mic.boundingBox();
  const x=b.x+b.width/2,y=b.y+b.height/2;
  await p.mouse.move(x,y);await p.mouse.down();await p.mouse.move(x-50,y,{steps:4});await p.mouse.up();
  await run(()=>{trace.rec.result('تأكيد');trace.rec.onend()});
  assert.deepEqual(await run(()=>[trace.recognizers.length===trace.before,currentWorkspaceControlState,
   trace.calls.length,trace.idle(),trace.original===trace.tenant()]),[true,'dock',2,true,true]);
  test('horizontal pointer swipe ignores the trailing click and a delayed final confirmation');
  console.log('PASS',passed,'mobile UI checks with simulated input.');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
