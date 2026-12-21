'use strict';
const {chromium}=require('playwright'),{open}=require('./browser.cjs');
const assert=require('node:assert/strict'),path=require('node:path');
const dir=process.argv[2],file=name=>path.join(dir,name);
(async()=>{
 const b=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH});
 try{
   const {page,ctx,$,shot,fit}=await open(b,360);
   const load=(kind,doc)=>$('#'+kind+' input[type=file]').setInputFiles(doc);
   const result=()=>$('#summary').innerText();
   await $('#paste summary').tap();
   await $('#wayText').fill('كشف تجريبي\nالمصدر,رقم السند,صافي كجم\nالمصنع,00073,30000');
   await $('#invText').fill('المصدر,رقم السند,الوزن المفوتر كجم\nالمصنع,00073,27500');
   await $('#readText').tap();await $('#scan').tap();
   assert.equal(await $('[data-result=weight]').count(),0);
   assert.match(await $('#records').innerText(),/سعر طن موجب/);
   await $('#revisit').tap();await $('#rates summary').tap();
   await $('#price').fill('١٠٠');await $('#allowance').fill('١٠٠');await $('#scan').tap();
   assert.match(await result(),/240\.00/);
   await $('[data-result=weight] summary').tap();
   await $('[data-result=weight] .provenance').first().waitFor();
   assert.match(await $('#records').innerText(),/إدخال يدوي للكشف/);
   assert.match(await $('#records').innerText(),/صف 3/);
   await $('#revisit').tap();await $('#paste summary').tap();await $('#invText').fill('المصدر,رقم السند,الوزن المفوتر كجم\nالمصنع,00073,30000');
   assert(await $('#scan').isDisabled());assert.equal(await result(),'');
   await $('#readText').tap();await $('#scan').tap();assert.equal(await $('[data-result=matched]').count(),1);
   await $('#reset').tap();
   await load('tickets',file('training.xlsx'));await $('#scan:enabled').waitFor();
   await load('tickets',file('computed.xlsx'));await $('#message').filter({hasText:'صيغة'}).waitFor();
   assert.equal(await $('#bills .mapping').textContent(),'');assert(await $('#scan').isDisabled());
   const same={name:'repeated.csv',mimeType:'text/csv',buffer:Buffer.from('المصدر,رقم السند,الوزن\nأ,001,25')};
   await load('tickets',same);await $('#tickets .mapping b').waitFor();
   await load('bills',same);await $('#scan:enabled').waitFor();await $('#scan').tap();
   assert.match(await $('#message').innerText(),/مختلفتين/);
   await $('#clear').tap();
   if(process.argv.includes('--bulk')){
     page.setDefaultTimeout(30000);
     const start=performance.now();
     await load('tickets',file('synthetic-6000.xlsx'));await $('#scan:enabled').waitFor();
     await $('#complete').check();await $('#scan').tap();
     await $('#report').waitFor();
     console.log('6000 training waybills, 5998 invoices, desktop Chromium at 360px. Import and automatic test taps to report in',Math.round(performance.now()-start),'ms');
     const text=await result();assert.match(text,/6,000\.00/);assert.match(text,/240\.00/);
     assert.equal(await $('.record').count(),24);
     await $('#more').tap();assert.equal(await $('.record').count(),48);
     await $('#filters button').filter({hasText:'الوزن'}).tap();
     assert.equal(await $('.record').count(),1);assert.match(await $('#records').innerText(),/00073/);
     await shot('bulk');await $('#reset').tap();
   }
   await fit();await ctx.close();
   console.log('PASS input changes, manual provenance, no stale data and same-sheet check');
 }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
