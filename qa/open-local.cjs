'use strict';
// Check the downloadable file off-network. No provider, speech or app state injected.
const {chromium}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs');
const {pathToFileURL}=require('node:url');
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||(fs.existsSync('/usr/bin/chromium')?'/usr/bin/chromium':undefined)});
 try{
  const p=await browser.newPage({viewport:{width:390,height:844},isMobile:true,locale:'ar-SA',serviceWorkers:'block',timezoneId:'Asia/Riyadh'});
  p.setDefaultTimeout(7000);
  const faults=[];
  p.on('pageerror',e=>faults.push(e.message));
  await p.route('**/*',r=>r.request().url().startsWith('file:')?r.continue():r.abort());
  await p.goto(pathToFileURL(process.argv[2]||'index.html').href);
  assert.equal(await p.locator('meta[name=version]').getAttribute('content'),'22.0.0');
  await p.locator('#z-attention').click();
  await p.locator('#dheeban-result-stage').waitFor({state:'visible'});
  assert.match(await p.locator('#dheeban-result-stage').innerText(),/أولوي|الربط/);
  assert.deepEqual(faults,[]);
  console.log('PASS local index.html opens offline with responsive tools and priorities');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
