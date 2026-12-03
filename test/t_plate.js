// "Latar statis" on a textured background (exact plate), plus keep/remove brush overrides.
const Core = require('../src/core.js');
let fails = 0; const ok = (c, m) => { if (!c) fails++; console.log(c ? 'ok  ' : 'FAIL', m); };
const W = 120, H = 90, n = 12, SS = 4, frames = [], truths = [];
const bgc = (x, y) => [100 + 60 * Math.sin(x / 7) + 30 * Math.cos(y / 5), 90 + 50 * Math.cos(x / 11 + y / 9), 140 + 40 * Math.sin((x * y) / 300)];
for (let k = 0; k < n; k++) {
  const cx = 20 + k * 7, cy = 45 + 10 * Math.sin(k), rgba = new Uint8ClampedArray(W * H * 4), tr = new Float32Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let c = 0; for (let j = 0; j < SS; j++) for (let i = 0; i < SS; i++) if (Math.hypot(x + (i + .5) / SS - cx, y + (j + .5) / SS - cy) < 14) c++;
    const a = c / SS / SS, b = bgc(x, y), f = [240, 220, 30], o = (y * W + x) * 4;
    for (let ch = 0; ch < 3; ch++) rgba[o + ch] = Math.round(f[ch] * a + b[ch] * (1 - a)); rgba[o + 3] = 255; tr[y * W + x] = a;
  }
  frames.push({ rgba, delay: 8 }); truths.push(tr);
}
const det = Core.detectBackground(frames, W, H);
ok(det.coverage < 0.6, `latar bertekstur terdeteksi (cakupan warna tepi ${det.coverage.toFixed(2)} -> Latar statis)`);
const plate = Core.computePlate(frames, W, H);
let aerr = 0, cnt = 0, holes = 0, specks = 0;
frames.forEach((f, k) => {
  const r = Core.processFrame(f.rgba, W, H, { ...Core.DEFAULTS, mode: 'plate', tol: 14, minHole: 40, minIsland: 24, sharpen: 0 }, { keys: [], cache: new Map(), plate, ov: null });
  for (let p = 0; p < W * H; p++) { const a = r.data[p * 4 + 3] / 255, t = truths[k][p]; aerr += Math.abs(a - t); cnt++; if (t === 1 && a < 0.5) holes++; if (t === 0 && a > 0.5) specks++; }
});
ok(aerr / cnt < 0.01 && holes === 0 && specks === 0, `latar statis: galat alfa ${(aerr / cnt).toFixed(4)}, lubang ${holes}, sisa latar ${specks}`);
{
  const W2 = 40, H2 = 30, rgba = new Uint8ClampedArray(W2 * H2 * 4);
  for (let p = 0; p < W2 * H2; p++) rgba.set([255, 255, 255, 255], p * 4);
  for (let y = 5; y < 25; y++) for (let x = 5; x < 35; x++) if (y === 5 || y === 24 || x === 5 || x === 34) rgba.set([0, 0, 0, 255], (y * W2 + x) * 4);
  rgba.set([255, 255, 255, 255], (5 * W2 + 20) * 4); // celah di garis luar -> latar "bocor" ke dalam
  const env = ov => ({ keys: [{ r: 255, g: 255, b: 255 }], cache: new Map(), plate: null, ov });
  const s = { ...Core.DEFAULTS, tol: 10, edge: 0, sharpen: 0, minIsland: 0 }, inside = r => r.data[(15 * W2 + 20) * 4 + 3];
  ok(inside(Core.processFrame(rgba, W2, H2, s, env(null))) === 0, 'tanpa kuas: bagian dalam ikut terhapus lewat celah');
  const ov = new Uint8Array(W2 * H2); ov[5 * W2 + 20] = 1;
  ok(inside(Core.processFrame(rgba, W2, H2, s, env(ov))) === 255, 'kuas Pertahankan menutup celah: bagian dalam utuh');
  const ov2 = ov.slice(); for (let y = 10; y < 14; y++) for (let x = 10; x < 14; x++) ov2[y * W2 + x] = 2;
  ok(Core.processFrame(rgba, W2, H2, s, env(ov2)).data[(11 * W2 + 11) * 4 + 3] === 0, 'kuas Hapus menghapus area yang dicoret');
}
if (fails) process.exitCode = 1;
