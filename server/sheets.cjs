'use strict';
// The gateway supplies an authenticated grant for a single tenant. Never accept
// a provider URL, formula, folder, permission, spreadsheet ID or token as input.
const fs = require('node:fs/promises');
const path = require('node:path');
const {createHash} = require('node:crypto');
const sheets = 'https://sheets.googleapis.com/v4/spreadsheets';
const labels = {
  driver:'السائق', plate:'اللوحة', tons:'طن وفق السند', diesel:'ديزل الرحلة (لتر، قد يكون معياريًا)',
  delta:'فرق الفاتورة قبل الضريبة (ر.س)', invoice:'رقم الفاتورة', qoyod:'مطابقة قيود', client:'العميل', source:'المنشأ',
  dest:'الوجهة', date:'تاريخ التحميل', doc:'السند', ref:'معرّف الرحلة', review:'المراجعة'
};
const scale = {tons:1000, diesel:1000, delta:100};
const hash = value => createHash('sha256').update(value).digest('hex');
const validId = id => typeof id==='string' && /^[a-zA-Z0-9_-]{10,160}$/.test(id);
const day = s => typeof s==='string' && /^20\d\d-\d\d-\d\d$/.test(s) &&
  Number.isFinite(Date.parse(s)) && new Date(s).toISOString().slice(0,10)===s;
const okText = s => typeof s==='string' && s.trim() && s.length<=256 && !/[\p{Cc}\p{Cf}]/u.test(s);
const fail = code => ({ok:false, code});
function valid(p) {
  if(!p || typeof p.operationId!=='string'|| !/^[a-zA-Z0-9_-]{8,120}$/.test(p.operationId))return false;
  const {columns,rows,start,end}=p;
  if(!day(start)||!day(end)||end<start||Date.parse(end)-Date.parse(start)>31*86400000||
      !Array.isArray(columns)||!columns.every(k=>typeof k==='string' && Object.hasOwn(labels,k))||
      new Set(columns).size!==columns.length||!['date','doc','ref','review'].every(k=>columns.includes(k))||
      !Array.isArray(rows)||!rows.length||rows.length>1000)return false;
  const ids=new Set();
  for(const row of rows) {
    if(!Array.isArray(row)||row.length!==columns.length)return false;
    const ref=row[columns.indexOf('ref')], date=row[columns.indexOf('date')];
    if(!okText(ref)||ids.has(ref)||!day(date)||date<start||date>end)return false;
    ids.add(ref);
    if(!row.every((v,i)=>v===null||(scale[columns[i]] ?
      Number.isSafeInteger(v)&&Math.abs(v)<=1e12&&(columns[i]==='delta'||v>0) : okText(v))))return false;
  }
  return true;
}

// Strings, including leading zeroes and any text beginning "=", never become formulas.
function grid({columns,rows}) {
  const text=s=>({userEnteredValue:{stringValue:s}});
  const heading=columns.map(k=>({...text(labels[k]),userEnteredFormat:{
    backgroundColor:{red:.04,green:.2,blue:.24},textFormat:{bold:true,foregroundColor:{red:1,green:1,blue:1}},
    wrapStrategy:'WRAP'}}));
  const data=rows.map(row=>({values:row.map((v,i)=>{
    if(v===null)return {};
    const factor=scale[columns[i]];
    if(!factor)return text(v);
    return {userEnteredValue:{numberValue:v/factor},userEnteredFormat:{
      numberFormat:{type:'NUMBER',pattern:factor===100?'#,##0.00':'#,##0.###'}}};
  })}));
  const total=columns.map((k,i)=>{
    if(k==='ref')return text('إجمالي القيم المتاحة');
    if(!scale[k]||!rows.some(r=>r[i]!==null))return {};
    const col=String.fromCharCode(65+i);
    return {userEnteredValue:{formulaValue:'=SUM('+col+'2:'+col+(rows.length+1)+')'},
      userEnteredFormat:{textFormat:{bold:true},numberFormat:{type:'NUMBER',pattern:scale[k]===100?'#,##0.00':'#,##0.###'}}};
  });
  return [{values:heading},...data,{values:total}];
}

