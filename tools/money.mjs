import {digits, scaled, divide} from './numbers.mjs';
export const fields = {
  scope:['المصدر أو المصنع','المصدر','مصدر','المصنع','مصنع','الجهة','source','origin','factory'],
  ref:['رقم السند','رقم السند (D.V)','رقم سند الميزان (D.V)','السند','رقم سند الميزان','رقم سند','سند','المرجع','مرجع السند','reference','ref','waybill','ticket','docno','waybillno'],
  weight:['الصافي','الوزن الصافي','صافي الوزن','الوزن','صافي','الوزن الصافي كجم','وزن السند','صافي كجم','الوزن كجم','صافي بالطن','الوزن الصافي (طن)','وزن السند (طن)','الصافي (طن)','الوزن بالطن','netkg','netweight','weightkg','weight','nettons'],
  billed:['الوزن المفوتر','الوزن المفوتر كجم','الوزن المفوتر (طن)','وزن الفاتورة (طن)','وزن الفاتورة','وزن الفاتورة كجم','المفوتر','الوزن','الوزن كجم','الوزن بالطن','billedkg','invoiceweight','billedweight','weightkg','weight','billedtons'],
  amount:['أجرة السند قبل الضريبة','أجرة السند','قيمة النقل','صافي الأجرة','الأجرة','قيمة السند','أجرة النقل','أجرة الرحلة','freight','netamount','fare','amount'],
  price:['سعر الطن','أجرة الطن','سعر الطن بالريال','rate','priceperton','rateperton','tonrate'],
  tolerance:['السماح كجم','هامش السماح كجم','سماح كجم','السماحية كجم','سماح','tolerancekg','tolerance'],
  state:['الحالة','حالة التسليم','حالة السند','حالة الفاتورة','حالة','status','state']
};
export const kinds = {
  tickets:['ref','scope','weight','amount','price','tolerance','state'],
  bills:['ref','scope','billed','state']
};
const normal = value => digits(value).replace(/[أإآ]/g,'ا').replace(/[ـ\s_()\[\]./\-]/g,'').toLowerCase();
export function infer(headers, kind) {
  return Object.fromEntries(kinds[kind].map(key => {
    const choices = fields[key].map(normal);
    const hits = headers.map((name,i) => choices.includes(normal(name)) ? i : -1).filter(i=>i>=0);
    return [key,hits.length === 1 ? hits[0] : -1];
  }));
}
export function project(sheet, kind, mapping, unit='kg', manual={}) {
  const supplied={};
  if(kind==='tickets'){
    for(const key of ['price','tolerance']){
      if(mapping[key]>=0||!digits(manual[key]))continue;
      const n=key==='price'?scaled(manual[key]):scaled(manual[key],0,1000000n);
      if(n===null||(key==='price'&&n===0n))throw Error(key==='price'?'تحقق من سعر الطن. أدخل ريالًا حتى منزلتين عشريتين.':'أدخل السماح بعدد صحيح من الكيلوغرامات، أو اتركه فارغًا.');
      supplied[key]=manual[key];
    }
  }
  const picked = kinds[kind].map(k => mapping[k]).filter(x => x >= 0);
  if (!(mapping.ref >= 0)) throw Error('حدّد عمود رقم السند في الجدولين.');
  if (new Set(picked).size !== picked.length || picked.some(i=>!Number.isInteger(i)||i>=sheet.headers.length))
    throw Error('اختر عمودًا مختلفًا لكل حقل.');
  return sheet.rows.map(({cells,line}) => {
    const row={line, name:sheet.name, unit, ...supplied};
    for (const key of kinds[kind]) if(mapping[key]>=0) row[key]=cells[mapping[key]]??'';
    return row;
  });
}
const delivered = new Set(['مسلم','مسلمة','تمالتسليم','تمتسليمها','مسلّم','مسلّمة','delivered','completed','مكتملة','مكتمل']);
const issued = new Set(['معتمدة','معتمد','مدفوعة','مدفوع','صادرة','صادر','مرحلة','مرحل','issued','paid','approved','posted','unpaid','غيرمدفوعة']);
const ignored = new Set(['مسودة','ملغى','ملغي','ملغاة','ملغاه','غيرمسلمة','غيرمسلم','draft','void','cancelled','canceled','undelivered']);
const state=s=>normal(s).replace(/[\u064b-\u065f]/g,'');
function identity(value) {
  const s = digits(value);
  if(!s || s.length>90 || /[\u0000-\u001f\u202a-\u202e\u2066-\u2069]/.test(s) || /^(?:0+|[-–—]+|n\/a|null|undefined|غير محدد|بدون|#.*|\d+\.\d+|\d+e[+-]?\d+)$/i.test(s)) return '';
  return s.normalize('NFC');
}
const mass = (value,unit) => scaled(value,unit==='t'?3:0,1000000n);
const charge = (kg,rate)=>divide(kg*rate,1000n);
const has = (obj,key)=>Object.hasOwn(obj,key);
export function audit(tickets,bills,opts={}) {
  if(!tickets.length||!bills.length)throw Error('أضف صفوف بيانات من السندات والفواتير لتبدأ المطابقة.');
  const scoped=[tickets,bills].map(rows=>rows.some(row=>has(row,'scope')));
  if(scoped[0]!==scoped[1])throw Error('اربط المصدر في الجدولين معًا، أو افصله في كليهما وتحقق من وحدة المصدر.');
  const output=[], groups=new Map();
  const counts={confirmed:0,potential:0,weight:0,over:0,duplicate:0,review:0,unmatched:0,matched:0,ignored:0,orphan:0};
  const totals={confirmed:0n,potential:0n,weight:0n};
  let missingRef=false,usableBills=0;
  function note(type,rows,reason,detail={}){
    counts[type]++;
    output.push({type, rows,reason, ...detail});
  }
  for(const [index,rows] of [tickets,bills].entries()){
    for(const raw of rows){
      const row={...raw,ref:identity(raw.ref),scope:identity(raw.scope),from:index?'bills':'tickets'};
      const status=state(raw.state);
      if(!row.ref||(scoped[0]&&!row.scope)){
        if(index) missingRef=true;
        note('review',[row],'رقم السند أو المصدر غير واضح. لم يدخل هذا الصف في الحساب.'); continue;
      }
      const key=JSON.stringify([row.scope,row.ref]);
      if(!groups.has(key))groups.set(key,{tickets:[],bills:[]});
      row.excluded=ignored.has(status);
      if(index&&!row.excluded&&(!has(raw,'state')||issued.has(status)))usableBills++;
      groups.get(key)[row.from].push(row);
    }
  }
  const complete=opts.complete===true&&usableBills>0&&!missingRef;
  for(const {tickets:ways,bills:inv} of groups.values()){
    const rows=[...ways,...inv];
    if(ways.length>1||inv.length>1){
      const sides=[ways.length>1?'السندات':'',inv.length>1?'الفواتير':''].filter(Boolean).join(' و');
      note('duplicate',rows,'تكرار في '+sides+'. راجع احتمال التجزئة أو الإلغاء. استُبعدت المجموعة كلها.'); continue;
    }
    const [w]=ways, [b]=inv;
    if(!w){note('orphan',rows,'مرجع فاتورة بلا سند مقابل في الملف.');continue}
    if(w.excluded){note('ignored',rows,'السند ملغى أو مسودة أو غير مسلّم.');continue}
    if(b?.excluded){note('review',rows,'مرجع الفاتورة موجود بحالة غير نهائية. راجع الإلغاء أو المسودة.');continue}
    const ok=delivered.has(state(w.state));
    if((has(w,'state')&&!ok)||(b&&has(b,'state')&&!issued.has(state(b.state)))){
      if(!b)counts.unmatched++;
      note('review',rows,'الحالة فارغة أو غير معروفة. تحقّق من التسليم والفوترة.',{unbilled:!b}); continue;
    }
    const kg=mass(w.weight,w.unit),price=scaled(w.price),declared=scaled(w.amount);
    if(!b){
      counts.unmatched++;
      if(!usableBills || missingRef){
        note('review',rows,'لم يظهر المرجع. توجد فجوة في مراجع الفواتير، لذا أوقفنا جمع السندات الغائبة.',{unbilled:true}); continue;
      }
      if(has(w,'amount')&&digits(w.amount)&&declared===null){
        note('review',rows,'لم يظهر المرجع، وأجرة السند غير صالحة.',{unbilled:true});continue;
      }
      if(!scoped[0]&&opts.singleSource!==true){
        note('review',rows,'حدّد المصدر أو تحقق أن الملفين لمصدر واحد.',{unbilled:true});continue;
      }
      const value=declared??(price>0n&&kg>0n?charge(kg,price):null);
      if(value===null||value===0n){
        note('review',rows,'لم يظهر المرجع. بيانات الأجرة غير كافية أو تساوي صفرًا.',{unbilled:true});continue;
      }
      const type=complete&&ok&&declared!==null?'confirmed':'potential';
      totals[type]+=value;
      note(type,rows,type==='confirmed'?'سند مسلّم بأجرة صريحة، لم يظهر في كشف الفواتير الذي أكّدت اكتماله.':'لم يظهر في الفواتير المرفقة. راجع الأجرة والتسليم واكتمال الفترة.',
        {value,unbilled:true,estimated:declared===null,kg,price});
      continue;
    }
    if(!scoped[0]&&opts.singleSource!==true){note('review',rows,'تحقق من تطابق المصدر قبل الفحص.');continue}
    const charged=mass(b.billed,b.unit),allowance=scaled(w.tolerance,0,1000000n);
    if(!(kg>0n&&charged>0n)){
      note('review',rows,'تطابق المرجع، والوزن غير مكتمل أو غير صالح.');continue;
    }
    if(kg===charged){note('matched',rows,'تطابق المرجع والوزن.');continue}
    if(!(price>0n)||allowance===null||allowance>=kg){
      note('review',rows,'تطابق المرجع. يلزم سعر طن موجب وسماح صريح بالكيلوغرام أقل من الحمولة.');continue;
    }
    const delta=kg-charged;
    if(delta < -allowance){note('over',rows,'الوزن المفوتر أعلى من السند. لم نضفه إلى المبلغ.',{kg,charged,allowance}); continue}
    if(delta<=allowance){note('matched',rows,'فرق يقع ضمن السماح المحدد.');continue}
    const billable=delta-allowance, value=charge(billable,price);
    totals.weight+=value;
    note('weight',rows,'تقدير للوزن الناقص بعد خصم السماح.',{kg,charged,allowance,billable,price,value});
  }
  const values=output.filter(r=>r.unbilled&&r.value>0n);
  const largest=values.reduce((n,r)=>r.value>n?r.value:n,0n);
  const maxima=values.filter(r=>r.value===largest);
  return {output,counts,totals,maxima,complete,missingRef,usableBills};
}
