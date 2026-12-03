"""End-to-end test of dist/index.html in Chrome (Playwright).

Loads the built-in sample, exports GIF/WebP/WebM/MP4 (saved to test/out/export.*), tries the
brush, undo, scale, pixel-art and mode controls, uploads other files (including broken ones),
checks the phone layout, and fails on any page error or failed export check.
Run t_gif.js and make_fixtures.py first (run_all.sh does).
"""
import asyncio, base64, sys
from playwright.async_api import async_playwright
from _browser import OUT, PAGE, READY, launch, install_routes

failures = []
def check(cond, msg):
    print(('ok   ' if cond else 'FAIL ') + msg)
    if not cond:
        failures.append(msg)

async def main():
    async with async_playwright() as p:
        b = await launch(p)
        page = await b.new_page(viewport={'width': 1280, 'height': 900})
        errs = []
        page.on('console', lambda m: errs.append(f'{m.type}: {m.text}') if m.type == 'error' else None)
        page.on('pageerror', lambda e: errs.append(f'pageerror: {e}'))
        await install_routes(page)
        await page.goto(PAGE)
        await page.wait_for_function(READY, timeout=60000)
        check('16 frame' in await page.text_content('#fileinfo'), 'contoh animasi termuat dan diproses')
        await page.screenshot(path=str(OUT / 'shot_desktop.png'))
        await page.evaluate("document.documentElement.dataset.theme='dark'")
        await page.screenshot(path=str(OUT / 'shot_dark.png'))
        await page.evaluate("delete document.documentElement.dataset.theme")

        async def export(fmt):
            await page.check(f'input[name=fmt][value={fmt}]', force=True)
            await page.click('#go')
            await page.wait_for_function("!document.querySelector('#go').disabled && document.querySelector('#result .verify')", timeout=300000)
            text = await page.text_content('#result .verify')
            bad = await page.evaluate("document.querySelector('#result .verify').classList.contains('bad')")
            if bad and 'encoder video' in text:
                print(f'SKIP [{fmt}] browser ini tidak punya encoder untuk format ini: {text}')
                return
            data = await page.evaluate("""async () => { const m = document.querySelector('#result img, #result video'); if (!m) return null;
              const u = new Uint8Array(await (await fetch(m.src)).arrayBuffer()); let s = '';
              for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode.apply(null, u.subarray(i, i + 32768)); return btoa(s); }""")
            if data:
                (OUT / f'export.{fmt}').write_bytes(base64.b64decode(data))
            stats = await page.eval_on_selector_all('#result .stats div', 'els => els.map(e => e.innerText.replace(/\\n/g, ": ")).join(" | ")')
            check(not bad and data is not None, f'ekspor {fmt.upper()}: {text.strip()}  [{stats}]')

        for fmt in ['gif', 'webp', 'webm', 'mp4']:
            await export(fmt)
        await page.check('input[name=fmt][value=gif]', force=True)
        await page.check('#gMatte', force=True); await page.check('#gDither', force=True)
        await page.check('input[name=gPal][value=global]', force=True)
        await export('gif')
        await page.uncheck('#gMatte', force=True); await page.uncheck('#gDither', force=True)
        await page.check('input[name=gPal][value=local]', force=True)

        await page.check('input[name=tool][value=keep]', force=True)
        box = await page.locator('#stage').bounding_box()
        await page.mouse.move(box['x'] + box['width'] * 0.3, box['y'] + box['height'] * 0.5); await page.mouse.down()
        await page.mouse.move(box['x'] + box['width'] * 0.6, box['y'] + box['height'] * 0.55, steps=8); await page.mouse.up()
        await page.wait_for_timeout(300)
        check(await page.evaluate("!document.querySelector('#undo').disabled"), 'kuas Pertahankan membuat coretan yang bisa diurungkan')
        await page.click('#undo')
        await page.check('input[name=tool][value=view]', force=True)

        for sel in ['input[name=scale][value="2"]', '#pixel', 'input[name=mode][value=global]', 'input[name=mode][value=plate]',
                    'input[name=vmode][value=side]', 'input[name=zoom][value="4"]']:
            await page.check(sel, force=True); await page.wait_for_timeout(150)
        await page.wait_for_function(READY, timeout=60000)
        check(await page.text_content('#scaleV') == '480×440 px', 'skala 2× dan berbagai mode tetap stabil')
        await page.check('input[name=zoom][value=fit]', force=True); await page.check('input[name=vmode][value=slider]', force=True)
        await page.uncheck('#pixel', force=True); await page.check('input[name=scale][value="1"]', force=True)
        await page.check('input[name=mode][value=flood]', force=True)

        for f, expect in [('pil_disp2.gif', '6 frame'), ('exact_loop3.gif', 'putar 4×'), ('export.webp', '16 frame'), ('video_like.gif', '60 frame')]:
            await page.set_input_files('#file', str(OUT / f))
            await page.wait_for_function(f"document.querySelector('#fileinfo').textContent.includes('{f}') && {READY}", timeout=120000)
            info = await page.text_content('#fileinfo')
            check(expect in info, f'unggah {f}: {info}')
        check(await page.evaluate("document.querySelector('input[name=mode]:checked').value") == 'plate', 'GIF berlatar tekstur otomatis memakai Latar statis')
        await page.screenshot(path=str(OUT / 'shot_video.png'))

        (OUT / 'bad.gif').write_bytes(b'GIF89a\x10\x00\x10\x00\x00\x00\x00,garbage')
        await page.set_input_files('#file', str(OUT / 'bad.gif')); await page.wait_for_timeout(500)
        check('tidak berisi frame' in await page.text_content('#alert'), 'GIF rusak ditolak dengan pesan jelas')
        (OUT / 'note.txt').write_text('hello')
        await page.set_input_files('#file', str(OUT / 'note.txt')); await page.wait_for_timeout(500)
        check('tidak dikenali' in await page.text_content('#alert'), 'file bukan gambar ditolak dengan pesan jelas')

        # load limits (fixtures from make_fixtures.py): 1500 frames -> every 2nd kept; 1000x800x64 -> downscaled
        for f, expect, note in [('many_frames.gif', ['40×30 px', '750 frame', '60,00 dtk'], 'hanya 750 frame'),
                                ('many_frames.png', ['40×30 px', '750 frame', '60,00 dtk'], 'hanya 750 frame'),
                                ('big_pixels.gif', ['968×775 px', '64 frame', '2,56 dtk'], 'diperkecil ke 968×775'),
                                ('big_pixels.png', ['968×775 px', '64 frame', '2,56 dtk'], 'diperkecil ke 968×775')]:
            await page.set_input_files('#file', str(OUT / f))
            await page.wait_for_function(f"document.querySelector('#fileinfo').textContent.includes('{f}') && {READY}", timeout=300000)
            info, alert = await page.text_content('#fileinfo'), await page.text_content('#alert')
            check(all(e in info for e in expect) and note in alert, f'batas memuat {f}: {info} | {alert[:100]}')
        big = bytearray((OUT / 'tiny.gif').read_bytes()); big[6:8] = (20000).to_bytes(2, 'little')
        (OUT / 'too_large.gif').write_bytes(big)
        await page.set_input_files('#file', str(OUT / 'too_large.gif')); await page.wait_for_timeout(500)
        check('maksimal 16384 px' in await page.text_content('#alert'), 'GIF 20000 px ditolak (TOO_LARGE) dengan pesan jelas')
        await page.evaluate("""() => { const mb = new Blob([new Uint8Array(1 << 20)]), f = new File(Array(201).fill(mb), 'besar.gif', { type: 'image/gif' });
          const dt = new DataTransfer(); dt.items.add(f); const i = document.querySelector('#file'); i.files = dt.files; i.dispatchEvent(new Event('change')); }""")
        await page.wait_for_timeout(300)
        check('File terlalu besar (201 MB)' in await page.text_content('#alert') and 'big_pixels.png' in await page.text_content('#fileinfo'),
              'file 201 MB ditolak sebelum dibaca, file sebelumnya tetap terbuka')

        await page.set_viewport_size({'width': 400, 'height': 860}); await page.wait_for_timeout(400)
        check(await page.evaluate("document.documentElement.scrollWidth") <= 400, 'tampilan ponsel 400 px tanpa gulir ke samping')
        await page.screenshot(path=str(OUT / 'shot_mobile.png'), full_page=True)
        await b.close()
    errs = [e for e in errs if 'NOT_' not in e and 'NO_FRAMES' not in e]
    check(not errs, 'tidak ada error di konsol' + ('' if not errs else ': ' + ' | '.join(errs[:5])))
    print('\n' + (f'{len(failures)} GAGAL' if failures else 'semua lolos'))
    sys.exit(1 if failures else 0)

asyncio.run(main())
