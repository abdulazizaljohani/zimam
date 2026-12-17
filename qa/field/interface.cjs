'use strict';
const digits=s=>String(s).replace(/[٠-٩۰-۹]/g,c=>String(c.charCodeAt(0)&15)).replace(/[٬,](?=\d{3}\b)/g,'');
const routeQuery='عطني رحلات شاحنه ١٢٣٤ من القصيم لحايل في ديسمبر';
const auditQuery='فرق فاتورة الرحلة ٠٠٠٧٣';
module.exports=async({open,test,assert,entry,route})=>{
  let p=await open();
  const id=s=>p.locator('#'+s),tap=s=>id(s).tap(),text=async s=>digits(await id(s).innerText());
  const ui=(k,title,fn,mode='mobile')=>test(k,title,mode,fn);
  const visible=async(...ids)=>{for(const key of ids)assert(await id(key).isVisible(),key+' is hidden')};
  const nav=async key=>{
    await tap('zimam-edge-swipe-handle');
    await p.locator('#zimam-right-sections-list [data-right-nav='+key+']').tap();
    await p.locator('body[data-active-view=section]').waitFor();
    await p.waitForFunction(k=>document.querySelector('#zimam-right-sections-list [data-right-nav='+k+']')!=null,key);
  };
  await ui(26,'الرابط المعتمد وبايتات المجلد المنشور في ملف محلي معزول',async()=>{
    assert.equal(p.url(),entry+route);await visible('dheeban-emblem-wrap','zimam-single-upload-btn');
    assert.match(await p.title(),/ز.*مام/);return {viewport:'360×800',screenshot:await p.shot('home-360')};
  });
  await ui(27,'لغة عربية واتجاه من اليمين',async()=>{
    const v=await p.evaluate(()=>[document.documentElement.lang,document.documentElement.dir,getComputedStyle(document.body).direction]);
    assert.deepEqual(v,['ar','rtl','rtl']);return v;
  });
  await ui(28,'تعريف عرض شاشة الهاتف والتكبير الأولي',async()=>{
    const v=await p.locator('meta[name=viewport]').getAttribute('content');
    assert.match(v,/width=device-width/);assert.match(v,/initial-scale=1/);return v;
  });
  const bounds=async()=>{
    const x=await p.evaluate(()=>[document.documentElement.scrollWidth,innerWidth]);
    assert(x[0]<=x[1]+1,x.join('/'));return x;
  };
  await ui('WIDTH-360','العرض الرئيسي لا يتجاوز 360 بكسل',bounds);
  await p.close();
  p=await open({width:1363,height:936,touch:false});
  // Enable Chromium's native file chooser interception before any key event.
  // Installing the first listener in the same turn as Enter races the CDP subscription.
  const pickers=[];
  p.on('filechooser',event=>pickers.push(event));
  await ui(29,'عرض الكمبيوتر 1363×936 دون قص أفقي',bounds,'desktop');
  await ui(30,'بلاطة رفع المستند ضمن تسلسل Tab',async()=>{
    let tab=0;
    for(;tab<32;tab++){
      await p.keyboard.press('Tab');
      if(await id('zimam-single-upload-btn').evaluate(d=>document.activeElement===d))break;
    }
    assert(tab<32,'لم يصل Tab إلى بلاطة رفع ملف');
    assert.equal(await id('zimam-single-upload-btn').getAttribute('role'),'button');
    return {tabs:tab+1};
  },'keyboard');
  for(const key of ['Enter','Space'])await ui('KEY-'+key,'فتح منتقي الملفات بلوحة المفاتيح '+key,async()=>{
    const label=id('zimam-single-upload-btn');await label.focus();
    assert(await label.evaluate(d=>d===document.activeElement),'البلاطة لا تقبل التركيز');
    const count=pickers.length;
    const [picker]=await Promise.all([p.waitForEvent('filechooser',{timeout:1800}),p.keyboard.press(key)]);
    assert.equal(await picker.element().getAttribute('id'),'dheeban-file-in');await picker.setFiles([]);
    assert.equal(pickers.length,count+1);
    return {key,opened:pickers.length-count,input:'dheeban-file-in'};
  },'keyboard');
  await ui(31,'فتح الكتابة المباشرة ونقل التركيز إلى حقل مسمّى',async()=>{
    await id('btn-mic-tilt-to-text').click();await id('dheeban-text-in').waitFor();
    await p.waitForFunction(()=>document.activeElement.id==='dheeban-text-in');
    assert.match(await id('dheeban-text-in').getAttribute('aria-label'),/الأمر|السؤال/);
  },'desktop');
  await ui(32,'فتح البحث الشامل وتركيز الحقل',async()=>{
    await id('btn-open-cmd-palette').click();await p.waitForFunction(()=>document.activeElement.id==='zimam-cmd-palette-in');
    assert(await id('zimam-cmd-palette-in').getAttribute('aria-label'));
  },'desktop');
  await ui(33,'إفادة عربية عند عدم تطابق البحث',async()=>{
    await id('zimam-cmd-palette-in').fill('@@QA-ZIMAM-NO-MATCH-026@@');
    const msg=await text('zimam-cmd-palette-results');assert.match(msg,/لا توجد نتائج/);return msg;
  },'desktop');
  await ui(34,'إغلاق البحث باستخدام Escape',async()=>{
    await p.keyboard.press('Escape');await id('zimam-cmd-palette-modal').waitFor({state:'hidden'});
  },'keyboard');
  await p.close();p=await open();
  const wb=async n=>{await p.locator('[data-wb-tab=wb'+n+']').tap();await id('v10-pane-wb'+n).waitFor();return text('v10-pane-wb'+n)};
  await ui(35,'التقارير والرواتب من قائمة الجوال',async()=>{
    await nav('reports');await id('v10-pane-wb1').waitFor();assert.equal(await p.locator('[data-wb-tab]:visible').count(),6);
    return text('zimam-active-sec-title');
  });
  await ui(36,'القبض من عميل وحقل FIFO والتاريخ الأصلي دون حفظ',async()=>{
    await wb(2);await visible('v10-rv-client','v10-rv-inv','v10-rv-amt','v10-rv-orig-dt');
    assert.match(await id('v10-rv-client').getAttribute('placeholder'),/\*/);
    assert.match(await id('v10-rv-inv').getAttribute('placeholder'),/FIFO/);
  });
  await ui(37,'توضيح عدم توفر بيانات ربحية الشاحنات',async()=>{const s=await wb(3);assert.match(s,/ربحية.*فور تسجيل/);return s});
  await ui(38,'اليومية تعرض التاريخ والتنقل بين الأيام',async()=>{
    const s=await wb(4);await visible('btn-wb4-prev','wb4-date-in','btn-wb4-next');
    assert.match(s,/يوم مفتوح/);assert.equal(await id('wb4-date-in').inputValue(),'2026-12-17');
  });
  await ui(39,'عرض السائق والمبلغ والتقسيم السنوي في السلف',async()=>{
    const s=await wb(5);await visible('v10-pv-drv','v10-pv-amt','btn-v10-gov-split');assert.match(s,/سنوي/);
  });
  await ui(40,'صافي الضريبة الشهري يوضح الحاجة إلى قيود مرحلة',async()=>{
    const s=await wb(6);assert.match(s,/الضريبة.*القيود/);return s;
  });
  await ui(41,'كشف أسطول فارغ وتعليمات بدء التسجيل',async()=>{
    const s=await wb(1);assert.match(s,/تسجيل أو مسح/);assert.match(s,/إجمالي الأسطول[^0-9]+0/);return s.slice(0,200);
  });
  await ui(42,'تسلسل الأمس والغد والعودة إلى اليوم',async()=>{
    const day=()=>id('wb1-date-picker').inputValue(),dates=[await day()];
    for(const i of ['prev-day','next-day','prev-day','today']){await tap('btn-wb1-'+i);dates.push(await day())}
    assert.deepEqual(dates,[17,16,17,16,17].map(d=>'2026-12-'+d));return dates;
  });
  await ui(43,'الفوترة الفارغة والتنبيه إلى حالة المسودة',async()=>{
    await nav('invoicing');await id('cfo-cinv').waitFor();
    await id('inv-sub-issue').waitFor();const s=await id('inv-sub-issue').textContent();
    assert.match(s,/ZATCA|زاتكا/);assert.match(s,/مسود/);assert.match(s,/لا توجد شحنات/);
    assert.match(await id('posted-invoices-lifecycle-panel').textContent(),/لا توجد|لم يتم/);
  });
  await ui(44,'السندات والطابور وحالة المراجعة',async()=>{
    await nav('scan');await id('cfo-scan').waitFor();
    const s=await id('cfo-scan').textContent();assert.match(s,/السندات/);assert.match(s,/طابور/);assert.match(s,/مراجع/);
  });
  await ui(45,'إرشاد بدء الأسطول الفارغ',async()=>{
    await nav('fleet');await id('cfo-expenses').waitFor();
    const s=await text('cfo-expenses');assert.match(s,/لا توجد شاحنات.*أضف أول شاحنة/);return s.slice(-170);
  });
  await p.close();p=await open();
  await ui(46,'فتح التدريب في تبويب مستقل دون تغيير الشركة الأصلية',async()=>{
    const seed=()=>p.evaluate(()=>JSON.stringify(Object.fromEntries(Object.entries(localStorage).filter(([k])=>/store|tenant/i.test(k)))));
    const original=await seed();
    const [tab]=await Promise.all([p.context().waitForEvent('page'),tap('z-demo-launch')]);
    await tab.locator('#z-demo-trips').waitFor({timeout:14000});const s=digits(await tab.locator('#z-demo-deck').innerText());
    assert.match(await tab.locator('#z-demo-bar').innerText(),/بيانات وهمية/);assert.match(s,/300/);assert.match(s,/6000/);
    assert.equal(await seed(),original);assert.equal(tab.url(),entry+route+'&demo=fleet');await tab.close();return s;
  });
  await p.close();
  p=await open({demo:true});await id('z-demo-trips').waitFor({timeout:14000});
  const tab=k=>p.locator('[data-zd='+k+']'),list=()=>p.locator('#zd-list details'),headings=()=>p.locator('#zd-list summary').allTextContents();
  const count=async()=>{const t=await text('zd-count');return /لا نتائج/.test(t)?0:Number(t.match(/(\d+)\s*$/)?.[1])};
  const query=async s=>{await id('zd-search').fill(s);return count()};
  const category=async s=>{await id('zd-type').selectOption(s);return count()};
  const checkTab=async k=>{
    assert.equal(await p.locator('#zd-archive [role=tablist] [role=tab]').count(),4);
    assert.equal(await p.locator('#zd-archive [role=tab][aria-selected=true]').count(),1);
    assert.equal(await tab(k).getAttribute('aria-selected'),'true');
    const panel=id(await tab(k).getAttribute('aria-controls'));
    assert(await panel.isVisible());assert.equal(await panel.getAttribute('role'),'tabpanel');
    assert.equal(await panel.getAttribute('aria-labelledby'),await tab(k).getAttribute('id'));
    assert.equal(await tab(k).getAttribute('tabindex'),'0');
  };
  await ui(47,'إعلان التبويب النشط واللوحة التابعة له',async()=>{
    await tap('z-demo-history');await tab('trips').tap();await checkTab('trips');await tab('gps').tap();await checkTab('gps');
  });
  await ui('KEY-TABS','التنقل بلوحة المفاتيح باتجاه RTL وبين طرفي التبويبات',async()=>{
    await tab('history').tap();await tab('history').focus();
    for(const [key,k] of [['ArrowLeft','trips'],['ArrowRight','history'],['End','files'],['Home','history']]){
      await p.keyboard.press(key);await checkTab(k);assert(await tab(k).evaluate(t=>t===document.activeElement));
    }
  },'keyboard');
  await ui(48,'التنقل بين الأحداث والرحلات والتتبع',async()=>{
    await tab('history').tap();assert.equal(await count(),1983);
    await tab('trips').tap();assert.equal(await count(),6000);
    assert.equal(await query('00071'),1);assert.match((await headings())[0],/مسودة/);
    assert.equal(await query('00073'),1);assert.match((await headings())[0],/معتمدة/);
    await tab('gps').tap();assert.equal(await count(),29265);assert.match((await headings())[0],/كم\/س/);
  });
  await ui(76,'أول ثلاثين من أصل ستة آلاف رحلة',async()=>{
    await tab('trips').tap();assert.equal(await list().count(),30);assert.match(await text('zd-count'),/1\s*–\s*30 من 6000/);
    return text('zd-count');
  });
  await ui(77,'التنقل لثلاثين تالية من غير تكرار سند',async()=>{
    const rows=await headings();
    await tap('zd-next');assert.match(await text('zd-count'),/31\s*–\s*60 من 6000/);
    const next=await headings();assert.equal(new Set([...rows,...next].map(r=>r.match(/سند (\d+)/)[1])).size,60);
    await tap('zd-prev');return [rows[0],next[0]];
  });
  await ui(78,'الرحلات مرتبة من الأحدث إلى الأقدم مع اختيار معلن',async()=>{
    const dates=(await headings()).map(t=>t.match(/\d{4}-\d\d-\d\d/)[0]);assert.deepEqual(dates,[...dates].sort().reverse());
    assert.equal(await id('zd-sort').inputValue(),'newest');assert(await id('zd-sort').getAttribute('aria-label'));
    return {first:dates[0],preview:await p.shot('trips-360')};
  });
  await ui('ARCH-ORDER','التحقق من ترتيب كل صفحة وكل حدّ بين صفحتين في 6000 رحلة',async()=>{
    const summary=await p.evaluate(()=>{
      const button=document.getElementById('zd-next');let dates=[],records=[];
      for(let i=0;i<200;i++){
        for(const el of document.querySelectorAll('#zd-list summary small')){
          dates.push(el.textContent.match(/\d{4}-\d\d-\d\d/)[0]);records.push(el.textContent.match(/سند (\d+)/)[1]);
        }
        if(button.disabled)break;button.click();
      }
      return [records.length,new Set(records).size,dates[0],dates.at(-1),dates.filter((d,i)=>i&&d>dates[i-1]).length];
    });
    await tab('trips').tap();assert.deepEqual(summary,[6000,6000,'2026-12-17','2026-10-19',0]);return summary;
  });
  await ui('ARCH-ASC','خيار الأقدم وإعادة الفرز',async()=>{
    assert.equal(await id('zd-sort').count(),1);await id('zd-sort').selectOption('oldest');
    assert.match((await headings())[0],/2026-10-19/);
    await id('zd-sort').selectOption('newest');assert.match((await headings())[0],/2026-12-17/);
  });
  for(const [k,s] of [[79,'00071'],[80,'٠٠٠٧١'],[81,' 00071 ']])await ui(k,'البحث عن السند مع حفظ أصفاره «'+s+'»',async()=>{
    assert.equal(await query(s),1);const [r]=await headings();assert.match(r,/1234.*00071/);return r;
  });
  // Count each directed pair in the independent XLSX check. An unordered token
  // query still finds both directions, which made the old 2000-row check pass.
  for(const [k,q,expected] of [[82,'القصيم إلى حائل','القصيم إلى حائل'],['ARCH-REV','حائل إلى القصيم','حائل إلى القصيم']]){
    await ui(k,'اتجاه واحد «'+q+'» دون عكسه',async()=>{
      const n=await query(q);
      const bad=await p.evaluate(expected=>{
        const btn=document.getElementById('zd-next');let wrong=0;
        for(let i=0;i<200;i++){
          wrong+=[...document.querySelectorAll('#zd-list summary')].filter(el=>!el.textContent.startsWith(expected)).length;
          if(btn.disabled)break;btn.click();
        }
        return wrong;
      },expected);
      assert.deepEqual([n,bad],[1000,0]);return {n,bad};
    });
  }
  await ui('ARCH-PAIR','الكلمتان بلا اتجاه تعرضان المسارين',async()=>assert.equal(await query('القصيم حائل'),2000));
  for(const [k,s,n,re] of [[83,'سالم نادر التدريبي',20,/سالم نادر/],[84,'2026-11-01',101,/2026-11-01/],
    [85,'2026-10-31',102,/2026-10-31/],[86,'2026-10-18',0],[87,'QA-NOT-PRESENT',0]]){
    await ui(k,'مرشح السجل «'+s+'»',async()=>{
      assert.equal(await query(s),n);if(re)assert.match((await headings())[0],re);else assert.match(await text('zd-list'),/لا توجد سجلات مطابقة/);return n;
    });
  }
  await ui(88,'تصفية رقم المسودة مع حالة معتمدة',async()=>{await query('00071');assert.equal(await category('معتمدة'),0)});
  await ui(89,'المسودة نفسها في مرشح المسودات',async()=>assert.equal(await category('مسودة'),1));
  await ui(90,'عداد المعتمدة ثم جميع الحالات',async()=>{
    const states=[await query(''),await category('معتمدة'),await category('')];assert.deepEqual(states,[44,5956,6000]);return states;
  });
  await ui(91,'تفاصيل مسودة 00071 والكمية والمبلغ',async()=>{
    await query('00071');await list().first().locator('summary').tap();const s=await text('zd-list');
    assert.match(s,/24 طن.*1876\.8/s);assert.match(s,/بانتظار مراجعة/);return s;
  });
  await ui(92,'سند تشغيلي دون إيصال ودون مقارنة غير مثبتة',async()=>{
    await id('zd-list').getByText('فتح السند في التشغيل').tap();await id('dheeban-result-stage').waitFor();
    const s=await text('dheeban-result-stage');assert.match(s,/00071/);assert.match(s,/96/);assert.match(s,/لا.*(?:إيصال|دفع|مقارنة)|غير مثبت/);return s.slice(0,400);
  });
  await p.close();

  async function demo(){
    p=await open({demo:true});await id('z-demo-trips').waitFor({timeout:14000});
  }
  const audit=async()=>{
    await id('dheeban-result-stage').waitFor();
    const s=await text('dheeban-result-stage');
    for(const re of [/00073/,/240/,/144/,/PRO-TRN-1/])assert.match(s,re);return s.slice(0,450);
  };
  await demo();
  await ui(93,'ربط سند 00073 بفارق 240 ريالًا و144 لترًا ومطالبته',async()=>{
    await tap('z-demo-audit');return audit();
  });
  await p.close();await demo();
  const selected=()=>p.locator('#zo-detail h3 bdi').textContent();
  await ui(94,'اختيار مركبة 1235 من قائمة الخريطة',async()=>{
    await tap('z-demo-map');await id('zo-find').fill('1235');await p.locator('#zo-list [data-zo-row]').first().tap();
    const s=await text('zo-detail');assert.equal(await selected(),'1235');
    assert.match(s,/76\s*كم\/س/);assert.match(s,/\d{2}\.\d{5}, \d{2}\.\d{5}/);return s.slice(0,180);
  });
  await ui(95,'تحديث الخريطة يغير وقت الرصد مع ثبات اللوحة',async()=>{
    const stamp=()=>p.locator('#zo-map .zm-clock b').first().textContent(),before=await stamp();
    await p.clock.setFixedTime(new Date('2026-12-17T09:00:05Z'));await tap('zo-map-refresh');
    const after=await stamp();assert.notEqual(after,before);assert.equal(await selected(),'1235');return [before,after];
  });
  await ui(96,'عدم إظهار مركبة خاطئة عند عدم العثور على اللوحة',async()=>{
    await id('zo-find').fill('999999');assert.match(await text('zo-detail'),/لا توجد مركبة/);assert.equal(await p.locator('#zo-map g[data-zo-point]').count(),0);
  });
  await ui(97,'تحديد لوحة عربية ١٢٣٥',async()=>{
    await id('zo-find').fill('١٢٣٥');assert.equal(await selected(),'1235');
  });
  await ui(98,'دمج اللوحة مع حالة الحركة والتوقف',async()=>{
    await id('zo-filter').selectOption('parked');assert.match(await text('zo-detail'),/لا توجد مركبة/);
    await id('zo-filter').selectOption('moving');assert.equal(await selected(),'1235');
  });
  await p.close();await demo();
  await ui(99,'ربط الاختصار بصاحب الهبوط 1234 والكمية 32 لترًا',async()=>{
    await tap('z-demo-diesel');await id('zo-detail').waitFor();
    const s=await text('zo-detail');
    assert.equal(await selected(),'1234');assert.match(s,/هبوط أثناء الوقوف\s*32\s*لتر/);
    assert.equal(await id('zo-find').inputValue(),'1234');
    await id('zo-detail').evaluate(e=>{e.scrollIntoView({block:'start',behavior:'instant'});window.scrollBy({top:-72,behavior:'instant'})});return {preview:await p.shot('diesel-360'),text:s.slice(0,370)};
  });
  await p.close();
  const readRoute=async()=>{
    await id('zd-archive').waitFor({timeout:3000});
    const summaries=await headings();
    assert.equal(await count(),1);assert.match(summaries[0],/^القصيم إلى حائل1234 .*2026-12-17.*00071/);
    return {search:await id('zd-search').inputValue(),result:summaries[0]};
  };
  for(const [mode,q,read] of [['typed',routeQuery,readRoute],['typed',auditQuery,audit],['simulated-ASR',routeQuery,readRoute],['simulated-ASR',auditQuery,audit]]){
    const trip=q===routeQuery;
    await ui('AR-'+mode+'-'+(trip?'trip':'invoice'),q,async()=>{
      const speech=mode!=='typed';
      p=await open({demo:true,init:speech?async page=>page.addInitScript(()=>{
        window.confirm=msg=>/بدء الاستماع/.test(msg);
        window.SpeechRecognition=window.webkitSpeechRecognition=class{
          start(){window.qaRecognition=this;this.onstart?.()}
          stop(){}abort(){}
        };
      }):undefined});
      try{
        await id('z-demo-trips').waitFor({timeout:14000});
        if(speech){
          await tap('dheeban-emblem-wrap');await p.waitForFunction(()=>window.qaRecognition);
          const lang=await p.evaluate(transcript=>{
            const r=window.qaRecognition;
            r.onresult({resultIndex:0,results:[Object.assign([{transcript}],{isFinal:true})]});r.onend();
            return r.lang;
          },q);assert.equal(lang,'ar-SA');
        }else{
          await tap('btn-mic-tilt-to-text');await id('dheeban-text-in').fill(q);await tap('btn-dheeban-send');
        }
        const result=await read();assert.deepEqual(p.errors,[]);
        const preview=await p.shot((trip?'route-':'invoice-')+mode);
        return {result,preview};
      }finally{await p.close()}
    },mode);
  }
};
