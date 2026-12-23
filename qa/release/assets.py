"""Inventory the static Pages release. Run in the repository root.
Use --archive for an unextracted github-pages artifact or --site for anonymous
GET verification of only the public app's own release files.
"""
import argparse
import base64
import hashlib
import io
import json
from pathlib import Path
import re
from subprocess import check_output
import tarfile
from urllib.request import build_opener, HTTPRedirectHandler, Request
import zipfile

SITE = 'https://abdulazizaljohani.github.io/zimam/'
TOOLS = ['tools/' + name for name in (
    'index.html', 'lab.css', 'zimam.svg', 'numbers.mjs', 'import.mjs', 'money.mjs', 'scan.mjs',
    'diesel/index.html', 'diesel/diesel.css', 'diesel/model.mjs', 'diesel/view.mjs',
    'driver/index.html', 'driver/driver.css', 'driver/driver.mjs', 'driver/interpret.mjs',
    'driver/labels.mjs', 'driver/photo.mjs')]
PDF = ['vendor/pdfjs/LICENSE', 'vendor/pdfjs/pdf.min.mjs', 'vendor/pdfjs/pdf.worker.min.mjs']
HELP = ['help/index.html', 'help/help.mjs', 'help/guide-data.json']
RUNTIME = ['index.html', 'manifest.json', 'zimam.svg'] + PDF + TOOLS + HELP
EXPECTED = {prefix + name for name in RUNTIME for prefix in ['', 'docs/']}
# GitHub's legacy Pages builder adds this stylesheet even though neither
# entry point loads it. Pinned to the inspected build 50195436245. A theme
# change must be reviewed, just like any new file in the static artifact.
STYLE = 'assets/css/style.css'
STYLE_SHA = '38ec41b2a4c4765872f17ff3b131f560da97704113ee4f7dc884a643c8628fca'
BUILT = EXPECTED | {STYLE}
# Existing inert bridge templates are text/plain. Check their decoded digests
# against the release before this change, ddcc0d9. Never print their contents.
TEMPLATES = {
    'gs': 'afb1f6bee3dc64f301c0a405e16f1c4bf3be7111c58139d4f59a482569da1fc0',
    'cf': '78a8ceb23a074f4578a659867e97eabd5d1fe67f2f9bd2d0891fbcf2155ac27d',
    'us': '46d01f89967152dab3ecad205286f74ae4f80c4a19584ba8f05cde953dc5b33e',
}
RULES = {
    'key': rb'(?:sk-(?:proj-|ant-)?|AIza|ghp_|github_pat_|zp1_|AKIA|ASIA|xox[baprs]-)[\w-]{16,}',
    'pem': rb'-----BEGIN [A-Z0-9 ]*PRIVATE KEY',
    'literal': rb'''(?ix)(?:password|api_?key|api-key|accessToken|token|client_secret)\s*[:=]\s*["'][a-z0-9_.-]{6,}["']''',
    'mail': rb'(?i)[\w.+-]+@[\w.-]+\.[a-z]{2,}',
    'phone': rb'(?<!\w)(?:\+?966|0)5[0-9]{8}(?!\w)',
    'inline image': rb'data:image/[^,]{1,40};base64,[A-Za-z0-9+/]{64}',
    'credential in URL': rb'https?://[^\s/"\x27<>]+:[^/\s"\x27<>]+@',
}


def check(ok, why):
    if not ok:
        raise ValueError(why)


def sha(data):
    return hashlib.sha256(data).hexdigest()


def scan(label, raw):
    for kind, pattern in RULES.items():
        check(not re.search(pattern, raw), f'{label} flagged by {kind} check')


