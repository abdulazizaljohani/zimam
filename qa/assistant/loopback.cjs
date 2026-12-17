'use strict';
// Optional HTTP smoke test for the same internal server used behind the
// company's HTTPS proxy. The only socket is local. No external credentials.
const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const {once}=require('node:events');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {createServer,issueGrant}=require('../../server/connect.cjs');

(async()=>{
  const state=fs.mkdtempSync(path.join(os.tmpdir(),'zimam-loopback-'));
  const companyId='QA-transport',origin='https://zimam.invalid';
  const feed='https://feed.invalid/current',login='https://feed.invalid/service';
  const grant=issueGrant(),key=randomUUID(),password=randomUUID(),token=randomUUID();
  const services=[],question='كيف أنظّم جدول الصيانة؟',answer='ضع قراءة العداد في أول عمود.';
  const guarded=[key,password,token,grant.code,grant.digest];
  let srv;
  const env={
    ZIMAM_CONNECT_COMPANY:companyId,ZIMAM_CONNECT_ORIGIN:origin,ZIMAM_CONNECT_EXPIRES:grant.expiresAt,
    ZIMAM_CONNECT_HASH:grant.digest,ZIMAM_CONNECT_TOOLS:'copilot,trackdevice',
    ZIMAM_COPILOT_STATE_DIR:state,ZIMAM_COPILOT_TOKEN_OFFICE:key,
    ZIMAM_COPILOT_PROFILES:JSON.stringify([{id:'office',model:'gpt-4.1-mini',provider:'openai'}]),
    ZIMAM_TRACKING_FEED_URL:feed,ZIMAM_TRACKING_LOGIN_URL:login,
    ZIMAM_TRACKING_LOGIN_USER:'example-service',ZIMAM_TRACKING_LOGIN_PASSWORD:password
  };
  const fetchImpl=async(url,r)=>{
    assert.equal(r.redirect,'error');
    if(url===login){
      const fields=JSON.parse(r.body);
      assert(r.method==='POST'&&fields.username===env.ZIMAM_TRACKING_LOGIN_USER&&fields.password===password);
      services.push('login');
      return Response.json({access_token:token,expires_in:300,token_type:'Bearer'});
    }
    if(url===feed){
      assert(r.method==='GET'&&r.headers.Authorization==='Bearer '+token);
      services.push('positions');
      return Response.json({companyId,vehicles:[{plate:'QA 0021',observedAt:new Date().toISOString(),
        speedKph:12,engineOn:true,lat:26.43,lng:43.82}]});
    }
    assert(url==='https://api.openai.com/v1/chat/completions'&&r.method==='POST');
    assert(r.headers.Authorization==='Bearer '+key);
    assert.equal(JSON.parse(r.body).messages.at(-1).content,question);
    assert(!guarded.concat([companyId,'QA 0021']).some(s=>r.body.includes(s)));
    services.push('advice');
    return Response.json({choices:[{finish_reason:'stop',message:{role:'assistant',content:answer}}]});
  };
  try{
    srv=createServer(env,{fetchImpl});
    srv.listen(0,'127.0.0.1');await once(srv,'listening');
    const host='http://127.0.0.1:'+srv.address().port;
    const request=async(route,body)=>{
      const method=body?'POST':'GET';
      const headers={origin,authorization:'Bearer '+grant.code,'x-zimam-company':companyId};
      if(body)headers['content-type']='application/json';
      const pre=await fetch(host+route,{method:'OPTIONS',headers:{origin,
        'access-control-request-method':method,'access-control-request-headers':
          Object.keys(headers).filter(k=>k!=='origin').join(', ')},redirect:'error',signal:AbortSignal.timeout(4000)});
      assert.equal(pre.status,204);
      assert.equal(pre.headers.get('access-control-allow-methods'),method);
      assert.equal(pre.headers.get('access-control-allow-origin'),origin);
      const res=await fetch(host+route,{method,headers,redirect:'error',signal:AbortSignal.timeout(4000),
        body:body?JSON.stringify({companyId,operationId:randomUUID(),...body}):undefined});
      assert.equal(res.status,200);
      assert.equal(res.headers.get('access-control-allow-origin'),origin);
      assert.match(res.headers.get('cache-control'),/no-store/);
      const text=await res.text();
      assert(!guarded.some(s=>text.includes(s)));
      const data=JSON.parse(text);
      assert(data.ok&&data.companyId===companyId);
      return data;
    };
    const status=await request('/api/connect/status');
    assert(status.services.copilot&&status.services.trackdevice&&status.services.tracking&&!status.services.qoyod);
    const menu=await request('/api/copilot',{mode:'profiles'});
    assert.equal(menu.profiles.length,1);assert(menu.profiles[0].ready);
    assert.equal(services.length,0);
    for(let i=0;i<2;i++){
      const data=await request('/api/telematics/snapshot');
      assert.equal(data.vehicles[0].plate,'QA 0021');
    }
    assert.deepEqual(services,['login','positions','positions']);
    const {id:profile,revision}=menu.profiles[0];
    const response=await request('/api/copilot',{mode:'ask',question,profile,revision});
    assert.equal(response.text,answer);
    assert.equal(response.remaining,menu.daily-1);
    assert.deepEqual(services,['login','positions','positions','advice']);
    console.log('PASS loopback HTTP with CORS. 1 synthetic service login, 2 location reads, 1 distinct text request, 1 unit of chat quota.');
  }finally{
    if(srv?.listening){
      srv.closeAllConnections();
      await new Promise(resolve=>srv.close(resolve));
    }
    fs.rmSync(state,{recursive:true,force:true});
  }
})().catch(e=>{console.error('Failed loopback HTTP check',e.name,e.code||'',e.stack?.split('\n').filter(s=>s.includes('loopback.cjs')).join('\n'));process.exitCode=1});
