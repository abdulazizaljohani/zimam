'use strict';
const fs=require('node:fs'),path=require('node:path');
module.exports=async({test,open,root,assert})=>{
  const epoch=Date.parse('2026-12-17T10:00:00Z'),ms=s=>epoch+s*1000,iso=s=>new Date(ms(s)).toISOString();
  const point=(s=0,plate='QA 001',patch={})=>({plate,observedAt:iso(s),lat:26,lng:44,speedKph:62,engineOn:true,distanceKm:80,...patch});
  const pair=s=>[point(s,'QA 001',{lat:26+s*.00001}),point(s,'QA 002',{speedKph:0,engineOn:false,lat:25,distanceKm:30})];
  const p=await open({unit:true,clock:iso(0)});
  const analyze=(rows,db={})=>p.run(({rows,db})=>zimamFleetAnalytics.analyze(rows,db,Date.now()),{rows,db});
  const check=(id,title,expected,fn)=>test(id,title,'GPS-logic',async()=>{
    const data=await fn();assert.deepEqual(data,expected);return data;
  });
  await check(51,'شاحنتان وحالتان ومسافة 110 كم',[2,1,1,110],async()=>{
    const x=(await analyze(pair(0))).totals;return [x.vehicles,x.moving,x.parked,x.distanceKm];
  });
  await check(52,'حد 15 دقيقة بالثانية',['moving','stale'],async()=>(await analyze([point(-900),point(-901,'QA 002')])).rows.map(r=>r.status));
  await check(53,'رفض قراءة متقدمة 301 ثانية',[1,0],async()=>{
    const x=await analyze([point(301)]);return [x.rejected,x.totals.vehicles];
  });
  await check(54,'تعارض المكان لنفس الرصد دون حركة',[1,0,null,'conflict'],async()=>{
    const x=await analyze([point(),point(0,'QA 001',{lat:24})]);return [x.conflicts,x.totals.moving,x.rows[0].lat,x.rows[0].status];
  });
  await check(55,'الأحدث أولًا ولا تكرار للمسافة',[62,1,1,80],async()=>{
    const x=await analyze([point(),point(-10,'QA 001',{speedKph:20})]);return [x.rows[0].speedKph,x.rows.length,x.duplicates,x.totals.distanceKm];
  });
  await check(56,'تطبيع اللوحة ورقم الوحدة والمحافظة على الأصفار',[1,'QA001'],async()=>{
    const r=await analyze([point(-5,'UNIT1'),point(0,'QA ٠٠١')],{trucks:[{plateNo:'QA 001',code:'UNIT1'}]});return [r.rows.length,r.rows[0].key];
  });
  const src=fs.readFileSync(path.join(root,'index.html'),'utf8');
  const create=Function('"use strict";\n'+src.split('// ZIMAM-FIX-LOG-BEGIN')[1].split('// ZIMAM-FIX-LOG-END')[0]+'\nreturn createFixLog;')();
  const fix=(s,key='A',lat=26)=>({...point(s,key,{lat}),key});
  const start=()=>{const log=create();log.accept([fix(0),fix(0,'B')],ms(0));return log};
  await check(57,'إعادة الطلب لا تنشئ نقطة عند ثبات وقت المصدر',[1,80,'repeat'],()=>{
    const log=start();log.accept([fix(0)],ms(80));const a=log.get('A',ms(80));return [a.fixes,a.ageSec,a.state];
  });
  await check(58,'تحديث ثابت بلا حركة مصطنعة',['new',true],()=>{
    const log=start();log.accept([fix(20)],ms(20));const a=log.get('A',ms(20));return [a.state,a.samePlace];
  });
  await check(59,'إسقاط الشاحنة الغائبة في لقطة كاملة',[0,2],()=>{
    const log=start();log.accept([fix(20,'B')],ms(20));return [log.get('A',ms(20)).fixes,log.get('B',ms(20)).fixes];
  });
  await check(60,'عدم ربط قفزة مكانية كبيرة في المسار',1,()=>{
    const log=start();log.accept([fix(10,'A',27)],ms(10));return log.get('A',ms(10)).trail.length;
  });
  await check(61,'توقيت مستقبلي لا يرسم مسارًا',['future',0],()=>{
    const log=start();log.accept([fix(40)],ms(5));const r=log.get('A',ms(5));return [r.state,r.trail.length];
  });
  const read=(data,ext='csv')=>p.run(({data,ext})=>zimamReadFleetFile(new File([data],'qa.'+ext,
    {type:ext==='csv'?'text/csv':'text/tab-separated-values'}),'QA-A'),{data,ext});
  await check(62,'CSV عربي UTF-8 ووقت الرياض',[2,iso(-60),80,10],async()=>{
    const rows=await read('\uFEFFرقم اللوحة,وقت القراءة,المسافة كم,استهلاك الوقود لتر\r\nQA 001,2026-12-17 12:59,٨٠,١٠\r\nQA 002,2026-12-17 12:59,30,4');
    return [rows.length,rows[0].observedAt,rows[0].distanceKm,rows[0].consumedLiters];
  });
  await check(63,'TSV محلي بلوحة عربية وتوقيت الرياض',['QA 001',iso(-600),50,true],async()=>{
    const [r]=await read('plate\tobservedAt\tspeedKph\tengineOn\r\nQA ٠٠١\t2026-12-17 12:50\t٥٠\tيعمل','tsv');
    return [r.plate,r.observedAt,r.speedKph,r.engineOn];
  });
  await check(64,'إحداثيات ناقصة بمعرّف سجل الخطأ',true,async()=>{
    try{await read('plate,observedAt,lat,lng\nA1,'+iso(0)+',26,44\nA2,'+iso(0)+',26,44\nA3,'+iso(0)+',26,');return false}
    catch(e){return /رقم 3/.test(e.message)}
  });
  await check(65,'رفض تقرير تتبع لشركة ثانية',true,async()=>{
    try{await read('companyId,plate,observedAt\nQA-B,QA 002,'+iso(0));return false}catch(e){return /الشركة/.test(e.message)}
  });
  await p.close();
  // A static GitHub Pages host cannot simulate a private same-origin relay.
  // This single scenario intercepts a reserved .test host and all local GETs.
  const endpoint='https://zimam.test/api/telematics/snapshot';
  let calls=0,next;
  const a=await open({privateGateway:true,clock:iso(0),init:async pg=>{
    await pg.route(endpoint,async route=>{
      const q=route.request(),h=await q.allHeaders();
      const n=next;next=null;calls++;
      if(!n||q.method()!=='GET'||!h['x-zimam-company']||h.authorization||h.cookie||q.postData()){
        pg.errors.push('Unexpected snapshot request');
        return route.abort();
      }
      if(n.offline)return route.abort('internetdisconnected');
      return route.fulfill({json:{ok:true,companyId:h['x-zimam-company'],fetchedAt:iso(n.s),vehicles:n.rows}});
    });
  }});
  const id=s=>a.locator('#'+s),markers=a.locator('#zo-map g[data-zo-point]');
  const status=()=>id('zo-fix').getAttribute('data-state');
  const refresh=async(s,rows,offline=false,first=false)=>{
    await a.clock.setFixedTime(new Date(ms(s)));
    const count=calls;
    next={s,rows,offline};
    await Promise.all([offline?a.waitForEvent('requestfailed',req=>req.url()===endpoint):a.waitForResponse(endpoint),
      id(first?'btn-sts-sync-live':'zo-map-refresh').tap()]);
    await a.locator('#btn-sts-sync-live:enabled').waitFor({state:'attached'});
    assert.equal(calls,count+1);
    return {s,observedAt:rows?.[0]?.observedAt,state:await status(),markers:await markers.count(),requests:calls};
  };
  await test('GPS-START','لقطتان مصطنعتان عبر زر التتبع في الجوال','GPS-sim',async()=>{
    await id('zt-options').tap();
    const r=await refresh(0,pair(0),false,true);assert.equal(r.state,'first');assert.equal(r.markers,2);return r;
  });
  await test('GPS-VIEW','ثبات شريط التحديث والخريطة بعد إخفاء إطار الانتظار في 360×800','GPS-sim',async()=>{
    const position=await a.evaluate(async()=>{
      // Sample a settled layout, not a transient pass while scroll anchoring is active.
      for(let n=0;n<6;n++)await new Promise(resolve=>requestAnimationFrame(resolve));
      const top=document.querySelector('#zo-map-bar').getBoundingClientRect().top;
      const bottom=document.querySelector('#zo-map svg').getBoundingClientRect().bottom;
      return {top,bottom,width:innerWidth,height:innerHeight,waiting:!document.getElementById('zo-waiting').hidden};
    });
    assert.equal(position.width,360);assert.equal(position.height,800);
    assert.equal(position.waiting,false);
    assert(position.top>=55&&position.top<=110&&position.bottom<position.height,JSON.stringify(position));
    return {...position,preview:await a.shot('gps-pair-360')};
  });
  await test('GPS-LOSS','محاكاة تعذّر الاتصال 60 ثانية مع الاحتفاظ بوقت الرصد','GPS-sim',async()=>{
    const evidence=[];
    for(const s of [1,31,60]){
      const r=await refresh(s,undefined,true);evidence.push(r);assert.equal(r.state,'error');
      assert.equal(r.markers,2);
    }
    const age=(await id('zo-age').innerText()).replace(/[٠-٩]/g,c=>String(c.charCodeAt(0)&15));
    assert.match(age,/1\s*د/);return {evidence,age};
  });
  await test('GPS-RETURN','تحديث يدوي ناجح بعد عودة الشبكة دون تكرار المركبتين','GPS-sim',async()=>{
    const r=await refresh(61,pair(61));assert.equal(r.state,'new');assert.equal(r.markers,2);return r;
  });
  await test(66,'رفض سجل أقدم وإبقاء الموقع السابق','GPS-sim',async()=>{
    const before=await markers.locator('title').allTextContents();
    const r=await refresh(66,pair(5));assert.equal(r.state,'error');
    assert.match(await id('sts-conn-diag-box').textContent(),/أقدم/);
    assert.deepEqual(await markers.locator('title').allTextContents(),before);return r;
  });
  for(const [s,state,title] of [[152,'late','تأخر رصد الجهاز 91 ثانية'],[962,'stale','تقادم رصد الجهاز 901 ثانية'],[970,'first','قراءة حديثة بعد تقادم الموقع']]){
    await test('GPS-'+s,title,'GPS-sim',async()=>{
      const r=await refresh(s,pair(s===970?s:61));assert.equal(r.state,state);assert.equal(r.markers,2);return r;
    });
  }
  await test('GPS-REQUESTS','عدد الاستدعاءات يطابق التحديث اليدوي','GPS-sim',()=>{
    assert.deepEqual(a.errors,[]);assert.equal(calls,9);return calls;
  });
  await a.close();
};
