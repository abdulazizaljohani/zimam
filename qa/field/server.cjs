'use strict';
// Exercise the actual server gateway and relay adapters in process. All grants
// are ephemeral test values, all provider responses are local. No sockets.
const path=require('node:path'),{randomUUID}=require('node:crypto');
module.exports=async({test,root,assert})=>{
  const {createGateway,issueGrant}=require(path.join(root,'server/connect.cjs'));
  const t0=Date.parse('2026-12-17T09:00:00Z'),at=new Date(t0).toISOString();
  const origin='https://abdulazizaljohani.github.io',company='QA-A',other='QA-B';
  const paths={tracking:'/api/telematics/snapshot',qoyod:'/api/qoyod/snapshot'};
  const sample={
    tracking:{plate:'QA 001',observedAt:at,lat:24.1,lng:46.2,speedKph:21},
    qoyod:{id:7,reference:'QA007',issue_date:'2026-12-17',total:'11.50',paid_amount:'0',due_amount:'11.50',status:'Unpaid'}
  };
  function setup(kind,rows=[sample[kind]],companyId=company){
    const grant=issueGrant(t0),requests=[];
    let now=t0;
    const env={ZIMAM_CONNECT_COMPANY:company,ZIMAM_CONNECT_HASH:grant.digest,ZIMAM_CONNECT_EXPIRES:grant.expiresAt,
      ZIMAM_TRACKING_FEED_URL:'https://fleet.invalid/sample',ZIMAM_TRACKING_BEARER:randomUUID(),ZIMAM_QOYOD_API_KEY:randomUUID()};
    const fetchImpl=async(url,options)=>{
      requests.push(options.method||'GET');
      return Response.json({companyId,currency:'SAR',total_pages:1,
        [kind==='tracking'?'vehicles':'invoices']:rows});
    };
    const run=createGateway(env,{fetchImpl,now:()=>now});
    const read=(pick=company)=>run({method:'GET',url:paths[kind],
      headers:{origin,authorization:'Bearer '+grant.code,'x-zimam-company':pick,'sec-fetch-site':'cross-site'}});
    return {read,requests,expire(){now=Date.parse(grant.expiresAt)+1}};
  }
  for(const [kind,service] of [['tracking','التتبع'],['qoyod','قيود']]){
    const check=(n,label,fn)=>test('SERVER-'+kind+'-'+n,service+' · '+label,'server-mock',fn);
    await check(1,'المنشأة المخوّلة تقرأ لقطة واحدة',async()=>{
      const m=setup(kind),res=await m.read();assert.equal(res.status,200);
      assert.equal(res.body.companyId,company);assert.deepEqual(m.requests,['GET']);
      const records=res.body[kind==='tracking'?'vehicles':'invoices'];
      assert.equal(records.length,1);return {status:res.status,rows:records.length};
    });
    await check(2,'اختيار منشأة أخرى يمنع الجلب قبل الموصل',async()=>{
      const m=setup(kind),res=await m.read(other);
      assert.equal(res.status,403);assert.equal(m.requests.length,0);
      assert.deepEqual(res.body,{ok:false,code:'forbidden'});return {status:res.status,calls:0};
    });
    await check(3,'رفض رد يخص منشأة أخرى',async()=>{
      const res=await setup(kind,[sample[kind]],other).read();
      assert.equal(res.status,502);assert.deepEqual(res.body,{ok:false,code:'bad_feed'});return res.body;
    });
    await check(4,'عدم إرجاع جزء من لقطة فيها صف لشركة ثانية',async()=>{
      const res=await setup(kind,[sample[kind],{...sample[kind],id:8,plate:'QA 002',reference:'QA008',tenant_id:other}]).read();
      assert.equal(res.status,502);assert.deepEqual(res.body,{ok:false,code:'bad_feed'});return res.body;
    });
    await check(5,'انتهاء التفويض يمنع إعادة جلب بيانات الشركة',async()=>{
      const m=setup(kind);m.expire();const res=await m.read();
      assert.equal(res.status,403);assert.equal(m.requests.length,0);return {status:res.status,calls:0};
    });
  }
};
