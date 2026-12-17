'use strict';
// Optional independent size sweep, using the unmodified page at every width.
const assert=require('node:assert/strict');
const {connected,chat}=require('./profiles.cjs');
const question='Ninawezaje kukadiria gharama ya matengenezo kwa kila lori?';
const reply='Gawanya gharama kwa umbali wa kila lori.\nراجع تكلفة كل كيلومتر.\n'+'QA-LONG-COLUMN-'.repeat(5);
(async()=>{
  for(const [width,height] of [[320,640],[360,800],[390,844],[430,932]]){
    const app=await connected({answer:()=>chat(reply)});
    const {p,$,settings,link,choose,ask,providers,noSecrets}=app;
    try{
      await p.setViewportSize({width,height});
      const fit=async id=>{
        const m=await $(id).evaluate(e=>{
          const r=e.getBoundingClientRect(),c=getComputedStyle(e);
          return {left:r.left,right:r.right,width:e.clientWidth,content:e.scrollWidth,height:r.height,
            font:parseFloat(c.fontSize),line:parseFloat(c.lineHeight),dir:document.documentElement.dir};
        });
        assert.equal(m.dir,'rtl');
        assert(m.left>=-1&&m.right<=width+1&&m.width>0&&m.content<=m.width+1,
          JSON.stringify({width,id,m}));
        return m;
      };
      await settings();
      await $('zc-size').selectOption('26');
      await $('zc-mic').selectOption('other');
      await $('zc-mic-tag').fill('bad code');
      await $('zc-mic-tag').press('Tab');
      assert.equal(await $('zc-mic-tag').getAttribute('aria-invalid'),'true');
      for(const k of ['mic','reply']){
        await $('zc-'+k).selectOption('other');
        const field=$('zc-'+k+'-tag');
        await field.fill('sw-KE');await field.press('Tab');
        assert.equal(await field.getAttribute('aria-invalid'),null);
      }
      assert.equal(await p.locator('html').getAttribute('data-zimam-mic'),'sw-KE');
      await fit('zc-panel');
      assert((await fit('zc-pair')).height>=44);
      await link();await fit('zc-panel');
      assert((await fit('zc-activate')).height>=44);
      await choose();await $('btn-close-dheeban-conn').tap();
      await ask(question);await $('zc-advice').waitFor();
      assert.equal(providers.length,1);
      const body=providers[0].body;
      assert.match(body.messages[0].content,/sw-KE/);
      assert.equal(body.messages.at(-1).content,question);
      assert.equal(await $('zc-advice').textContent(),reply);
      const result=await fit('zc-advice');
      assert.equal(result.font,26);assert(result.line>=39);
      assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
      await noSecrets();
      console.log('PASS readability',width,height,'rtl, font',result.font,'px, line',result.line,'px, reply max',result.width,'px');
    }finally{await app.close()}
  }
})().catch(e=>{console.error(e.stack?.slice(0,650));process.exitCode=1});
