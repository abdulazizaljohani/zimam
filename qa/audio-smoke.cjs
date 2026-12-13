'use strict';
// Optional Chromium check for the real Web Audio graph, silence detector and
// MediaRecorder encoder. No hardware input, credentials, live services or user files.
const {chromium} = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

(async()=>{
  const source=fs.readFileSync(process.argv[2] || path.join(__dirname,'..','index.html'),'utf8');
  const anchor='      // Wire Command Palette Listeners';
  assert.equal(source.split(anchor).length,2);
  const html=source.replace(anchor,'window.__audioTest = code => eval("("+code+")")();\n'+anchor);
  const url='https://zimam.test/zimam/';
  const browser=await chromium.launch({
    executablePath:process.env.CHROMIUM_PATH || (fs.existsSync('/usr/bin/chromium')?'/usr/bin/chromium':undefined),
    headless:true
  });
  try {
    const page=await browser.newPage({locale:'ar-SA',serviceWorkers:'block'});
    const errors=[];
    page.on('pageerror',err=>errors.push(err.message));
    await page.route('**/*',r=>r.request().url()===url
      ? r.fulfill({contentType:'text/html; charset=utf-8',body:html}) : r.abort());
    await page.goto(url);
    const result=await page.evaluate(code=>window.__audioTest(code),String(async()=>{
      const ctx=new AudioContext();
      const src=ctx.createOscillator(), gain=ctx.createGain(), dest=ctx.createMediaStreamDestination();
      const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
      const calls=[];
      try {
        await ctx.resume();
        src.connect(gain);
        gain.connect(dest);
        src.frequency.value=450;
        gain.gain.value=0.12;
        Object.defineProperty(navigator,'mediaDevices',{value:{getUserMedia:async()=>dest.stream}});
        window.webkitSpeechRecognition=window.SpeechRecognition=undefined;
        window.confirm=()=>true;
        isDheebanGeminiConnected=()=>true;
        processDheebanUserCommand=async(text,audio)=>calls.push(audio);
        await handleCenterHelmMicTap();
        src.start();
        await sleep(800);
        gain.gain.value=0;
        const started=Date.now();
        while (!calls.length && Date.now()-started<9000) await sleep(100);
        await sleep(250);
        const data=atob(calls[0]?.audioBase64 || '');
        return {
          dispatches:calls.length, mime:calls[0]?.audioMimeType, bytes:data.length,
          header:Array.from(data.slice(0,8),ch=>ch.charCodeAt(0)),
          track:dest.stream.getAudioTracks()[0].readyState,
          listening:dheebanIsListening
        };
      } finally {
        src.disconnect();
        await ctx.close();
      }
    }));
    assert.deepEqual(errors,[]);
    assert.equal(result.dispatches,1);
    assert.equal(result.track,'ended');
    assert.equal(result.listening,false);
    assert(result.bytes>1000);
    if (result.mime==='audio/webm') assert.deepEqual(result.header.slice(0,4),[0x1a,0x45,0xdf,0xa3]);
    else {
      assert.equal(result.mime,'audio/mp4');
      assert.equal(String.fromCharCode(...result.header.slice(4)),'ftyp');
    }
    console.log('PASS 450 Hz',browser.version(),result);
  } finally { await browser.close(); }
})().catch(error=>{console.error(error);process.exitCode=1;});
