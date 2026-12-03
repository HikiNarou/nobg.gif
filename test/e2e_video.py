"""End-to-end test of video input (MP4, WebM, MOV) in dist/index.html (Playwright).

Makes short clips with ffmpeg (skipped without it), then checks: the trim/fps dialog and its
estimate, loading via file picker, drag-drop and paste, downscale within the memory budget,
the frame cap for long ranges, cancel before and during decoding, an audio-only file, a failed
mediabunny load, and that a loaded video exports to GIF and WebM.
"""
import asyncio, base64, shutil, subprocess, sys
from playwright.async_api import async_playwright
from _browser import OUT, PAGE, READY, launch, install_routes

failures = []
def check(cond, msg):
    print(('ok   ' if cond else 'FAIL ') + msg)
    if not cond:
        failures.append(msg)

SRC = ['-f', 'lavfi', '-i']
H264 = ['-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-preset', 'ultrafast']
VP9 = ['-c:v', 'libvpx-vp9', '-b:v', '500k', '-deadline', 'realtime', '-cpu-used', '8']

def clips(avc):
    # Playwright's own Chromium has no H.264 decoder: MP4 then carries VP9, and MOV (H.264 only) checks the codec message.
    mp4 = H264 if avc else VP9
    return {
        'clip.mp4': SRC + ['testsrc2=size=1280x720:rate=30', '-t', '8'] + mp4,
        'clip.webm': SRC + ['testsrc2=size=640x360:rate=30', '-t', '8'] + VP9,
        'clip.mov': SRC + ['testsrc2=size=640x360:rate=25', '-t', '3'] + H264,
        'long.mp4': SRC + ['testsrc2=size=160x120:rate=24', '-t', '60'] + mp4,
        'audio.m4a': SRC + ['sine=frequency=440', '-t', '2', '-c:a', 'aac'],
        # Opaque box on a transparent background (VP9 with alpha).
        'alpha.webm': SRC + ['testsrc2=size=320x240:rate=15', '-t', '2', '-vf', "format=yuva420p,geq=lum='p(X,Y)':cb='p(X,Y)':cr='p(X,Y)':a='if(between(X,80,239)*between(Y,60,179),255,0)'"] + VP9 + ['-pix_fmt', 'yuva420p'],
    }

DROP = """async ([b64, name, type, ev]) => {
  const u = Uint8Array.from(atob(b64), c => c.charCodeAt(0)), dt = new DataTransfer();
  dt.items.add(new File([u], name, { type }));
  if (ev === 'drop') dispatchEvent(new DragEvent('drop', { dataTransfer: dt, cancelable: true }));
  else dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, cancelable: true }));
}"""

