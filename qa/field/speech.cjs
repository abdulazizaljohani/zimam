'use strict';
const {ledger}=require('./documents.cjs');
module.exports=async({open,test,assert,entry,route})=>{
  for(const approve of [false,true]){
    await test('MIC-'+(approve?'YES':'NO'),'نص ديزل مرحلي فوق الميكروفون ثم '+(approve?'تأكيدان لعملية واحدة':'إلغاء دون حفظ'),'simulated-ASR',async()=>{
      const p=await open({init:page=>page.addInitScript(()=>{
        window.confirm=message=>/بدء الاستماع/.test(message);
        window.SpeechRecognition=window.webkitSpeechRecognition=class{
          start(){window.hypothesis=this;this.onstart?.()}stop(){}abort(){}
        };
      })});
      try{
        await p.evaluate(()=>{
          const k='zimam_saas_v61_clean',store=JSON.parse(localStorage.getItem(k)),t=store.tenants[store.activeTenantId];
          t.trucks=[{id:'T',code:'1234',plateNo:'1234'}];
          t.workSystem.dieselPrice=1.79;localStorage.setItem(k,JSON.stringify(store));
        });
        await p.goto(entry+route);
        const mic=p.locator('#dheeban-emblem-wrap'),words=p.locator('#dheeban-user-transcript');
        const start=async()=>{
          await p.evaluate(()=>window.hypothesis=null);await mic.tap();
          await p.waitForFunction(()=>window.hypothesis?.lang==='ar-SA'&&window.hypothesis.interimResults);
        };
        const emit=(transcript,isFinal)=>p.evaluate(({transcript,isFinal})=>{
          const r=window.hypothesis;
          r.onresult({resultIndex:0,results:[Object.assign([{transcript}],{isFinal})]});
          if(isFinal){r.onend();r.onend()}
        },{transcript,isFinal});
        const before=await p.evaluate(ledger);
        await start();await emit('سجل ديزل ١٠ لتر',false);await emit('سجل ديزل ١٠٫٥ لتر للشاحنة ١٢٣٤',false);
        assert.equal(await words.textContent(),'سجل ديزل ١٠٫٥ لتر للشاحنة ١٢٣٤');assert.equal(await words.getAttribute('data-phase'),'partial');
        assert(await words.evaluate(e=>{
          const r=e.getBoundingClientRect(),mic=document.getElementById('dheeban-emblem-wrap').getBoundingClientRect();
          return r.height>0&&r.top>=0&&r.bottom<=mic.top&&r.right<=innerWidth&&r.left>=0;
        }));
        assert.equal(await p.evaluate(ledger),before);
        if(approve)await p.shot('microphone-simulation');
        await emit('سجل ديزل ١٠٫٥ لتر للشاحنة ١٢٣٤',true);
        const review=p.locator('#voice-action-review');await review.waitFor();
        const text=await review.innerText();assert.match(text,/10\.5 لتر/);assert.match(text,/1234/);
        assert.equal(await p.evaluate(ledger),before);
        await start();await emit(approve?'أكد التنفيذ':'إلغاء',true);await review.waitFor({state:'hidden'});
        if(approve){
          await p.waitForFunction(()=>window.__ZIMAM_OS_V21__.getActiveDb().dieselPayments.length===1);
          const once=await p.evaluate(ledger);
          await start();await emit('أكد التنفيذ',true);
          await p.waitForFunction(()=>document.getElementById('dheeban-user-transcript').dataset.phase==='final');
          assert.equal(await p.evaluate(ledger),once);
          const result=await p.evaluate(()=>{
            const t=window.__ZIMAM_OS_V21__.getActiveDb(),a=t.dieselPayments,j=t.journalEntries;
            return [a.length,a[0].truckCode,a[0].liters,a[0].amountSar,j.length,j.reduce((s,r)=>s+r.debit-r.credit,0)];
          });
          assert.deepEqual(result,[1,'1234',10.5,18.8,2,0]);assert.deepEqual(p.errors,[]);return {text,result};
        }
        assert.equal(await p.evaluate(ledger),before);assert.deepEqual(p.errors,[]);return text;
      }finally{await p.close()}
    });
  }
};
