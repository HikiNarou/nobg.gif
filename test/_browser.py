"""Shared helpers for the browser tests (Playwright + Chrome).

- Chrome: CHROME_PATH, else google-chrome / chromium on PATH, else Playwright's own Chromium.
- The mediabunny module the app loads from cdn.jsdelivr.net is served from node_modules
  (run `npm install` first), so the tests work offline. Google Fonts requests get an empty reply.
"""
import os, shutil, pathlib, sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = ROOT / 'test' / 'out'
OUT.mkdir(parents=True, exist_ok=True)
MB_FILE = ROOT / 'node_modules' / 'mediabunny' / 'dist' / 'bundles' / 'mediabunny.min.mjs'
PAGE = (ROOT / 'dist' / 'index.html').as_uri()


def chrome_path():
    p = os.environ.get('CHROME_PATH')
    if p:
        return p
    for name in ('google-chrome', 'google-chrome-stable', 'chrome', 'chromium', 'chromium-browser', 'msedge'):
        found = shutil.which(name)
        if found:
            return found
    return None


async def launch(p):
    exe = chrome_path()
    args = ['--no-sandbox']
    if exe:
        return await p.chromium.launch(executable_path=exe, args=args)
    return await p.chromium.launch(args=args)


async def install_routes(page):
    if not MB_FILE.exists():
        sys.exit('mediabunny tidak ditemukan: jalankan `npm install` di folder proyek terlebih dahulu.')
    mb = MB_FILE.read_bytes()

    async def route(r):
        u = r.request.url
        if 'mediabunny' in u:
            await r.fulfill(body=mb, content_type='text/javascript', headers={'access-control-allow-origin': '*'})
        elif u.startswith('file://') or u.startswith('blob:') or u.startswith('data:'):
            await r.continue_()
        else:
            await r.fulfill(body='', content_type='text/css')

    await page.route('**/*', route)


READY = "document.querySelector('#pill').textContent.startsWith('Siap')"
