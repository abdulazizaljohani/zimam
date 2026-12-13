'use strict';
// node qa/voice-service.cjs [index.html]
// Chromium encodes a synthetic tone and silence. Only the input device, network,
// and speech output are simulated. The Arabic words are canned service responses.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { chromium } = require('playwright');

const source = fs.readFileSync(process.argv[2] || path.join(__dirname, '..', 'index.html'), 'utf8');
const anchor = '      // Wire Command Palette Listeners';
assert.equal(source.split(anchor).length, 2);
const html = source.replace(anchor, 'window.__testService=(code,arg)=>eval("("+code+")")(arg);\n' + anchor);
const app = 'https://zimam.test/zimam/';
const service = new URL('/api/voice/transcribe', app).href;
const mockReply = 'جرب التتبع';

function installDevices() {
  const test = window.devices = { tracks: [], prompts: [] };
  Object.defineProperty(navigator, 'mediaDevices', { value: {
    async getUserMedia() {
      const ctx = new AudioContext();
      test.ctx = ctx;
      await ctx.resume();
      const src = ctx.createOscillator(), gain = ctx.createGain(), dest = ctx.createMediaStreamDestination();
      src.frequency.value = 450;
      gain.gain.value = 0.12;
      src.connect(gain).connect(dest);
      src.start(ctx.currentTime + 0.15);
      src.stop(ctx.currentTime + 1.1);
      test.tracks.push(...dest.stream.getAudioTracks());
      return dest.stream;
    }
  }});
  window.SpeechRecognition = window.webkitSpeechRecognition = undefined;
  Object.defineProperty(window, 'speechSynthesis', {value: {
    cancel(){}, getVoices: () => [], speak: u => queueMicrotask(() => u.onend?.())
  }});
  window.confirm = prompt => { test.prompts.push(prompt); return true; };
}

function checkClip(post, route, company, token) {
  const {url, headers, body} = post;
  if (route === 'private') {
    assert.equal(url, service);
    assert.equal(headers['x-zimam-company'], company);
    assert(!headers['x-goog-api-key'] && !headers.authorization);
    assert.match(headers['content-type'], /^audio\/webm\b/);
    assert.deepEqual([...body.subarray(0,4)], [0x1a,0x45,0xdf,0xa3]);
    assert(body.length > 1000);
    return body.length;
  }
  assert.equal(headers['x-goog-api-key'], token);
  assert(!headers['x-zimam-company']);
  const request = JSON.parse(body);
  assert(!request.tools && !request.toolConfig);
  assert.equal(request.contents.length,1);
  assert.equal(request.contents[0].role,'user');
  assert.equal(request.contents[0].parts.length,1);
  const part = request.contents[0].parts[0];
  assert.deepEqual(Object.keys(part),['inlineData']);
  assert.equal(part.inlineData.mimeType, 'audio/wav');
  const bytes = Buffer.from(part.inlineData.data,'base64');
  assert.equal(bytes.toString('ascii',0,4),'RIFF');
  assert.equal(bytes.toString('ascii',8,12),'WAVE');
  assert.equal(bytes.readUInt32LE(4),bytes.length-8);
  assert.equal(bytes.readUInt16LE(20),1); // uncompressed PCM
  assert.equal(bytes.readUInt16LE(22),1); // one channel
  assert.equal(bytes.readUInt32LE(24),16000);
  assert.equal(bytes.readUInt16LE(34),16);
  assert.equal(bytes.readUInt32LE(40),bytes.length-44);
  assert(bytes.length>1000 && bytes.subarray(44).some(v=>v!==0));
  return bytes.length;
}

