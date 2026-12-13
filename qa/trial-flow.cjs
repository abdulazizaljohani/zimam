'use strict';
// node qa/trial-flow.cjs [index.html] [optional screenshot directory]
// Follow the original controls using typed commands, without exposing application state.
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

(async () => {
  const html = fs.readFileSync(process.argv[2] || 'index.html');
  const output = process.argv[3];
  if (output) fs.mkdirSync(output, { recursive: true });
  const url = 'https://zimam.test/zimam/?v=9.0&ota=6ba90632';
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || (fs.existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined),
    headless: true
  });
  try {
    const page = await browser.newPage({
      viewport: { width: 360, height: 844 }, locale: 'ar-SA', timezoneId: 'Asia/Riyadh', serviceWorkers: 'block'
    });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/*', route => route.request().isNavigationRequest() && route.request().url() === url
      ? route.fulfill({ body: html, contentType: 'text/html; charset=utf-8' }) : route.abort());
    page.setDefaultTimeout(6000);
    await page.goto(url);
    const card = page.locator('#z21local');
    const input = page.locator('#dheeban-text-in');
    const send = page.locator('#btn-dheeban-send');
    const action = name => page.locator('#z21links').getByRole('button', { name, exact: true });
    const digits = s => s.replace(/[٠-٩۰-۹]/g,c => String(c.charCodeAt(0) & 15)).replace(/[٬,]/g,'').replace(/٫/g,'.');
    async function row(label, expected) {
      const target = card.getByText(label, {exact:true}).locator('xpath=following-sibling::strong');
      const shown = digits(await target.innerText());
      assert.match(shown, expected, label + ' · ' + shown);
    }
    async function check(stage) {
      await input.waitFor();
      assert(await input.isEditable());
      assert(await send.isVisible());
      const fit = await page.evaluate(() => {
        const selectors = '#dheeban-text-in,#btn-dheeban-send,#z21local,#z21links button,#voice-guide';
        const bad = [...document.querySelectorAll(selectors)].filter(el => el.getClientRects().length).filter(el => {
          const box = el.getBoundingClientRect();
          return box.left < -0.5 || box.right > innerWidth + 0.5 || box.width <= 0;
        }).map(el => el.id || el.innerText);
        return { width: document.documentElement.scrollWidth, bad };
      });
      if (output) await page.screenshot({ path: path.join(output, stage + '.png'), animations: 'disabled' });
      assert.deepEqual(fit, {width:360, bad:[]}, stage + ' · ' + JSON.stringify(fit));
      assert.deepEqual(errors, []);
      console.log('PASS', stage);
    }
    async function submit(command, enter = false) {
      await input.fill(command);
      assert.equal(await input.inputValue(), command);
      if (enter) await input.press('Enter');
      else await send.click();
      assert.equal(await input.inputValue(), '');
    }
    async function initial(stage) {
      await action('إنهاء التجربة').waitFor();
      await row('تعبئات الديزل', /^1$/);
      await row('راتب سالم', /^3500\.00(?:\s|$)/);
      await check(stage);
    }
    await page.locator('#voice-guide-btn').click();
    await page.locator('#voice-guide').waitFor();
    await check('01-guide');
    await page.locator('#voice-guide button').click();
    await initial('02-trial');
    await submit('سجل ديزل ١٠٫٥ لتر');
    await card.getByText('ما لوحة الشاحنة؟', {exact:true}).waitFor();
    await row('الكمية', /^10\.5 لتر$/);
    assert.equal(await action('أكّد التنفيذ').count(), 0);
    await check('03-follow-up');
    await submit('للشاحنة ١٢٣٤', true);
    await action('أكّد التنفيذ').waitFor();
    await row('الشاحنة', /^1234$/);
    await row('الكمية', /^10\.5 لتر$/);
    await row('سعر اللتر', /^1\.79 ريال$/);
    await row('المبلغ', /^18\.80(?:\s|$)/);
    await check('04-fuel-review');
    await action('أكّد التنفيذ').click();
    await row('تعبئات الديزل', /^2$/);
    await row('المبلغ', /^18\.80(?:\s|$)/);
    assert.equal(await action('أكّد التنفيذ').count(), 0);
    await check('05-fuel-confirmed');
    await submit('عدل راتب سالم إلى ٤٥٠٠');
    await action('أكّد التعديل').waitFor();
    await row('الموظف', /^سالم$/);
    await row('الراتب السابق', /^3500\.00 ريال$/);
    await row('الراتب الجديد', /^4500\.00 ريال$/);
    await check('06-salary-review');
    await action('أكّد التعديل').click();
    await card.getByText('تغيّر الراتب في التجربة فقط', {exact:true}).waitFor();
    await row('راتب سالم', /^4500\.00 ريال$/);
    await check('07-salary-confirmed');
    await action('تراجع عن التعديل').click();
    await row('راتب سالم', /^3500\.00(?:\s|$)/);
    await check('08-undo');
    await action('إنهاء التجربة').click();
    await card.waitFor({state:'hidden'});
    await submit('جرب بيانات وهمية', true);
    await initial('09-reopened');
    console.log('PASS isolated trial using the original composer at 360px');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
