// Measures background noise against the plate on video_like.gif (GIF dithering / palette shimmer),
// raw and after the 3x3 blur that "Latar statis" uses.
const Core = require('../../src/core.js'); const fs = require('fs'); const path = require('path');
const g = Core.decodeGIF(fs.readFileSync(path.join(__dirname, '..', 'out', 'video_like.gif'))); const W = g.width, H = g.height, N = W * H;
const plate = Core.computePlate(g.frames, W, H);
const pct = (ds, q) => ds[Math.min(ds.length - 1, Math.floor(ds.length * q))].toFixed(1);
for (const blur of [false, true]) {
  const res = [];
  g.frames.slice(0, 6).forEach((f, k) => {
    const cx = 60 + k * 6, cy = 180 + 60 * Math.sin(k / 6), ds = [];
    const L = new Float32Array(N * 3); for (let p = 0; p < N; p++) { const l = Core.lab(f.rgba[p * 4], f.rgba[p * 4 + 1], f.rgba[p * 4 + 2]); L.set(l, p * 3); }
    const F = blur ? box(L) : L, P = blur ? plate.blab : plate.lab;
    for (let p = 0; p < N; p += 3) { const x = p % W, y = (p - x) / W; if (Math.hypot(x - cx, y - cy) < 50) continue;
      const a = F[p * 3] - P[p * 3], b = F[p * 3 + 1] - P[p * 3 + 1], c = F[p * 3 + 2] - P[p * 3 + 2]; ds.push(Math.sqrt(a * a + b * b + c * c)); }
    ds.sort((a, b) => a - b); res.push(`${pct(ds, .5)}/${pct(ds, .99)}/${pct(ds, 1)}`);
  });
  console.log(`${blur ? 'blur 3x3' : 'mentah  '} ΔE latar vs plate (median/p99/maks): ${res.join('  ')}`);
}
function box(L) { const T = new Float32Array(L.length), O = new Float32Array(L.length);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) for (let c = 0; c < 3; c++) { let s = 0, n = 0; for (let i = -1; i <= 1; i++) { const xx = x + i; if (xx < 0 || xx >= W) continue; s += L[(y * W + xx) * 3 + c]; n++; } T[(y * W + x) * 3 + c] = s / n; }
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) for (let c = 0; c < 3; c++) { let s = 0, n = 0; for (let i = -1; i <= 1; i++) { const yy = y + i; if (yy < 0 || yy >= H) continue; s += T[(yy * W + x) * 3 + c]; n++; } O[(y * W + x) * 3 + c] = s / n; }
  return O; }
