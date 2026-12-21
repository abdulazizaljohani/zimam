'use strict';
const {chromium}=require('playwright');
const {open}=require('./browser.cjs');
const assert=require('node:assert/strict');
(async()=>{
 const b=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH});
 try{
  for(const width of [360,390]){
    const {page,ctx,$,fit}=await open(b,width);
    await $('#demo').tap();await $('#report').waitFor();
    await $('nav a[href="./diesel/"]').tap();await $('#custom').waitFor();await $('#demo').tap();
    assert.match(await $('#headline').innerText(),/23 لتر/);
    await $('nav a[href="../driver/"]').tap();await $('#shoot').waitFor();
    await $('[data-lang=bn]').tap();await $('#sample').tap();await $('#review').tap();
    assert.match(await $('#money').innerText(),/300\.00/);
    await $('nav a[href="../"]').tap();await $('#tickets').waitFor();
    assert(!await $('#report').isVisible());assert.equal(await $('#wayText').inputValue(),'');
    await fit();assert.equal(ctx.pages().length,1);
    await ctx.close();console.log('PASS three labs, one tab, no retained data',width);
  }
 }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
