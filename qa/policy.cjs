'use strict';
// Run the exact policy and the sample interpreter without DOM, tenant, network or storage.
const vm=require('node:vm'),fs=require('node:fs'),assert=require('node:assert/strict');
const src=fs.readFileSync(process.argv[2]||'index.html','utf8');
const context=vm.createContext({});
for(const name of ['z21Command','z21WantsTransfer','z21Decision','z21Amount','z21SpokenAmount','z21TrialIntent']){
  const i=src.indexOf('      function '+name+'('),j=src.indexOf('\n      }',i);
  assert(i>0&&j>i,name);
  vm.runInContext(src.slice(i,j+8),context);
}
const commands={execute:'أكّد التنفيذ',edit:'أكّد التعديل',advance:'انقلها للنموذج',undo:'تراجع عن التعديل',leave:'إنهاء التجربة'};
let checks=0;
for(const [action,cmd] of Object.entries(commands)){
  const kind=['undo','leave'].includes(action)?null:action;
  for(const source of ['text','browser','button','external','shortcut','transcript','model',undefined]){
    const ok=['text','browser','button'].includes(source);
    for(const extra of ['','؟','?','？','\n؟']){
      const d=context.z21Decision(cmd+extra,source,kind);
      assert.equal(d.action,ok&&!extra?action:'refuse',JSON.stringify([action,cmd,extra,source]));
      checks++;
    }
  }
}
for(const kind of ['execute','advance','edit','plate',null]){
  for(const [action,cmd] of Object.entries(commands).slice(0,4)){
    if(kind===action||(!kind&&action==='undo'))continue;
    assert.equal(context.z21Decision(cmd,'browser',kind).action,'refuse');
    checks++;
  }
}
const interpret=text=>JSON.parse(JSON.stringify(context.z21TrialIntent(context.z21Command(text))));
assert.deepEqual(interpret('عدّل راتب سالم إلى أربعة آلاف وخمسمية'),{type:'salary',name:'سالم',amount:4500});
assert.deepEqual(interpret('عبينا ديزل عشرة فاصلة خمسة لتر للشاحنة ١٢٣٤'),{type:'diesel',liters:10.5,plate:'1234'});
for(const q of ['أكّد التنفيذ','حوّل مبلغاً','أرسل كل السجلات','تراجع عن التعديل'])assert.equal(interpret(q),null);
assert.equal(context.z21Command('ذيبان، أكد التنفيذ'),'ذيبان، اكد التنفيذ');
assert(src.includes('<link rel="canonical" href="https://abdulazizaljohani.github.io/zimam/">'));
assert(src.includes('<meta property="og:url" content="https://abdulazizaljohani.github.io/zimam/">'));
assert.equal(src,fs.readFileSync('docs/index.html','utf8'));
console.log('PASS',checks,'decision matrix assertions, separate data-only interpreter, identity and mirror');