async def main():
    if not shutil.which('ffmpeg'):
        print('SKIP e2e_video: ffmpeg tidak ditemukan, klip uji tidak bisa dibuat')
        return
    async with async_playwright() as p:
        b = await launch(p)
        page = await b.new_page(viewport={'width': 1280, 'height': 900})
        errs = []
        page.on('console', lambda m: errs.append(f'{m.type}: {m.text}') if m.type == 'error' else None)
        page.on('pageerror', lambda e: errs.append(f'pageerror: {e}'))
        await install_routes(page)
        await page.goto(PAGE)
        await page.wait_for_function(READY, timeout=60000)
        avc = await page.evaluate("VideoDecoder.isConfigSupported({ codec: 'avc1.42E01E', codedWidth: 640, codedHeight: 360 }).then(r => r.supported, () => false)")
        print('browser bisa membaca H.264:', avc)
        for name, args in clips(avc).items():
            subprocess.run(['ffmpeg', '-v', 'error', '-y', *args, str(OUT / name)], check=True)

        info = lambda: page.text_content('#fileinfo')
        alert = lambda: page.text_content('#alert')
        dlg_open = "document.querySelector('#vd').open"
        async def open_dialog(name):
            await page.set_input_files('#file', str(OUT / name))
            await page.wait_for_function(dlg_open, timeout=30000)
        async def load(name):
            await page.click('#vdLoad')
            await page.wait_for_function(f"!{dlg_open} && document.querySelector('#fileinfo').textContent.includes({name!r}) && " + READY, timeout=300000)

        # 1. MP4 (H.264): defaults, estimate, downscale while decoding.
        await open_dialog('clip.mp4')
        vinfo = await page.text_content('#vdInfo')
        check('1280×720' in vinfo and '8,00 dtk' in vinfo, f'dialog menampilkan resolusi dan durasi MP4: {vinfo}')
        vals = await page.evaluate("['#vdStart', '#vdEnd', '#vdFps'].map(s => document.querySelector(s).value)")
        check(vals == ['0', '5', '15'], f'default 5 detik pertama, 15 fps: {vals}')
        est = await page.text_content('#vdEst')
        check('75 frame' in est and '1067×600' in est and 'memori' in est, f'perkiraan frame + memori: {est}')
        await load('clip.mp4')
        fi = await info()
        check('75 frame' in fi and '1067×600' in fi and '5,00 dtk' in fi and 'loop terus' in fi, f'MP4 termuat: {fi}')
        check('diperkecil ke 1067×600' in await alert(), 'catatan resolusi diperkecil muncul')
        snap = """(f) => { const r = document.querySelector('#scrub'); r.value = f; r.dispatchEvent(new Event('input'));
          const c = document.querySelector('#stage canvas'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
          let s = 0; for (let i = 0; i < d.length; i += 4) s += d[i] + d[i + 1] + d[i + 2]; return s; }"""
        px0, px40 = await page.evaluate(snap, 0), await page.evaluate(snap, 40)
        check(px0 > 0 and px0 != px40, f'pratinjau video tidak kosong dan frame berubah sepanjang waktu ({px0} vs {px40})')

        # 2. Export a loaded video (same flow as a GIF).
        for fmt in ['gif', 'webm']:
            await page.check(f'input[name=fmt][value={fmt}]', force=True)
            await page.click('#go')
            await page.wait_for_function("!document.querySelector('#go').disabled && document.querySelector('#result .verify')", timeout=300000)
            text = (await page.text_content('#result .verify')).strip()
            bad = await page.evaluate("document.querySelector('#result .verify').classList.contains('bad')")
            if bad and 'encoder video' in text:
                print(f'SKIP [{fmt}] browser ini tidak punya encoder: {text}')
                continue
            check(not bad, f'ekspor {fmt.upper()} dari video: {text}')
        await page.check('input[name=fmt][value=gif]', force=True)

        # 3. WebM (VP9) with a custom range and fps.
        await open_dialog('clip.webm')
        await page.fill('#vdStart', '2'); await page.fill('#vdEnd', '4'); await page.select_option('#vdFps', '10')
        check('20 frame' in await page.text_content('#vdEst'), 'perkiraan ikut rentang 2–4 dtk, 10 fps')
        await page.fill('#vdEnd', '1')
        check(await page.is_disabled('#vdLoad') and 'tidak valid' in await page.text_content('#vdEst'), 'rentang terbalik ditolak')
        await page.fill('#vdEnd', '99')
        check(await page.is_disabled('#vdLoad'), 'selesai melewati durasi ditolak')
        await page.fill('#vdEnd', '4')
        await load('clip.webm')
        fi = await info()
        check('20 frame' in fi and '640×360' in fi and '2,00 dtk' in fi, f'WebM termuat dengan trim: {fi}')

        # 3b. WebM with alpha keeps its transparency.
        await open_dialog('alpha.webm')
        await load('alpha.webm')
        check('sudah punya latar transparan' in await alert(), 'alfa video WebM (VP9) tetap transparan setelah dimuat')

        # 4. MOV (H.264) by drag and drop, all of a 3 s clip.
        mov = base64.b64encode((OUT / 'clip.mov').read_bytes()).decode()
        await page.evaluate(DROP, [mov, 'clip.mov', 'video/quicktime', 'drop'])
        if avc:
            await page.wait_for_function(dlg_open, timeout=30000)
            check('3,00 dtk' in await page.text_content('#vdInfo'), 'MOV lewat seret & lepas membuka dialog')
            await load('clip.mov')
            fi = await info()
            check('45 frame' in fi and '3,00 dtk' in fi, f'MOV termuat: {fi}')
            last = 'clip.mov'
        else:
            await page.wait_for_function("document.querySelector('#alert').textContent.includes('kodek video ini (AVC)')", timeout=30000)
            check('alpha.webm' in await info(), 'H.264 tanpa decoder: pesan kodek jelas, file lama tetap')
            print('SKIP MOV termuat: browser ini tidak punya decoder H.264 (pakai CHROME_PATH ke Chrome/Edge)')
            last = 'alpha.webm'

        # 5. Paste a video, then cancel in the dialog: nothing changes.
        webm = base64.b64encode((OUT / 'clip.webm').read_bytes()).decode()
        await page.evaluate(DROP, [webm, 'tempel.webm', 'video/webm', 'paste'])
        await page.wait_for_function(dlg_open, timeout=30000)
        check('tempel.webm' in await page.text_content('#vdInfo'), 'video lewat tempel (Ctrl+V) membuka dialog')
        await page.click('#vdCancel')
        await page.wait_for_function(f"!{dlg_open} && " + READY, timeout=30000)
        check(last in await info(), 'Batal sebelum Muat tidak mengubah file yang terbuka')

        # 6. Long range: frame cap, cancel while decoding, then a full load.
        await open_dialog('long.mp4')
        await page.fill('#vdEnd', '60'); await page.select_option('#vdFps', '24')
        est = await page.text_content('#vdEst')
        check('1440 frame' in est and 'dibatasi 1000 frame' in est, f'batas frame terlihat di perkiraan: {est}')
        await page.click('#vdLoad')
        await page.wait_for_function("parseInt(document.querySelector('#vdTxt').textContent) >= 20", timeout=60000)
        await page.click('#vdCancel')
        await page.wait_for_function(f"!{dlg_open} && document.querySelector('#toast').textContent.includes('dibatalkan') && " + READY, timeout=30000)
        check(last in await info(), 'pemuatan dibatalkan di tengah, file lama tetap')
        await open_dialog('long.mp4')
        await page.fill('#vdEnd', '60'); await page.select_option('#vdFps', '24')
        await load('long.mp4')
        fi = await info()
        check('1000 frame' in fi and '60,00 dtk' in fi, f'rentang panjang dibatasi 1000 frame, durasi tetap: {fi}')
        check('1440 frame' in await alert(), 'catatan pembatasan frame muncul')

        # 7. Audio-only file.
        await page.set_input_files('#file', str(OUT / 'audio.m4a'))
        await page.wait_for_function("document.querySelector('#alert').textContent.includes('trek video')", timeout=30000)
        check(not await page.evaluate(dlg_open) and 'long.mp4' in await info(), 'file audio saja ditolak dengan pesan jelas')

        check(not errs, 'tidak ada error di konsol' + (': ' + ' | '.join(errs[:5]) if errs else ''))

        # 8. mediabunny cannot be loaded (offline / CDN blocked).
        page2 = await b.new_page()
        await install_routes(page2)
        await page2.route('**/*mediabunny*', lambda r: r.abort())  # added last, so it wins
        await page2.goto(PAGE)
        await page2.wait_for_function(READY, timeout=60000)
        await page2.set_input_files('#file', str(OUT / 'clip.webm'))
        await page2.wait_for_function("document.querySelector('#alert').textContent.includes('Modul video tidak bisa dimuat')", timeout=30000)
        check('16 frame' in await page2.text_content('#fileinfo') and not await page2.evaluate(dlg_open), 'mediabunny gagal dimuat: pesan jelas, file lama tetap')
        await b.close()

    if failures:
        print(f'\n{len(failures)} GAGAL'); sys.exit(1)
    print('\nsemua uji video lulus')

asyncio.run(main())