def checkout():
    # Fail closed on a new public file, changed build rules or any symlink.
    cfg = Path('_config.yml').read_text().splitlines()
    rules = [line for line in cfg if line and not line.startswith('#')]
    check(rules[0] == 'exclude:' and all(x.startswith('  - ') for x in rules[1:]), 'review Pages rules')
    exclusions = {x[4:] for x in rules[1:]}
    tracked = check_output(['git', 'ls-files', '-z']).decode().strip('\0').split('\0')
    public = {k for k in tracked if k not in ['_config.yml', '.gitignore']
              and not any(k == x or k.startswith(x + '/') for x in exclusions)}
    check(public == EXPECTED, 'unexpected files or missing release assets')
    check(all(not Path(k).is_symlink() for k in public), 'link in site')
    local = {k: Path(k).read_bytes() for k in sorted(public)}
    for asset in RUNTIME:
        check(local[asset] == local['docs/' + asset], 'docs differs from '+asset)
    reference = Path('vendor/pdfjs/README.md').read_text()
    for asset in PDF:
        check(sha(local[asset]) in reference, 'unexpected PDF library '+asset)
    for asset in RUNTIME[:3] + TOOLS + HELP:
        scan(asset, local[asset])
    for asset in TOOLS:
        body = local[asset]
        check(not re.search(rb'(?i)https?://(?!www.w3.org/)|\b(fetch|sendbeacon|XMLHttpRequest|websocket|localstorage|sessionstorage|indexeddb)\b', body),
              'unexpected service or storage in '+asset)
        if asset.endswith('.html'):
            check(all(rule in body for rule in [b"connect-src 'none'", b"form-action 'none'", b"object-src 'none'", b"script-src 'self'"]),
                  'tool CSP missing '+asset)
    for asset in HELP:
        body = local[asset]
        check(not re.search(rb'(?i)https?://(?!www.w3.org/)|\b(sendbeacon|XMLHttpRequest|websocket|localstorage|sessionstorage|indexeddb)\b', body),
              'unexpected service or storage in '+asset)
        if asset.endswith('.html'):
            check(all(rule in body for rule in [b"connect-src 'self'", b"form-action 'none'", b"object-src 'none'", b"script-src 'self'"]),
                  'help CSP missing '+asset)
        if asset.endswith('.mjs'):
            calls = re.findall(rb'\bfetch\s*\(([^)]+)\)', body)
            check(calls == [b"'./guide-data.json', { cache: 'no-store' }"], 'unexpected guide request')
        check(not re.search(rb'(?i)AGENTS\.md|PROJECT_API|/api/project|project-api\.cjs', body),
              'non-release reference in '+asset)
    guide = json.loads(local['help/guide-data.json'])
    check(guide['mode'] == 'static_public_guide_only' and guide['liveApi'] is False and
          guide['usesCompanyData'] is False, 'unexpected guide mode')
    check(len(guide['entries']) == len({row['id'] for row in guide['entries']}) == 8, 'guide cards')
    for row in guide['entries']:
        check(row['source'] == 'README.ar.md' and row['source'] in row['citation'], 'guide source')
    check(local['tools/zimam.svg'] == local['zimam.svg'], 'tool brand changed')
    html = local['index.html']
    matches = re.findall(rb'<script type="text/plain" id="zimam-embedded-addon-(\w+)">([A-Za-z0-9+/=]+)</script>', html)
    check(len(matches) == len(TEMPLATES), 'template inventory')
    for code, encoded in matches:
        template = base64.b64decode(encoded, validate=True)
        check(sha(template) == TEMPLATES[code.decode()], 'embedded template changed')
        scan(code.decode(), template)
    check(sorted(re.findall(rb'[a-zA-Z0-9+/]{300,}={0,2}', html)) ==
          sorted(data for _, data in matches), 'unknown embedded binary')
    check(b'22-assistant-local' in html and b'__ZIMAM_PUBLIC__' in html, 'missing public guard')
    check(not re.search(rb'<input[^>]+type="password"[^>]+value="[^"]+', html), 'prefilled secret')
    return local


def archive(filename):
    # Do not extract the artifact, follow links, or run anything found inside.
    with zipfile.ZipFile(filename) as bundle:
        members = bundle.infolist()
        check(len(members) == 1 and members[0].filename.endswith('.tar') and
              members[0].file_size < 25_000_000, 'unexpected GitHub archive format')
        raw = bundle.read(members[0])
    data = {}
    with tarfile.open(fileobj=io.BytesIO(raw), mode='r:') as site:
        for item in site:
            if item.isdir():
                continue
            name = item.name.removeprefix('./')
            check(item.isfile() and name in BUILT and name not in data and item.size < 6_000_000,
                  'unexpected archive entry')
            data[name] = site.extractfile(item).read()
    return data


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def live(local):
    opener = build_opener(NoRedirect())
    data = {}
    for k in sorted(BUILT):
        url = SITE + k + '?release=' + sha(local['index.html'])[:16]
        with opener.open(Request(url, headers={'Accept-Encoding': 'identity'}), timeout=50) as response:
            check(response.status == 200 and response.url == url, 'GET '+k)
            if k.endswith('.mjs'):
                check('javascript' in response.headers.get_content_type(), 'module content type '+k)
            if k == STYLE:
                check(response.headers.get_content_type() == 'text/css', 'wrong theme type')
            limit = 100_000 if k == STYLE else len(local[k])
            data[k] = response.read(limit + 1)
    return data


def verify_build(candidate, observed):
    check(set(observed) == BUILT, 'incomplete or unexpected release')
    for filename, content in candidate.items():
        check(observed[filename] == content, 'content mismatch '+filename)
    style = observed[STYLE]
    check(sha(style) == STYLE_SHA, 'unreviewed Pages stylesheet')
    scan(STYLE, style)
    check(not re.search(rb'(?i)@import|url\s*\(', style), 'remote resource in Pages stylesheet')


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    source = parser.add_mutually_exclusive_group()
    source.add_argument('--archive', type=Path)
    source.add_argument('--site', action='store_true')
    options = parser.parse_args()
    candidate = checkout()
    observed = archive(options.archive) if options.archive else live(candidate) if options.site else candidate
    if options.archive or options.site:
        verify_build(candidate, observed)
    print(json.dumps({
        'scope': 'GitHub Pages artifact' if options.archive else SITE if options.site else 'tracked site inputs',
        'files': {k: sha(v) for k, v in observed.items()},
        'templatesMatchPreviousRelease': True,
        'indicatorsChecked': list(RULES),
    }, indent=2))
