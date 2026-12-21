import {estimate,example} from './model.mjs';
import {format,money,scaled} from '../numbers.mjs';
const $=id=>document.getElementById(id);
const text=(id,val)=>{$(id).textContent=val};
const decimal=(n,k=3)=>format(n,k).replace(/(\.\d*?)0+$/,'$1').replace(/\.$/,'');
const fuel=n=>decimal(n)+' لتر';
const label={above:'هدر محتمل · لا يثبت سرقة',below:'أقل من النطاق المعتاد',inside:'ضمن النطاق أو هامش القياس',flatSample:'العيّنة لا توضح التفاوت',uncertain:'هامش القياس غير محدد'};
const fields=Object.keys(example);
const control=k=>$(k==='start'?'startFuel':k==='end'?'endFuel':k);
let training=false;
function show(target){
  for(const id of ['intro','start','explain','editor','results'])$(id).hidden=target==='intro'?!['intro','start','explain'].includes(id):id!==target;
  $(target).focus({preventScroll:true});window.scrollTo(0,0);
}
function sync(){
  const method=$('method').value;
  $('stock').hidden=method!=='stock';$('ack').hidden=method==='burn';
  text('litresLabel',method==='burn'?'الاستهلاك المقاس باللتر':'إجمالي التعبئات باللتر');
  text('terms',method==='stock'?'حصرت كل التعبئات ولم يتم نقل وقود من الخزان أو إليه خارجها.':'بدأت وانتهيت بخزان ممتلئ لنفس المستوى. جمعت كل التعبئات خلال الرحلة بما فيها الأخيرة.');
  $('idleField').hidden=scaled($('idle').value,0)===0n;
  $('cargo').hidden=scaled($('laden').value,2)===0n;
  $('message').hidden=true;
}
function fill(sample=false){
  training=sample;
  $('model').reset();
  if(sample)for(const key of fields){
    if(key==='sameLevel')control(key).checked=example[key];else control(key).value=example[key];
  }
  text('mode',sample?'أنت تعدّل عينة تدريبية. للبدء بسجل مستقل اضغط مسح وعودة.':'أدخل قراءات نفس الشاحنة والفترة. لا نستخدم متوسطًا موحدًا للأسطول.');
  sync();
}
const read=()=>Object.fromEntries(fields.map(k=>[k,k==='sameLevel'?control(k).checked:control(k).value]));
function present(r){
  text('kind',training?'تدريب فقط':'بيانات الجلسة');
  text('verdict',label[r.state]);
  text('headline',r.delta===0n?'مطابق للتقدير الأوسط':fuel(r.delta<0n?-r.delta:r.delta)+(r.delta>0n?' فوق الوسط':' دون الوسط'));
  text('desc',r.vehicle+' · '+decimal(r.distance,2)+' كم · '+$('road').selectedOptions[0].text);
  text('actual',fuel(r.rates.actual)+' / ١٠٠ كم');text('mid',fuel(r.rates.expected)+' / ١٠٠ كم');
  const max=Math.max(Number(r.rates.actual),Number(r.rates.high))*1.1;
  for(const [key,value] of [['observed',r.rates.actual],['predicted',r.rates.expected]]){
    $(key).max=max;$(key).value=Number(value);
  }
  text('range','النطاق المحسوب للرحلة من '+decimal(r.low)+' إلى '+fuel(r.high)+'، شامل وقود التوقف.');
  text('remaining',r.excess!==null?fuel(r.excess)+' فوق الحد الأعلى بعد الهامش':'لا كمية زائدة محسومة');
  text('difference','استهلاك الرحلة '+fuel(r.actual)+' مقابل تقدير أوسط '+fuel(r.expected)+'. '+
    (r.measure===null?'لم يُحدّد هامش قراءة.':'هامش القياس ± '+fuel(r.measure)+'.'));
  text('cost',r.price===null?'لا تقدير مالي دون سعر لتر صريح.':r.excess===null?'لم نقدّر تكلفة هدر لهذه القراءة.':
    'القيمة التقريبية لما فوق النطاق '+money(r.cost)+' بسعر '+money(r.price)+' للتر.');
  text('uncertainty',training?'كل القيم تدريبية بما فيها السعر. النطاق مأخوذ من العيّنة ولا يضمن الاستهلاك الفعلي.':'النطاق مبني على أقل وأعلى قراءة في العيّنة. قد تتغير الظروف خارج هذا النطاق.');
  const out=$('proof');out.replaceChildren();out.parentElement.open=false;
  function line(s){const p=document.createElement('p');p.textContent=s;out.append(p)}
  const data=read();
  line('الشاحنة '+r.vehicle+' على طريق '+$('baseRoad').selectedOptions[0].text+'. استخدمنا وسيط القراءات لتقليل أثر القيم الفردية البعيدة.');
  for(const [k,desc] of [['e','فارغة'],['l','محمّلة']]){
    const t=r.baseline[k];if(t)line(desc+' · '+t.count+' قراءات، وسيطها '+decimal(t.mid)+'، ومدى الحركة من '+decimal(t.low)+' إلى '+fuel(t.high)+' لكل ١٠٠ كم. وسيط الانحراف المطلق '+fuel(t.mad)+'.');
  }
  if(r.baseline.l)line('حسبنا معدل الحمولة بين الفارغة والمحمّلة بنسبة '+data.tons+' طن من '+data.reference+' طن مرجعي. مسافة الحمولة '+data.laden+' كم والفارغة '+data.empty+' كم.');
  line('ضربنا كل معدل في مسافته وقسمنا على ١٠٠، ثم أضفنا '+fuel(r.idling)+' عن '+r.minutes+' دقيقة توقف. كررنا ذلك للحدين الأدنى والأعلى.');
  if(r.method==='stock')line('الرصيد الافتتاحي '+data.start+' زائد التعبئة '+data.litres+' ناقص رصيد النهاية '+data.end+' يساوي '+fuel(r.actual)+'.');
  if(r.method==='full')line('احتسبنا التعبئات استنادًا إلى تأكيدك تساوي مستوى الخزان قبل الرحلة وبعدها.');
  if(r.deltaCost!==null&&r.excess!==null)line('قيمة الفرق من الوسط '+money(r.deltaCost)+' تشمل التفاوت المعتاد. لا تُجمع مع تقدير ما فوق النطاق.');
  show('results');
}
function calculate(){
  try{present(estimate(read()))}
  catch(e){text('message',e.message);$('message').hidden=false;$('message').scrollIntoView({block:'center'})}
}
function clear(){
  fill();show('intro');$('proof').replaceChildren();
  for(const id of ['headline','desc','actual','mid','range','remaining','difference','cost','uncertainty','kind','verdict','message'])text(id,'');
  for(const id of ['predicted','observed']){$(id).value=0;$(id).max=100}
}
$('demo').onclick=()=>{fill(true);calculate()};
$('custom').onclick=()=>{fill();show('editor')};
$('edit').onclick=()=>show('editor');
$('method').onchange=()=>{$('sameLevel').checked=false;$('litres').value='';sync()};
$('model').oninput=sync;
$('model').onsubmit=e=>{e.preventDefault();calculate()};
$('clearForm').onclick=clear;$('clearResult').onclick=clear;
window.addEventListener('pagehide',clear);
document.body.dataset.ready='true';
