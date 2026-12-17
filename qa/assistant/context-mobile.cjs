'use strict';
const assert=require('node:assert/strict');
const {connected,chat}=require('./profiles.cjs');
(async()=>{
  const app=await connected({probe:true,answer:(_,calls)=>chat('خطة أسبوعية رقم '+calls.length)});
  const {run,p,$,ask,pass,providers,shot,settings,noSecrets}=app;
  const closed=()=>$('btn-close-dheeban-conn').tap();
  const counts=()=>{
    const text=providers.at(-1).body.messages[0].content;
    return JSON.parse(text.match(/Current non-identifying summary: (\{.*\})/)[1]);
  };
  const query=async(q,n)=>{
    await ask(q);await $('zc-advice').getByText('خطة أسبوعية رقم '+n).waitFor({timeout:5000});
    assert.equal(providers.length,n);
    const body=providers.at(-1).body;
    assert.equal(body.messages.at(-1).content,q);
    assert(!/سائق تجربة|صيانة تجريبية|T123456|T123498|part-example|PAY-TEST|7500|wrong-company/.test(JSON.stringify(body)));
  };
  try{
    await run(()=>{
      db.trucks=[{id:'t1',plateNo:'T123456',odometerKm:30100,nextPmKm:30000},
        {id:'t2',plateNo:'T123498',odometerKm:100,nextPmKm:0},
        {id:'t3',plateNo:'TEST3',companyId:'wrong-company',odometerKm:90500,nextPmKm:90000}];
      db.drivers=[{id:'d1',name:'سائق تجربة',truckCode:'T123456'}];
      db.employees=[{id:'e1',name:'صيانة تجريبية',basicSalary:7500}];
      db.tiresAndParts=[{id:'q1',serialNo:'part-example',truckCode:'T123456'},
        {id:'q2',truckCode:'T123498'}, {id:'q3',companyId:'wrong-company'}];
      const ticket={id:'r1',docNo:'PAY-TEST',source:'القصيم',auditStatus:'approved',
        delivered:true,loadingDate:zimamRiyadhDay(),unloadingDate:zimamRiyadhDay()};
      db.trips=[ticket,{...ticket,docNo:'X2',id:'r2',isDraft:true},{...ticket,id:'r3',docNo:'X3',delivered:false}];
      db.clientInvoices=[{id:'i',tripIds:['r1']},{id:'v',isDraft:true,tripIds:['r2']}];
    });
    await app.link();await $('zc-profile').selectOption('dispatch');
    assert(!await $('zc-brief').isChecked());
    await $('zc-brief').check();await $('zc-history').uncheck();await p.locator('#zc-more summary').tap();
    const preview=await $('zc-preview').innerText();
    assert.match(preview,/1 شاحنات حان موعد/);assert.match(preview,/1 سجلات قطع بلا/);
    await $('zc-pref').fill('نفضّل خطة أسبوعية قصيرة');
    await $('zc-key').fill(app.key);await $('zc-activate').tap();await $('zc-state').getByText(/اخترت/).waitFor();
    await closed();
    await query('وش رأيك في جدول صيانة الشاحنات؟',1);
    assert.deepEqual(counts(),{drivers:1,staff:1,trucks:2,parts:2,dueService:1,partsMissingSerial:1,
      trips:1,billedTrips:1,invoices:1});
    assert.match(providers[0].body.messages[1].content,/نفضّل/);
    pass('Optional numeric preview and actual request agree about the active company, billed trips and workshop warnings');
    await run(()=>{db.trucks[0].nextPmKm=60000;db.tiresAndParts[1].serialNo='part-example'});
    await query('اقترح علي جدول متابعة الصيانة',2);
    assert.equal(counts().dueService,0);assert.equal(counts().partsMissingSerial,0);
    assert.equal(providers[1].body.messages.length,3);
    assert(!JSON.stringify(providers[1].body).includes('رأيك'));
    pass('The summary is recalculated for each question. Turning off history excludes prior advice and prompts');
    await settings();await $('zc-profile').waitFor();await $('zc-profile').selectOption('office');
    assert.equal(await $('zc-pref').inputValue(),'');
    assert(!await $('zc-brief').isChecked());
    await $('zc-activate').tap();await $('zc-state').getByText(/اخترت/).waitFor();await closed();
    await query('What do you think of weekly reports?',3);
    assert.equal(providers[2].url,'https://approved.invalid/chat/completions');
    assert.equal(providers[2].body.messages.length,2);
    assert.match(providers[2].body.messages[0].content,/No record access/);
    await noSecrets();
    pass('Another model has independent preferences even on the same company and gateway');
    await run(()=>{
      authSession={...authSession,allowedStations:['board','hrgov','scan','invoicing']};
      zimamConnections.check();
    });
    await app.link();await $('zc-profile').selectOption('dispatch');
    assert(await $('zc-brief').isChecked());
    await $('zc-activate').tap();await $('zc-state').getByText(/اخترت/).waitFor();await closed();
    await query('Give me suggestions on staff planning',4);
    assert.deepEqual(counts(),{drivers:1,staff:1,trips:1,billedTrips:1,invoices:1});
    pass('Removing fleet access suppresses all truck, parts and tracking metrics on re-pairing');
  }catch(e){await shot('context-error');console.log('provider calls',providers.length);throw e}
  finally{await app.close()}
})().catch(e=>{console.error(e.stack?.slice(0,720));process.exitCode=1})
