"""Check static help from the Pages home. Run from repository root.
Default: isolated Chromium and synthetic controls. --live: anonymous GETs only,
no test replacements. Store reports and screenshots outside this checkout.
"""
import argparse
import json
import os
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import sync_playwright

from assets import SITE, check, checkout, sha

SAVED = '?v=9.0&ota=6ba90632'
DATA = 'help/guide-data.json'
CASES = json.loads(Path(__file__).with_name('help-cases.json').read_text())
MATRIX = [case for group in CASES['matrix'].values() for case in group]
CONTROL = dict(id='linked', title='بيانات تدريبية فقط', keywords='', source='README.ar.md',
               citation='سجل اختباري 1', answer='مبلغ 240.00 ر.س للوحة 1234 في الرحلة 00073 (سجل تدريب اصطناعي).')
TYPES = {'.html': 'text/html; charset=utf-8', '.mjs': 'text/javascript',
         '.json': 'application/json', '.svg': 'image/svg+xml', '.css': 'text/css'}
PROBE = 'https://api.github.com/repos/abdulazizaljohani/zimam/commits?per_page=1'
PATHS = {'index.html', 'manifest.json', 'zimam.svg', 'tools/zimam.svg', 'tools/lab.css',
         'help/index.html', 'help/help.mjs', DATA}
SIZES = [(320, 800), (360, 800), (390, 844)]


def inspect(page, entries, controls, out):
    cases = CASES['singleRecord'] if controls else MATRIX
    results = []
    field = page.locator('#help-q')
    for key, question, expected in cases:
        if key.startswith('shortcut-'):
            page.locator('[data-q]').nth(int(key.split('-')[1])).tap()
        else:
            field.fill(question)
        value, status, cards, overflow = page.evaluate("""() => [
          document.querySelector('#help-q').value,
          document.querySelector('#help-status').innerText,
          Array.from(document.querySelectorAll('#help-results article'), a =>
              ['h3','p','small','.badge'].map(s=>a.querySelector(s).innerText)),
          document.documentElement.scrollWidth > innerWidth ||
              [...document.querySelectorAll('article *')].some(e=>e.clientWidth && e.scrollWidth>e.clientWidth+2)
        ]""")
        check(question == value and not overflow, 'input or bounds '+key)
        ids = []
        for title, body, cite, source in cards:
            entry = next((e for e in entries if title == e['title'] and body == e['answer']
                          and e['citation'] in cite and e['source'] == source), None)
            check(entry is not None, 'unsourced card '+key)
            ids.append(entry['id'])
        passed = not ids if expected == 'no-result' else ids[:1] == [expected]
        if expected == 'no-result':
            passed &= 'غير موجود' in status and not any(c.isdigit() for c in status)
        if key in CASES['focus'] and expected == 'no-result':
            reason, *fields = CASES['focus'][key]
            passed &= reason in status and all(f in status for f in (fields[0] if fields else []))
        # The plate is only in the diesel example. The same question must pass
        # in linked1, which puts all three values into one synthetic record.
        if key == 'amount-plate-before':
            passed &= 'غير مثبت في السجل نفسه' in status and not ids
        if expected == 'trip-00073':
            passed &= bool(cards) and '٢٤٠ ريالًا قبل الضريبة' in cards[0][1]
        if key in ('amount-plate-before', 'linked1', 'r1j-correct-sar', 'r1j-missing-both'):
            field.evaluate("el => el.scrollIntoView({block:'center'})")
            page.screenshot(path=str(out / (key+'.png')), animations='disabled')
        results.append(dict(case=key, expected=expected, ids=ids, status=status, passed=passed))
    return results


