'use strict';
const assert=require('node:assert/strict');
const {connected,chat}=require('./profiles.cjs');
const receipt='WEIGHBRIDGE\nTicket No: 00071\nPlate: 1234\nDate: 17/12/2026\nGross Weight: 40000 kg\nTare Weight: 12000 kg\nNet Weight: 28000 kg';
const userSpeech='Give me one tip for the workshop';
const tip='Check the appointment list before ordering parts.';
let speech;
function answer(c){
  if(c.url.endsWith('/audio/transcriptions'))return Response.json({text:speech});
  return chat(Array.isArray(c.body.messages.at(-1).content)?receipt:tip);
}
// Real browser recorder and WebM encoder, synthetic tone and a stubbed provider.
// No host microphone, external credentials, OCR engine, or live connection.
function devices(){
  window.tracks=[];
  Object.defineProperty(navigator,'mediaDevices',{value:{
    async getUserMedia(){
      const ctx=new AudioContext();
      await ctx.resume();
      const source=ctx.createOscillator(),gain=ctx.createGain(),stream=ctx.createMediaStreamDestination();
      source.frequency.value=440;gain.gain.value=0.15;
      source.connect(gain).connect(stream);
      source.start(ctx.currentTime+0.08);source.stop(ctx.currentTime+1.1);
      tracks.push(...stream.stream.getAudioTracks());
      return stream.stream;
    }
  }});
}
(async()=>{
  const app=await connected({answer});
  const {p,$,providers,ask,shot,pass,noSecrets,settings}=app;
  const approve=ok=>p.evaluate(ok=>{window.approve=ok},ok);
  const question=()=>p.evaluate(()=>window.questions.at(-1));
  const words=$('dheeban-agent-transcript');
  const snapshot=()=>p.evaluate(()=>{
    const db=window.__ZIMAM_OS_V21__.getActiveDb();
    return JSON.stringify([db.trips,db.dieselPayments,db.clientInvoices,db.journalEntries,db.employees,db.trucks]);
  });
  async function record(text){
    speech=text;
    const n=await p.evaluate(()=>tracks.length);
    await $('zimam-record-once').tap();
    await p.waitForFunction(n=>window.tracks.length>n&&tracks.at(-1).readyState==='ended'&&
      document.getElementById('dheeban-emblem-wrap').dataset.dheebanState==='idle',n,{timeout:22500});
    assert.match(await question(),/طلب ثان/);
  }
  async function upload(){
    const image=await p.evaluate(text=>{
      const canvas=document.createElement('canvas');canvas.width=800;canvas.height=500;
      const brush=canvas.getContext('2d');brush.fillStyle='white';brush.fillRect(0,0,800,500);
      brush.fillStyle='black';brush.font='28px sans-serif';
      text.split('\n').forEach((s,i)=>brush.fillText(s,30,50+i*60));
      return canvas.toDataURL('image/jpeg').split(',')[1];
    },receipt);
    const [event]=await Promise.all([p.waitForEvent('filechooser'),$('zimam-single-upload-btn').tap()]);
    await event.setFiles({name:'test-receipt.jpg',mimeType:'image/jpeg',buffer:Buffer.from(image,'base64')});
    await $('scan-docNo').waitFor();
    assert.match(await question(),/صورة هذا السند/);
  }
  const dialog=$('zimam-scan-review');
  async function close(){await dialog.getByRole('button',{name:'إغلاق'}).tap();await dialog.waitFor({state:'detached'})}
  try{
    await app.ready();await p.evaluate(devices);
    const initial=await snapshot();
    await approve(false);await $('zimam-record-once').tap();
    await words.getByText(/لم يُرسل صوت/).waitFor();
    assert.equal(await p.evaluate(()=>tracks.length),0);assert.equal(providers.length,0);
    pass('Declining a recording does not request a stream or contact a provider');
    await approve(true);await record('اعرض العمال');await $('zc-local').waitFor();
    assert.equal(providers.length,1);
    const {url,body}=providers[0];
    assert.equal(url,'https://api.openai.com/v1/audio/transcriptions');
    assert.equal(body.get('language'),'ar');
    assert.equal(body.get('model'),'gpt-4o-mini-transcribe');
    assert.deepEqual([...body.keys()].sort(),['file','language','model','response_format']);
    assert.equal(body.get('file').type,'audio/webm');assert(body.get('file').size>500);
    assert.equal(Buffer.from(await body.get('file').arrayBuffer()).subarray(0,4).toString('hex'),'1a45dfa3');
    assert.equal(await snapshot(),initial);
    pass('Real WebM from an oscillator becomes a local list after mocked OpenAI transcription. No additional chat call');
    await settings();await $('zc-profile').waitFor();
    await $('zc-mic').selectOption('en-US');await $('btn-close-dheeban-conn').tap();
    await record(userSpeech);
    await $('zc-advice').getByText(tip).waitFor();
    assert.equal(providers.length,3);
    assert.equal(providers[1].body.get('language'),'en');
    assert.equal(providers[2].body.messages.at(-1).content,userSpeech);
    assert(!JSON.stringify(providers[2].body).includes('audio'));
    pass('An English consultation spends one transcription and one text request with only the transcript');
    await ask('أضف موظف منصور تجربة');await $('voice-action-review').waitFor();
    await record('أكد التنفيذ');
    assert.equal(await snapshot(),initial);assert.equal(providers.length,4);
    assert.match(await words.textContent(),/لم أنفّذ|يلزم|لم يتم|التأكيد/);
    pass('A remote transcript cannot authorize a pending write');
    await approve(false);await upload();
    assert.equal(providers.length,4);assert.equal(await $('scan-docNo').inputValue(),'');
    assert(await dialog.locator('img').isVisible());await close();
    pass('A declined image upload still opens a local manual review');
    await approve(true);await upload();
    assert.equal(providers.length,5);
    const content=providers.at(-1).body.messages.at(-1).content;
    assert.match(content[1].image_url.url,/^data:image\/jpeg;base64,\/9j\//);
    assert.equal(await $('scan-docNo').inputValue(),'00071');
    assert.match(await dialog.innerText(),/اقتراح.*OpenAI/);
    assert.equal(await snapshot(),initial);
    await shot('receipt-review');await close();
    assert.equal(await snapshot(),initial);await noSecrets();
    pass('An approved JPEG upload returns a labelled draft with the leading zeroes intact and no posting after closing');
  }catch(e){
    await shot('media-error');console.log('Visible status',(await words.textContent()).slice(0,100),'provider calls',providers.length);
    throw e;
  }finally{await app.close()}
})().catch(e=>{console.error(e.stack?.slice(0,650));process.exitCode=1})