function createAction(env,{fetchImpl=globalThis.fetch,now=Date.now,companyId=env.ZIMAM_SHEETS_COMPANY}={}) {
  const token=env.ZIMAM_SHEETS_TOKEN, dir=env.ZIMAM_SHEETS_JOURNAL;
  if(!companyId || (env.ZIMAM_SHEETS_COMPANY && env.ZIMAM_SHEETS_COMPANY!==companyId) ||
     typeof token!=='string'||!/^[!-~]{8,4096}$/.test(token)|| !dir||!path.isAbsolute(dir))
    throw Error('Invalid Sheets configuration');
  const call=async(url,payload,signal)=>{
    const response=await fetchImpl(url,{method:payload?'POST':'GET',credentials:'omit',redirect:'error',
      headers:{Authorization:'Bearer '+token,...(payload?{'Content-Type':'application/json'}:{})},
      body:payload?JSON.stringify(payload):undefined,signal});
    if(!response.ok)throw Object.assign(Error('Sheets rejected'),{http:response.status});
    return response.json();
  };
  async function privateFile(id,signal) {
    const file=await call('https://www.googleapis.com/drive/v3/files/'+id+'?fields=id,ownedByMe,shared,trashed,mimeType',null,signal);
    return file?.id===id && file.ownedByMe===true && file.shared===false && file.trashed===false &&
       file.mimeType==='application/vnd.google-apps.spreadsheet';
  }
  return async payload=>{
    if(payload?.companyId!==companyId)return fail('forbidden');
    if(!valid(payload))return fail('bad_feed');
    const {columns,rows,start,end,operationId}=payload;
    const digest=hash(JSON.stringify([companyId,start,end,columns,rows]));
    const file=path.join(dir,hash(JSON.stringify([companyId,operationId]))+'.json');
    const signal=AbortSignal.timeout(22000);
    const done=(id,reused)=>({ok:true,url:'https://docs.google.com/spreadsheets/d/'+id+'/edit',rows:rows.length,reused});
    // Durable, exclusive reservation BEFORE the first external side effect.
    // Ambiguous failures stay locked even after a restart.
    await fs.mkdir(dir,{mode:0o700,recursive:true});
    try{
      await fs.writeFile(file,JSON.stringify({digest,started:now()}),{flag:'wx',mode:0o600,flush:true});
    }catch(e){
      if(e.code!=='EEXIST')return fail('upstream');
      try{
        const prev=JSON.parse(await fs.readFile(file,'utf8'));
        if(prev.digest!==digest)return fail('bad_feed');
        if(validId(prev.id)&&await privateFile(prev.id,signal))return done(prev.id,true);
      }catch{}
      return fail('pending_review');
    }
    let created=false;
    try {
      const result=await call(sheets,{
        properties:{title:'زمام · رحلات '+start+' — '+end,timeZone:'Asia/Riyadh'},
        sheets:[{properties:{sheetId:0,title:'الرحلات',rightToLeft:true,
          gridProperties:{rowCount:rows.length+2,columnCount:columns.length,frozenRowCount:1}}}]
      },signal);
      created=true;
      const id=result?.spreadsheetId;
      // Check ownership and effective sharing *before* any company row is sent.
      if(!validId(id)||!(await privateFile(id,signal)))return fail('pending_review');
      const update=await call(sheets+'/'+id+':batchUpdate',{requests:[
        {updateCells:{start:{sheetId:0,rowIndex:0,columnIndex:0},rows:grid(payload),fields:'userEnteredValue,userEnteredFormat'}},
        {updateDimensionProperties:{range:{sheetId:0,dimension:'COLUMNS',startIndex:0,endIndex:columns.length},
          properties:{pixelSize:170},fields:'pixelSize'}},
        {setBasicFilter:{filter:{range:{sheetId:0,startRowIndex:0,endRowIndex:rows.length+1,startColumnIndex:0,endColumnIndex:columns.length}}}}
      ]},signal);
      if(update?.spreadsheetId!==id||update.replies?.length!==3)return fail('pending_review');
      await fs.writeFile(file,JSON.stringify({digest,id,completed:now(),count:rows.length}),{flush:true});
      return done(id,false);
    }catch(e){
      if(!created&&[400,401,403,429].includes(e.http)){
        await fs.unlink(file);
        return fail(e.http===429?'rate_limited':e.http===400?'bad_feed':'upstream_auth');
      }
      return fail('pending_review');
    }
  };
}
module.exports={createAction};
