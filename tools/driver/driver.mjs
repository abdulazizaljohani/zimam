import {phrases} from './labels.mjs?voice=5';
import {suggest,compareSerial,draft} from './interpret.mjs?voice=5';
import {previewImage} from './photo.mjs';
import {money,format} from '../numbers.mjs';
const $=id=>document.getElementById(id),set=(id,text)=>{$(id).textContent=text};
const langs={ar:'ar-SA',ur:'ur-PK',bn:'bn-BD'};
let language='ar',sample=false,recognition=null,timer=null,photoURL=null,readId=0,origin='manual';
let speechAttempt=0;
const overrides=new Set();
const tr=k=>phrases[language][k];
function alertText(key,id='feedback'){
  if(id==='feedback')$('typeInstead').hidden=true;
  const panel=$(id);panel.hidden=!key;panel.textContent=key?tr(key):'';
}
function selectLanguage(key){
  stopListening();$('consent').close?.();language=key;
  $('linkInfo').hidden=$('linkText').hidden=true;$('linkText').value='';
  document.documentElement.lang=key;document.documentElement.dir=key==='bn'?'ltr':'rtl';
  for(const e of document.querySelectorAll('[data-i]'))e.textContent=tr(e.dataset.i);
  for(const b of document.querySelectorAll('[data-lang]'))b.setAttribute('aria-pressed',b.dataset.lang===key);
  $('description').placeholder=tr('placeholder');$('picture').alt=tr('imageLabel');
  alertText('');alertText('','formError');checkSerial();
}
function openForm(focus=true){
  $('editor').hidden=false;
  if(focus){$('editor').focus({preventScroll:true});$('editor').scrollIntoView({block:'start'});}
}
function checkSerial(){
  const key=compareSerial($('original').value,$('seen').value);
  $('serialHint').hidden=key==='absent';set('serialHint',key==='absent'?'':tr(key));
}
function suggestFields(){
  const hints=suggest($('description').value);
  if(hints.ambiguousAmount)overrides.delete('value');
  const vals={category:hints.type,value:hints.amount==null?'':format(hints.amount).replaceAll(',',''),area:hints.area};
  for(const key of Object.keys(vals))if(!overrides.has(key))$(key).value=vals[key];
  $('checkAmount').hidden=!hints.ambiguousAmount;
  $('ambiguous').hidden=!hints.unclear||hints.ambiguousAmount;$('serial').hidden=$('category').value!=='tyre';
  alertText('','formError');
}
function dropImage(){
  readId++;
  if(photoURL)URL.revokeObjectURL(photoURL);photoURL=null;
  for(const id of ['picture','copy'])$(id).removeAttribute('src');
  $('attached').hidden=true;$('copy').hidden=true;
  $('review').disabled=false;
}
async function attach(file){
  if(!file)return;
  if(sample)reset();
  dropImage();const current=readId;
  $('review').disabled=true;alertText('loading');
  try{
    const url=await previewImage(file);
    if(current!==readId){URL.revokeObjectURL(url);return}
    photoURL=url;$('picture').src=photoURL;$('attached').hidden=false;
    alertText('');openForm(false);$('attached').focus({preventScroll:true});$('attached').scrollIntoView();
  }catch(e){
    if(current!==readId)return;
    alertText(e.message==='largeImage'?'largeImage':'badImage');openForm(false);
    $('feedback').scrollIntoView({block:'center'});
  }finally{if(current===readId)$('review').disabled=false}
}
function stopListening(){
  speechAttempt++;
  clearTimeout(timer);const old=recognition;recognition=null;
  if(old){old.onresult=null;old.onend=null;old.onerror=null;try{old.abort()}catch{}}
  $('recording').close?.();
}
function fallback(reason){
  stopListening();alertText(reason);openForm(false);
  $('typeInstead').hidden=false;$('typeInstead').focus({preventScroll:true});
  $('feedback').scrollIntoView({block:'center'});
}
function localEngine(){
  const Engine=window.SpeechRecognition||window.webkitSpeechRecognition;
  return window.isSecureContext&&typeof Engine?.available==='function'?Engine:null;
}
async function startListening(){
  if(!$('consent').open)return;
  $('consent').close?.();
  const Engine=localEngine(),locale=langs[language];
  if(!Engine||!locale||document.hidden){fallback('notAvailable');return}
  if(sample)reset();
  const attempt=++speechAttempt;
  try{
    const session=new Engine();
    // A legacy engine can accept an arbitrary property and still use remote speech.
    if(!('processLocally' in session)){fallback('notAvailable');return}
    session.processLocally=true;session.lang=locale;
    if(session.processLocally!==true||session.lang!==locale){fallback('notAvailable');return}
    set('listenTitle',tr('checking'));$('recording').showModal();
    timer=setTimeout(()=>{if(attempt===speechAttempt)fallback('notAvailable')},5000);
    const status=await Engine.available({langs:[locale],processLocally:true});
    if(attempt!==speechAttempt)return;
    clearTimeout(timer);
    if(document.hidden||!$('recording').open||locale!==langs[language]){stopListening();return}
    if(status!=='available'||session.processLocally!==true||session.lang!==locale){
      fallback('notAvailable');return
    }
    session.interimResults=false;session.continuous=false;session.maxAlternatives=1;
    session.onresult=event=>{
      if(recognition!==session)return;
      const result=event.results[event.resultIndex??0];
      if(!result?.isFinal)return;
      const note=result[0]?.transcript?.trim()||'';
      if(!note){fallback('noResult');return}
      const prior=$('description').value.trim(),all=(prior?prior+'\n':'')+note;
      if(all.length>600){fallback('tooLong');return}
      stopListening();$('description').value=all;origin=prior?'mixed':'speech';
      suggestFields();alertText('');openForm();
    };
    session.onerror=event=>{if(session===recognition)fallback(['not-allowed','service-not-allowed','audio-capture'].includes(event.error)?'micDenied':'noResult')};
    session.onend=()=>{if(session===recognition)fallback('noResult')};
    set('listenTitle',tr('listening'));
    recognition=session;
    timer=setTimeout(()=>{if(session===recognition)fallback('noResult')},20000);
    session.start();
  }catch{if(attempt===speechAttempt)fallback(recognition?'micDenied':'notAvailable')}
}
function review(){
  stopListening();
  const data=draft({type:$('category').value,text:$('description').value,value:$('value').value,area:$('area').value,
    hasImage:!!photoURL,original:$('original').value,seen:$('seen').value});
  if(data.error){alertText(data.error,'formError');$('formError').scrollIntoView({block:'center'});return}
  set('draftBadge',sample?'تدريب · نص تجريبي':'مسودة محلية · بانتظار المراجعة');
  set('expenseType',phrases.ar[data.type]);
  set('money',data.amount===null?'لم يُحدّد مبلغ':'المبلغ المقترح · '+money(data.amount));
  set('where',data.area?'المكان المذكور · '+data.area:'لم يُحدّد مكان');
  set('origin',!data.note?'صورة من الجهاز':sample?'العبارة التدريبية':({manual:'وصف يدوي',speech:'نص الإملاء الأصلي',mixed:'وصف يتضمن إملاءً'})[origin]);
  set('quoted',data.note||'أُرفقت صورة دون وصف نصّي.');
  const names={category:'النوع',value:'المبلغ',area:'المكان'};
  const entered=Object.keys(names).filter(k=>$(k).value&&overrides.has(k)).map(k=>names[k]);
  const suggested=Object.keys(names).filter(k=>$(k).value&&!overrides.has(k)).map(k=>names[k]);
  set('proof',[suggested.length?'مقترح من النص · '+suggested.join('، '):'',entered.length?'اختيار يدوي · '+entered.join('، '):'',
    data.photo?'الصورة للعرض فقط':'',data.note?'الحقول بالعربية والنص الأصلي دون ترجمة':'','لا قراءة تلقائية للصورة أو الموقع.'].filter(Boolean).join(' · '));
  $('copy').hidden=!data.photo;
  if(data.photo)$('copy').src=photoURL;
  $('match').hidden=data.serial==='absent';
  set('match',data.serial==='absent'?'':'مقارنة يدوية · '+phrases.ar[data.serial]);
  $('done').hidden=true;$('ack').hidden=false;$('entry').hidden=true;
  $('reviewPane').hidden=false;$('reviewPane').focus({preventScroll:true});window.scrollTo(0,0);
}
function emptyPreview(){
  for(const id of ['quoted','money','where','expenseType','proof','match','origin','draftBadge'])set(id,'');
  $('copy').removeAttribute('src');$('reviewPane').hidden=true;$('entry').hidden=false;
  $('done').hidden=true;$('ack').hidden=false;
}
function reset(){
  stopListening();$('consent').close?.();dropImage();sample=false;origin='manual';overrides.clear();
  $('draftForm').reset();$('camera').value='';$('gallery').value='';
  $('editor').hidden=true;$('serial').hidden=true;$('serial').open=false;
  $('sampleTag').hidden=true;$('ambiguous').hidden=true;$('checkAmount').hidden=true;checkSerial();
  alertText('');alertText('','formError');emptyPreview();window.scrollTo(0,0);
}
for(const b of document.querySelectorAll('[data-lang]'))b.onclick=()=>selectLanguage(b.dataset.lang);
for(const [button,id] of [['shoot','camera'],['pick','gallery']]){
  $(button).onclick=()=>$(id).click();
  $(id).onchange=()=>{const f=$(id).files?.[0];$(id).value='';attach(f)};
}
$('remove').onclick=dropImage;
$('copyLink').onclick=async()=>{
  const locale=language,url=new URL('./',location.href);
  url.searchParams.set('lang',locale);
  // Only the route and selected language are copied. No draft or incoming parameters.
  try{
    await navigator.clipboard.writeText(url.href);
    if(language!==locale)return;
    $('linkText').hidden=true;alertText('copied','linkInfo');
  }catch{
    if(language!==locale)return;
    alertText('copyManually','linkInfo');
    $('linkText').hidden=false;$('linkText').value=url.href;$('linkText').select();
  }
};
$('manual').onclick=$('typeInstead').onclick=()=>{if(sample)reset();alertText('');openForm();$('description').focus()};
$('sample').onclick=()=>{
  if(photoURL||$('description').value||overrides.size){openForm();return}
  reset();sample=true;origin='sample';$('sampleTag').hidden=false;$('description').value=tr('sampleText');suggestFields();openForm();
};
$('description').oninput=()=>{
  if(origin==='speech')origin='mixed';
  suggestFields();
};
for(const id of ['category','value','area']){
  $(id).oninput=()=>{overrides.add(id);$('serial').hidden=$('category').value!=='tyre';alertText('','formError')};
}
for(const id of ['seen','original'])$(id).oninput=checkSerial;
$('draftForm').onsubmit=e=>{e.preventDefault();review()};
$('speak').onclick=()=>{
  if(!localEngine()||typeof $('consent').showModal!=='function'){fallback('notAvailable');return}
  alertText('');$('consent').showModal();
};
$('agree').onclick=startListening;
$('decline').onclick=()=>$('consent').close?.();
$('stop').onclick=stopListening;$('recording').oncancel=stopListening;
$('ack').onclick=()=>{$('done').hidden=false;$('ack').hidden=true;set('draftBadge',sample?'تدريب · راجعت المسودة':'تمت المراجعة محليًا فقط')};
$('edit').onclick=()=>{emptyPreview();openForm()};
$('clear').onclick=reset;$('reset').onclick=reset;
window.addEventListener('pagehide',reset);
document.addEventListener('visibilitychange',()=>{if(document.hidden){stopListening();$('consent').close?.()}});
const preferred=new URLSearchParams(location.search).get('lang')||navigator.language?.split('-')[0];
selectLanguage(Object.hasOwn(langs,preferred)?preferred:'ar');
document.body.dataset.ready='true';