async function run(browser, route, result) {
  const ctx = await browser.newContext({serviceWorkers:'block', locale:'ar-SA', timezoneId:'Asia/Riyadh',
    hasTouch:true, isMobile:true, viewport:{width:390,height:844}});
  const page = await ctx.newPage();
  const inApp = (fn,arg) => page.evaluate(([code,value])=>window.__testService(code,value),[String(fn),arg]);
  const errors = [], posts = [], unexpected = [], aborted = [];
  const token = 'not-a-key-' + randomUUID();
  try {
    page.on('pageerror',e=>errors.push(e.message));
    page.on('requestfailed',req=>{ if (req.url()===service) aborted.push(req.failure()?.errorText); });
    await page.addInitScript(installDevices);
    await ctx.routeWebSocket('**/*', ws=>ws.close());
    await ctx.route('**/*', r=>{
      const req = r.request(), url = req.url(), u = new URL(url);
      if (url === app && req.method()==='GET') return r.fulfill({contentType:'text/html; charset=utf-8',body:html});
      const google = u.origin==='https://generativelanguage.googleapis.com';
      const headers = {'access-control-allow-origin':new URL(app).origin,
        'access-control-allow-headers':'content-type, x-goog-api-key','access-control-allow-methods':'GET, POST, OPTIONS'};
      if (u.searchParams.has('key') || url.includes(token)) errors.push('credential in query string');
      if (google && req.method()==='OPTIONS') return r.fulfill({status:204,headers});
      if (google && req.method()==='GET' && u.pathname==='/v1beta/models' && route==='gemini')
        return r.fulfill({headers,json:{models:[{name:'models/gemini-2.5-flash',supportedGenerationMethods:['generateContent']}]}});
      if (req.method()==='POST') {
        posts.push({url,headers:req.headers(),body:req.postDataBuffer()});
        if (url===service && result==='timeout') return; // wait for the real AbortController
        if (url===service && route==='private') return result==='limited'
          ? r.fulfill({status:429,json:{ok:false,code:'rate_limited',detail:'REDACT_THIS'}})
          : r.fulfill({json:{ok:true,text:mockReply}});
        if (route==='gemini' && google && u.pathname.endsWith(':generateContent')) {
          const parts = [{text:mockReply}];
          if (result==='tool') parts.push({functionCall:{name:'mock_tool',args:{}}});
          return r.fulfill({headers,json:{candidates:[{content:{role:'model',parts},finishReason:'STOP'}]}});
        }
      }
      if (['fetch','xhr'].includes(req.resourceType()) || req.method()!=='GET') unexpected.push(u.pathname);
      return r.abort();
    });
    await page.goto(app,{timeout:45000});
    const company = await inApp(({route,token})=>{
      const sel=document.querySelector('#zimam-voice-route');
      runtimeGeminiKeyCache=token;
      sel.value=route;
      sel.dispatchEvent(new Event('change',{bubbles:true}));
      devices.initial=JSON.stringify(db);
      return db.id;
    },{route,token:route==='private' && result==='ok' ? '' : token});
    assert(company);
    assert.equal(posts.length,0);
    await page.locator('#zimam-record-once').tap({timeout:8000});
    await page.waitForFunction(()=>devices.tracks[0]?.readyState==='ended' &&
      document.querySelector('#dheeban-emblem-wrap').dataset.dheebanState==='idle' &&
      !!document.getElementById('dheeban-agent-transcript').textContent.trim(),null,{timeout:36000});
    const state = await inApp(token=>({
      idle: !micCapture && !dheebanIsListening && !awnSilenceTick && !dheebanMediaRecorder,
      prompts: devices.prompts, tracks:devices.tracks.length, unchanged:devices.initial===JSON.stringify(db),
      local:JSON.stringify(localStorage).includes(token)||JSON.stringify(sessionStorage).includes(token),
      mode:document.getElementById('zo-control').dataset.mode,
      rows:document.querySelectorAll('#zo-list [data-zo-row]').length,
      answer:document.getElementById('dheeban-agent-transcript').textContent
    }),token);
    assert.deepEqual(errors,[]);
    assert.deepEqual(unexpected,[]);
    assert.equal(state.prompts.length,1);
    assert.match(state.prompts[0],route==='private'?/OpenAI/:/Gemini/);
    assert.equal(state.tracks,1);
    assert(state.idle && state.unchanged && !state.local);
    assert.equal(posts.length,1);
    const bytes=checkClip(posts[0],route,company,token);
    if (result==='ok') {
      assert.equal(state.mode,'demo');
      assert.equal(state.rows,3);
      assert.match(state.answer,/التجربة/);
    } else {
      assert.notEqual(state.mode,'demo');
      assert.equal(state.rows,0);
      assert.doesNotMatch(state.answer,/REDACT_THIS|التجربة/);
      if (result==='limited') assert.match(state.answer,/الطلبات/);
      if (result==='timeout') {
        assert.match(state.answer,/مهلة/);
        assert.equal(aborted.length,1);
      }
      if (result==='tool') assert.match(state.answer,/واضح/);
    }
    console.log('PASS',route,result,bytes,'bytes, demo rows:',state.rows);
  } finally {
    await page.evaluate(()=>window.devices?.ctx?.close()).catch(()=>{});
    await ctx.close();
  }
}

(async()=>{
  const browser=await chromium.launch({headless:true,
    executablePath:process.env.CHROMIUM_PATH || (fs.existsSync('/usr/bin/chromium')?'/usr/bin/chromium':undefined),
    args:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND']});
  try {
    for (const [route,result] of [['private','ok'],['gemini','ok'],['private','limited'],['gemini','tool'],['private','timeout']])
      await run(browser,route,result);
  } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exitCode=1});
