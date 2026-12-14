'use strict';
const fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'../..');
const baseline=()=>{
  const data=process.env.ZIMAM_BASE_HTML ? fs.readFileSync(process.env.ZIMAM_BASE_HTML) :
    require('node:child_process').execFileSync('git',['-C',root,'show','9920b7e712bd1f25409f607dd4dd3e98daa22ecf:index.html'],{maxBuffer:16*1024*1024});
  require('node:assert/strict').equal(require('node:crypto').createHash('sha256').update(data).digest('hex'),'94bda1b048270dba66a7ffefe043039cfc78b3143881689d595262c8f21d0b86');
  return data;
};
module.exports={baseline,html:path.join(root,'index.html'),pw:require('playwright'),
  chrome:process.env.CHROMIUM_PATH || (fs.existsSync('/usr/bin/chromium')?'/usr/bin/chromium':undefined)};
