// Decoder vs Pillow: composited frames of GIFs with each disposal mode (needs make_fixtures.py).
const Core = require('../src/core.js'); const fs = require('fs'); const path = require('path');
const OUT = path.join(__dirname, 'out');
const npy = f => { const b = fs.readFileSync(f); const hl = b.readUInt16LE(8); const hdr = b.slice(10, 10 + hl).toString(); const shape = hdr.match(/\(([^)]*)\)/)[1].split(',').filter(s => s.trim()).map(Number); return { shape, data: new Uint8Array(b.buffer, b.byteOffset + 10 + hl) }; };
let fails = 0;
for (const d of [0, 1, 2, 3]) {
  const g = Core.decodeGIF(fs.readFileSync(path.join(OUT, `pil_disp${d}.gif`))); const ref = npy(path.join(OUT, `pil_disp${d}.npy`));
  const [n, H, W] = ref.shape; let mism = 0;
  for (let k = 0; k < n; k++) for (let p = 0; p < W * H; p++) {
    const o = p * 4, r = (k * W * H + p) * 4, a1 = g.frames[k].rgba[o + 3] > 0, a2 = ref.data[r + 3] > 0;
    if (a1 !== a2) mism++; else if (a1 && (g.frames[k].rgba[o] !== ref.data[r] || g.frames[k].rgba[o + 1] !== ref.data[r + 1] || g.frames[k].rgba[o + 2] !== ref.data[r + 2])) mism++;
  }
  const ok = g.frames.length === n && g.loop === 2 && mism === 0 && g.frames.map(f => f.delay).join() === '3,4,5,6,7,8';
  if (!ok) fails++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} disposal ${d}: frames ${g.frames.length}/${n}, loop ${g.loop}, delays ${g.frames.map(f => f.delay)}, mismatched px ${mism}`);
}
if (fails) process.exitCode = 1;
