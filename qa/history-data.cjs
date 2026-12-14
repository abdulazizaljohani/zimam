'use strict';
// CHROMIUM_PATH=/path/to/chromium node qa/history-data.cjs [index.html]
// Entirely offline. Expose closure values ONLY in the test's in-memory response.
const fs=require('node:fs');
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const anchor='      // Wire Command Palette Listeners';
const src=fs.readFileSync(process.argv[2]||'index.html','utf8');
assert.equal(src.split(anchor).length,2);
const html=src.replace(anchor,'window.historyQA=()=>({h:zTrainingHistory,db,q:zTrainingInvoices,compare:zimamCompareQoyod});\n'+anchor);
const url='https://abdulazizaljohani.github.io/zimam/?v=9.0&ota=6ba90632&demo=fleet';
(async()=>{
  const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||
    (fs.existsSync('/usr/bin/chromium')?'/usr/bin/chromium':undefined),
    args:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND']});
  try{
    const page=await browser.newPage({viewport:{width:390,height:844},locale:'ar-SA',timezoneId:'UTC',serviceWorkers:'block'});
    const errors=[];page.on('pageerror',e=>errors.push(e.message));
    await page.route('**/*',route=>route.request().url()===url&&route.request().isNavigationRequest()?
      route.fulfill({body:html,contentType:'text/html; charset=utf-8'}):route.abort());
    // Saudi local day must prevail, even on UTC devices and across Feb 29.
    await page.clock.install({time:new Date('2028-02-29T21:05:00Z')});
    await page.goto(url);
    const summary=await page.evaluate(()=>{
      const {h,db,q,compare}=window.historyQA();
      const check=(v,tag)=>{if(!v)throw Error('Training data invariant: '+tag)};
      const iso=s=>s.split('/').reverse().join('-'),cents=n=>Math.round(100*n);
      check(h.from==='2028-01-02'&&h.to==='2028-03-01'&&h.days===60,'calendar');
      const counts={};
      for(const [k,key] of Object.entries({events:'id',trips:'id',dieselPayments:'refNo',partsHistory:'id',invoices:'invoiceNo',
        clientInvoices:'invoiceNo',clientPayments:'refNo',qoyod:'id',journalEntries:null})){
        const rows=h[k],dates=rows.map(x=>k==='events'?x.date:k==='qoyod'?x.issueDate:iso(x.date));
        check(dates.every(d=>d>=h.from&&d<=h.to),k+' dates');
        if(['events','trips','dieselPayments','clientInvoices','journalEntries'].includes(k))check(new Set(dates).size===60,k+' coverage');
        if(key)check(new Set(rows.map(x=>x[key])).size===rows.length,k+' duplicate IDs');
        counts[k]=rows.length;
      }
      check(h.nativeDays===7&&db.trips.length===630&&h.trips.length===6000,'hot and archive split');
      const trips=new Map(h.trips.map(t=>[t.id,t])),plates=new Map(db.trucks.map(x=>[x.plateNo,x]));
      const entries=new Map(),allocations=new Map(),billable=new Set();
      for(const j of h.journalEntries){
        if(!entries.has(j.entryNo))entries.set(j.entryNo,[]);
        entries.get(j.entryNo).push(j);
        if(j.tripId)check(trips.get(j.tripId)?.plate===j.costCenter,'journal cost center');
      }
      for(const rows of entries.values())check(rows.reduce((s,x)=>s+cents(x.credit)-cents(x.debit),0)===0,'unbalanced journal');
      for(const t of h.trips){
        check(plates.get(t.plate)?.driver===t.driver,'driver identity');
        if(t.isDraft)check(!t.lockedByInvoiceNo,'draft must not post');
        else check(t.distanceKm>0&&t.consumedLiters>0,'distance, consumption');
      }
      for(const p of h.dieselPayments){
        const t=trips.get(p.tripId);
        check(t?.plate===p.plate&&t.date===p.date&&!t.isDraft,'fuel receipt');
        check(cents(p.amountSar)===cents(p.liters*p.pricePerLiter),'fuel price');
        check(entries.get(p.entryNo).some(j=>j.tripId===t.id&&cents(j.debit)===cents(p.amountSar)),'fuel posting');
      }
      for(const p of h.clientPayments){
        const v=p.allocations[0];
        check(entries.get(p.entryNo).some(j=>cents(j.debit)===cents(p.amountSar)),'collection posting');
        allocations.set(v.invoiceNo,cents(v.amount));
      }
      for(const v of h.clientInvoices){
        check(cents(v.totalWithVat)===cents(v.paidAmount)+cents(v.remainingBalance),'invoice balance');
        check((allocations.get(v.invoiceNo)||0)===cents(v.paidAmount),'allocation');
        check(entries.get(v.entryNo).some(j=>cents(j.debit)===cents(v.totalWithVat)),'invoice posting');
        let expected=0;
        for(const id of v.tripIds){
          const t=trips.get(id);
          check(!billable.has(id)&&t.lockedByInvoiceNo===v.invoiceNo&&t.client===v.clientName&&t.date===v.date,'trip invoiced once');
          expected+=cents(t.netRevenue);billable.add(id);
        }
        check(expected-cents(v.cargoValueNet)===(v.invoiceNo==='TRN-1'?24000:0),'short billing exercise');
      }
      check(h.trips.every(t=>!!t.lockedByInvoiceNo===billable.has(t.id)),'unlinked trip');
      const workshops=new Map(h.invoices.map(x=>[x.invoiceNo,x]));
      for(const p of h.partsHistory){
        const v=workshops.get(p.invoiceNo);
        check(v.truck===p.truck&&entries.has(v.entryNo)&&v.totalAmount===p.qty*p.unitNetPrice,'workshop invoice');
      }
      check(h.events.every(e=>plates.has(e.plate)&&(!e.tripId||trips.get(e.tripId).plate===e.plate)),'event references');
      const seen=new Set(),fixes=new Map();
      for(const g of h.gps()){
        const t=trips.get(g.tripId),prev=fixes.get(g.tripId);
        check(g.simulated&&!t.isDraft&&g.timestamp.startsWith(iso(t.date))&&t.plate===g.plate&&!seen.has(g.id),'GPS reference');
        check(g.lat>20&&g.lat<30&&g.lng>40&&g.lng<48,'GPS area');
        if(prev)check(prev.timestamp<g.timestamp&&prev.odometerKm<=g.odometerKm&&prev.consumedLiters<=g.consumedLiters,'GPS sequence');
        fixes.set(g.tripId,g);seen.add(g.id);
      }
      check(seen.size===h.gpsCount&&seen.size===5*fixes.size,'GPS count');
      for(const [id,g] of fixes){
        const t=trips.get(id);check(g.distanceKm===t.distanceKm&&g.consumedLiters===t.consumedLiters,'GPS totals');
      }
      const diff=compare({...q,invoices:h.qoyod},{...db,clientInvoices:h.clientInvoices}).totals;
      check(diff.difference===1&&!diff.missing&&!diff.excluded,'archive Qoyod simulation');
      const hot=compare(q,db).totals;
      check(hot.count===30&&hot.difference===1&&hot.matched===29,'weekly Qoyod simulation');
      return {...counts,gps:h.gpsCount,entries:entries.size,diff};
    });
    assert.deepEqual(errors,[]);
    console.log('PASS 60 Saudi days, references, ledger, GPS, Qoyod simulation',JSON.stringify(summary));
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
