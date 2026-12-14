'use strict';
// No real accounts, provider requests or browser storage.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {mkdtemp,rm,readdir,readFile}=require('node:fs/promises');
const {tmpdir}=require('node:os');
const {join}=require('node:path');
const {createAction}=require('../server/sheets.cjs');
const {createGateway,issueGrant}=require('../server/connect.cjs');
const {randomUUID}=require('node:crypto');
const {Readable}=require('node:stream');
const id='qa_spreadsheet_00071';
const p={companyId:'QA',operationId:'qa-operation-1',start:'2026-12-13',end:'2026-12-14',
  columns:['driver','tons','delta','date','doc','ref','review'],
  rows:[['=HYPERLINK("x")',28050,-2540,'2026-12-13','00071','QA1','مكتمل'],
    ['الاختبار',null,null,'2026-12-14','00072','QA2','ناقص'] ]};
async function fixture(t,mode='normal'){
  const dir=await mkdtemp(join(tmpdir(),'zs-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const env={ZIMAM_SHEETS_JOURNAL:dir,ZIMAM_SHEETS_TOKEN:randomUUID(),ZIMAM_SHEETS_COMPANY:p.companyId};
  const requests=[];
  const fetchImpl=async(url,opts)=>{
    assert.equal(opts.redirect,'error');
    assert.equal(opts.credentials,'omit');
    assert.equal(opts.headers.Authorization,'Bearer '+env.ZIMAM_SHEETS_TOKEN);
    requests.push([url,opts.body&&JSON.parse(opts.body)]);
    if(url==='https://sheets.googleapis.com/v4/spreadsheets'){
      if(mode==='denied')return new Response(null,{status:403});
      if(mode==='timeout')throw Error('network dropped');
      return Response.json({spreadsheetId:id});
    }
    if(url.startsWith('https://www.googleapis.com/drive/v3/files/'+id+'?fields=')){
      assert.equal(opts.method,'GET');
      return Response.json({id,ownedByMe:true,shared:mode==='shared',trashed:false,mimeType:'application/vnd.google-apps.spreadsheet'});
    }
    assert.equal(url,'https://sheets.googleapis.com/v4/spreadsheets/'+id+':batchUpdate');
    return Response.json({spreadsheetId:id,replies:[{},{},{}]});
  };
  return {env,requests,fetchImpl,run:createAction(env,{fetchImpl})};
}
test('Google creation checks private Drive ownership first, preserves IDs and types, links on success',async t=>{
  const {requests,run,env,fetchImpl}=await fixture(t);
  const result=await run(p);
  assert.equal(result.ok,true); assert.equal(result.rows,2);
  assert.equal(result.url,'https://docs.google.com/spreadsheets/d/'+id+'/edit');
  assert.equal(requests.length,3);
  assert(!JSON.stringify(requests.slice(0,2)).includes('HYPERLINK'));
  const values=requests[2][1].requests[0].updateCells.rows.map(r=>r.values.map(v=>v.userEnteredValue));
  assert.equal(values[1][0].stringValue,p.rows[0][0]);
  assert.equal(values[1][1].numberValue,28.05);
  assert.equal(values[1][2].numberValue,-25.4);
  assert.equal(values[1][4].stringValue,'00071');
  assert.equal(values[2][1],undefined);assert.equal(values[3][1].formulaValue,'=SUM(B2:B3)');
  const journal=await readdir(env.ZIMAM_SHEETS_JOURNAL);
  assert.equal(journal.length,1);
  const record=await readFile(join(env.ZIMAM_SHEETS_JOURNAL,journal[0]),'utf8');
  assert(!record.includes(env.ZIMAM_SHEETS_TOKEN)&&!record.includes('HYPERLINK'));
  const replay=await createAction(env,{fetchImpl})(p);
  assert.equal(replay.reused,true);assert.equal(replay.url,result.url);
  assert.equal(requests.length,4);
  assert.equal((await run({...p,rows:p.rows.slice(0,1)})).code,'bad_feed');
});
for(const mode of ['shared','timeout','denied'])test('fail closed on '+mode,async t=>{
  const {run,requests}=await fixture(t,mode);
  const result=await run(p);
  assert.equal(result.code,mode==='denied'?'upstream_auth':'pending_review');
  if(mode!=='denied')assert.equal((await run(p)).code,'pending_review');
  assert(!JSON.stringify(requests).includes('HYPERLINK'));
  assert.equal(requests.length,mode==='shared'?2:1);
});
test('forbid cross-company data and reject duplicate rows, invalid units, period, formula objects',async t=>{
  const {run,requests}=await fixture(t);
  assert.equal((await run({...p,companyId:'elsewhere'})).code,'forbidden');
  for(const bad of [{rows:[p.rows[0],p.rows[0]]},{start:'2026-12-14'},{end:'2026-12-32'},
    {rows:[[{formula:'=NOW()'},...p.rows[0].slice(1)]]},{columns:['payroll',...p.columns.slice(1)]},
    {rows:[['a',2.1,...p.rows[0].slice(2)]]},{rows:[]},{operationId:'..'}]){
    assert.equal((await run({...p,...bad})).code,'bad_feed');
  }
  assert.equal(requests.length,0);
});
test('enabled company gateway coalesces simultaneous identical exports',async t=>{
  const {env,fetchImpl,requests}=await fixture(t);
  const grant=issueGrant();
  const gateway=createGateway({...env,ZIMAM_CONNECT_TOOLS:'sheets',ZIMAM_CONNECT_COMPANY:'QA',
    ZIMAM_CONNECT_HASH:grant.digest,ZIMAM_CONNECT_EXPIRES:grant.expiresAt},{fetchImpl});
  const data=Buffer.from(JSON.stringify(p));
  const send=()=>gateway(Object.assign(Readable.from([data]),{
    method:'POST',url:'/api/sheets',headers:{authorization:'Bearer '+grant.code,'x-zimam-company':'QA',
      origin:'https://abdulazizaljohani.github.io','content-type':'application/json','content-length':String(data.length)}
  }));
  const [a,b]=await Promise.all([send(),send()]);
  assert.equal(a.status,200);assert.equal(a.body.companyId,'QA');assert.equal(b.body.url,a.body.url);
  assert.equal(requests.filter(([url])=>url.endsWith('/spreadsheets')).length,1);
});
