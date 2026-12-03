"""Web Worker test of dist/index.html in Chrome (Playwright).

- Workers start and fill the preview.
- Output with workers is byte-identical to the main-thread path, also when settings and the brush
  change while frames are still being processed (stale worker results must be dropped).
- The page stays responsive while a large file is processed.
- Cancel stops a GIF export at once (its worker is terminated), also while frames are processed
  (busy workers are replaced), and the next export works.
- Workers blocked (CSP worker-src 'none', or no Worker at all): the main-thread path takes over.
Run after e2e.py (uses its fixtures in test/out).
"""
import asyncio, base64, sys, time
from playwright.async_api import async_playwright
from _browser import OUT, PAGE, READY, launch, install_routes

failures = []
def check(cond, msg):
    print(('ok   ' if cond else 'FAIL ') + msg)
    if not cond:
        failures.append(msg)

FETCH = """async () => { const m = document.querySelector('#result img'); const u = new Uint8Array(await (await fetch(m.src)).arrayBuffer());
  let s = ''; for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode.apply(null, u.subarray(i, i + 32768)); return btoa(s); }"""
# Longest gap between animation frames, i.e. how long the page was frozen at most.
GAPS_START = """() => { window.__gap = 0; window.__stop = false; let last = performance.now();
  const f = t => { window.__gap = Math.max(window.__gap, t - last); last = t; if (!window.__stop) requestAnimationFrame(f); }; requestAnimationFrame(f); }"""
GAPS_STOP = "() => { window.__stop = true; return Math.round(window.__gap); }"


async def open_page(b, init=None, url=PAGE):
    page = await b.new_page(viewport={'width': 1280, 'height': 900})
    errs, workers = [], []
    page.on('console', lambda m: errs.append(m.text) if m.type == 'error' else None)
    page.on('pageerror', lambda e: errs.append(f'pageerror: {e}'))
    page.on('worker', lambda w: workers.append(w))
    if init:
        await page.add_init_script(init)
    await install_routes(page)
    await page.goto(url)
    await page.wait_for_function(READY, timeout=60000)
    return page, errs, workers


async def load(page, f, wait=True):
    await page.set_input_files('#file', str(OUT / f))
    await page.wait_for_function(f"document.querySelector('#fileinfo').textContent.includes('{f}')" + (f' && {READY}' if wait else ''), timeout=300000)


async def export_gif(page):
    await page.check('input[name=fmt][value=gif]', force=True)
    await page.click('#go')
    await page.wait_for_function("!document.querySelector('#go').disabled && document.querySelector('#result .verify')", timeout=300000)
    ok = not await page.evaluate("document.querySelector('#result .verify').classList.contains('bad')")
    return ok, base64.b64decode(await page.evaluate(FETCH))


async def set_k(page, k, v):
    await page.evaluate(f"""() => {{ const e = document.querySelector('input[data-k={k}]'); e.value = {v};
      e.dispatchEvent(new Event('input', {{ bubbles: true }})); }}""")


async def busy_edits(page):
    """The same edits on every page, made right after a file is loaded, while frames are still processed."""
    for k, v in [('tol', 5), ('edge', 0), ('tol', 30), ('sharpen', 60)]:
        await set_k(page, k, v)
        await page.wait_for_timeout(60)
    await page.check('input[name=tool][value=remove]', force=True)
    box = await page.locator('#stage').bounding_box()
    await page.mouse.move(box['x'] + box['width'] * 0.2, box['y'] + box['height'] * 0.2); await page.mouse.down()
    await page.mouse.move(box['x'] + box['width'] * 0.5, box['y'] + box['height'] * 0.3, steps=6); await page.mouse.up()
    await page.check('input[name=tool][value=view]', force=True)
    await set_k(page, 'tol', 22)


async def run(page, f):
    """Sample export, then file f with busy_edits, export again. Returns both GIFs."""
    ok1, a = await export_gif(page)
    await load(page, f, wait=False)
    await busy_edits(page)
    await page.wait_for_timeout(200)
    await page.wait_for_function(READY, timeout=300000)
    ok2, c = await export_gif(page)
    return ok1 and ok2, a, c


async def big(page):
    """Longest freeze while big_pixels.gif is processed (decoding stays on the main thread, so it starts after that), then during a GIF export."""
    await load(page, 'big_pixels.gif', wait=False)
    await page.evaluate(GAPS_START)
    await page.wait_for_function(READY, timeout=300000)
    gap = await page.evaluate(GAPS_STOP)
    await page.evaluate(GAPS_START)
    t0 = time.perf_counter()
    ok, _ = await export_gif(page)
    print(f'     ekspor GIF big_pixels.gif: {time.perf_counter() - t0:.1f} dtk')
    check(ok, 'ekspor GIF big_pixels.gif lolos pemeriksaan ulang')
    return gap, await page.evaluate(GAPS_STOP)


