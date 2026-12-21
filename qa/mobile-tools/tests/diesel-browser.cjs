'use strict';
const {open}=require('./browser.cjs');
const assert=require('node:assert/strict'),{chromium}=require('playwright');
async function run(browser,w){
  const {page,ctx,$,shot,fit}=await open(browser,w,'diesel/');
  try{
    await shot('diesel-start');
    await $('#demo').tap();await $('#results').waitFor();
    assert.match(await $('#kind').innerText(),/تدريب/);
    assert.match(await $('#headline').innerText(),/23 لتر/);
    for(const [id,pattern] of [['actual',/68 لتر/],['mid',/45 لتر/],['range',/43 إلى 47/],['remaining',/21 لتر/],['cost',/37\.59/]])assert.match(await $('#'+id).innerText(),pattern);
    await shot('diesel-demo');
    await $('#results summary').tap();assert.match(await $('#proof').innerText(),/41\.17/);
    await $('#edit').tap();await $('#loadedRates').fill('٣٩ ٤٢ ٤٤');await $('#price').fill('');
    await $('#compare').tap();assert.match(await $('#mid').innerText(),/42 لتر/);assert.match(await $('#cost').innerText(),/دون سعر/);
    await $('#edit').tap();await $('#empty').fill('');await $('#compare').tap();
    assert.match(await $('#message').innerText(),/المسافة/);
    assert.equal(await $('#results').isVisible(),false);
    await $('#empty').fill('٠');await $('#method').selectOption('stock');await $('#litres').fill('٢٠');await $('#compare').tap();
    assert.match(await $('#message').innerText(),/التعبئة وحدها/);
    await $('#startFuel').fill('٩٠');await $('#endFuel').fill('٤٢');await $('#sameLevel').check();
    await $('#compare').tap();assert.match(await $('#actual').innerText(),/68 لتر/);
    await $('#clearResult').tap();await $('#custom').tap();
    await shot('diesel-custom');
    for(const id of ['litres','price','vehicle','loadedRates','idle','emptyRates','tons'])assert.equal(await $('#'+id).inputValue(),'');
    assert.equal(await $('#sameLevel').isChecked(),false);
    if(w===360){
      for(const [key,val] of Object.entries({vehicle:'تجربة ب',laden:'١٠٠',empty:'١٠٠',tons:'١٢٫٥',idle:'٣٠',idleRate:'٣',litres:'٦٨',margin:'٠',emptyRates:'٢٨ ٢٩ ٣٠',loadedRates:'٤٣ ٤٥ ٤٧',reference:'٢٥'}))await $('#'+key).fill(val);
      await $('#road').selectOption('rolling');await $('#baseRoad').selectOption('flat');await $('#compare').tap();
      assert.match(await $('#message').innerText(),/نفس نوع الطريق/);
      await $('#baseRoad').selectOption('rolling');await $('#compare').tap();
      assert.match(await $('#difference').innerText(),/67\.5/);assert.match(await $('#verdict').innerText(),/ضمن النطاق/);
      await page.reload();assert.equal(await $('#vehicle').inputValue(),'');
      await $('nav a').first().tap();await $('#tickets').waitFor();
    }
    await fit();
  }finally{await ctx.close()}
}
(async()=>{
 const b=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH});
 try{for(const w of [360,390,320,768]){await run(b,w);console.log('PASS diesel',w)}}finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
