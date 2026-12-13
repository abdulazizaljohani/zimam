'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const [beforeFile,afterFile,outdir]=process.argv.slice(2);
const load=file=>JSON.parse(fs.readFileSync(file,'utf8'));
const baseline=load(beforeFile),build=load(afterFile),observations=require('./observations.ar.json');
const esc=s=>String(s??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const num=x=>String(x).replace(/[0-9]/g,n=>'٠١٢٣٤٥٦٧٨٩'[+n]);
const groups={capture:'التقاط الصوت وانتهاء الجلسة',edits:'تعديل الرواتب والسندات والتراجع',desk:'السلف والمراجعة المحلية',finance:'التقارير والقيود المحاسبية',playback:'نطق الردود والكتم والمقاطعة',commands:'توجيه الأوامر وتنفيذ العمليات'};
assert.equal(baseline.sha256,'358beda4e273b3774acf76c6b8c95c7447c1c2dbe6bf0f47801dc33c62516655');
assert.equal(build.results.length,100);
assert.equal(baseline.results.length,100);
const rows=build.results.map((r,i)=>{
 const prev=baseline.results[i];
 assert.equal(r.id,i+1);
 assert(observations[r.id]);
 for(const key of ['id','group','title','fix','expected'])assert.equal(r[key],prev[key]);
 return {...r,prev,observed:observations[r.id]};
});
const good=rows.filter(x=>x.ok).length,old=rows.filter(x=>x.prev.ok).length;
const delta=rows.filter(x=>!x.prev.ok&&x.ok).length;
const retained=rows.filter(x=>x.prev.ok&&x.ok).map(x=>num(x.id)).join('، ');
const summary=Object.entries(groups).map(([key,label])=>{
 const g=rows.filter(r=>r.group===key);
 const score=part=>num(part.filter(t=>t.ok).length)+' من '+num(part.length);
 return `<tr><th>${label}</th><td>${num(g[0].id)} – ${num(g.at(-1).id)}</td><td>${score(g.map(x=>x.prev))}</td><td>${score(g)}</td></tr>`;
}).join('');
const result=ok=>ok?'نجح':'لم يجتز';
const link='https://github.com/abdulazizaljohani/zimam';
const stamp=`<div class="brand"><span>زِمام</span> <b>اختبارات الأوامر الصوتية</b><small dir="ltr">v21.2.0</small></div>`;
const proof=`<div class="proof">${['النسخة الأصلية','النسخة المعدلة'].map((k,i)=>`<div>${k} <bdi>SHA-256</bdi><code>${[baseline,build][i].sha256}</code></div>`).join('')}</div>`;
const issueText=s=>s.replace('حوالة فعلية بالنموذج','حوالة تجريبية بالنموذج').replace('والرصد بعد','والرصيد بعد');
const item=r=>`<article id="case-${r.id}" data-group="${r.group}" data-state="${!r.ok?'failed':r.prev.ok?'kept':'fixed'}">
<header><bdi>${num(String(r.id).padStart(3,'0'))}</bdi><h3>${esc(issueText(r.title))}</h3><span class="badge ${r.ok?'ok':'bad'}">${r.ok?(r.prev.ok?'نجح في الجولتين':'نجح بعد التعديل'):'يتطلب معالجة'}</span></header>
<div class="body">
<p><b>المتوقع</b>${esc(issueText(r.expected))}</p>
<p class="past"><b>قبل التعديل</b>${esc(r.observed)}</p>
<p><b>${r.prev.ok?'ما حافظنا عليه':'المعالجة'}</b>${esc(issueText(r.fix))}</p>
</div>
<details><summary>دليل الاختبار رقم ${num(r.id)}</summary>
<p>${esc(result(r.prev.ok))} في النسخة الأصلية. ${esc(result(r.ok))} في النسخة المعدّلة. استغرق تشغيل الحالة بما فيه فتح الصفحة ${num(r.prev.ms)} ثم ${num(r.ms)} مللي ثانية.</p>
<code>qa/${r.group}.cjs · node qa/run.cjs index.html ${r.id}</code>
${r.prev.error?`<p>فرق التحقق في النسخة الأصلية</p><pre>${esc(r.prev.error)}</pre>`:''}
${r.error?`<pre>${esc(r.error)}</pre>`:''}</details></article>`;
let pages='';
for(let i=0;i<rows.length;i+=5) {
 const g=rows.slice(i,i+5);
 pages+=`<section class="page sheet">${stamp}<div class="head"><h2>${groups[g[0].group]}</h2><span>${num(i+1)} – ${num(i+5)}</span></div><div class="cases">${g.map(item).join('')}</div><footer><span>${num(2+i/5)} من ٢١</span><code>qa/${g[0].group}.cjs</code><span>المستوى · صعب جدًا</span></footer></section>`;
}
const html=`<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>زِمام | تقرير ١٠٠ اختبار</title><style>
*{box-sizing:border-box}body{margin:0;background:#edf3f3;color:#173137;font:16px/1.7 "Noto Sans Arabic",Tahoma,Arial,sans-serif}
:root{--pine:#006252;--line:#d6e3df;--dim:#486568;--copper:#965123}
h1,h2,h3,p,small{margin:0}h1,h2,h3,.brand,.stat strong{font-family:"Noto Kufi Arabic",Tahoma,Arial,sans-serif}
.page,nav{max-width:970px;margin:22px auto;background:white;border:1px solid var(--line);padding:30px 40px;border-radius:18px}
.brand,.head,header,footer,.stats,nav{display:flex;align-items:center;gap:12px}.brand{color:var(--pine);font-size:15px;border-bottom:2px solid var(--pine);padding-bottom:12px}
.brand span{font-size:22px;font-weight:bold;border-left:1px solid var(--line);padding-left:14px}
.brand small,.head span{margin-inline-start:auto;direction:rtl;letter-spacing:.04em;font-weight:bold}
h1{font-size:30px;line-height:1.6;margin:18px 0 8px}h2{font-size:20px;margin:14px 0 6px}h3{font-size:16px;line-height:1.7}
.stats{margin:18px 0;gap:10px}.stat{border:1px solid var(--line);padding:10px 18px;flex:1;background:#f6faf9;border-radius:10px}.stat strong{display:block;font-size:30px;color:var(--pine);direction:rtl;text-align:right;line-height:1.4}.stat:last-child{background:#005346;color:white}.stat:last-child strong{color:white}
table{border-collapse:collapse;text-align:center;width:100%;font-size:15px}th,td{border-bottom:1px solid var(--line);padding:6px}td{direction:rtl}th:first-child{text-align:right}thead{background:#eff6f3;color:#245549}td:last-child{color:var(--pine);font-weight:700}
.intro p{margin:.4em 0}.intro p b{color:var(--pine)}.small,.proof,footer{color:var(--dim);font-size:13px}.proof{border-top:1px solid var(--line);padding-top:8px;margin-top:14px}code,pre{direction:ltr;display:block;text-align:left;overflow-wrap:anywhere;white-space:pre-wrap;font:13px/1.55 monospace}
nav{position:sticky;top:0;flex-wrap:wrap;padding:12px 16px;z-index:1;box-shadow:0 6px 24px #0329230b}nav>*{max-width:100%;min-width:0}select,input,button{font:inherit;color:inherit;border:1px solid #a8c3bc;border-radius:8px;padding:5px 10px;background:white}input{flex:1;min-width:130px}button{background:#006252;color:#fff;cursor:pointer}.head{color:var(--pine)}.head span{font-size:15px}
article{padding:18px 0;border-bottom:1px solid var(--line);break-inside:avoid}header bdi{font:bold 17px monospace;color:var(--pine);direction:ltr}header{margin-bottom:9px}header h3{flex:1}.badge{font-size:12px;line-height:1.65;border-radius:7px;padding:3px 8px;font-weight:bold}.ok{background:#e5f6ef;color:#006042}.bad{background:#fff3db;color:#8f2910}
.body p{display:grid;grid-template-columns:120px auto;gap:9px;margin:4px 0}.body b{color:#146b5e;font-size:.94em}.past b{color:var(--copper)}summary{cursor:pointer;color:var(--dim);font-size:13px}details{margin-top:9px;background:#f7f9fa;border-radius:10px;padding:6px 12px}
footer{justify-content:space-between;margin-top:16px}a{color:#006252}
@media screen and (max-width:760px){.page,nav{margin:9px;padding:16px;border-radius:12px}.brand{font-size:12px;gap:8px}.brand span{font-size:18px;padding-left:8px}h1{font-size:24px}h2{font-size:18px}body{font-size:15px}.stats{gap:4px}.stat{font-size:12px;padding:8px}.stat strong{font-size:22px}header{flex-wrap:wrap;gap:4px 12px}header h3{order:3;flex-basis:100%;font-size:16px}header .badge{margin-inline-start:auto}.body p{display:block;margin:8px 0}.body b{display:block}table{font-size:12px}td,th{padding:5px 2px}nav{position:static;gap:6px}nav select{max-width:100%;flex:1}nav input{flex-basis:100%}.head span{font-size:12px;flex-shrink:0}}
@page{size:A4;margin:0}
@media print{html,body{margin:0;background:white;font:10pt/1.47 "Noto Sans Arabic",Arial,sans-serif;-webkit-print-color-adjust:exact;print-color-adjust:exact}nav,details{display:none!important}
.page{display:flex!important;flex-direction:column;width:210mm;height:296.6mm;padding:11mm 13mm 10mm;margin:0;border:0;border-radius:0;break-after:page}.page:last-child{break-after:auto}
.brand{padding-bottom:2mm;font-size:10pt}.brand span{font-size:15pt}.intro{font-size:10pt;line-height:1.65}.intro h2{font-size:13pt;margin:3mm 0 .7mm}.intro h1{font-size:21pt;margin:4mm 0 1mm}.intro p{margin:.8mm 0}
.stats{margin:3mm 0}.stat{padding:2mm 4mm}.stat strong{font-size:19pt}table{font-size:10pt}td,th{padding:1mm}
.small,.proof,footer{font-size:8pt}.proof{margin-top:auto}.proof>div{display:flex;justify-content:space-between;gap:1mm}code{font-size:8pt}.sheet h2{font-size:13pt;margin:3mm 0 1.5mm}
.cases{flex:1;display:flex;flex-direction:column}.sheet article{display:flex!important;flex:1;flex-direction:column;justify-content:center;padding:1mm 0}.body p{grid-template-columns:27mm auto;gap:2mm;margin:.6mm 0}.body b{font-size:9.5pt}header{margin-bottom:1.4mm;gap:2mm}h3{font-size:10.5pt}header bdi{font-size:11pt}.badge{font-size:8pt}footer{margin-top:3mm}a{text-decoration:none}}
</style></head><body>
<section class="page intro">${stamp}
<h1>١٠٠ اختبار للأوامر الصوتية وسلامة السجلات</h1>
<p>اختبرنا ماذا يحدث بين ضغطة الميكروفون وحفظ السجل، وكيف يتصرف المساعد عند انقطاع الكلام أو التباس الأسماء أو تغيّر الحساب. شملت المقارنة سيناريوهات صعبة جدًا تجمع أكثر من شرط أو تتبّع أثر العملية عبر عدة سجلات.</p>
<div class="stats"><div class="stat">نجح قبل التعديل<strong>${num(old)} من ١٠٠</strong></div><div class="stat">انتقل إلى النجاح<strong>${num(delta)}</strong></div><div class="stat">نجح بعد التعديل<strong>${num(good)} من ١٠٠</strong></div></div>
<table><thead><tr><th>المجموعة</th><th>الأرقام</th><th>نجح قبل</th><th>نجح بعد</th></tr></thead><tbody>${summary}</tbody></table>
<p>اجتازت الحالات ${retained} الجولتين. تشمل بقية الحالات عيوبًا متداخلة وميزات أضيفت في هذا الإصدار. لا تعبّر النتيجة عن عدد عيوب مستقلة أو معدل خطأ التطبيق في الاستخدام العادي.</p>
<h2>أهم النتائج في البيانات التجريبية</h2>
<p><b>الرواتب والهوية</b> · سجّل الأمر ٣٬٥٠٠٫٧٥ قيمة ٥٠٠ لأكثر من شخص. أصبح التعديل يطابق الهوية ويدقق المبلغ ويطلب تأكيدًا محددًا. تتوقف العملية عند تغيير الشركة أو البيانات.</p>
<p><b>الفوترة</b> · جمع طلب للعميل «النور» مسودة وسندًا لعميل آخر. بلغ الإجمالي الصحيح ٢٬٧٦٠ ريالًا بعد استبعاد السندات غير المؤهلة، مقابل ٨٬٢٨٠ سابقًا.</p>
<p><b>الصوت</b> · استخدم «مع المايك» للرد على الأوامر المنطوقة. قل «أكّد التنفيذ» للتسجيل أو «أكّد التعديل» لتعديل السجلات، و«إلغاء» لترك المعاينة. يملأ نقل السلفة نموذجًا دون صرف.</p>
<h2>ما الذي قاسه الاختبار؟</h2>
<p>فتح كل اختبار نسخة مستقلة من التطبيق في Chromium <bdi>${esc(build.browser)}</bdi> بمقاس ٣٩٠ × ٨٤٤ وتوقيت الرياض. مُنعت الاتصالات الخارجية واستُخدمت بيانات مصطنعة. حاكينا أحداث التعرّف والنطق وردود الخدمات، وشغّلنا منطق التطبيق الفعلي. اختبرنا الترميز بإشارة ٤٥٠ هرتز في فحص منفصل.</p>
<p><b>فحص إضافي خارج المئة</b> · فحصنا ظهور الميكروفون على ستة عروض شاشة من ٣٢٠ إلى ١٢٨٠ بكسل. أصلحنا رفض أمر النقل المكتوب بعد مراجعة السلفة وتحققنا من تعبئة النموذج بمبلغ ٣٠٠ ريال دون إنشاء دفعة.</p>
<p>لم نقس دقة اللهجة أو الضوضاء بميكروفون هاتف فعلي. لم نرسل فواتير أو حوالات أو نختبر تكاملًا سحابيًا حيًا. يلزم تدقيق السجلات التاريخية عند الاشتباه بتأثرها، فالتحديث لا يعيد كتابتها تلقائيًا.</p>
<p class="small">تاريخ التشغيل <bdi>${build.started.slice(0,10)}</bdi> · النسخة المنشورة قبل التعديل <a href="${link}/commit/595e3b183ed669424007e8f6b11c682dc06abf6d"><bdi>595e3b1</bdi></a> · لكل حالة تفاصيل فنية قابلة للفتح في التقرير التفاعلي.</p>
${proof}</section>
<nav><input id="search" type="search" aria-label="البحث" placeholder="ابحث برقم أو كلمة"><select id="group" aria-label="المجموعة"><option value="">كل المجموعات</option>${Object.entries(groups).map(([k,v])=>`<option value="${k}">${v}</option>`).join('')}</select>
<select id="state" aria-label="النتيجة"><option value="">كل النتائج</option><option value="fixed">تحسّنت</option><option value="kept">نجحت مرتين</option><option value="failed">لم تجتز</option></select>
<output id="count" aria-live="polite">١٠٠ حالة</output><button type="button" onclick="window.print()">طباعة الكل</button></nav>${pages}
<script>
const by=id=>document.getElementById(id);
const norm=s=>s.normalize('NFKC').replace(/[٠-٩۰-۹]/g,c=>c.charCodeAt()&15).replace(/[ً-ٟـ]/g,'').replace(/[إأآ]/g,'ا').toLowerCase().trim();
function filter(){
 const q=norm(by('search').value),g=by('group').value,st=by('state').value;
 let n=0;
 document.querySelectorAll('article').forEach(a=>{
  const hit=/^[0-9]+$/.test(q)?Number(q)===Number(a.id.slice(5)):norm(a.querySelector('h3').textContent+' '+a.querySelector('.body').textContent).includes(q);
  a.hidden=!(hit&&(!g||g===a.dataset.group)&&(!st||st===a.dataset.state));
  if(!a.hidden)n++;
 });
 document.querySelectorAll('.sheet').forEach(s=>s.hidden=!s.querySelector('article:not([hidden])'));
 by('count').textContent=n.toLocaleString('ar-SA')+' حالة';
}
document.querySelectorAll('nav input,nav select').forEach(el=>el.addEventListener('input',filter));
</script></body></html>`;
fs.mkdirSync(outdir,{recursive:true});
fs.writeFileSync(path.join(outdir,'Zimam-100.html'),html);
console.log('Generated 100 cases,',good,'passed.');
