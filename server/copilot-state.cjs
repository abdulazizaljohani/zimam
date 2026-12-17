'use strict';
// Private single-process store. Only quota receipts and, when explicitly
// enabled, encrypted model credentials. No dialogue, company data or audio.
const fs=require('node:fs');
const path=require('node:path');
const {createHash,randomBytes,createCipheriv,createDecipheriv,randomUUID}=require('node:crypto');

const hash=x=>createHash('sha256').update(x).digest('hex');
const check=x=>{if(!x)throw Error('Invalid private assistant configuration')};
function createStore({directory,companyId,mode,masterKey,daily,now}){
  check(typeof directory==='string'&&path.isAbsolute(directory));
  const dir=fs.realpathSync(directory);
  const stat=fs.lstatSync(directory);
  check(stat.isDirectory()&&!(stat.mode&0o077)&&(!process.getuid||stat.uid===process.getuid()));
  const root=path.resolve(__dirname,'..');
  check(dir!==root&&!dir.startsWith(root+path.sep));
  check(['off','memory','vault'].includes(mode));
  check(Number.isSafeInteger(daily)&&daily>=1&&daily<=10000);
  let key;
  if(mode==='vault'){
    check(typeof masterKey==='string'&&/^[a-zA-Z0-9+/]{43}=$/.test(masterKey));
    key=Buffer.from(masterKey,'base64');
    check(key.length===32&&key.toString('base64')===masterKey);
  }
  const file=(name)=>path.join(dir,'assistant-'+hash(JSON.stringify([companyId,name]))+'.json');
  function read(name){
    const target=file(name);
    let s;
    try{s=fs.lstatSync(target)}catch(err){if(err.code==='ENOENT')return null;throw err}
    check(s.isFile()&&!(s.mode&0o077)&&(!process.getuid||s.uid===process.getuid())&&s.size<=1000000);
    const data=JSON.parse(fs.readFileSync(target,'utf8'));
    // An existing but empty/corrupt state must never reset today's budget.
    check(data&&typeof data==='object'&&!Array.isArray(data));
    return data;
  }
  function write(name,data){
    const target=file(name);
    const tmp=target+'.'+randomUUID();
    fs.writeFileSync(tmp,JSON.stringify(data),{flag:'wx',mode:0o600,flush:true});
    try{fs.renameSync(tmp,target)}catch(e){fs.unlinkSync(tmp);throw e}
  }
  function budget(operationId){
    const day=new Date(now()+3*3600000).toISOString().slice(0,10);
    const book=read('quota')??{day,receipts:[]};
    check(typeof book.day==='string'&&/^\d{4}-\d\d-\d\d$/.test(book.day)&&book.day<=day&&
      Number.isFinite(Date.parse(book.day))&&new Date(book.day).toISOString().slice(0,10)===book.day&&
      Array.isArray(book.receipts)&&book.receipts.length<=10000&&book.receipts.every(r=>typeof r==='string'&&/^[a-f0-9]{64}$/.test(r)));
    if(book.day!==day){book.day=day;book.receipts=[]}
    if(operationId){
      const receipt=hash(operationId);
      if(book.receipts.includes(receipt))return {ok:false,code:'pending_review'};
      if(book.receipts.length>=daily)return {ok:false,code:'rate_limited'};
      // Reserve before dispatch, including service errors and timeouts. Never
      // retry across providers or charge again for a completed operation ID.
      book.receipts.push(receipt);
      write('quota',book);
    }
    return {ok:true,daily,remaining:Math.max(0,daily-book.receipts.length),day};
  }
  function name(profile){return 'key-'+profile.id}
  function binding(p){return Buffer.from(JSON.stringify([1,companyId,p.id,p.provider,p.url,p.model,p.voice,p.vision]))}
  function load(p){
    if(mode!=='vault')return '';
    const stored=read(name(p));
    if(!stored)return '';
    check(stored.v===1);
    const iv=Buffer.from(stored.iv,'base64');
    const tag=Buffer.from(stored.tag,'base64');
    check(iv.length===12&&tag.length===16);
    const cipher=createDecipheriv('aes-256-gcm',key,iv);
    cipher.setAAD(binding(p));cipher.setAuthTag(tag);
    return Buffer.concat([cipher.update(stored.data,'base64'),cipher.final()]).toString('utf8');
  }
  function save(p,secret){
    check(mode!=='off');
    if(mode!=='vault')return;
    if(secret===''){
      fs.unlinkSync(file(name(p)));
      return;
    }
    const iv=randomBytes(12);
    const cipher=createCipheriv('aes-256-gcm',key,iv);
    cipher.setAAD(binding(p));
    const data=Buffer.concat([cipher.update(secret,'utf8'),cipher.final()]);
    write(name(p),{v:1,iv:iv.toString('base64'),tag:cipher.getAuthTag().toString('base64'),data:data.toString('base64')});
  }
  budget();
  return {budget,save,load};
}
module.exports={createStore,check};
