// "Latar statis" on a real Pillow-quantised (dithered) GIF: video_like.gif from make_fixtures.py.
const Core = require('../src/core.js'); const fs = require('fs'); const path = require('path');
const g = Core.decodeGIF(fs.readFileSync(path.join(__dirname, 'out', 'video_like.gif'))); const W = g.width, H = g.height, N = W * H;
let t0 = Date.now(); const plate = Core.computePlate(g.frames, W, H); console.log('plate', Date.now() - t0, 'ms');
let fails = 0;
for (const tol of [12, 14]) {
  let specks = 0, holes = 0, edgeErr = 0, ne = 0; t0 = Date.now();
  g.frames.forEach((f, k) => {
    const cx = 60 + k * 6, cy = 180 + 60 * Math.sin(k / 6);
    const r = Core.processFrame(f.rgba, W, H, { ...Core.DEFAULTS, mode: 'plate', tol, minHole: 40, minIsland: 24, sharpen: 0 }, { keys: [], cache: new Map(), plate, ov: null });
    for (let p = 0; p < N; p++) { const x = p % W, y = (p - x) / W, dd = Math.hypot(x + .5 - cx, y + .5 - cy), a = r.data[p * 4 + 3];
      if (dd > 42 && a > 0) specks++; if (dd < 37 && a < 255) holes++; if (dd >= 38 && dd <= 41.5) { edgeErr += Math.abs(a / 255 - Math.min(1, Math.max(0, 40 - dd + .5))); ne++; } }
  });
  const perFrame = specks / g.frames.length, ok = holes === 0 && (tol < 14 || perFrame < 20) && edgeErr / ne < 0.1;
  if (!ok) fails++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} toleransi ${tol}: sisa latar ${perFrame.toFixed(1)} px/frame (dari ${N}), lubang ${holes}, galat alfa tepi ${(edgeErr / ne).toFixed(3)}, ${((Date.now() - t0) / g.frames.length).toFixed(0)} ms/frame`);
}
if (fails) process.exitCode = 1;
