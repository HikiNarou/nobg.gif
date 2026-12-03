// Matting accuracy against a known ground truth: anti-aliased subject (with white eyes and a
// hair-thin line) composited on white, passed through a GIF round trip, then cut out again.
const Core = require('../src/core.js');
const W = 160, H = 140, SS = 8;
function shade(x, y) {
  const cx = 80, cy = 74, R = 46, d = Math.hypot(x - cx, y - cy);
  if (Math.hypot(x - 64, y - 64) < 9) return Math.hypot(x - 66, y - 66) < 4 ? [20, 16, 14] : [255, 255, 255];
  if (Math.hypot(x - 96, y - 64) < 9) return Math.hypot(x - 98, y - 66) < 4 ? [20, 16, 14] : [255, 255, 255];
  if (d < R - 4) return [255, 138, 61];
  if (d < R) return [42, 26, 18];
  if (Math.abs((y - 20) - (x - 10) * 0.35) < 0.7 && x > 10 && x < 60) return [30, 60, 200];
  if (Math.hypot(x - 140, y - 120) < 6) return [60, 170, 255];
  return null;
}
const truth = new Float32Array(W * H * 4);
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
  let r = 0, g = 0, b = 0, n = 0;
  for (let j = 0; j < SS; j++) for (let i = 0; i < SS; i++) { const c = shade(x + (i + .5) / SS, y + (j + .5) / SS); if (c) { r += c[0]; g += c[1]; b += c[2]; n++; } }
  const o = (y * W + x) * 4; truth[o + 3] = n / (SS * SS); if (n) { truth[o] = r / n; truth[o + 1] = g / n; truth[o + 2] = b / n; }
}
const input = new Uint8ClampedArray(W * H * 4);
for (let p = 0; p < W * H; p++) { const o = p * 4, a = truth[o + 3]; for (let c = 0; c < 3; c++) input[o + c] = Math.round(truth[o + c] * a + 255 * (1 - a)); input[o + 3] = 255; }
const over = (rgb, a, bgc) => rgb * a + bgc * (1 - a);
function score(out) {
  let e = 0, n = 0, eEdge = 0, nEdge = 0, halo = 0, eyes = 255;
  for (let p = 0; p < W * H; p++) {
    const o = p * 4, ta = truth[o + 3], oa = out[o + 3] / 255; if (ta === 0 && oa === 0) continue;
    let pe = 0; for (let c = 0; c < 3; c++) for (const bgc of [0, 60]) pe += Math.abs(over(truth[o + c], ta, bgc) - over(out[o + c], oa, bgc));
    pe /= 6; e += pe; n++;
    if (ta > 0 && ta < 1) { eEdge += pe; nEdge++; let h = 0; for (let c = 0; c < 3; c++) h += over(out[o + c], oa, 0) - over(truth[o + c], ta, 0); halo += Math.max(0, h / 3); }
  }
  for (const [x, y] of [[61, 60], [93, 60], [60, 68]]) eyes = Math.min(eyes, out[(y * W + x) * 4 + 3]);
  return { all: e / n, edge: eEdge / nEdge, halo: halo / nEdge, eyes, corners: out[3] + out[(W * H - 1) * 4 + 3] };
}
(async () => {
  const gif = await Core.encodeGIF([{ rgba: input, delay: 5 }], W, H, { loop: 0, colors: 256, thr: 128 });
  const src = Core.decodeGIF(gif).frames[0].rgba;
  const det = Core.detectBackground([{ rgba: src }], W, H);
  const kl = det.keys.map(k => Core.lab(k.r, k.g, k.b)), naive = new Uint8ClampedArray(src);
  for (let p = 0; p < W * H; p++) { const o = p * 4, L = Core.lab(src[o], src[o + 1], src[o + 2]); if (Math.min(...kl.map(k => Core.deltaE(L, k))) <= det.tol) naive[o + 3] = 0; }
  const env = () => ({ keys: det.keys.map(k => ({ ...k })), cache: new Map(), plate: null, ov: null });
  const base = { ...Core.DEFAULTS, tol: det.tol, sharpen: 0 };
  const rows = [['penghapusan warna biasa', score(naive)], ['bawaan (tanpa pertajam)', score(Core.processFrame(src, W, H, base, env()).data)],
    ['tanpa dekontaminasi', score(Core.processFrame(src, W, H, { ...base, decon: false }, env()).data)],
    ['feather 0,6', score(Core.processFrame(src, W, H, { ...base, feather: 0.6 }, env()).data)],
    ['pertajam 20%', score(Core.processFrame(src, W, H, { ...base, sharpen: 20 }, env()).data)]];
  for (const [k, s] of rows) console.log(`${k.padEnd(26)} galat(semua) ${s.all.toFixed(2)}  galat(tepi) ${s.edge.toFixed(2)}  halo ${s.halo.toFixed(2)}  alfa mata ${s.eyes}`);
  const ours = rows[1][1], checks = [[ours.edge < 2, 'galat tepi < 2'], [ours.halo < 2, 'halo < 2'], [ours.eyes === 255, 'mata putih utuh'], [ours.corners === 0, 'sudut transparan'], [rows[0][1].edge > 10 * ours.edge, 'jauh lebih baik dari penghapusan biasa']];
  let fails = 0; for (const [c, m] of checks) { if (!c) fails++; console.log(c ? 'ok  ' : 'FAIL', m); }
  const s2 = Core.processFrame(src, W, H, { ...base, scale: 2 }, env()), sp = Core.processFrame(src, W, H, { ...base, scale: 2, pixel: true }, env());
  const okScale = s2.w === 320 && s2.h === 280 && sp.w === 320 && sp.h === 280; if (!okScale) fails++;
  console.log(okScale ? 'ok  ' : 'FAIL', 'skala 2x (halus & pixel art) = 320x280');
  if (fails) process.exitCode = 1;
})();
