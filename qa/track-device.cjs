'use strict';
// Exercise the real company gateway and synthetic read-only APIs in process.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {randomUUID,randomBytes,generateKeyPairSync,sign}=require('node:crypto');
const {Readable}=require('node:stream');
const {createGateway,issueGrant}=require('../server/connect.cjs');
const companyId='QA-only',origin='https://abdulazizaljohani.github.io';
const fleet='/api/telematics/snapshot',register='/api/trackdevice',status='/api/connect/status';
const feed='https://fleet.invalid/read',login='https://fleet.invalid/service';
const start=Date.parse('2026-12-17T08:00:00Z');
function setup(env={},opts={}){
  let time=start;
  const now=()=>time, grant=issueGrant(start),calls=[],token=randomUUID();
  const gateway=createGateway({
    ZIMAM_CONNECT_COMPANY:companyId,ZIMAM_CONNECT_HASH:grant.digest,ZIMAM_CONNECT_EXPIRES:grant.expiresAt,
    ZIMAM_CONNECT_TOOLS:'trackdevice',ZIMAM_TRACKING_FEED_URL:feed,ZIMAM_TRACKING_BEARER:randomUUID(),
    ZIMAM_QOYOD_API_KEY:randomUUID(),...env
  },{now,fetchImpl:async(url,req)=>{
    assert([feed,login].includes(url));
    calls.push({url,req});
    if(url===login)return Response.json(opts.auth||{access_token:token,token_type:'Bearer',expires_in:120});
    return Response.json({companyId,vehicles:[{plate:'QA 0011',observedAt:new Date(time).toISOString(),lat:24,lng:46}]});
  }});
  const headers={'x-zimam-company':companyId,origin,authorization:'Bearer '+grant.code};
  const enrollment=async(publicKey)=>{
    const bytes=Buffer.from(JSON.stringify({companyId,operationId:randomUUID(),publicKey}));
    const post=Object.assign(Readable.from([bytes]),{method:'POST',url:register,
      headers:{...headers,'content-type':'application/json','content-length':String(bytes.length)}});
    return gateway(post);
  };
  const pair=generateKeyPairSync('ec',{namedCurve:'prime256v1'});
  async function enroll(){
    const res=await enrollment(pair.publicKey.export({type:'spki',format:'der'}).toString('base64url'));
    assert.equal(res.status,200);assert.equal(res.body.expiresAt,grant.expiresAt);
    return res.body.id;
  }
  function req(id,url=fleet,method='GET'){
    const ts=String(now()),nonce=randomBytes(18).toString('base64url');
    const bytes=Buffer.from(JSON.stringify(['zimam-tracking-v1',origin,companyId,id,method,url,ts,nonce]));
    const signature=sign('sha256',bytes,{key:pair.privateKey,dsaEncoding:'ieee-p1363'}).toString('base64url');
    return {method,url,headers:{...headers,authorization:'ZDevice '+[id,ts,nonce,signature].join('.')}};
  }
  return {req,enroll,enrollment,gateway,token,calls,tick:ms=>time+=ms,read:()=>gateway({headers,method:'GET',url:fleet})};
}
test('The app can remember a tracking public key, without persisting its company grant',async()=>{
  const x=setup(),id=await x.enroll(),s=await x.gateway(x.req(id,status));
  assert.deepEqual(s.body.services,{tracking:true,qoyod:false});
  assert.equal(x.calls.length,0);
  const fresh=x.req(id),a=await x.gateway(fresh);
  assert.equal(a.body.vehicles[0].plate,'QA 0011');
  assert.equal((await x.gateway(fresh)).status,403);
  assert.equal(x.calls.length,1);
  assert(!x.calls[0].req.headers.Authorization.includes(id));
});
test('Device authorization cannot access invoices, use a different company or outlast the grant',async()=>{
  const x=setup(),id=await x.enroll();
  const changed=x.req(id);changed.headers['x-zimam-company']='QA-other';
  for(const request of [x.req(id,'/api/qoyod/snapshot'),x.req(id,'/api/assistant','POST'),changed]){
    assert.equal((await x.gateway(request)).status,403);
  }
  const delayed=x.req(id);x.tick(91000);
  assert.equal((await x.gateway(delayed)).status,403);
  x.tick(12*3600000);
  assert.equal((await x.gateway(x.req(id))).status,403);
  assert.equal(x.calls.length,0);
});
test('Each trusted device can revoke itself independently',async()=>{
  const x=setup(),a=await x.enroll(),b=await x.enroll();
  assert.equal((await x.gateway(x.req(a,register,'DELETE'))).status,200);
  assert.equal((await x.gateway(x.req(a))).status,403);
  assert.equal((await x.gateway(x.req(b))).status,200);
  assert.equal(x.calls.length,1);
});
test('An invalid public key is never registered and enrollment requires the tracking service',async()=>{
  const x=setup();
  assert.equal((await x.enrollment('no-device')).status,400);
  assert.throws(()=>setup({ZIMAM_TRACKING_FEED_URL:'',ZIMAM_TRACKING_BEARER:''}));
});
test('HTTP Basic is opt-in and scoped to the configured read-only HTTPS feed',async()=>{
  const user='qa-account',password=randomUUID();
  const x=setup({ZIMAM_TRACKING_BEARER:'',ZIMAM_TRACKING_BASIC_USER:user,ZIMAM_TRACKING_BASIC_PASSWORD:password});
  const response=await x.read();
  assert.equal(response.status,200);
  assert.equal(x.calls[0].url,feed);
  assert.equal(x.calls[0].req.headers.Authorization,'Basic '+Buffer.from(user+':'+password).toString('base64'));
  assert.equal(x.calls[0].req.redirect,'error');
  assert(!JSON.stringify(response).includes(password));
  assert.throws(()=>setup({ZIMAM_TRACKING_BASIC_USER:user,ZIMAM_TRACKING_BASIC_PASSWORD:password}));
});
function loginOptions(){
  return {ZIMAM_TRACKING_BEARER:'',ZIMAM_TRACKING_LOGIN_URL:login,ZIMAM_TRACKING_LOGIN_USER:'qa-service',ZIMAM_TRACKING_LOGIN_PASSWORD:randomUUID()};
}
test('A documented service token is reused, renewed before expiry, and omitted from read responses',async()=>{
  const env=loginOptions(),x=setup(env);
  const [a,b]=await Promise.all([x.read(),x.read()]);
  assert.equal(a.status,200);assert.deepEqual(a,b);
  x.tick(30000);await x.read();x.tick(61000);await x.read();
  assert.deepEqual(x.calls.map(c=>c.url),[login,feed,feed,login,feed]);
  assert.deepEqual(JSON.parse(x.calls[0].req.body),{username:env.ZIMAM_TRACKING_LOGIN_USER,password:env.ZIMAM_TRACKING_LOGIN_PASSWORD});
  assert.equal(x.calls[1].req.headers.Authorization,'Bearer '+x.token);
  assert(!JSON.stringify(a).includes(x.token));
});
test('Missing token lifetime stops a read, with no retry against the service',async()=>{
  const x=setup(loginOptions(),{auth:{token_type:'Bearer',access_token:randomUUID()}});
  const response=await x.read();
  assert.deepEqual(response.body,{ok:false,code:'upstream_auth'});
  assert.equal(x.calls.length,1);
});
