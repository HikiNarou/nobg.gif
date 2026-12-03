"""Shows what Chrome's canvas WebP encoder produces at quality 0.8 / 0.9 / 1 (1 = lossless VP8L)."""
import asyncio, sys, pathlib
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent.parent))
from playwright.async_api import async_playwright
from _browser import PAGE, READY, launch, install_routes

async def main():
    async with async_playwright() as p:
        b = await launch(p); page = await b.new_page()
        await install_routes(page); await page.goto(PAGE); await page.wait_for_function(READY, timeout=60000)
        r = await page.evaluate("""async () => { const cv = document.querySelector('#cvA'); const res = {};
          for (const q of [0.8, 0.9, 1]) { const bl = await new Promise(r => cv.toBlob(r, 'image/webp', q)); const u = new Uint8Array(await bl.arrayBuffer());
            const ids = []; let p = 12; while (p + 8 <= u.length) { ids.push(String.fromCharCode(...u.subarray(p, p + 4))); const s = u[p+4]|(u[p+5]<<8)|(u[p+6]<<16)|(u[p+7]<<24); p += 8 + s + (s & 1); }
            res[q] = bl.size + ' byte, chunk ' + ids.join(','); } return res; }""")
        for q, v in r.items(): print(f'kualitas {q}: {v}')
        await b.close()
asyncio.run(main())
