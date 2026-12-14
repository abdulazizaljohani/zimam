'use strict';
// Derive offline archive fixtures from the invoice created by the native form.
// All simulated histories stay in throwaway isolated contexts with network blocked.
const { run, base, candidate, hash, audit, width } = require('./native.cjs');
const assert=require('node:assert/strict');
const { chromium }=require('./support.cjs').pw;
const normalize=t=>t.replace(/[٠-٩۰-۹]/g,c=>String(c.charCodeAt(0)&15))
 .replace(/[٬,\u200e\u200f\u061c]/g,'').replace(/٫/g,'.');
(async()=>{
 const browser=await chromium.launch({headless:true,executablePath:require('./support.cjs').chrome,
   args:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND']});
 try {
   const {stored}=await run(browser,base,'baseline',false);
   const tenant=stored.tenants['org-alpha'];
   const original=tenant.trips[0],invoice=tenant.clientInvoices[0];
   const journal=tenant.journalEntries.filter(j=>j.entryNo===invoice.entryNo);
   assert.equal(journal.length,5);
   tenant.journalEntries=tenant.journalEntries.filter(j=>j.entryNo!==invoice.entryNo);
   tenant.trips=[];tenant.clientInvoices=[];
   const variants=[
    {state:'short',weight:29,amount:134},
    {state:'over',weight:25.5,amount:100.5},
    {state:'unknown',weight:29,patch:t=>{t.auditStatus='pending_audit'}},
    {state:'unknown',weight:29,patch:t=>{t.tareWt=0}},
    {state:'unknown',weight:29,patch:t=>{t.lockedByInvoiceNo=''}},
    {state:'unknown',weight:29,patch:(t,i)=>{i.tripIds=[]}},
    {state:'unknown',weight:29,patch:(t,i)=>{i.lifecycleStage='REVERSED'}},
    {state:'unknown',weight:29,patch:(t,i)=>{tenant.creditNotes.push({originalInvoiceNo:i.invoiceNo,clientName:i.clientName,date:i.date,noteNo:'TEST-CREDIT',noteType:'credit_note',totalWithVat:2})}},
    {state:'unknown',weight:29,patch:t=>{tenant.trips.push({...t,docNo:t.docNo.replace(/\d/g,d=>'٠١٢٣٤٥٦٧٨٩'[d]),sourceDocNo:t.docNo.replace(/\d/g,d=>'٠١٢٣٤٥٦٧٨٩'[d]),id:t.id+'-copy',lockedByInvoiceNo:''})}},
    {state:'unknown',weight:29,patch:t=>{t.grossWt=47}},
    {state:'unknown',weight:29,patch:t=>{t.netRevenue=12}},
    {state:'matched',weight:27}
   ];
   for(const [idx,v] of variants.entries()){
      const doc='QA-SLIP-'+(idx+100);
      const copy={...original,id:original.id+'-'+idx,docNo:doc,sourceDocNo:doc,tripNo:original.tripNo+idx,
        lockedByInvoiceNo:invoice.invoiceNo+'-'+idx,grossWt:v.weight+original.tareWt,netQty:v.weight,netRevenue:v.weight*original.unitPrice};
      copy.vatAmount=Number((copy.netRevenue*0.15).toFixed(2));
      copy.grossAmount=Number((copy.netRevenue+copy.vatAmount).toFixed(2));
      const iv={...invoice,invoiceNo:copy.lockedByInvoiceNo,entryNo:invoice.entryNo+idx,tripIds:[copy.id]};
      copy.billingStatus='مفوترة وممرحلة ('+iv.invoiceNo+')';
      v.patch?.(copy,iv);
      tenant.trips.push(copy);
      tenant.clientInvoices.push(iv);
      tenant.journalEntries.push(...journal.map(j=>({...j,entryNo:iv.entryNo,statement:j.statement.replace(invoice.invoiceNo,iv.invoiceNo)})));
    }
    const review=async ({p,loc,books,checkpoint,shot})=>{
      const before=await books();
      const full=()=>p.evaluate(()=>JSON.stringify([window.__ZIMAM_OS_V21__.getActiveDb(),{...localStorage},{...sessionStorage}]));
      const state=await full();
      assert.equal(await loc(audit).count(),variants.length);
      const details=()=>loc(audit).evaluateAll(nodes=>nodes.map(el=>({state:el.dataset.state,
        summary:el.querySelector('summary')?.textContent,amount:el.querySelector('.zi-amount')?.textContent,
        evidence:el.querySelector('.zi-weight-proof')?.textContent})));
      const rows=await details();
      for(const [idx,v] of variants.entries()){
        const row=rows[idx];
        assert.equal(row.state,v.state,JSON.stringify([idx,row]));
        if(v.state==='unknown'){
          assert(!row.amount&&!/[0-9٠-٩]|ريال|ر\.س/.test(row.evidence+row.summary),JSON.stringify([idx,row]));
          assert(row.summary.includes('لم تكتمل')&&row.evidence.length>15);
        }else if(v.amount){
          assert(row.summary.includes(v.state==='short'?'أقل':'أعلى'),row.summary);
          assert.equal(Number(normalize(row.amount).match(/[0-9.]+/)[0]),v.amount);
          for(const s of ['QA-SLIP-'+(idx+100),String(v.weight),'1809',String(v.weight*67),'27','67','إثبات التسليم']){
            assert(normalize(row.evidence).includes(s),s+' missing '+row.evidence);
          }
        }else assert(!row.amount);
      }
      for(const [idx,variant] of variants.slice(0,3).entries()){
        const d=loc(audit).nth(idx);
        await d.locator('summary').tap();
        assert(await d.evaluate(el=>el.open));
        await d.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
        await p.waitForTimeout(200);
        const dim=await d.evaluate(el=>({left:el.getBoundingClientRect().left,right:el.getBoundingClientRect().right,width:innerWidth,over:el.scrollWidth-el.clientWidth}));
        assert(dim.left>=-1&&dim.right<=dim.width+1&&dim.over<=1,JSON.stringify(dim));
        await shot(variant.state);
        await d.locator('summary').tap();
      }
      assert.deepEqual(await checkpoint('toggle-audits'),[]);
      const form=loc('#cinv-disc').locator('xpath=ancestor::details[1]');
      if(!await form.evaluate(el=>el.open))await form.locator('summary').tap();
      await loc('#cinv-disc').fill('350');
      await loc('#cinv-no').fill('DRAFT-ONLY');
      assert.deepEqual(await details(),rows);
      assert.deepEqual(await books(),before);
      assert.equal(await full(),state);
      assert.deepEqual(await checkpoint('draft-edits'),[]);
      console.log('PASS mobile',width,hash(candidate),'under +134, over 100.50, 9 unverified hidden, matched, draft discount and number independent, no writes');
    };
    await run(browser,candidate,'states',true,candidate,stored,review);
 } finally {await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