def journey(browser, files, out, width, height, suffix, *, live=False, controls=False,
            base=SITE, transport=None):
    check(not live or (base == SITE and transport is None and not controls), 'live must be direct')
    out.mkdir(parents=True, exist_ok=True)
    ctx = browser.new_context(viewport=dict(width=width, height=height), locale='ar-SA',
                              timezone_id='Asia/Riyadh', has_touch=True, is_mobile=True,
                              service_workers='block', permissions=[], accept_downloads=False)
    page = ctx.new_page()
    page.set_default_timeout(24000)
    errors, reads, probes = [], [], []
    report = dict(base=base, suffix=suffix, width=width, height=height, live=live, controls=controls,
                  errors=errors, reads=reads, versionChecksBlocked=probes, checks=[])
    entries = [CONTROL] if controls else json.loads(files[DATA])['entries']

    def allow(route):
        req = route.request
        url = req.url
        if url == PROBE and '/help/' not in page.url and req.method == 'GET':
            probes.append('blocked')
            return route.abort()
        path = urlsplit(url).path.removeprefix(urlsplit(base).path)
        if path.endswith('/') or not path:
            path += 'index.html'
        if (not url.startswith(base) or req.method != 'GET' or req.post_data or
                path not in PATHS or req.redirected_from or
                set(req.all_headers()) & {'cookie', 'authorization', 'x-api-key'}):
            errors.append('unapproved '+req.resource_type)
            return route.abort()
        reads.append(path)
        if live:
            return route.continue_()
        if transport:
            return transport(route, path)
        body = json.dumps({'entries': entries}).encode() if controls and path == DATA else files[path]
        return route.fulfill(body=body, content_type=TYPES[Path(path).suffix])

    ctx.route('**/*', allow)
    ctx.route_web_socket('**/*', lambda ws: (errors.append('socket'), ws.close()))
    ctx.on('page', lambda _: errors.append('unexpected window'))
    page.on('pageerror', lambda e: errors.append(e.name))
    page.on('response', lambda r: errors.append('http '+str(r.status)) if r.status != 200 else None)
    ctx.add_init_script("""if (location.pathname.endsWith('/help/')) {
      window.reads = [];
      for (const key of ['localStorage','sessionStorage','indexedDB']) {
        const desc = Object.getOwnPropertyDescriptor(window,key);
        if (!desc?.get || !desc.configurable) throw new Error('missing observer');
        Object.defineProperty(window,key,{get(){window.reads.push(key);return desc.get.call(window)}});
      }
    }""")

    def layout():
        return page.evaluate("""width=>isSecureContext && document.dir==='rtl' &&
          innerWidth===document.documentElement.scrollWidth && innerWidth===width""", width)

    def activate(el):
        if width == 320:
            el.focus()
            page.keyboard.press('Enter')
        else:
            el.tap()

    try:
        start = base+suffix
        response = page.goto(start, wait_until='domcontentloaded', timeout=45000)
        check(response.url == start and response.status == 200 and response.body() == files['index.html'],
              'home not identical')
        report['sha256'] = sha(response.body())
        link = page.locator('#zm-help-link')
        link.wait_for(state='visible')
        check(layout() and page.evaluate('!window.__ZIMAM_TRAINING__'), 'home')
        if base == SITE:
            check(page.evaluate('window.__ZIMAM_PUBLIC__ === true'), 'Pages guard')
        page.screenshot(path=str(out/'home.png'), animations='disabled')
        with page.expect_response(base+DATA) as data_response:
            with page.expect_response(base+'help/help.mjs') as module:
                with page.expect_response(base+'help/') as help_page:
                    activate(link)
        page.wait_for_url(base+'help/')
        page.locator('#help-results article').first.wait_for()
        check(help_page.value.body() == files['help/index.html'] and
              module.value.body() == files['help/help.mjs'], 'wrong guide')
        if not controls:
            check(data_response.value.body() == files[DATA], 'wrong data')
        check(layout() and page.evaluate("document.referrer===''"), 'guide layout or referral')
        n = len(reads)
        report['checks'] = inspect(page, entries, controls, out)
        check(len(reads) == n and page.evaluate('window.reads') == [], 'search left the local guide')
        activate(page.locator('a.stamp'))
        page.wait_for_url(base)
        link.wait_for(state='visible')
        check(layout() and page.evaluate('!window.__ZIMAM_TRAINING__'), 'return')
        check(not errors, str(errors))
        report['complete'] = True
    finally:
        ctx.close()
        (out/'report.json').write_text(json.dumps(report, ensure_ascii=False, indent=2))
    fails = [c['case'] for c in report['checks'] if not c['passed']]
    print(width, 'control' if controls else ('live' if live else 'preview'),
          len(report['checks'])-len(fails), '/', len(report['checks']), 'failures', fails, flush=True)
    return fails


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('out', type=Path)
    parser.add_argument('--live', action='store_true')
    options = parser.parse_args()
    check(not options.out.resolve().is_relative_to(Path.cwd()), 'use a private output directory')
    files = checkout()
    check(len(MATRIX) == 244 and len(CASES['singleRecord']) == 30, 'incomplete matrix')
    check(next(c[1] for c in MATRIX if c[0] == 'amount-plate-before') ==
          CASES['singleRecord'][0][1], 'keep opposite controls paired')
    failures = []
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH'))
        for width, height in SIZES:
            suffix = {320: '?release='+sha(files['index.html'])[:16], 360: SAVED, 390: ''}[width]
            failures.extend(journey(browser, files, options.out/str(width), width, height, suffix,
                                    live=options.live))
            if not options.live:
                failures.extend(journey(browser, files, options.out/('linked-'+str(width)),
                                        width, height, SAVED, controls=True))
        browser.close()
    check(not failures, 'failed cases '+str(failures))


if __name__ == '__main__':
    main()
