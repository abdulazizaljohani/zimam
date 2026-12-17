'use strict';
const fs=require('node:fs'),path=require('node:path'),{execFileSync}=require('node:child_process');
const types={xlsx:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',pdf:'application/pdf',png:'image/png',jpg:'image/jpeg',webp:'image/webp',csv:'text/csv',txt:'text/plain'};
function make(out){
  const dir=path.join(out,'fixtures');
  execFileSync('python3',[path.join(__dirname,'fixtures.py'),dir]);
  return (source,name=source,mimeType=types[name.split('.').at(-1)]||'application/octet-stream')=>({
    name,mimeType,buffer:fs.readFileSync(path.join(dir,source))
  });
}
const ledger=()=>{const db=window.__ZIMAM_OS_V21__.getActiveDb();return JSON.stringify([db.id,db.trips,db.clientInvoices,db.invoices,db.journalEntries,db.dieselPayments])};
const ocrText='WEIGHBRIDGE\nTicket No: 00071\nPlate: 1234\nDate: 17/12/2026\nGross Weight: 40000 kg\nTare Weight: 12000 kg\nNet Weight: 28000 kg';
const mockText=async p=>p.addInitScript(raw=>{window.TextDetector=class{detect(){return Promise.resolve([{rawValue:raw}])}}},ocrText);
module.exports=async({test,open,assert,out,sha})=>{
  const file=make(out);
  let p=await open();
  const id=k=>p.locator('#'+k),press=k=>id(k).tap(),snapshot=()=>p.evaluate(ledger);
  const upload=async payload=>{
    const [event]=await Promise.all([p.waitForEvent('filechooser'),press('zimam-single-upload-btn')]);
    assert.equal(await event.element().getAttribute('id'),'dheeban-file-in');
    await event.setFiles(payload);
  };
  const checkDraft=async()=>{
    await id('scan-docNo').waitFor({timeout:5000});
    return p.evaluate(()=>[...document.querySelectorAll('#zimam-scan-review input')].reduce((o,field)=>({...o,[field.id.slice(5)]:field.value}),{}));
  };
  const preview=async()=>{
    const pic=p.locator('#zimam-scan-review img');
    await pic.waitFor();const dims=await pic.evaluate(async img=>{
      await img.decode();
      return [img.naturalWidth,img.naturalHeight,img.src.startsWith('data:image/'),img.closest('dialog').scrollWidth<=img.closest('dialog').clientWidth+1];
    });
    assert(dims[0]>300&&dims[1]>200&&dims[2]&&dims[3],JSON.stringify(dims));
    return dims;
  };
  const source=k=>p.locator('#scan-source-'+k).getAttribute('data-source',{timeout:1200});
  const direct=async name=>p.evaluate(async encoded=>{
    const bytes=Uint8Array.from(atob(encoded),x=>x.charCodeAt(0));
    const r=await window.__ZIMAM_SMART_ENGINE__.extractFullPdfTextAllPages(bytes);
    return {ok:r.ok,kind:r.kind,reason:r.reason,count:r.pagesCount,pagesWithText:r.extractedPagesCount,text:r.text?.trim(),truncated:r.truncated};
  },file(name).buffer.toString('base64'));
  await test('PDF-LOCAL','تحميل قارئ PDF مؤجل إلى أول مستند','browser',()=>{
    assert.deepEqual(p.assets,[]);return p.assets.length;
  });
  for(const [k,name,title] of [['RAW','plain.pdf','غير مضغوط'],['FLATE','deflate.pdf','مضغوط Flate'],['A85','text.pdf','ASCII85 ثم Flate']]){
    await test('PDF-'+k,'التحقق من الطبقة النصية في PDF '+title,'PDF',async()=>{
      const r=await direct(name);assert.equal(r.ok,true);assert.equal(r.count,1);assert.equal(r.truncated,false);
      for(const s of ['00071','1234','28000 kg'])assert(r.text.includes(s),s);
      return {...r,sha256:sha(file(name).buffer)};
    });
  }
  await test('PDF-IMG','صفحة مصورة سليمة بلا طبقة نصية','PDF',async()=>{
    const r=await direct('scanned.pdf');assert.deepEqual([r.ok,r.kind,r.count,r.pagesWithText,r.text],[true,'image',1,0,'']);return r;
  });
  await test('PDF-MIX','ثلاث صفحات، منها نصيتان، بترقيم المستند الأصلي','PDF',async()=>{
    const r=await direct('mixed.pdf');assert.equal(r.count,3);assert.equal(r.pagesWithText,2);assert.match(r.text,/صفحة 1[\s\S]*00071[\s\S]*صفحة 3[\s\S]*00073/);return r;
  });
  for(const name of ['truncated.pdf','damaged.pdf'])await test('PDF-'+name,'رفض بنية تالفة أو ناقصة '+name,'PDF',async()=>{
    const r=await direct(name);assert.equal(r.ok,false);assert.equal(r.count,0);assert.equal(r.text,'');return r;
  });
  await test('PDF-BLANK','تمييز الصفحة الفارغة عن الطبقة المصورة','PDF',async()=>{
    const r=await direct('blank.pdf');assert.equal(r.kind,'blank');assert.equal(r.text,'');return r;
  });
  await test('PDF-TLS','لا أخطاء ولا طلبات غير متوقعة في محلل المستندات','PDF',()=>{
    assert.deepEqual(p.errors,[]);return p.assets;
  });
  await p.close();
  for(const [k,name,ocr,origin] of [['TEXT','text.pdf',false,'pdf_text'],['PHOTO','ticket.png',false,'manual'],
    ['JPEG','ticket.jpg',false,'manual'],['WEBP','ticket.webp',false,'manual'],['OCR','ticket.png',true,'ocr'],['SCAN','scanned.pdf',false,'manual']]){
    await test('REVIEW-'+k,'معاينة الملف '+name+' ومصدر الحقول '+origin+' دون ترحيل',ocr?'mock-OCR':'native-upload',async()=>{
      p=await open({init:ocr?mockText:undefined});
      try{
        const before=await snapshot();await upload(file(name));
        const v=await checkDraft(),dims=await preview();
        if(origin!=='manual'){
          assert.deepEqual([v.docNo,v.plate,v.date,v.grossKg,v.tareKg,v.printedKg],['00071','1234','2026-12-17','40000','12000','28000']);
          for(const k of ['kind','docNo','plate','date','grossKg','tareKg','printedKg'])assert.equal(await source(k),origin);
          assert.equal(await id('scan-save').isEnabled(),true);
          await id('scan-plate').fill('1235');
          assert.deepEqual([await source('plate'),await source('docNo')],['manual',origin]);
          await id('scan-plate').fill('1234');
        }else{
          assert.equal(await id('scan-save').isDisabled(),true);assert(!v.docNo);
          if(name.endsWith('.pdf'))assert.match(await id('zimam-scan-review').innerText(),/مصوّر|مصور/);
          await id('scan-kind').selectOption('ticket');await id('scan-docNo').fill('٠٠٠٧١');
          assert.equal(await source('docNo'),'manual');
        }
        assert.equal(await snapshot(),before);assert.deepEqual(p.errors,[]);
        await id('zimam-scan-review').evaluate(d=>d.scrollTop=0);
        const shot=await p.shot('review-'+k);
        await p.locator('#zimam-scan-review [aria-label="إغلاق"]').tap();
        assert.equal(await snapshot(),before);return {dims,shot,origin};
      }finally{await p.close()}
    });
  }
  await test('REVIEW-PAGES','تبديل الصفحة يفرغ الحقول السابقة ويختار نص الصفحة الثالثة فقط','native-upload',async()=>{
    p=await open();
    try{
      const before=await snapshot();await upload(file('mixed.pdf'));const first=await checkDraft();
      assert.equal(first.docNo,'00071');assert.equal(await p.locator('#scan-page option').count(),3);
      await id('scan-page').selectOption('2');
      await p.waitForFunction(()=>document.getElementById('scan-docNo')?.value===''&&document.getElementById('scan-page')?.value==='2');
      assert.equal(await id('scan-save').isDisabled(),true);await preview();
      await id('scan-page').selectOption('3');
      await p.waitForFunction(()=>document.getElementById('scan-docNo')?.value==='00073');
      assert.equal(await source('docNo'),'pdf_text');assert.equal(await snapshot(),before);
      return ['00071','',await id('scan-docNo').inputValue()];
    }finally{await p.close()}
  });
  await test('REVIEW-SAVE','تثبيت مصادر الحقول بعد مراجعة مسودة ومنع التكرار','native-upload',async()=>{
    p=await open();
    try{
      await upload(file('text.pdf'));await checkDraft();
      await id('scan-plate').fill('1235');await press('scan-save');await id('doc-modal').waitFor();
      const read=()=>p.evaluate(()=>{
        const t=window.__ZIMAM_OS_V21__.getActiveDb(),row=t.trips[0],doc=row?.scanDocuments?.[0];
        return [t.trips.length,row?.isDraft,row?.delivered,row?.auditStatus,t.clientInvoices.length,t.journalEntries.length,
          doc?.fieldSources?.docNo,doc?.fieldSources?.plate,doc?.fieldSources?.calculatedKg,doc?.sourcePage,row?.fieldSources?.plateNo];
      });
      const expected=[1,true,false,'pending_audit',0,0,'pdf_text','manual','calculated',1,'manual'];
      assert.deepEqual(await read(),expected);
      assert(await p.locator('#doc-modal [data-field-source="pdf_text"]').count()>0);
      await p.reload();await id('zimam-single-upload-btn').waitFor();assert.deepEqual(await read(),expected);
      await upload(file('text.pdf'));
      await p.locator('#zimam-scan-review').getByText(/مرفقة من قبل|مرفق من قبل/).waitFor();
      assert.deepEqual(await read(),expected);return expected;
    }finally{await p.close()}
  });
  const invalid=[
    ['SUFFIX',file('ticket.png','forbidden.exe','image/png')],
    ['MIME',file('ticket.png','ticket.png','application/pdf')],
    ['RENAME',file('ticket.png','file.pdf','application/pdf')],
    ['FALSEPNG',file('readme.txt','file.png','image/png')],
    ['BADPDF',file('damaged.pdf')],
    ['TRUNC',file('truncated.pdf')],
    ['EMPTY',{name:'empty.png',mimeType:'image/png',buffer:Buffer.alloc(0)}],
    ['MZ',{name:'test.csv',mimeType:'text/csv',buffer:Buffer.from('MZ\0\0QA SIGNATURE ONLY')}],
    ['ELF',{name:'test.txt',mimeType:'text/plain',buffer:Buffer.from('\x7fELF\0QA SIGNATURE ONLY')}],
    ['FALSEZIP',file('readme.txt','test.xlsx','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')],
    ['BATCH',[file('ticket.png'),file('readme.txt','file.exe','application/octet-stream')]],
    ['RESTORE',{name:'export.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({activeTenantId:'QA',tenants:{QA:{id:'QA'}}}))}]
  ];
  for(const [k,payload] of invalid)await test('FILE-'+k,'رفض آمن قبل المعالجة '+k,'negative-upload',async()=>{
    p=await open();
    try{
      const before=await snapshot();
      await upload(payload);
      const warning=p.locator('#zimam-file-message:visible,#scan-error:visible').first();
      await warning.waitFor({timeout:1800});const msg=await warning.innerText();
      assert.match(msg,/غير|تالف|ناقص|فارغ|صالح|مرفوض|امتداد|النسخ|تعذ|تطابق|يدعم|صيغة|نوع/);
      assert.equal(await id('scan-save').isVisible(),false);assert.equal(await snapshot(),before);
      assert.deepEqual(p.errors,[]);return msg;
    }finally{await p.close()}
  });
  await test('BATCH-PICTURES','مراجعة صورتين كلٌّ على حدة دون حفظ تلقائي','native-upload',async()=>{
    p=await open();
    try{
      const before=await snapshot();await upload([file('ticket.jpg'),file('diesel.png')]);
      const buttons=p.locator('#zimam-review-files button');
      await buttons.first().waitFor();assert.deepEqual((await buttons.allTextContents()).slice(0,2),['ticket.jpg','diesel.png']);
      await buttons.nth(1).tap();await checkDraft();const dims=await preview();
      assert.deepEqual(dims.slice(0,2),[840,625]);assert.equal(await snapshot(),before);
      await p.locator('#zimam-scan-review [aria-label="إغلاق"]').tap();
      await p.locator('#zimam-review-files summary').tap();await buttons.first().tap();await checkDraft();
      const other=await preview();assert.deepEqual(other.slice(0,2),[920,700]);assert.equal(await snapshot(),before);
      assert.deepEqual(p.errors,[]);return [dims,other];
    }finally{await p.close()}
  });
  await test('DIESEL-IMAGE','صورة ديزل صالحة تتطلب تحديد مسودة ولا تنشئ دفعة','native-upload',async()=>{
    p=await open();
    try{
      await upload(file('text.pdf'));await checkDraft();await press('scan-save');await id('doc-modal').waitFor();await p.reload();
      await upload(file('diesel.png'));await checkDraft();
      await id('scan-kind').selectOption('diesel');
      for(const [k,val] of Object.entries({docNo:'F-001',plate:'١٢٣٤',date:'2026-12-17',liters:'٧٥',amount:'90.00',tripRef:'0007'}))await id('scan-'+k).fill(val);
      assert(await id('scan-save').isDisabled());assert.match(await id('scan-hint').innerText(),/مرجع/);
      await id('scan-tripRef').fill('00071');assert(await id('scan-save').isEnabled());
      await press('scan-save');await id('zimam-scan-review').waitFor({state:'hidden'});
      const values=await p.evaluate(()=>{
        const t=window.__ZIMAM_OS_V21__.getActiveDb(),row=t.trips[0],doc=row?.scanDocuments?.[1];
        return [t.trips.length,row?.isDraft,t.clientInvoices.length,t.dieselPayments.length,t.journalEntries.length,
          doc?.kind,doc?.liters,doc?.amountHalalas,doc?.fieldSources?.liters,doc?.tripRef];
      });
      assert.deepEqual(values,[1,true,0,0,0,'diesel',75,9000,'manual','00071']);assert.deepEqual(p.errors,[]);return values;
    }finally{await p.close()}
  });
  await test('CSV-STAGED','رفع جدول CSV صالح يعرض اختيارًا قبل حفظ أي صف','native-upload',async()=>{
    p=await open();
    try{
      const before=await snapshot();await upload(file('table.csv'));
      const buttons=p.locator('[data-smart-file-proposal]');await buttons.first().waitFor();
      assert.equal(await snapshot(),before);assert.deepEqual(p.errors,[]);return await buttons.allTextContents();
    }finally{await p.close()}
  });
  await test('PHOTO-MISMATCH','فرق الصافي يمنع الحفظ ثم التصحيح يمكن المسودة فقط','mock-OCR',async()=>{
    p=await open({init:mockText});
    try{
      const before=await snapshot();await upload(file('ticket.png'));await checkDraft();
      await id('scan-printedKg').fill('27000');assert(await id('scan-save').isDisabled());assert.match(await id('scan-hint').textContent(),/1000/);
      await id('scan-printedKg').fill('28000');assert(await id('scan-save').isEnabled());assert.equal(await snapshot(),before);
    }finally{await p.close()}
  });
};
module.exports.make=make;
module.exports.mockText=mockText;
module.exports.ledger=ledger;
