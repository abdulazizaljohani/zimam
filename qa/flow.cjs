const {chromium}=require('playwright'),fs=require('node:fs'),assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH || (fs.existsSync('/usr/bin/chromium')?'/usr/bin/chromium':undefined),headless:true});
 try{
   const page=await browser.newPage({viewport:{width:390,height:844},timezoneId:'Asia/Riyadh',serviceWorkers:'block'});
   // No speech or app internals are replaced. Drive the shipped buttons and input.
   const errors=[];
   page.on('pageerror',err=>errors.push(err.message));
   await page.route('**/*',r=>r.request().isNavigationRequest()?r.fulfill({body:fs.readFileSync(process.argv[2]||'index.html'),contentType:'text/html; charset=utf-8'}):r.abort());
   page.setDefaultTimeout(5000);
   await page.goto('https://zimam.test/zimam/?v=9.0&ota=6ba90632');
   assert.equal(await page.locator('meta[name=version]').getAttribute('content'),'21.2.0');
   for(const width of [320,360,390,430,768,1280]){
     await page.setViewportSize({width,height:844});
     await page.waitForTimeout(240);
     console.log(width,await page.evaluate(()=>[document.documentElement.scrollWidth, document.querySelector('#dheeban-emblem-wrap').getBoundingClientRect().width]));
     assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width);
     assert(await page.locator('#dheeban-emblem-wrap').isVisible());
   }
   await page.setViewportSize({width:390,height:844});
   await page.locator('#voice-guide-btn').click();
   await page.locator('#voice-guide').waitFor();
   await page.locator('#voice-guide button').click();
   await page.getByText('إنهاء التجربة',{exact:true}).click();
   const say=async s=>{
    await page.locator('#dheeban-text-in').fill(s);
    await page.locator('#btn-dheeban-send').click();
   };
   await say('أضف موظف اسمه عمر طارق');
   await page.locator('#voice-action-review button').first().click();
   await page.getByText('تراجع عن التعديل',{exact:true}).click();
   assert.equal(await page.evaluate(()=>window.__ZIMAM_OS_V21__.getActiveDb().employees.length),0);
   await say('أضف سائق اسمه عمر طارق');
   await page.locator('#voice-action-review button').first().click();
   await say('عدّل راتب عمر طارق إلى ٣٬٥٠٠٫٧٥ ريال');
   await page.locator('[data-awn-confirm-edit]').click();
   assert.deepEqual(await page.evaluate(()=>{let db=window.__ZIMAM_OS_V21__.getActiveDb();return [db.employees[0].baseSalary,db.drivers[0].basicSalary]}),[3500.75,3500.75]);
   await say('جهز سلفة لعمر طارق ثلاث مية ريال');
   console.log('advance',await page.locator('#z21local').textContent());
   await say('انقلها للنموذج');
   console.log('fields',await page.locator('#v10-pv-drv').inputValue(),await page.locator('#v10-pv-amt').inputValue());
   console.log('errors',errors);
   assert.deepEqual(errors,[]);
   assert.equal(await page.locator('#v10-pv-amt').inputValue(),'300');
   assert.equal(await page.locator('#v10-pv-drv').inputValue(),'عمر طارق');
   assert.equal(await page.evaluate(()=>window.__ZIMAM_OS_V21__.getActiveDb().driverAdvances.length),0);
   console.log('PASS six widths, guide, sample, add, undo, salary and draft.');
 }finally{await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
