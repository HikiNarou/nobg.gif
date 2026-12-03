// Round-trip tests for the GIF encoder/decoder. Writes files for Pillow cross-checks.
const Core = require('../src/core.js');
const fs = require('fs');
const out = __dirname + '/out'; fs.mkdirSync(out, { recursive: true });
let fails = 0;
const ok = (c, m) => { if (!c) { fails++; console.log('FAIL', m); } else console.log('ok  ', m); };

function synth(W, H, n, colors) {
  const frames = [];
  for (let k = 0; k < n; k++) {
    const rgba = new Uint8ClampedArray(W * H * 4);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const o = (y * W + x) * 4;
      const cx = W / 2 + Math.cos(k / n * 6.283) * W / 4, cy = H / 2 + Math.sin(k / n * 6.283) * H / 4;
      const inside = (x - cx) ** 2 + (y - cy) ** 2 < (Math.min(W, H) / 4) ** 2;
      if (!inside && (x + y + k) % 7 !== 0) continue; // sparse dots outside
      if (colors > 255) { rgba[o] = (x * 255 / W) | 0; rgba[o + 1] = (y * 255 / H) | 0; rgba[o + 2] = (k * 40 + x * y) & 255; }
      else { const c = (x * 3 + y * 5 + k) % colors; rgba[o] = (c * 37) & 255; rgba[o + 1] = (c * 91) & 255; rgba[o + 2] = (c * 53) & 255; }
      rgba[o + 3] = 255;
    }
    frames.push({ rgba, delay: [0, 1, 2, 7, 13, 50, 3][k % 7] });
  }
  return frames;
}

