// Fuel resolution is 1 mL. The model uses measured per-vehicle observations, not a fleet norm.
// Empty and loaded moving fuel samples exclude idling. Money is calculated once, in halalas.
import {scaled,digits,divide} from '../numbers.mjs';
const positive=(value,name,scale,max,zero=false)=>{
  const n=scaled(value,scale,max);
  if(n===null||(!zero&&n===0n))throw Error('راجع '+name+'. '+(zero?'اكتب صفرًا إن لم يوجد.':'أدخل قيمة موجبة واضحة.'));
  return n;
};
const sort=(x,y)=>x<y?-1:x>y?1:0;
const max=(a,b)=>a>b?a:b;
export const median=sorted=>{
  const k=sorted.length>>1;
  return sorted.length%2?sorted[k]:divide(sorted[k-1]+sorted[k],2n);
};
export function baseline(raw,label){
  const list=digits(raw).split(/[ ,،;؛\n\t]+/g).filter(Boolean);
  if(list.length<3||list.length>90)throw Error('أدخل من ٣ إلى ٩٠ قراءة مستقلة '+label+' لنفس المركبة ونوع الطريق.');
  const values=list.map(v=>positive(v,'قراءات '+label,3,500000n)).sort(sort);
  const mid=median(values),low=values[0],high=values.at(-1);
  const mad=median(values.map(x=>x>mid?x-mid:mid-x).sort(sort));
  return {count:values.length,mid,low,high,mad};
}
export function usage(input) {
  const supplied=positive(input.litres,input.method==='burn'?'اللترات المستهلكة':'إجمالي التعبئة باللتر',3,100000000n,input.method==='stock');
  if(input.method==='burn')return supplied;
  if(input.method==='full'){
    if(input.sameLevel!==true)throw Error('الفاتورة وحدها لا تقيس الاستهلاك. أكّد تطابق مستوى الخزان عند بداية الفترة ونهايتها وشمول كل التعبئات.');
    return supplied;
  }
  if(input.method!=='stock')throw Error('حدّد طريقة قياس استهلاك الرحلة.');
  if(!digits(input.start)||!digits(input.end))throw Error('التعبئة وحدها لا تساوي الاستهلاك. أضف رصيد الخزان قبل الرحلة وبعدها وكل التعبئات لنفس الفترة.');
  const start=positive(input.start,'رصيد الخزان عند البداية',3,100000000n,true);
  const end=positive(input.end,'رصيد الخزان عند النهاية',3,100000000n,true);
  if(input.sameLevel!==true)throw Error('أكّد حصر كل التعبئات وعدم وجود نقل وقود من الخزان أو إليه أثناء الفترة.');
  const actual=start+supplied-end;
  if(actual<=0n)throw Error('رصيد الخزان لا يعطي استهلاكًا موجبًا. تحقّق من مستويات البداية والنهاية ومن وحدة القياس.');
  return actual;
}
const roads=['flat','rolling','steep'];
export function estimate(input){
  if(!digits(input.vehicle)||digits(input.vehicle).length>48)throw Error('اكتب رمزًا محليًا للمركبة التي تخصها هذه القراءات.');
  if(!roads.includes(input.road)||input.road!==input.baseRoad)throw Error('نحتاج سجلات من نفس نوع الطريق. لا ننقل معيار الطريق المستوي إلى المرتفعات.');
  if(!digits(input.laden)||!digits(input.empty))throw Error('المسافة غير مكتملة. حدّد كيلومترات الحمولة والعودة الفارغة، واكتب صفرًا للقسم غير الموجود.');
  const loaded=positive(input.laden,'المسافة محمّلة بالكيلومتر',2,5000000n,true);
  const empty=positive(input.empty,'المسافة فارغة بالكيلومتر',2,5000000n,true);
  const total=loaded+empty;
  if(total===0n)throw Error('لا يمكن حساب معدل لكل ١٠٠ كم دون مسافة موجبة.');
  const payload=positive(input.tons,'حمولة السند بالطن',3,500000n,!loaded);
  if(!loaded&&payload!==0n)throw Error('توجد حمولة دون مسافة محمّلة. اجعل الحمولة صفرًا للرحلة الفارغة.');
  const actual=usage(input);
  const minutes=positive(input.idle,'دقائق التوقف والمحرك يعمل',0,100000n,true);
  const idleRate=minutes?positive(input.idleRate,'معدل التوقف باللتر في الساعة من قياس المركبة',3,100000n):0n;
  const idling=divide(minutes*idleRate,60n);
  const e=baseline(input.emptyRates,'وهي فارغة');
  const reference=loaded?positive(input.reference,'الحمولة المرجعية بالطن',3,500000n):1n;
  const l=loaded?baseline(input.loadedRates,'وهي محمّلة'):e;
  if(loaded&&payload>reference)throw Error('الحمولة تتجاوز ما تقيسه عيّنتك. استخدم سجلًا بحمولة مرجعية مساوية أو أكبر.');
  if(loaded&&l.mid<e.mid)throw Error('وسيط المحمّلة أقل من الفارغة. راجع فصل الطريق والحمل والتوقف قبل التقدير.');
  const measure=digits(input.margin)?positive(input.margin,'هامش قياس اللترات',3,100000000n,true):null;
  if(measure!==null&&measure>actual)throw Error('هامش قراءة الوقود أكبر من الاستهلاك. تحقّق من القياس.');
  const price=digits(input.price)?positive(input.price,'سعر اللتر بالريال حتى منزلتين عشريتين',2,100000n):null;
  // Linear interpolation between the same vehicle at zero and the reference load.
  // Use endpoints separately to preserve uncertainty. 10,000 hundredths of km = 100 km.
  const model=key=>divide((e[key]*reference*empty+(e[key]*(reference-payload)+l[key]*payload)*loaded),
                          10000n*reference)+idling;
  const low=model('low'),expected=model('mid'),high=model('high');
  if(!expected)throw Error('المسافة صغيرة جدًا لتقدير فعلـي. تحقق من المسافة والوحدة.');
  const upperDifference=max(0n,actual-high-(measure??0n));
  const lowerDifference=max(0n,low-actual-(measure??0n));
  const delta=actual-expected;
  const spread=low!==high;
  const state=!spread?'flatSample':measure===null?'uncertain':upperDifference>0n?'above':lowerDifference>0n?'below':'inside';
  const priced=n=>price===null?null:divide(n*price,1000n);
  const per100=n=>divide(n*10000n,total);
  return {state,actual,expected,low,high,delta,measure,price,minutes,idling,
    excess:state==='above'?upperDifference:null,
    cost:state==='above'?priced(upperDifference):null,
    deltaCost:delta>0n?priced(delta):null,
    rates:{actual:per100(actual),expected:per100(expected),low:per100(low),high:per100(high)},
    baseline:{e,l:loaded?l:null,reference:loaded?reference:null},
    distance:total,vehicle:digits(input.vehicle),method:input.method};
}
export const example=Object.freeze({
  vehicle:'شاحنة التدريب ١٢٣٤',road:'flat',baseRoad:'flat',laden:'100',empty:'0',tons:'25',
  idle:'0',idleRate:'',litres:'68',method:'burn',start:'',end:'',sameLevel:false,price:'1.79',
  reference:'25',emptyRates:'٢٨  ٢٩  ٣٠  ٢٩  ٣١',loadedRates:'٤٣  ٤٤  ٤٥  ٤٦  ٤٧',margin:'0'
});
