import {digits,scaled} from '../numbers.mjs';
// A small offline vocabulary suggests fields only. The driver decides what to keep.
const categories={
  tyre:/بنشر|بنچر|كفر|کفر|إطار|اطار|ٹائر|پنکچر|পাংচার|টায়ার|টায়ার|টায়ার|tyre|tire/iu,
  diesel:/ديزل|دیزل|ডিজেল|وقود|diesel/iu,
  trip:/حمولة|رحلة|رحله|تحميل|بضاعة|ٹرپ|لوڈ|سفر|ট্রিপ|মালবোঝাই|trip/iu,
  expense:/مصروف|مصاريف|مواقف|صيانة|تصليح|خرچ|پارکنگ|খরচ|পার্কিং|expense/iu
};
const names={
 'القصيم':/قصيم|قصیم|قسیم|قاسم|কাসিম|কাসীম|qassim/iu,
 'حائل':/حائل|حايل|হাইল|hail/iu,
 'الرياض':/رياض|ریاض|রিয়াদ|রিয়াদ|riyadh/iu,
 'الدمام':/دمام|দাম্মাম|dammam/iu,
 'جدة':/جدة|جدہ|জেদ্দা|jeddah/iu
};
const uncertainty=/(?:^|[\s\p{P}])(?:ما|لم|مو|لا|مش|ليس|نہیں|نہ|نهيں|না|নেই|হয়নি|not|no)(?=[\s\p{P}]|$)/iu;
const arabicForm=s=>s.replace(/[\u064b-\u065f\u0670ـ]/g,'');
export function suggest(raw){
  const s=arabicForm(digits(raw));
  const types=Object.keys(categories).filter(k=>categories[k].test(s));
  const locations=Object.keys(names).filter(k=>names[k].test(s));
  const ambiguous=uncertainty.test(s)||types.length>1;
  // Never promote a chronological number, location or ticket number to a price.
  const candidates=[...s.matchAll(/(?:^|\s)([\d.,٫٬]+)\s*(?:ريال(?:ا|ات)?|ریال|রিয়াল|রিয়াল|sar|ر\.س)(?=\s|[،,.!?؟]|$)/giu)];
  const tags=[...s.matchAll(/ريال(?:ا|ات)?|ریال|রিয়াল|রিয়াল|sar\b|ر\.س/giu)];
  // A correction may mention the currency only once. Never choose between numbers.
  const numbers=s.match(/\d+(?:[.,٫٬]\d+)*/gu)||[];
  const amount=!ambiguous&&numbers.length===1&&candidates.length===1&&tags.length===1?scaled(candidates[0][1]):null;
  const ambiguousAmount=tags.length>0&&numbers.length>0&&!(amount>0n);
  return {type:ambiguous?'':types[0]||'',area:locations.length===1&&!uncertainty.test(s)?locations[0]:'',
    amount:amount>0n?amount:null,ambiguousAmount,unclear:ambiguous||locations.length>1||tags.length>1||ambiguousAmount};
}
export function compareSerial(original,seen){
  const clean=v=>digits(v).replace(/\s+/g,'').toUpperCase();
  const [a,b]=[clean(original),clean(seen)];
  if(!a&&!b)return 'absent';
  if(!a||!b)return 'partial';
  const usable=n=>/^[A-Z0-9-]{5,36}$/.test(n)&&!n.startsWith('DOT')&&n.replaceAll('-','').length>=5&&/\d/.test(n);
  if(!usable(a)||!usable(b))return 'insufficient';
  return a===b?'same':'different';
}
export function draft(form) {
  const type=Object.hasOwn(categories,form.type)?form.type:'';
  const note=String(form.text||'').trim();
  const entered=digits(form.value);
  const amount=entered?scaled(entered):null;
  if(!type)return {error:'needType'};
  if(!note&&!form.hasImage)return {error:'needNote'};
  if(!entered&&suggest(note).ambiguousAmount)return {error:'checkAmount'};
  if(entered&&!(amount>0n))return {error:'badAmount'};
  if(note.length>600||String(form.area||'').length>80)return {error:'tooLong'};
  return {type,note,amount,area:String(form.area||'').trim(),photo:!!form.hasImage,
    serial:type==='tyre'?compareSerial(form.original,form.seen):'absent'};
}
