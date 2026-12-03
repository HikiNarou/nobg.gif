"""Regenerates the README visuals in docs/ from the built app (dist/index.html).

Everything is rendered by the app itself in Chrome through Playwright: the sample animation is
processed with the default settings, then exported as demo GIFs, a halo comparison, a banner and
light/dark/phone screenshots, plus the video dialog (needs ffmpeg for its test clip). Fonts come
from the @fontsource packages (npm install).

    python3 scripts/docs_assets.py
"""
import asyncio, base64, io, pathlib, shutil, subprocess, sys, tempfile

ROOT = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / 'test'))
from _browser import MB_FILE, PAGE, READY, launch  # noqa: E402
from playwright.async_api import async_playwright  # noqa: E402
from PIL import Image  # noqa: E402

DOCS = ROOT / 'docs'
DOCS.mkdir(exist_ok=True)
FS = ROOT / 'node_modules' / '@fontsource'


def font_css():
    faces = [('Inter', w, FS / 'inter' / 'files' / f'inter-latin-{w}-normal.woff2') for w in (400, 500, 600)]
    faces += [('Space Grotesk', w, FS / 'space-grotesk' / 'files' / f'space-grotesk-latin-{w}-normal.woff2') for w in (500, 600)]
    out = []
    for fam, w, f in faces:
        if not f.exists():
            sys.exit(f'Font tidak ditemukan: {f}. Jalankan `npm install` dulu.')
        b64 = base64.b64encode(f.read_bytes()).decode()
        out.append(f"@font-face{{font-family:'{fam}';font-weight:{w};font-style:normal;font-display:block;src:url(data:font/woff2;base64,{b64}) format('woff2')}}")
    return '\n'.join(out)


async def routes(page, css):
    mb = MB_FILE.read_bytes()

    async def route(r):
        u = r.request.url
        if 'fonts.googleapis.com' in u:
            await r.fulfill(body=css, content_type='text/css')
        elif 'mediabunny' in u:
            await r.fulfill(body=mb, content_type='text/javascript')
        elif u.startswith(('file://', 'blob:', 'data:')):
            await r.continue_()
        else:
            await r.fulfill(body='', content_type='text/css')

    await page.route('**/*', route)


def save_png(data_url, path, max_kb=None):
    raw = base64.b64decode(data_url.split(',', 1)[1])
    im = Image.open(io.BytesIO(raw))
    im.save(path, optimize=True)
    print(f'  {path.relative_to(ROOT)}  {im.size[0]}×{im.size[1]}  {path.stat().st_size // 1024} KB')


