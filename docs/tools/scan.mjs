import {audit, project, fields, kinds, infer} from './money.mjs';
import {csv,loadFile} from './import.mjs';
import {money,format} from './numbers.mjs';
const $=id=>document.getElementById(id);
const el=(tag,text,cls)=>{
  const e=document.createElement(tag);
  if(text!==undefined)e.textContent=text;
  if(cls)e.className=cls;
  return e;
};
const labels={tickets:'سندات الميزان',bills:'الفواتير'};
const types={confirmed:'غياب مؤكد بالكشف',potential:'سند محتمل',weight:'فرق وزن محتمل',over:'زيادة بالفاتورة',
  duplicate:'مرجع مكرر',review:'يحتاج مراجعة',matched:'متطابق',ignored:'مستبعد',orphan:'فاتورة بلا سند'};
const demoWays=`المصدر,رقم السند,صافي كجم,أجرة السند,سعر الطن,السماح كجم,الحالة,ملاحظة
مصنع التدريب,٠٠٠٧١,32000,٨٢٠٠,256.25,0,مسلم,تدريب
مصنع التدريب,00072,32000,8200,256.25,0,مسلم,تدريب
مصنع التدريب,00073,30000,3000,100,100,مسلم,تدريب
مصنع التدريب,00074,26000,2080,80,100,مسلم,تدريب
مصنع التدريب,00074,26000,2080,80,100,مسلم,تدريب
مصنع التدريب,00075,27100,2168,80,100,مسلم,تدريب
مصنع التدريب,00076,27000,2160,,,مسلم,تدريب
مصنع التدريب,00077,28000,2240,80,0,مسودة,تدريب`;
const demoBills=`المصدر,رقم السند,الوزن المفوتر كجم,الحالة
مصنع التدريب,00073,27500,صادرة
مصنع التدريب,00075,27000,صادرة
مصنع التدريب,00076,26300,صادرة
مصنع التدريب,00078,27000,صادرة`;
let sources={},training=false,generation=0,manualPending=false;
const each=['tickets','bills'];
const mapped=(kind)=>sources[kind].tables[sources[kind].sheet];
const byField=(name)=>fields[name][0];
function message(text){
  $('message').textContent=text||'';
  $('message').hidden=!text;
  if(text)$('message').scrollIntoView({block:'center'});
}
function invalidate(){
  $('summary').replaceChildren();$('records').replaceChildren();$('filters').replaceChildren();
  $('more').onclick=null;$('report').hidden=true;
  $('intro').hidden=!!Object.keys(sources).length;$('intake').hidden=false;
  $('settings').hidden=!Object.keys(sources).length;
  $('scan').disabled=manualPending||!each.every(kind=>sources[kind]);
  const map=sources.tickets?.map;
  $('priceLine').hidden=!map||map.price>=0;
  $('allowanceLine').hidden=!map||map.tolerance>=0;
  $('rates').hidden=$('priceLine').hidden&&$('allowanceLine').hidden;
  $('price').value='';$('allowance').value='';$('rates').open=false;
  $('oneLine').hidden=each.some(kind=>sources[kind]?.map.scope>=0);
  $('guide').hidden=false;message('');
  $('complete').checked=false;$('single').checked=false;
}
function clear(){
  generation++;sources={};training=false;manualPending=false;
  each.forEach(kind=>{$(kind).querySelector('input').value='';$(kind).querySelector('.mapping').replaceChildren()});
  $('wayText').value='';$('invText').value='';$('paste').open=false;invalidate();
}
function option(label,value){const opt=el('option',label);opt.value=value;return opt}
function select(label,options,selected,action){
  const field=el('label',label),sel=el('select');
  for(const [text,val] of options)sel.add(option(text,val));
  sel.value=selected;sel.onchange=()=>{invalidate();action(sel.value)};
  field.append(sel);return [field,sel];
}
function choose(kind,tables,file,sheet=0){
  const table=tables[sheet],map=infer(table.headers,kind);
  const weight=kind==='tickets'?'weight':'billed';
  const unit=/طن|ton/i.test(table.headers[map[weight]]||'')?'t':'kg';
  sources[kind]={tables,file,sheet,map,unit};
  renderMap(kind);
}
function renderMap(kind,expand=false){
  const source=sources[kind],target=$(kind).querySelector('.mapping'),table=mapped(kind);
  const main=el('div');
  main.append(el('b',source.file+' · '+table.rows.length+' صف بيانات · عناوين الصف '+table.headerLine));
  if(source.tables.length>1){
    const [field]=select('ورقة '+labels[kind],source.tables.map((t,i)=>[t.name,i]),source.sheet,n=>{
      choose(kind,source.tables,source.file,+n);invalidate();
    });
    main.append(field);
  }
  const block=el('details'),heading=el('summary','راجع ربط الأعمدة');
  block.open=expand||source.map.ref<0;
  block.append(heading);
  const controls=el('div',undefined,'mapping-grid');
  const first=table.rows[0].cells;
  for(const key of kinds[kind]){
    const [field,sel]=select(byField(key)+(key==='ref'?' *':''),[['غير مربوط',-1],
      ...table.headers.map((v,i)=>[(i+1)+' · '+(v||'بلا عنوان'),i])],source.map[key],n=>{
        source.map[key]=+n;
        if(['weight','billed'].includes(key))source.unit=/طن|ton/i.test(table.headers[n]||'')?'t':'kg';
        renderMap(kind,true);invalidate();
      });
    sel.dataset.column=key;
    field.append(el('small',source.map[key]>=0?'أول صف · '+(first[source.map[key]]||'فارغ'):'لا يُستخدم'));
    controls.append(field);
  }
  const [u]=select('وحدة الوزن في '+labels[kind],[['كيلوغرام','kg'],['طن','t']],source.unit,n=>{source.unit=n});
  controls.append(u);block.append(controls);
  const unmapped=table.headers.map((h,i)=>!Object.values(source.map).includes(i)?(h||'عمود '+(i+1)):'').filter(Boolean);
  const pairs=kinds[kind].filter(k=>source.map[k]>=0).map(k=>byField(k)+' ← '+table.headers[source.map[k]]);
  main.append(el('p',pairs.join(' · ')||'لم نتعرف على الأعمدة','muted'),block,
    el('small',unmapped.length?'أعمدة غير مربوطة · '+unmapped.join('، '):'كل الأعمدة مربوطة'));
  if(source.map.ref<0)main.append(el('p','حدّد عمود رقم السند.','warning'));
  target.replaceChildren(main);
}
function fileInput(kind){
  const input=$(kind).querySelector('input');
  $(kind).querySelector('[data-pick]').onclick=()=>input.click();
  input.onchange=async()=>{
    const file=input.files[0];input.value='';if(!file)return;
    if(training||$('wayText').value||$('invText').value)clear();
    const other=kind==='tickets'?'bills':'tickets';
    if(sources[kind]?.tables&&sources[kind].tables===sources[other]?.tables&&sources[kind].tables.primary===kind){
      delete sources[other];$(other).querySelector('.mapping').replaceChildren();
    }
    const run=++generation;
    delete sources[kind];$(kind).querySelector('.mapping').replaceChildren();invalidate();
    message('جاري قراءة الملف على جهازك…');
    try{
      const tables=await loadFile(file);
      if(run!==generation)return;
      const pick=tables.findIndex(t=>(kind==='tickets'?/سند|ميزان|waybill|ticket/i:/فاتور|فواتير|invoice|bills/i).test(t.name));
      const at=pick>=0?pick:0;
      choose(kind,tables,file.name,at);
      tables.primary=kind;
      if(tables.length>1&&!sources[other]){
        const alt=tables.findIndex((t,i)=>i!==at&&(other==='tickets'?/سند|ميزان|waybill|ticket/i:/فاتور|فواتير|invoice|bills/i).test(t.name));
        choose(other,tables,file.name,alt>=0?alt:at===0?1:0);
      }
      invalidate();
    }catch(err){if(run===generation)message(err.message)}
  };
}
function proof(row){
  const source=sources[row.from],sheet=mapped(row.from);
  const box=el('section',undefined,'provenance');
  box.append(el('b',labels[row.from]+' · صف '+row.line),el('div',source.file+' / '+sheet.name));
  const dl=el('dl');
  for(const key of kinds[row.from]){
    const i=source.map[key];
    const metric=['weight','billed'].includes(key)?(row.unit==='t'?' (طن)':' (كجم)'):'';
    const manual=i<0&&row[key]!==undefined&&['price','tolerance'].includes(key);
    dl.append(el('dt',byField(key)+metric+(manual?' · إدخال يدوي للكشف':i>=0?' · '+(i+1)+' '+sheet.headers[i]:'')),
      el('dd',i<0&&!manual?'غير مربوط':row[key]||'فارغ أو غير صالح'));
  }
  const skipped=sheet.headers.filter((_,i)=>!Object.values(source.map).includes(i));
  box.append(dl,el('small',skipped.length?'غير مربوط · '+skipped.join('، '):'جميع الأعمدة مربوطة'));
  return box;
}
const refOf=r=>r.rows[0].ref||'بدون مرجع';
function record(r){
  const article=el('article',undefined,'record');article.dataset.result=r.type;
  const title=el('div',undefined,'row');
  title.append(el('h3','سند '+refOf(r)),el('span',types[r.type],'badge'+(['review','orphan','duplicate','over'].includes(r.type)?' warning':'')));
  article.append(title);
  if(r.rows[0].scope)article.append(el('small',r.rows[0].scope));
  if(r.value!=null)article.append(el('div',money(r.value),'amount'));
  article.append(el('p',r.reason));
  if(r.type==='weight')article.append(el('p','سند '+format(r.kg,0)+' كجم · مفوتر '+format(r.charged,0)+' كجم · سماح '+format(r.allowance,0)+' كجم','muted'));
  if(r.billable||r.estimated)article.append(el('p',format(r.billable||r.kg,0)+' كجم × '+money(r.price)+' للطن ÷ ١٠٠٠','note'));
  const d=el('details'); d.append(el('summary','مصدر الحقول · '+r.rows.length+' صف'));
  d.ontoggle=()=>{
    if(d.open&&d.children.length===1){
      let position=0;
      const more=el('button','مصادر إضافية','secondary');
      function page(){more.remove();for(const row of r.rows.slice(position,position+10))d.append(proof(row));position+=10;if(position<r.rows.length)d.append(more)}
      more.onclick=page;page();
    }
  };
  article.append(d);return article;
}
function render(report){
  const {counts:c,totals:t,output,maxima}=report;
  const head=el('div',undefined,'summary');
  head.append(el('div',training?'بيانات تدريبية · مصنع افتراضي':'مقارنة محلية · قبل الضريبة','eyebrow'),
    el('p','سندات غائبة عن كشف الفواتير · '+c.unmatched),
    el('strong',c.confirmed?money(t.confirmed):'لا مبلغ مؤكد بالكشف'),
    el('small',c.confirmed?'أجرة مسجلة لسندات مسلّمة غائبة عن الكشف المكتمل. لا تثبت دينًا مستحقًا.':'المراجع الناقصة أو الكشف غير المكتمل تحتاج مراجعة.'));
  const totals=el('div',undefined,'totals');
  for(const [title,n] of [['أجرة محتملة','potential'],['فرق وزن محتمل','weight'],['مراجع مكررة','duplicate']]){
    const tile=el('div',title,'total '+n);
    tile.append(el('strong',n==='duplicate'?String(c[n]):c[n]?money(t[n]):'—'));totals.append(tile);
  }
  $('summary').replaceChildren(head,totals);
  if(maxima.length){
    const prefix=maxima.length===1?'أعلى أجرة غائبة':'أعلى أجرة متساوية بين '+maxima.length+' من السندات';
    $('summary').append(el('p',prefix+' · '+money(maxima[0].value)+' لكل سند · '+maxima.slice(0,6).map(refOf).join('، ')+(maxima.length>6?'…':''),'note'));
  }
  if(report.missingRef||!report.usableBills)$('summary').append(el('p','تحقق من مراجع الفواتير. لم نجمع أي أجرة غائبة.','warning'));
  $('summary').append(el('p','لا تُجمع التقديرات مع الأجرة المؤكدة. الرمز — يعني عدم وجود مبلغ قابل للتقدير.','muted'));
  $('scopeNote').textContent=training?'تدريب':'جلسة محلية';
  const buttons=$('filters');buttons.replaceChildren();
  const options=[['الكل',()=>true],['غير مفوتر',r=>r.unbilled],['الوزن',r=>['weight','over'].includes(r.type)],['المكرر',r=>r.type==='duplicate'],['للمراجعة',r=>['review','orphan'].includes(r.type)]];
  for(const [label,condition] of options){
    const rows=output.filter(condition);
    if(!rows.length)continue;
    const button=el('button',label+' · '+rows.length);
    button.onclick=()=>{
      for(const sibling of buttons.children)sibling.setAttribute('aria-pressed',sibling===button);
      $('records').replaceChildren();
      let at=0;
      function draw(){
        for(const row of rows.slice(at,at+24))$('records').append(record(row));
        at+=24;$('more').hidden=at>=rows.length;
      }
      $('more').onclick=draw;draw();
    };
    buttons.append(button);
  }
  buttons.firstChild.click();
  $('intro').hidden=true;$('intake').hidden=true;$('report').hidden=false;
  $('report').focus();window.scrollTo(0,0);
}
function run(){
  try {
    if(!each.every(k=>sources[k]))throw Error('اختر الجدولين أولًا.');
    if(manualPending)throw Error('أعد قراءة الجدولين بعد تعديل النص.');
    const a=mapped('tickets'), b=mapped('bills');
    if(a===b||(sources.tickets.file===sources.bills.file&&a.name===b.name&&a.rows.length===b.rows.length&&
        JSON.stringify(a.headers)===JSON.stringify(b.headers)&&a.rows.every((r,i)=>JSON.stringify(r.cells)===JSON.stringify(b.rows[i].cells))))
      throw Error('اختر ورقتين مختلفتين للسندات والفواتير.');
    const [ways,bills]=each.map(k=>project(mapped(k),k,sources[k].map,sources[k].unit,{price:$('price').value,tolerance:$('allowance').value}));
    if(!ways.some(r=>'scope' in r)&&!bills.some(r=>'scope' in r)&&!$('single').checked)
      throw Error('تحقّق من وحدة المصدر أو اربط عمود المصدر في الجدولين.');
    render(audit(ways,bills,{complete:$('complete').checked,singleSource:$('single').checked}));
  }catch(err){message(err.message)}
}
each.forEach(fileInput);
for(const id of ['wayText','invText'])$(id).oninput=()=>{
  generation++;
  manualPending=true;
  if(sources.tickets||sources.bills){
    invalidate();
    $('message').hidden=false;
    $('message').textContent='تغيّر النص. اضغط «قراءة الجدولين» لتحديث الأعمدة قبل المطابقة.';
  }
};
$('readText').onclick=()=>{
  const a=$('wayText').value,b=$('invText').value;
  clear();$('paste').open=true;$('wayText').value=a;$('invText').value=b;
  try{const ways=csv(a,'السندات'),invoices=csv(b,'الفواتير');
    choose('tickets',[ways],'إدخال يدوي');choose('bills',[invoices],'إدخال يدوي');
    $('paste').open=false;invalidate();$('intake').scrollIntoView();
  }catch(err){message(err.message)}
};
$('demo').onclick=()=>{
  clear();training=true;
  choose('tickets',[csv(demoWays,'السندات')],'عينة تدريبية');
  choose('bills',[csv(demoBills,'الفواتير')],'عينة تدريبية');
  invalidate();$('complete').checked=true;run();
};
$('scan').onclick=run;
$('revisit').onclick=()=>{$('intake').hidden=false;$('report').hidden=true;$('intake').scrollIntoView()};
for(const id of ['reset','clear'])$(id).onclick=()=>{clear();window.scrollTo(0,0);$('demo').focus()};
window.addEventListener('pagehide',clear);
document.body.dataset.ready='true';