async def main():
    async with async_playwright() as p:
        b = await launch(p)

        # main-thread reference
        ref, ref_errs, ref_workers = await open_page(b, 'window.Worker = undefined;')
        ok, ref_a, ref_c = await run(ref, 'video_like.gif')
        check(ok and not ref_workers, f'tanpa Worker: jalur thread utama tetap jalan, ekspor lolos pemeriksaan ({len(ref_a)} B, {len(ref_c)} B)')
        ref_gap, ref_enc_gap = await big(ref)
        await ref.close()

        page, errs, workers = await open_page(b)
        n0 = len(workers)
        check(n0 >= 1, f'{n0} worker dibuat dari Blob saat halaman dibuka')
        ok, a, c = await run(page, 'video_like.gif')
        check(ok, 'ekspor GIF dengan worker lolos pemeriksaan ulang')
        check(a == ref_a, 'contoh: GIF dari worker identik byte-per-byte dengan jalur thread utama')
        check(c == ref_c, 'video_like.gif + ubah pengaturan & kuas saat masih memproses: identik byte-per-byte (hasil basi dibuang)')
        check(len(workers) == n0 + 2, f'tiap ekspor GIF memakai worker baru ({len(workers) - n0} dibuat untuk 2 ekspor)')

        gap, enc_gap = await big(page)
        check(gap < 250 and gap < ref_gap, f'big_pixels.gif diproses tanpa membekukan halaman: jeda terlama {gap} ms (thread utama: {ref_gap} ms)')
        # Absolute bound: the main-thread encoder yields often, so comparing two noisy maxima flakes on slow CI runners.
        check(enc_gap < 250, f'ekspor GIF big_pixels.gif tanpa membekukan halaman: jeda terlama {enc_gap} ms (thread utama: {ref_enc_gap} ms)')

        # Cancel while the GIF is being encoded
        k = len(workers)
        await page.click('#go')
        await page.wait_for_function("document.querySelector('#progTxt').textContent.startsWith('Mengode GIF')", timeout=120000)
        gw = workers[k]
        t0 = time.perf_counter()
        await page.evaluate("document.querySelector('#cancel').click()")
        await page.wait_for_function("!document.querySelector('#go').disabled", timeout=10000)
        dt = (time.perf_counter() - t0) * 1000
        for _ in range(30):  # the 'close' event of a terminated worker can take a moment to arrive
            if gw not in page.workers: break
            await page.wait_for_timeout(100)
        toast = await page.text_content('#toast')
        check(dt < 500 and 'dibatalkan' in toast and gw not in page.workers, f'Batal saat mengode GIF: UI normal lagi dalam {dt:.0f} ms, worker encoder dihentikan')
        check(await page.evaluate("document.querySelector('#cancel').hidden"), 'tombol Batal tersembunyi lagi setelah dibatalkan')

        # Cancel while frames are still being processed: busy workers are replaced, preview finishes anyway
        await set_k(page, 'tol', 40); await page.wait_for_timeout(150)
        k, closed = len(workers), []
        for w in workers:
            w.on('close', lambda w: closed.append(w))
        await page.click('#go')
        await page.wait_for_function("document.querySelector('#progTxt').textContent.startsWith('Memproses frame')", timeout=60000)
        await page.evaluate("document.querySelector('#cancel').click()")
        await page.wait_for_function("!document.querySelector('#go').disabled", timeout=5000)
        for _ in range(30):
            if closed and len(workers) > k: break
            await page.wait_for_timeout(100)
        check(closed and len(workers) > k, f'Batal saat memproses frame: {len(closed)} worker sibuk dihentikan, {len(workers) - k} dibuat ulang')
        await page.wait_for_function(READY, timeout=300000)
        ok, _ = await export_gif(page)
        check(ok, 'setelah dibatalkan, pratinjau selesai dan ekspor berikutnya berhasil')
        check(not errs, 'tidak ada error di konsol (worker)' + ('' if not errs else ': ' + ' | '.join(errs[:5])))
        await page.close()

        # CSP blocks workers: same page, same results, on the main thread
        html = (OUT.parent.parent / 'dist' / 'index.html').read_text(encoding='utf-8')
        (OUT / 'csp.html').write_text(html.replace('<head>', '<head><meta http-equiv="Content-Security-Policy" content="worker-src \'none\'">', 1), encoding='utf-8')
        csp, csp_errs, csp_workers = await open_page(b, url=(OUT / 'csp.html').as_uri())
        ok, ca = await export_gif(csp)
        check(ok and ca == ref_a and not csp_workers, 'CSP worker-src \'none\': kembali ke thread utama, ekspor identik')
        csp_errs = [e for e in csp_errs if 'Content Security Policy' not in e]
        check(not csp_errs, 'tidak ada error di konsol (CSP)' + ('' if not csp_errs else ': ' + ' | '.join(csp_errs[:5])))
        check(not ref_errs, 'tidak ada error di konsol (tanpa Worker)' + ('' if not ref_errs else ': ' + ' | '.join(ref_errs[:5])))
        await b.close()
    print('\n' + (f'{len(failures)} GAGAL' if failures else 'semua lolos'))
    sys.exit(1 if failures else 0)

asyncio.run(main())
