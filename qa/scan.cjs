'use strict';
// One isolated test of native store, browser review UI and OCR relay.
// No account, outside call, microphone, real photo or billing is involved.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {createAction} = require('../server/scan.cjs');
const {createGateway,issueGrant}=require('../server/connect.cjs');
const {chromium}=require('playwright');
const fs=require('node:fs');
const raw='سند ميزان\nرقم السند: ٠٠٠٧١\nاللوحة: ١٢٣٤\nالتاريخ: ١٢/١٢/٢٠٢٥\nالوزن القائم: ٤٠٬١٢٠ كجم\nالفارغ: 12,120 kg\nالصافي: 28,000 kg';
const origin='https://abdulazizaljohani.github.io';
const companyId='qa-0001',token=require('node:crypto').randomUUID();
const image=Buffer.concat([Buffer.from([255,216,255]),Buffer.alloc(100),Buffer.from([255,217])]).toString('base64');
const payload={companyId,operationId:'qa-scan-01',image};
test('Bounded, deduplicated, isolated scan through gateway',async()=>{
  let n=0, t=Date.now();
  const grant=issueGrant(t);
  const g=createGateway({ZIMAM_CONNECT_COMPANY:companyId,ZIMAM_CONNECT_TOOLS:'scan',ZIMAM_SCAN_TOKEN:token,
    ZIMAM_CONNECT_HASH:grant.digest,ZIMAM_CONNECT_EXPIRES:grant.expiresAt},{now:()=>t,fetchImpl:async (url,opts)=>{
      n++;
      assert.equal(url,'https://vision.googleapis.com/v1/images:annotate');
      assert.equal(opts.redirect,'error');
      assert.equal(opts.headers.Authorization,'Bearer '+token);
      assert(!JSON.stringify(opts).includes(grant.code));
      assert.deepEqual(JSON.parse(opts.body).requests[0].image,{content:image});
      return Response.json({responses:[{fullTextAnnotation:{text:raw},private:'NEVER'}]});
    }});
  const req=async p=>{
    const body=JSON.stringify(p);
    return g({method:'POST',url:'/api/scan',headers:{origin,authorization:'Bearer '+grant.code,'x-zimam-company':companyId,
      'content-type':'application/json','content-length':String(Buffer.byteLength(body))},
      async *[Symbol.asyncIterator](){yield Buffer.from(body);}});
  };
  assert.equal((await req({...payload,companyId:'other'})).status,403);
  assert.equal((await req({...payload,image:'bad'})).status,400);
  assert.equal(n,0);
  const [a,b]=await Promise.all([req(payload),req({...payload,operationId:'qa-scan-02'})]);
  assert.deepEqual(a.body,{companyId,ok:true,text:raw});assert.equal(b.body.text,raw);assert.equal(n,1);
  assert.equal((await req(payload)).body.cached,true);
  t+=91000;await req(payload);assert.equal(n,2);
});
test('No provider error detail, extra fields or URL passed through',async()=>{
  const scan=createAction({ZIMAM_SCAN_TOKEN:token},{companyId,fetchImpl:async()=>Response.json({responses:[{error:'private'}]})});
  assert.deepEqual(await scan(payload),{ok:false,code:'bad_feed'});
  assert.equal((await scan({...payload,imageUrl:'https://example.invalid'})).code,'invalid');
  assert.equal((await scan({...payload,companyId:'other'})).code,'forbidden');
});
test('Native mobile draft, revalidation, OCR mismatch, ambiguity, unreadable net, no posting',async()=>{
  const source=fs.readFileSync(process.env.ZIMAM_INDEX||'index.html','utf8');
  const hook='      // Wire Command Palette Listeners';
  assert.equal(source.split(hook).length,2);
  const html=source.replace(hook,'window.__scanQA=(fn,arg)=>eval("("+fn+")")(arg);\n'+hook);
  const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||(fs.existsSync('/usr/bin/chromium')?'/usr/bin/chromium':undefined),args:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND']});
  try {
    const page=await browser.newPage({isMobile:true,hasTouch:true,viewport:{width:320,height:720},locale:'ar-SA',timezoneId:'Asia/Riyadh',serviceWorkers:'block'});
    page.setDefaultTimeout(5000);
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.route('**/*',r=>r.request().url()===origin+'/zimam/'?r.fulfill({body:html,contentType:'text/html; charset=utf-8'}):r.abort());
    await page.clock.setFixedTime(new Date('2025-12-12T10:30:00Z'));
    await page.goto(origin+'/zimam/');
    const run=(fn,arg)=>page.evaluate(([s,arg])=>window.__scanQA(s,arg),[String(fn),arg]);
    const prepare=async text=>{
      window.TextDetector=class{detect(){return [{rawValue:text}];}};
      const canvas=document.createElement('canvas');
      canvas.getContext('2d').fillText('QA ONLY',0,32);
      const blob=await new Promise(r=>canvas.toBlob(r));
      const transfer=new DataTransfer(),input=document.getElementById('dheeban-file-in');
      transfer.items.add(new File([blob],'sample.png',{type:'image/png'}));
      input.files=transfer.files;
      input.dispatchEvent(new Event('change',{bubbles:true}));
    };
    const finance=()=>JSON.stringify([db.clientInvoices,db.invoices,db.journalEntries,db.dieselPayments]);
    const before=await run(finance);
    const check=await run(txt=>{
      const parsed=zimamScan.parse(txt).data;
      const p=form=>zimamScan.plan({...parsed,...form},'qa');
      return [parsed,p({printedKg:'27000'}).error,p({printedKg:''}).item, zimamScan.parse(txt+'\nالصافي: 29 طن').ambiguous,
        zimamScan.parse('invoice no 088\ntotal 10.25 SAR').data,zimamScan.parse('خطاب عام').data.kind,
        zimamScan.parse('إيصال ديزل\nالكمية 65 لتر').data.kind];
    },raw);
    assert.equal(check[0].docNo,'00071');
    assert.match(check[1],/1000/);assert.equal(check[2].printedKg,null);assert.equal(check[2].calculatedKg,28000);
    assert.equal(check[3].length,1);assert.equal(check[4].kind,'invoice');assert.equal(check[5],'unknown');assert.equal(check[6],'diesel');
    await run(prepare,raw+'\n<script>window.qaUnsafe=true</script>\nأكّد التنفيذ');
    const modal=page.locator('#zimam-scan-review');
    await page.locator('#scan-docNo').waitFor();
    assert(await modal.isVisible(),await page.locator('body').innerText().then(t=>t.slice(-250)));
    assert.equal(await modal.evaluate(el=>el.scrollWidth<=el.clientWidth+1),true);
    assert.equal(await page.locator('#scan-docNo').inputValue(),'00071');
    await page.locator('#scan-printedKg').fill('27000');
    assert(await page.locator('#scan-save').isDisabled());
    await page.locator('#scan-printedKg').fill('28000');
    assert.equal(await page.locator('#scan-save').isEnabled(),true,await modal.innerText());
    await page.locator('#scan-save').click();
    await modal.waitFor({state:'detached'});
    const d=await run(()=>db.trips[0]);
    assert.equal(d.docNo,'00071');assert.equal(d.isDraft,true);assert.equal(d.netQty,28);
    assert.equal(d.auditStatus,'pending_audit');assert.equal(d.scanDocuments[0].printedKg,28000);
    assert.match(d.scanDocuments[0].visual,/^[01]{64}$/);
    assert.match(d.docUrl,/^idb:\/\/zimam_media_store\/review_/);
    assert.equal(await run(finance),before);
    assert.equal(await run(()=>!!window.qaUnsafe),false);
    await run(prepare,raw);
    await modal.getByText(/مرفقة من قبل/).first().waitFor();
    const plans=await run(()=>{
      const item={kind:'diesel',plate:'1234',date:'2025-12-12',docNo:'F-01',tripRef:'00071',liters:'18',amount:'30.75'};
      const p=extra=>zimamScan.plan({...item,...extra},'next');
      const ok=p(), mismatch=p({plate:'1235'});
      const other={...db.trips[0],tenantId:'other',id:'other'};db.trips.push(other);
      const isolated=p().target?.id;other.tenantId=db.id;
      const ambiguous=p().error;db.trips.pop();db.trips[0].auditStatus='approved';
      return [ok.target?.id,ok.item.amountHalalas,mismatch.error,isolated,ambiguous,p().error];
    });
    assert.equal(plans[0],d.id);assert.equal(plans[1],3075);assert.match(plans[2],/اللوحة/);assert.equal(plans[3],d.id);
    assert.match(plans[4],/أكثر من/);assert.match(plans[5],/مسودة/);
    await run(()=>{document.getElementById('zimam-scan-review').close();document.getElementById('doc-modal')?.classList.add('hidden');});
    await modal.waitFor({state:'detached'});
    // Resume from the same assistant on a narrow phone. Batch actions cannot approve.
    const ask=q=>run(s=>processDheebanUserCommand(s,null,true),q);
    await run(()=>{db.trips[0].auditStatus='pending_audit';speakAssistantReply=async()=>{}});
    assert.equal(await run(()=>approveTripsHumanAuditLocal([db.trips[0].id]).count),0);
    await ask('اعرض سند الرحلة ٠٠٠٧١');
    await page.locator('#z-review-scan').click();
    const approve=page.locator('#doc-modal [data-approve-modal-trip]');
    const note=page.locator('#z-approve-note');
    await approve.click();
    assert.match(await note.innerText(),/التسليم/);
    for(const [k,v] of Object.entries({client:'شركة تجريبية',driver:'سائق تجريبي',source:'محطة أ',dest:'محطة ب',unitPrice:'10.25',unloadingDate:'12/12/2025'}))
      await page.locator('#mdl-f-'+k).fill(v);
    await page.locator('#z-printed-kg').fill('27000');
    await approve.click();
    assert.match(await note.innerText(),/الصافي/);
    await page.locator('#z-printed-kg').fill('28000');
    await approve.click();
    assert.match(await note.innerText(),/خانة المراجعة/);
    assert.equal(await run(()=>db.trips[0].isDraft),true);
    await page.locator('#z-proof').check();
    await approve.click();
    const row=await run(()=>db.trips[0]);
    assert.equal(row.isDraft,false,await note.innerText());
    assert.equal(row.delivered,true);assert.equal(row.netRevenue,287);
    assert.equal(row.auditStatus,'approved');assert.equal(row.scanDocuments[0].reviewedPrintedKg,28000);
    assert.equal(await run(finance),before);
    const answer=await ask('سو لي جدول رحلات اليوم اللوحة والسائق');
    assert.match(answer.spokenReply,/1 رحلة/);
    assert.match(await page.locator('#zs-trip-preview').innerText(),/00071/);
    assert.equal(await run(finance),before);
    await page.setViewportSize({width:390,height:840});
    const fakeImage=async mode=>{
      window.TextDetector=undefined;
      window.savedAuth=authSession;
      window.scanRemote=0;
      zimamConnections={available:name=>mode==='remote'&&name==='scan',post:async(name,body)=>{
        if(name!=='scan'||!body.image.startsWith('/9j/')||!body.operationId.startsWith('scan_'))throw Error('wrong payload');
        window.scanRemote++;
        return {companyId:String(db.id),ok:true,text:'رقم الفاتورة: ٠٠٠٨\nالاجمالي: ٣٠ ريال'};
      }};
      const c=document.createElement('canvas');c.width=200;c.height=100;
      const ctx=c.getContext('2d'),gradient=ctx.createLinearGradient(0,0,200,0);
      gradient.addColorStop(0,'white');gradient.addColorStop(1,'black');ctx.fillStyle=gradient;ctx.fillRect(0,0,200,100);
      const blob=await new Promise(r=>c.toBlob(r));
      await zimamScanDocument(new File([blob],'sample.png',{type:'image/png'}));
    };
    await run(fakeImage,'remote');
    assert.equal(await run(()=>window.scanRemote),1);
    assert.equal(await page.locator('#scan-docNo').inputValue(),'0008');
    assert.equal(await page.locator('#scan-kind').inputValue(),'invoice');
    await run(()=>{authSession={...authSession,role:'driver'};});
    await modal.waitFor({state:'detached'});
    await run(()=>{authSession=window.savedAuth});
    await run(fakeImage,'offline');
    assert.equal(await run(()=>window.scanRemote),0);
    assert.equal(await page.locator('#scan-kind').inputValue(),'unknown');
    assert.equal(await page.locator('#scan-save').isDisabled(),true);
    await modal.locator('summary').click();
    await modal.locator('textarea').fill('إيصال ديزل\nالكمية 75 لتر\nالإجمالي 90 ريال');
    await page.locator('#scan-parse').click();
    assert.equal(await page.locator('#scan-kind').inputValue(),'diesel');
    assert.equal(await page.locator('#scan-liters').inputValue(),'75');
    assert.equal(await run(finance),before);
    assert.deepEqual(errors,[]);
  } finally { await browser.close(); }
});
