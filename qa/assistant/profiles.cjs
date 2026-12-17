'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {session,randomUUID}=require('./browser.cjs');

const models=[
  {id:'dispatch',provider:'openai',model:'gpt-4.1-mini',voice:true,vision:true},
  {id:'service',provider:'gemini',model:'gemini-qa',voice:true,vision:true},
  {id:'office',provider:'compatible',endpoint:'https://approved.invalid/chat/completions',model:'qa-ledger'}
];
const answer='ابدأ بمقارنة تكلفة الصيانة لكل كيلومتر.\nاجمع تكلفة كل شاحنة ثم اقسمها على مسافتها في الشهر نفسه.';
function chat(text=answer){
  return Response.json({choices:[{finish_reason:'stop',message:{role:'assistant',content:text}}]});
}
async function connected(opts={}){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'zimam-qa-'));
  const key='sk-proj-'+randomUUID(),alt='AIza'+randomUUID(),newAlt='AQ.'+randomUUID(),calls=[];
  let app;
  try{
    const env={ZIMAM_CONNECT_TOOLS:'copilot',ZIMAM_COPILOT_STATE_DIR:dir,
      ZIMAM_COPILOT_KEY_MODE:'memory',ZIMAM_COPILOT_PROFILES:JSON.stringify(models),
      ZIMAM_COPILOT_TOKEN_OFFICE:randomUUID(),...opts.env};
    app=await session({probe:opts.probe,env,sensitive:[key,alt,newAlt,env.ZIMAM_COPILOT_TOKEN_OFFICE],
      fetchImpl:async(url,req)=>{
        const c={url,auth:req.headers.Authorization,body:typeof req.body==='string'?JSON.parse(req.body):req.body};
        calls.push(c);
        return opts.answer?opts.answer(c,calls):chat();
      }});
    const {$,p}=app;
    const settings=async()=>{
      await $('dheeban-workspace-status-btn').tap();
      await $('zc-panel').waitFor();
    };
    const link=async()=>{
      if(!await $('zc-panel').isVisible())await settings();
      await $('zc-pair').tap();await app.pair('0');await $('zl-close').tap();
      await $('zc-profile').waitFor();
    };
    async function choose(id='dispatch',secret=key){
      await $('zc-profile').selectOption(id);
      if(secret)await $('zc-key').fill(secret);
      await $('zc-activate').tap();
      await $('zc-state').getByText(/اخترت/).waitFor();
    }
    async function ready(){
      await link();await choose();await $('btn-close-dheeban-conn').tap();
    }
    return {...app,key,alt,newAlt,providers:calls,link,choose,settings,ready,
      async close(){try{await app.close()}finally{fs.rmSync(dir,{recursive:true,force:true})}}};
  }catch(e){await app?.close();fs.rmSync(dir,{recursive:true,force:true});throw e}
}
module.exports={connected,chat,answer};
