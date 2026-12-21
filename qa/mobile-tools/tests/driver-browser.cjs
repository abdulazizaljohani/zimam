'use strict';
const {open}=require('./browser.cjs');
const assert=require('node:assert/strict'),{chromium}=require('playwright');
async function samples(browser,w){
 const {page,ctx,$,shot,fit}=await open(browser,w,'driver/');
 try{
   for(const locale of ['ar','ur','bn']){
     await $('[data-lang='+locale+']').tap();
     assert.equal(await $('html').getAttribute('dir'),locale==='bn'?'ltr':'rtl');
     assert.equal(await $('html').getAttribute('lang'),locale);
     assert.equal(await $('.actions button:visible').count(),2);
     for(const id of ['shoot','speak'])assert((await $('#'+id).boundingBox()).height>=105);
     await shot('driver-'+locale);await $('#sample').tap();
     assert(await $('#sampleTag').isVisible());
     assert.equal(await $('#category').inputValue(),'tyre');assert.equal(await $('#value').inputValue(),'300.00');
     assert.equal(await $('#area').inputValue(),'القصيم');await fit();
     await $('#review').tap();await $('#reviewPane').waitFor();
     assert.match(await $('#money').innerText(),/300\.00/);
     assert.match(await $('#draftBadge').innerText(),/تدريب/);
     await shot('review-'+locale);
     await $('#edit').tap();await $('#value').fill('٣٢٠٫٠٥');
     await $('#review').tap();assert.match(await $('#money').innerText(),/320\.05/);assert.match(await $('#proof').innerText(),/اختيار يدوي/);
     await $('#ack').tap();assert(await $('#done').isVisible());assert(!await $('#ack').isVisible());
     await $('#reset').tap();assert.equal(await $('#description').inputValue(),'');assert.equal(await $('#value').inputValue(),'');
   }
   await fit();
 }finally{await ctx.close()}
}
async function linkOnly(browser){
 const {ctx,page,$,fit}=await open(browser,360,'driver/?lang=ar&source=synthetic#preview',ctx=>ctx.addInitScript(()=>{
   window.__copied=[];
   Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>{
     if(window.__noClipboard)throw Error('disabled');
     window.__copied.push(text);
   }}});
 }));
 try{
   await $('#manual').tap();await $('#description').fill('بنشر ٢٥ ريال');
   assert.deepEqual(await page.evaluate(()=>window.__copied),[]);
   for(const lang of ['ar','ur','bn']){
     await $('[data-lang='+lang+']').tap();await $('#copyLink').tap();
     assert.equal(await page.evaluate(()=>window.__copied.at(-1)),'https://zimam-labs.test/driver/?lang='+lang);
     assert(await $('#linkInfo').isVisible());assert(!await $('#linkText').isVisible());
   }
   await page.evaluate(()=>window.__noClipboard=true);await $('#copyLink').tap();
   assert.equal(await $('#linkText').inputValue(),'https://zimam-labs.test/driver/?lang=bn');
   assert(await $('#linkText').isVisible());assert.equal(await $('#description').inputValue(),'بنشر ٢٥ ريال');
   assert.equal(await page.evaluate(()=>window.__copied.length),3);await fit();
 }finally{await ctx.close()}
}
async function images(browser){
 const {page,ctx,$,shot,fit}=await open(browser,360,'driver/');
 try{
   const urls=await page.evaluate(()=>{
     const c=document.createElement('canvas');c.width=300;c.height=220;
     const x=c.getContext('2d');x.fillStyle='#ecf6f1';x.fillRect(0,0,300,220);x.fillStyle='#174831';x.textAlign='center';x.font='bold 20px sans-serif';x.fillText('صورة تدريبية',150,50);
     x.font='bold 32px monospace';x.fillText('LAB-00073',150,124);
     return ['png','jpeg','webp'].map(fmt=>c.toDataURL('image/'+fmt));
   });
   const [picker]=await Promise.all([page.waitForEvent('filechooser'),$('#shoot').tap()]);
   assert.equal(await picker.element().getAttribute('capture'),'environment');
   for(const [i,format] of ['png','jpeg','webp'].entries()){
     const buf=Buffer.from(urls[i].split(',')[1],'base64');
     const file={name:'sample.'+format,mimeType:'image/'+format,buffer:buf};
     if(i===0)await picker.setFiles(file);else await $('#gallery').setInputFiles(file);
     await $('#attached').waitFor();await page.waitForFunction(()=>document.querySelector('#picture').naturalWidth===300);
     const src=await $('#picture').getAttribute('src');assert(src.startsWith('blob:'));
     if(i!==2){await $('#remove').tap();assert(!await $('#picture').getAttribute('src'))}
   }
   await shot('local-photo');
   await $('#review').tap();assert.match(await $('#formError').innerText(),/النوع/);
   await $('#category').selectOption('tyre');await $('#serial summary').tap();
   await $('#original').fill('1426');await $('#seen').fill('1426');assert.match(await $('#serialHint').innerText(),/لا يكفي/);
   await $('#original').fill('LAB-00073');await $('#seen').fill('LAB-00074');
   await $('#review').tap();assert.match(await $('#match').innerText(),/مختلفان/);
   assert.match(await $('#money').innerText(),/لم يُحدّد/);
   assert(await $('#copy').isVisible());await shot('photo-review');
   await $('#reset').tap();assert(!await $('#picture').getAttribute('src'));
   await $('#gallery').setInputFiles({name:'bad.jpg',mimeType:'image/jpeg',buffer:Buffer.from('not an image')});
   await $('#feedback').filter({hasText:'تعذّر'}).waitFor();assert(!await $('#attached').isVisible());await fit();
 }finally{await ctx.close()}
}
// Synthetic events only. No browser speech engine, permissions, downloads or audio.
async function mockSpeech(browser,width){
 const requests=[];
 const opened=await open(browser,width,'driver/',async ctx=>{
   ctx.on('request',req=>requests.push([req.method(),req.url()]));
   await ctx.addInitScript(()=>{
     const log=window.__voice={checks:[],starts:[],stops:0,installs:0,constructors:0};
     window.__mode='available';
     class Engine{
       constructor(){
         log.constructors++;
         if(window.__mode!=='legacy')this.processLocally=false;
         if(window.__mode==='ignored')Object.defineProperty(this,'processLocally',{get:()=>false,set(){}});
         if(window.__mode==='throws')Object.defineProperty(this,'processLocally',{set(){throw Error('unsupported')}});
         window.__session=this;
       }
       static async available(options){
         log.checks.push(options);
         if(window.__mode==='rejected')throw Error('availability check failed');
         if(window.__mode==='delayed')return new Promise(resolve=>{window.__release=resolve});
         if(window.__mode==='changed'){window.__session.processLocally=false;return 'available'}
         if(window.__mode==='denied')return 'available';
         return window.__mode;
       }
       static install(){log.installs++;throw Error('must never install')}
       start(){
         log.starts.push({locale:this.lang,local:this.processLocally});
         if(window.__mode==='denied')throw Error('microphone permission denied');
         const fn=this.onresult;
         window.__finish=(t,final=true)=>fn({resultIndex:0,results:[{isFinal:final,0:{transcript:t}}]});
       }
       abort(){log.stops++}
     }
     Object.defineProperty(window,'SpeechRecognition',{value:Engine,configurable:true});
     Object.defineProperty(window,'webkitSpeechRecognition',{value:undefined,configurable:true});
   });
 });
 assert(requests.length>1&&requests.every(([method,url])=>method==='GET'&&url.startsWith('https://zimam-labs.test/')));
 requests.length=0;
 return {...opened,requests};
}
async function speech(browser,w){
 const {page,ctx,$,shot,fit,requests}=await mockSpeech(browser,w);
 const log=()=>page.evaluate(()=>window.__voice);
 const begin=async()=>{await $('#speak').tap();await $('#agree').tap();await $('#recording').waitFor()};
 const literal='انفجر كفر على طريق القصيم. دفعت ٣٠٠ ريال، مو ٣٠';
 try{
   const inactive={checks:[],starts:[],stops:0,installs:0,constructors:0};
   assert.deepEqual(await log(),inactive);
   await $('#speak').tap();await $('#consent').waitFor();
   assert.match(await $('#consent').innerText(),/على جهازك فقط/);await shot('mic-consent');
   await $('#decline').tap();assert.deepEqual(await log(),inactive);
   await begin();
   await page.evaluate(()=>window.__finish('بنشر 10 ريال',false));
   assert.equal(await $('#description').inputValue(),'');
   await $('#stop').tap();await page.evaluate(()=>window.__finish('بنشر 100 ريال'));
   assert.equal(await $('#description').inputValue(),'');
   await begin();await page.evaluate(t=>window.__finish(t),literal);
   assert.equal(await $('#description').inputValue(),literal);
   assert.equal(await $('#value').inputValue(),'');assert(await $('#checkAmount').isVisible());
   assert(!await $('#reviewPane').isVisible());await shot('mic-correction');
   await $('#category').selectOption('tyre');await $('#review').tap();assert.match(await $('#formError').innerText(),/المبلغ غير واضح/);
   await $('#value').fill('٣٠٠');await $('#review').tap();
   assert.equal(await $('#quoted').innerText(),literal);assert.match(await $('#money').innerText(),/300\.00/);
   assert.match(await $('#proof').innerText(),/اختيار يدوي/);await $('#edit').tap();
   await $('#description').fill(literal.replace('، مو','،مو'));
   assert.equal(await $('#value').inputValue(),'');await $('#clear').tap();
   for(const [lang,note] of [['ur','قصیم روڈ پر ٹائر پنکچر ۳۰۰ ریال'],['bn','কাসিম রোডে টায়ার পাংচার ৩০০ রিয়াল']]){
     await $('[data-lang='+lang+']').tap();await begin();
     await page.evaluate(t=>window.__finish(t),note);
     assert.equal(await $('#value').inputValue(),'300.00');
     assert.equal(await $('#category').inputValue(),'tyre');assert(!await $('#reviewPane').isVisible());
     await $('#review').tap();
     assert.equal(await $('#quoted').innerText(),note);
     assert.match(await $('#proof').innerText(),/دون ترجمة/);await $('#reset').tap();
   }
   const locales=['ar-SA','ar-SA','ur-PK','bn-BD'];
   const events=await log();
   assert.deepEqual(events.starts,locales.map(locale=>({locale,local:true})));
   assert.deepEqual(events.checks,locales.map(locale=>({langs:[locale],processLocally:true})));
   assert.equal(events.stops,4);assert.equal(events.installs,0);
   assert.deepEqual(requests,[]);await fit();
   await page.reload();assert.equal(await $('#description').inputValue(),'');
   assert.deepEqual(await log(),inactive);await fit();
 }finally{await ctx.close()}
}
async function blocked(browser,w){
 const {page,ctx,$,shot,fit,requests}=await mockSpeech(browser,w);
 const log=()=>page.evaluate(()=>window.__voice);
 const trigger=async mode=>{
   await page.evaluate(v=>{window.__mode=v},mode);
   await $('#speak').tap();await $('#agree').tap();
 };
 const manual=async()=>{
   await $('#typeInstead').waitFor({timeout:7000});
   assert((await $('#typeInstead').boundingBox()).height>=55);
   assert(await $('#feedback').isVisible());assert(!await $('#recording').isVisible());
   await $('#typeInstead').tap();assert(await $('#description').evaluate(e=>e===document.activeElement));
 };
 try{
   await $('#manual').tap();await $('#description').fill('ديزل ٥٠ ريال');
   for(const mode of ['legacy','ignored','throws','unavailable','downloadable','downloading','rejected','changed',undefined,true]){
     await trigger(mode);await manual();assert.equal(await $('#description').inputValue(),'ديزل ٥٠ ريال');
     assert.equal((await log()).starts.length,0);
   }
   for(const lang of ['ur','bn','ar']){
     await $('[data-lang='+lang+']').tap();await trigger('downloadable');
     await $('#typeInstead').waitFor();await shot('manual-'+lang);await manual();
   }
   assert.deepEqual((await log()).checks.slice(-3),['ur-PK','bn-BD','ar-SA'].map(locale=>({langs:[locale],processLocally:true})));
   await trigger('delayed');assert.match(await $('#listenTitle').innerText(),/نتحقق/);
   await $('#stop').tap();await $('[data-lang=ur]').tap();
   await page.evaluate(()=>window.__release('available'));assert.equal((await log()).starts.length,0);
   await $('[data-lang=ar]').tap();await trigger('delayed');
   await page.evaluate(()=>{
     Object.defineProperty(document,'hidden',{value:true,configurable:true});
     document.dispatchEvent(new Event('visibilitychange'));delete document.hidden;
     window.__release('available');
   });
   assert(!await $('#recording').isVisible());assert.equal((await log()).starts.length,0);
   if(w===360){
     await trigger('delayed');await manual();
     await page.evaluate(()=>window.__release('available'));assert.equal((await log()).starts.length,0);
   }
   await trigger('denied');assert.match(await $('#feedback').innerText(),/تعذّر تشغيل الميكروفون/);await manual();
   assert.deepEqual((await log()).starts,[{locale:'ar-SA',local:true}]);
   await page.evaluate(()=>{
     const Engine=window.SpeechRecognition;
     Object.defineProperty(window,'SpeechRecognition',{value:undefined});
     Object.defineProperty(window,'webkitSpeechRecognition',{value:Engine,configurable:true});
     Engine.available=undefined;
   });
   await $('#speak').tap();assert(!await $('#consent').isVisible());await manual();
   await page.evaluate(()=>Object.defineProperty(window,'webkitSpeechRecognition',{value:undefined}));
   await $('#speak').tap();assert.match(await $('#feedback').innerText(),/لم يبدأ الميكروفون/);await manual();
   await $('#review').tap();assert.match(await $('#money').innerText(),/50\.00/);
   assert.equal((await log()).starts.length,1);assert.equal((await log()).installs,0);
   assert.deepEqual(requests,[]);await fit();
 }finally{await ctx.close()}
}
(async()=>{
 const b=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH});
 try{for(const w of [360,390,320,768]){await samples(b,w);console.log('PASS mobile languages',w)}
   await linkOnly(b);console.log('PASS opt-in driver link, language only, manual copy if unavailable');
   await images(b);console.log('PASS camera input, valid PNG, JPEG, WebP, invalid file, local draft and serial comparison');
   for(const w of [360,390]){
     await speech(b,w);console.log('PASS opt-in, local-only options for all three locales, corrected amount and original text',w);
     await blocked(b,w);console.log('PASS unsupported, unavailable, declined, late and cancelled events, no downloads or network, manual draft',w);
   }
 }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
