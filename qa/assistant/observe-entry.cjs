'use strict';
// Cross-version observations only. No clicks on old sign-in links, no
// device or company grant, no provider requests, no write confirmation.
const assert=require('node:assert/strict');
const {session}=require('./browser.cjs');
(async()=>{
  const app=await session();
  const {$,p,ask}=app;
  try{
    const facts=await p.evaluate(()=>{
      const el=id=>document.getElementById(id);
      const login=el('zl-login-t');
      return {
        width:window.innerWidth,height:window.innerHeight,dir:document.documentElement.dir,
        signInElement:login.tagName,opensTab:login.target==='_blank',
        speechOutput:el('zimam-speech-output').value,
        pollingModes:[...(el('zl-rate')?.options||[])].map(o=>o.value),
        deviceOptIn:!!el('zl-device-save')
      };
    });
    await $('dheeban-workspace-status-btn').tap();
    await $('btn-close-dheeban-conn').waitFor();
    facts.settings=await p.evaluate(()=>{
      const visible=id=>{
        const e=document.getElementById(id);
        return !!e&&!e.closest('details:not([open])')&&e.checkVisibility({checkVisibilityCSS:true});
      };
      return {assistant:visible('zc-panel'),language:visible('zc-reply'),size:visible('zc-size'),
        gatewayButton:visible('zc-pair'),directGeminiKey:visible('dheeban-key-vault-in'),
        serviceKeyBeforePairing:visible('zc-key')};
    });
    await $('btn-close-dheeban-conn').tap();
    const ledger=()=>p.evaluate(()=>{
      const db=window.__ZIMAM_OS_V21__.getActiveDb();
      return JSON.stringify([db.trips,db.drivers,db.employees,db.journalEntries]);
    });
    const before=await ledger();
    await ask('اعرض العمال');
    facts.roster=await $('zc-local').isVisible();
    await ask('أضف موظف سمير اختبار');
    facts.review=await $('voice-action-review').isVisible();
    const words=await $('voice-action-review').allTextContents();
    facts.benefitRiskAlternative=['الفائدة','المخاطر','البديل'].every(w=>words.join('').includes(w));
    await ask('إلغاء');
    assert.equal(await ledger(),before);assert.equal(app.calls.length,0);
    app.pass('Observation used an empty local company without approvals or external requests');
    console.log(JSON.stringify(facts,null,2));
  }finally{await app.close()}
})().catch(e=>{console.error(e.stack?.slice(0,600));process.exitCode=1});
