"""Times loading and exporting video_like.gif (60 frames, 480x360) in Chrome."""
import asyncio, sys, time, pathlib
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent.parent))
from playwright.async_api import async_playwright
from _browser import OUT, PAGE, READY, launch, install_routes

async def main():
    async with async_playwright() as p:
        b = await launch(p); page = await b.new_page(viewport={'width': 1280, 'height': 900})
        await install_routes(page); await page.goto(PAGE); await page.wait_for_function(READY, timeout=60000)
        t = time.time(); await page.set_input_files('#file', str(OUT / 'video_like.gif'))
        await page.wait_for_function(f"document.querySelector('#fileinfo').textContent.includes('video_like') && document.querySelector('#pill').textContent.startsWith('Siap ·')", timeout=300000)
        print(f'muat + proses 60 frame: {time.time() - t:.1f} dtk')
        for fmt in ['gif', 'webp', 'webm', 'mp4']:
            await page.check(f'input[name=fmt][value={fmt}]', force=True); t = time.time(); await page.click('#go')
            await page.wait_for_function("!document.querySelector('#go').disabled && document.querySelector('#result .verify')", timeout=300000)
            st = await page.eval_on_selector_all('#result .stats div', 'els => els.map(e => e.innerText.replace(/\\n/g, ": ")).join(" | ")')
            print(f'ekspor {fmt.upper():4} {time.time() - t:5.1f} dtk  {st}')
        await b.close()
asyncio.run(main())
