'use strict';
const assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const {connected}=require('./profiles.cjs');
(async()=>{
  const app=await connected({probe:true});
  const {p,$,run,pass,shot,ask,speak,providers}=app;
  const panel=$('zc-local'),list=$('zc-local-rows'),rows=list.locator('li'),words=$('dheeban-agent-transcript');
  const native=async trigger=>{
    const [file]=await Promise.all([p.waitForEvent('download'),trigger()]);
    assert.match(file.suggestedFilename(),/\.xlsx$/);
    return JSON.parse(execFileSync('python3',['-c',
      'import openpyxl,sys,json\nw=openpyxl.load_workbook(open(sys.argv[1],"rb"))\ns=w.active\nprint(json.dumps(dict(rtl=s.sheet_view.rightToLeft,items=[[(c.data_type,c.value) for c in r] for r in s.iter_rows(min_row=4)])))',
      await file.path()],{encoding:'utf8'}));
  };
  try{
    await app.ready();
    await run(()=>{
      db.trucks=[{id:'qa1',plateNo:'0012',driverName:'بدر تجربة',odometerKm:105500,nextPmKm:105000},
        {id:'qa2',plateNo:'12',driverName:'سالم عينة'}];
      db.employees=[{name:'بدر تجربة',roleType:'driver',driverId:'d1',truckCode:'0012',id:'e1'},
        {name:'نواف اختبار',roleType:'admin',id:'e2',jobTitle:'مشرف الورشة',basicSalary:15200},
        {name:'موظف آخر',companyId:'QA-other',id:'e3'}];
      db.drivers=[{id:'d1',name:'بدر تجربة',truckCode:'0012'},{id:'d2',name:'سالم عينة',truckCode:'12'}];
      const t={id:'a',docNo:'00073',source:'القصيم',driver:'بدر تجربة',auditStatus:'approved',
        loadingDate:zimamRiyadhDay(),unloadingDate:zimamRiyadhDay(),delivered:true};
      db.trips=[t,{...t,id:'b',docNo:'00074',driverId:'d1'},{...t,id:'c',docNo:'00075',delivered:false},
        {...t,id:'d',docNo:'00076',isDraft:true},{...t,id:'e',docNo:'00077',companyId:'QA-other'},
        {...t,id:'f',docNo:'00078'},{...t,id:'g',docNo:'00078'}];
      const part={truckCode:'0012',partType:'إطار أمامي',position:'يمين',status:'ACTIVE',serialNo:'000012',installedDate:'2026-12-09'};
      db.tiresAndParts=[{...part,status:'RETIRED_TO_SCRAP',serialNo:'T-40',installedDate:'2024-05-01'},
        part,{...part,serialNo:'=1+1',partType:'فلتر',installedDate:'2026-12-10'},{...part,serialNo:'QA-12',truckCode:'12'},
        {...part,companyId:'QA-other',serialNo:'excluded'}];
    });
    await ask('اعرض العمال');
    await panel.waitFor();assert.equal(await rows.count(),3);
    const staff=await list.innerText();
    assert(!/15200|موظف آخر/.test(staff));
    assert.match(await rows.filter({hasText:'بدر تجربة'}).first().innerText(),/رحلات معتمدة\s*2/);
    pass('Staff list deduplicates the driver link, excludes salary and other companies, counts only unique delivered approved trips');
    await ask('مين سائق الشاحنة ٠٠١٢؟');await list.getByText('بدر تجربة',{exact:true}).waitFor();
    assert.equal(await rows.count(),1);
    pass('Spoken-form local query preserves the full plate and its leading zeros');
    await ask('عطني قطع الغيار للشاحنة ٠٠١٢');
    await list.getByText('000012').waitFor();
    assert.equal(await rows.count(),3);
    assert.match(await rows.first().innerText(),/فلتر/);assert.match(await list.innerText(),/مستبعدة/);
    assert(!/excluded|QA-12/.test(await list.innerText()));
    assert.match(await $('zc-local-hint').innerText(),/صيانة/);
    assert(await panel.evaluate(e=>e.scrollWidth<=e.clientWidth+1));
    await shot('parts');pass('Mounted and retired parts appear newest first. Only the exact truck triggers a mileage-based service suggestion');
    await $('zc-local-filter').fill('000012');assert.equal(await rows.count(),1);
    const one=await native(()=>ask('طلعها إكسل'));
    assert.equal(one.rtl,true);assert.equal(one.items.length,1);
    assert.deepEqual(one.items[0][2],['s','000012']);
    pass('A follow-up download reopens as an RTL native workbook with just the filtered serial number');
    await $('zc-local-filter').fill('');
    const all=await native(()=>$('zc-local-xlsx').tap());
    assert.equal(all.items.length,3);
    assert.deepEqual(all.items[0][2],['s','=1+1']);
    pass('A harmless formula-like serial number is reimported as text');
    await ask('للشاحنة ١٢');
    await list.getByText('QA-12').waitFor();assert.equal(await rows.count(),1);
    await run(()=>{db.tiresAndParts[3].serialNo='QA-revised'});
    let count=0;p.on('download',()=>count++);
    await ask('صدرها اكسل');await words.getByText(/أعد عرض/).waitFor();
    assert.equal(count,0);
    pass('Follow-up truck filter switches plates exactly. Changed data requires redisplay before export');
    await ask('Show parts for truck 0012');await list.getByText('In use').first().waitFor();
    assert.equal(await panel.getAttribute('dir'),'ltr');
    await ask('कर्मचारियों की सूची');assert.equal(await rows.count(),3);
    await ask('پرزے دکھائیں');await list.getByText('000012').waitFor();
    await ask('list drivers');assert.equal(await rows.count(),2);
    assert.equal(providers.length,0);
    pass('English, Hindi and Urdu list commands use local records, consuming zero provider calls while paired');
    await speak('add employee Alex Test');await $('voice-action-review').waitFor();
    await $('voice-action-review').getByText('Are you sure?').waitFor();
    await ask('What are the risks?');
    await words.getByText(/Risk/).waitFor();
    assert.equal(await run(()=>db.employees.length),3);
    await $('voice-action-review').getByRole('button',{name:'Cancel'}).tap();
    assert.equal(await run(()=>db.employees.length),3);
    await ask('add employee Alex Test');await $('voice-action-review').waitFor();
    await ask('confirm execution?');assert.equal(await run(()=>db.employees.length),3);
    assert.equal(providers.length,0);
    pass('An English write allows follow-up risk questions, cancellation and no change on uncertain confirmation');
    await ask('add employee Alex Test');
    await $('voice-action-review').getByRole('button',{name:'Confirm execution'}).tap();
    assert.equal(await run(()=>db.employees.filter(e=>e.name==='Alex Test').length),1);
    assert.equal(providers.length,0);
    pass('A single confirmed English action creates exactly one reviewed employee locally');
    await run(()=>{
      for(const d of db.drivers)d.truckCode='';
      db.trucks[0].driverId='d1';
      db.drivers.push({id:'d3',name:'سالم عينة',code:'8888'});
    });
    await ask('list drivers');
    assert.equal(await rows.count(),3);
    assert.match(await list.innerText(),/0012/);
    assert(!/\b(?:8888|12)\b/.test(await list.innerText()));
    pass('An explicit assignment resolves, ambiguous names and employee codes never become truck plates');
    await ask('قطع غيار الشاحنة ٠٠١٢');await list.getByText('000012').waitFor();
    await p.clock.fastForward(301000);
    assert.equal(await panel.count(),0);
    pass('A local list expires after five minutes without a second command');
    await run(()=>{authSession={...authSession,allowedStations:['board','hrgov','scan','invoicing']};zimamConnections.check()});
    await ask('اعرض العمال');
    await words.getByText(/مخوّل/).waitFor();
    assert.equal(await panel.count(),0);
    await run(()=>{authSession={...authSession,role:'company_admin',tenantId:db.id,allowedStations:null};zimamConnections.check()});
    await ask('اعرض العمال');await panel.waitFor();
    pass('A restricted account cannot access linked fleet data. An unrestricted admin in the current company can');
    await ask('اعرض قطع الغيار');
    await panel.waitFor();
    await run(()=>{authSession={...authSession,userName:'other'};zimamConnections.check()});
    assert.equal(await panel.count(),0);await ask('نزلها اكسل');
    assert.equal(count,0);pass('Switching users clears the local report and blocks late downloads');
  }catch(e){
    await shot('workbench-error');console.log('status',(await words.textContent()).slice(0,145),'rows',await rows.count(),'providers',providers.length);
    throw e;
  }finally{await app.close()}
})().catch(e=>{console.error(e.stack?.slice(0,800));process.exitCode=1})
