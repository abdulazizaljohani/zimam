'use strict';
// Exercise downloads locally, including rejection of real tenants and session changes mid-export.
// Set Z_EXCEL_OUT to a private folder to retain the generated samples.
const fs=require('node:fs'), path=require('node:path'), os=require('node:os');
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const source=fs.readFileSync(process.argv[2]||'index.html','utf8');
const hook='      // Wire Command Palette Listeners';
assert.equal(source.split(hook).length,2);
const html=source.replace(hook,'window.__testSheets=(fn,arg)=>eval("("+fn+")")(arg);\n'+hook);
const url='https://abdulazizaljohani.github.io/zimam/?v=9.0&ota=6ba90632';
(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||
    (fs.existsSync('/usr/bin/chromium')?'/usr/bin/chromium':undefined),headless:true,
    args:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND']});
  const output=process.env.Z_EXCEL_OUT||fs.mkdtempSync(path.join(os.tmpdir(),'zimam-sheets-'));
  try{
    fs.mkdirSync(output,{recursive:true});
    const p=await browser.newPage({locale:'ar-SA',timezoneId:'Asia/Riyadh',serviceWorkers:'block',acceptDownloads:true});
    const errors=[];
    p.on('pageerror',e=>errors.push(e.message));
    await p.route('**/*',r=>[url,url+'&demo=fleet'].includes(r.request().url())&&r.request().isNavigationRequest()?
      r.fulfill({body:html,contentType:'text/html; charset=utf-8'}):r.abort());
    await p.clock.setFixedTime(new Date('2026-12-14T09:00:00Z'));
    const run=(fn,arg)=>p.evaluate(([fn,arg])=>window.__testSheets(fn,arg),[fn.toString(),arg]);
    await p.goto(url);
    await assert.rejects(run(()=>zTrainingExport('full')),/التدريب/);
    await p.goto(url+'&demo=fleet');
    await assert.rejects(run(()=>zTrainingExport('unknown')),/اختر/);
    await assert.rejects(run(async()=>{
      const prior=authSession.allowedStations;
      try{authSession.allowedStations=['board','hrgov','scan','invoicing'];return await zTrainingExport('operations')}
      finally{authSession.allowedStations=prior}
    }),/التدريب/);
    await assert.rejects(run(async()=>{
      const prior=authSession;
      try{const pending=zTrainingExport('full');authSession={...prior};return await pending}
      finally{authSession=prior}
    }),/التدريب/);
    const expected=await run(()=>{
      const h=zTrainingHistory;
      const operations=db.trucks.length+db.drivers.length+h.trips.length;
      const fuel=h.dieselPayments.length+h.gpsCount+h.partsHistory.length+h.events.length;
      const finance=h.clientInvoices.length+h.invoices.length+h.clientPayments.length+db.employees.length+h.journalEntries.length+h.qoyod.length;
      return {operations,fuel,finance,full:operations+fuel+finance};
    });
    for(const [type,sheets] of Object.entries({operations:4,fuel:5,finance:7,full:14})){
      const started=Date.now();
      const download=p.waitForEvent('download',{timeout:60000});
      const report=await run(async type=>{
        const compression=window.CompressionStream;
        if(type==='operations')window.CompressionStream=undefined;
        try{
          const {blob,name,rows,sheets}=await zTrainingExport(type);
          const a=document.createElement('a');
          a.href=URL.createObjectURL(blob);a.download=name;document.body.append(a);a.click();a.remove();
          setTimeout(()=>URL.revokeObjectURL(a.href),3000);
          return {name,rows,sheets,bytes:blob.size};
        }finally{window.CompressionStream=compression}
      },type);
      const result=await download;
      assert.equal(result.suggestedFilename(),report.name);
      assert.equal(report.rows,expected[type]);
      assert.equal(report.sheets,sheets);
      const file=path.join(output,type+'.xlsx');
      await result.saveAs(file);
      const data=fs.readFileSync(file);
      assert.equal(report.bytes,data.length);
      assert.equal(data.readUInt32LE(),0x04034b50);
      assert.equal(data.readUInt32LE(data.length-22),0x06054b50);
      assert.equal(data.readUInt16LE(data.length-12),5+sheets);
      console.log('PASS',type,report.rows,'records',sheets,'sheets',data.length,'bytes',Date.now()-started,'ms');
    }
    assert.deepEqual(errors,[]);
  }finally{
    await browser.close();
    if(!process.env.Z_EXCEL_OUT)fs.rmSync(output,{recursive:true,force:true});
  }
})().catch(e=>{console.error(e);process.exitCode=1});