async def main():
    css = font_css()
    async with async_playwright() as p:
        b = await launch(p)
        ctx = await b.new_context(viewport={'width': 1280, 'height': 820}, device_scale_factor=2)
        page = await ctx.new_page()
        await routes(page, css)
        await page.goto(PAGE)
        await page.wait_for_function(READY, timeout=60000)
        await page.evaluate('document.fonts.ready')
        await page.click('#play')  # pause on a known frame

        # 1) frames: original (cvB) and processed (cvA) for every frame of the sample
        n = int(await page.get_attribute('#scrub', 'max')) + 1
        res = await page.evaluate("""async (n) => {
          const sc = document.querySelector('#scrub'), cvB = document.querySelector('#cvB'), cvA = document.querySelector('#cvA');
          const W = cvB.width, H = cvB.height, before = [], after = [];
          for (let i = 0; i < n; i++) {
            sc.value = i; sc.dispatchEvent(new Event('input'));
            before.push(new Uint8ClampedArray(cvB.getContext('2d').getImageData(0, 0, W, H).data));
            after.push(new Uint8ClampedArray(cvA.getContext('2d').getImageData(0, 0, W, H).data));
          }
          // checkerboard composite of the result, like the preview
          const c = document.createElement('canvas'); c.width = W; c.height = H; const x = c.getContext('2d');
          const t = document.createElement('canvas'); t.width = W; t.height = H; const tx = t.getContext('2d');
          const onChecker = after.map(a => { for (let yy = 0; yy < H; yy += 10) for (let xx = 0; xx < W; xx += 10) { x.fillStyle = ((xx + yy) / 10) % 2 ? '#dbe4e8' : '#ffffff'; x.fillRect(xx, yy, 10, 10); }
            tx.putImageData(new ImageData(a, W, H), 0, 0); x.drawImage(t, 0, 0); return x.getImageData(0, 0, W, H).data; });
          const enc = async (fr) => { const u = await Core.encodeGIF(fr.map(rgba => ({ rgba, delay: 7 })), W, H, { loop: 0, colors: 256, thr: 128, palette: 'local' }); let s = ''; for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode.apply(null, u.subarray(i, i + 32768)); return btoa(s); };
          // halo comparison on a dark ground: plain colour keying vs nobg.gif, frame 0, 3x nearest zoom
          const src = before[0], det = Core.detectBackground([{ rgba: src }], W, H), kl = det.keys.map(k => Core.lab(k.r, k.g, k.b));
          const naive = new Uint8ClampedArray(src);
          for (let p = 0; p < W * H; p++) { const o = p * 4, L = Core.lab(src[o], src[o + 1], src[o + 2]); if (Math.min(...kl.map(k => Core.deltaE(L, k))) <= det.tol) naive[o + 3] = 0; }
          await document.fonts.load("600 22px 'Space Grotesk'");
          const crop = { x: 52, y: 78, w: 136, h: 92 }, Z = 3, gap = 28, pad = 28, top = 64;
          const cmp = document.createElement('canvas'); cmp.width = pad * 2 + crop.w * Z * 2 + gap; cmp.height = top + crop.h * Z + pad;
          const cx = cmp.getContext('2d'); cx.fillStyle = '#0d1117'; cx.fillRect(0, 0, cmp.width, cmp.height); cx.imageSmoothingEnabled = false;
          [[naive, 'Penghapusan warna biasa', '#ff6b9d'], [after[0], 'nobg.gif', '#7ee2b8']].forEach(([img, label, col], k) => {
            tx.clearRect(0, 0, W, H); tx.putImageData(new ImageData(img, W, H), 0, 0);
            const dx = pad + k * (crop.w * Z + gap);
            cx.drawImage(t, crop.x, crop.y, crop.w, crop.h, dx, top, crop.w * Z, crop.h * Z);
            cx.font = "600 22px 'Space Grotesk'"; cx.fillStyle = col; cx.fillText(label, dx, 40);
          });
          return { W, H, before: await enc(before), after: await enc(onChecker), transparent: await enc(after), halo: cmp.toDataURL('image/png'),
                   frame0: (() => { tx.clearRect(0, 0, W, H); tx.putImageData(new ImageData(before[0], W, H), 0, 0); return t.toDataURL(); })(),
                   cut0: (() => { tx.clearRect(0, 0, W, H); tx.putImageData(new ImageData(after[0], W, H), 0, 0); return t.toDataURL(); })() };
        }""", n)
        for key, name in (('before', 'demo-sebelum.gif'), ('after', 'demo-sesudah.gif'), ('transparent', 'demo-transparan.gif')):
            (DOCS / name).write_bytes(base64.b64decode(res[key]))
            print(f'  docs/{name}  {(DOCS / name).stat().st_size // 1024} KB')
        save_png(res['halo'], DOCS / 'perbandingan-halo.png')

        # 2) banner: wordmark + the sample cut in half by the pink line
        banner = await ctx.new_page()
        await routes(banner, css)
        await banner.set_viewport_size({'width': 1280, 'height': 400})
        await banner.set_content(f"""<!DOCTYPE html><html><head><style>{css}
          body{{margin:0;width:1280px;height:400px;background:#dff1f7;font-family:Inter,sans-serif;color:#06222e;display:grid;grid-template-columns:1fr 520px;align-items:center;overflow:hidden}}
          .t{{padding:0 0 0 88px}} h1{{font:600 104px/1 'Space Grotesk';letter-spacing:-.04em;margin:0}}
          p{{font-size:27px;line-height:1.35;margin:22px 0 0;max-width:15em;color:#244653}}
          .chips{{display:flex;gap:10px;margin-top:28px}} .chips span{{font:500 18px Inter;padding:6px 14px;border-radius:99px;background:#fff;border:1px solid #c0dce7}}
          .art{{position:relative;width:440px;height:340px;border-radius:24px;overflow:hidden;background:repeating-conic-gradient(#dbe4e8 0 25%,#fff 0 50%) 0 0/24px 24px;box-shadow:0 10px 30px rgba(6,34,46,.18)}}
          .art img{{position:absolute;inset:0;width:100%;height:100%;object-fit:contain;image-rendering:auto}}
          .b{{clip-path:inset(0 50% 0 0);background:#fff}} .line{{position:absolute;top:0;bottom:0;left:50%;border-left:4px solid #ff2e7e;margin-left:-2px}}
          .tag{{position:absolute;top:14px;padding:3px 12px;border-radius:99px;background:rgba(6,34,46,.8);color:#fff;font:500 15px Inter}}
        </style></head><body><div class="t"><h1>nobg.gif</h1><p>Hapus latar GIF dan video. Tepi halus, animasi tetap utuh.</p>
          <div class="chips"><span>GIF</span><span>WebP</span><span>WebM</span><span>MP4</span><span>dari video</span><span>100% di browser</span></div></div>
          <div class="art"><img src="{res['cut0']}"><img class="b" src="{res['frame0']}"><div class="line"></div>
          <span class="tag" style="left:14px">Sebelum</span><span class="tag" style="right:14px">Sesudah</span></div></body></html>""")
        await banner.evaluate('document.fonts.ready')
        await banner.screenshot(path=str(DOCS / 'banner.png'))
        Image.open(DOCS / 'banner.png').save(DOCS / 'banner.png', optimize=True)
        print(f'  docs/banner.png  {(DOCS / "banner.png").stat().st_size // 1024} KB')

        # 3) screenshots of the tool in use (light, dark, phone)
        await page.click('#play')
        await page.wait_for_timeout(500)
        await page.click('#play')  # paused mid-hop
        await page.screenshot(path=str(DOCS / 'screenshot.png'))
        await page.evaluate("document.documentElement.dataset.theme='dark'")
        await page.wait_for_timeout(150)
        await page.screenshot(path=str(DOCS / 'screenshot-dark.png'))
        phone = await b.new_page(viewport={'width': 390, 'height': 844}, device_scale_factor=2)
        await routes(phone, css)
        await phone.goto(PAGE)
        await phone.wait_for_function(READY, timeout=60000)
        await phone.evaluate('document.fonts.ready')
        await phone.click('#play')
        await phone.screenshot(path=str(DOCS / 'screenshot-ponsel.png'))
        for f in ('screenshot.png', 'screenshot-dark.png', 'screenshot-ponsel.png'):
            Image.open(DOCS / f).convert('RGB').save(DOCS / f, optimize=True)
            print(f'  docs/{f}  {(DOCS / f).stat().st_size // 1024} KB')

        # 4) the trim/fps dialog shown when a video is opened
        if shutil.which('ffmpeg'):
            clip = pathlib.Path(tempfile.mkdtemp()) / 'contoh-video.mp4'
            subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=1920x1080:rate=30', '-t', '12',
                            '-c:v', 'libvpx-vp9', '-deadline', 'realtime', '-cpu-used', '8', str(clip)], check=True)
            vid = await b.new_page(viewport={'width': 1280, 'height': 820}, device_scale_factor=2)
            await routes(vid, css)
            await vid.goto(PAGE)
            await vid.wait_for_function(READY, timeout=60000)
            await vid.click('#play')
            await vid.set_input_files('#file', str(clip))
            await vid.wait_for_function("document.querySelector('#vd').open", timeout=60000)
            await vid.evaluate('document.fonts.ready')
            await vid.screenshot(path=str(DOCS / 'screenshot-video.png'))
            Image.open(DOCS / 'screenshot-video.png').convert('RGB').save(DOCS / 'screenshot-video.png', optimize=True)
            print(f'  docs/screenshot-video.png  {(DOCS / "screenshot-video.png").stat().st_size // 1024} KB')
            shutil.rmtree(clip.parent)
        else:
            print('  docs/screenshot-video.png dilewati: ffmpeg tidak ditemukan')
        await b.close()

asyncio.run(main())