(async () => {
  // 1. exact-palette path, odd size, mixed delays, loop variants
  for (const loop of [null, 0, 3]) {
    const W = 97, H = 61, fr = synth(W, H, 9, 200);
    const bytes = await Core.encodeGIF(fr, W, H, { loop, colors: 256, thr: 128, palette: 'local' });
    fs.writeFileSync(`${out}/exact_loop${loop}.gif`, bytes);
    const d = Core.decodeGIF(bytes);
    ok(d.frames.length === 9 && d.width === W && d.height === H, `exact loop=${loop}: frames/dims`);
    ok(d.loop === loop, `exact loop=${loop}: loop preserved (${d.loop})`);
    ok(d.frames.every((f, i) => f.delay === fr[i].delay), `exact loop=${loop}: delays preserved`);
    let diff = 0;
    d.frames.forEach((f, i) => { for (let j = 0; j < f.rgba.length; j++) if (f.rgba[j] !== (fr[i].rgba[j + 0] ?? 0) && !(j % 4 !== 3 && fr[i].rgba[j - (j % 4) + 3] === 0)) diff++; });
    ok(diff === 0, `exact loop=${loop}: pixel-exact (diff=${diff})`);
  }
  // 2. quantized path (>255 colours), with and without dither, global/local
  for (const [dither, palette] of [[false, 'local'], [true, 'local'], [false, 'global'], [true, 'global']]) {
    const W = 160, H = 120, fr = synth(W, H, 5, 999);
    const bytes = await Core.encodeGIF(fr, W, H, { loop: 0, colors: 256, thr: 128, palette, dither });
    fs.writeFileSync(`${out}/quant_${palette}_${dither}.gif`, bytes);
    const d = Core.decodeGIF(bytes);
    let err = 0, n = 0, amis = 0;
    d.frames.forEach((f, i) => { for (let p = 0; p < W * H; p++) { const o = p * 4; if ((f.rgba[o + 3] > 0) !== (fr[i].rgba[o + 3] > 0)) amis++; if (fr[i].rgba[o + 3]) { n++; err += Math.abs(f.rgba[o] - fr[i].rgba[o]) + Math.abs(f.rgba[o + 1] - fr[i].rgba[o + 1]) + Math.abs(f.rgba[o + 2] - fr[i].rgba[o + 2]); } } });
    ok(amis === 0, `quant ${palette} dither=${dither}: alpha mask exact`);
    ok(err / n / 3 < 12, `quant ${palette} dither=${dither}: mean abs err ${(err / n / 3).toFixed(2)}`);
    console.log('     size', bytes.length);
  }
  // 3. LZW stress: random 256-colour noise, large frame (forces table resets)
  {
    const W = 640, H = 480, rgba = new Uint8ClampedArray(W * H * 4); let s = 12345;
    const pal = []; for (let i = 0; i < 255; i++) pal.push([(i * 97) & 255, (i * 31) & 255, (i * 7 + 3) & 255]);
    for (let p = 0; p < W * H; p++) { s = (s * 16807) % 2147483647; const c = pal[s % 255]; rgba.set([c[0], c[1], c[2], 255], p * 4); }
    const bytes = await Core.encodeGIF([{ rgba, delay: 4 }], W, H, { loop: null, colors: 256, thr: 128 });
    fs.writeFileSync(`${out}/noise.gif`, bytes);
    const d = Core.decodeGIF(bytes); let diff = 0;
    for (let j = 0; j < rgba.length; j++) if (d.frames[0].rgba[j] !== rgba[j]) diff++;
    ok(diff === 0, `LZW noise 640x480 exact (diff=${diff}, ${bytes.length} bytes)`);
  }
  // 4. tiny / fully transparent frames
  {
    const W = 3, H = 2, a = new Uint8ClampedArray(W * H * 4), b = new Uint8ClampedArray(W * H * 4); b.set([255, 0, 0, 255], 4);
    const bytes = await Core.encodeGIF([{ rgba: a, delay: 5 }, { rgba: b, delay: 6 }, { rgba: a, delay: 7 }], W, H, { loop: 0, colors: 256, thr: 128 });
    fs.writeFileSync(`${out}/tiny.gif`, bytes);
    const d = Core.decodeGIF(bytes);
    ok(d.frames.length === 3 && d.frames[1].rgba[4] === 255 && d.frames[1].rgba[7] === 255 && d.frames[2].rgba[7] === 0 && d.frames[0].rgba.every(v => v === 0), 'tiny + empty frames, disposal clears');
  }
  // 5. load limits: frame thinning keeps total duration, downscale matches scaleRGBA of the full decode, TOO_LARGE
  {
    const W = 64, H = 48, fr = synth(W, H, 25, 200);
    const bytes = await Core.encodeGIF(fr, W, H, { loop: 0, colors: 256, thr: 128, palette: 'local' });
    const full = Core.decodeGIF(bytes), total = full.frames.reduce((s, f) => s + f.ms, 0);
    const d = Core.decodeGIF(bytes, { maxFrames: 10, maxPix: 32 * 24 * 9, maxSide: 16384 });
    ok(d.frames.length === 9 && d.srcN === 25 && d.srcW === W && d.srcH === H, `thin: 25 -> ${d.frames.length} frames (step 3)`);
    ok(d.width === 32 && d.height === 24, `downscale: ${d.width}x${d.height}`);
    ok(d.frames.reduce((s, f) => s + f.ms, 0) === total, 'thin: total duration kept');
    ok(d.frames.every(f => f.ms === Core.effMs(f.delay)), 'thin: delay and ms agree');
    ok(d.frames.every((f, i) => { const ref = Core.scaleRGBA(full.frames[i * 3].rgba, W, H, 32, 24); return f.rgba.every((v, j) => v === ref[j]); }), 'thin+downscale: frame i = scaleRGBA(full frame 3i)');
    const same = Core.decodeGIF(bytes, { maxFrames: 25, maxPix: W * H * 25, maxSide: W });
    ok(same.frames.length === 25 && same.width === W && same.frames.every((f, i) => f.delay === full.frames[i].delay && f.rgba.every((v, j) => v === full.frames[i].rgba[j])), 'at the limits: unchanged');
    const big = Uint8Array.from(bytes); big[6] = 20000 & 255; big[7] = 20000 >> 8; // logical screen width 20000
    let err = ''; try { Core.decodeGIF(big, { maxSide: 16384 }); } catch (e) { err = e.message; }
    ok(err === 'TOO_LARGE', `logical screen 20000 wide: ${err}`);
    const fd = Uint8Array.from(bytes); let at = 13 + 3 * (2 << (fd[10] & 7)) * (fd[10] >> 7);
    while (fd[at] === 0x21) { at += 2; while (fd[at]) at += fd[at] + 1; at++; } // skip extensions to the first descriptor
    ok(fd[at] === 0x2C, 'found first frame descriptor');
    fd[at + 7] = 0xFF; fd[at + 8] = 0xFF; // its height = 65535
    err = ''; try { Core.decodeGIF(fd, { maxSide: 16384 }); } catch (e) { err = e.message; }
    ok(err === 'TOO_LARGE', `frame descriptor 65535 tall: ${err}`);
  }
  console.log(fails ? `\n${fails} FAILED` : '\nall passed'); if (fails) process.exitCode = 1;
})();
