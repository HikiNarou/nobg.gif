/* core.js: pure processing (no DOM). GIF decode/encode, matting, resampling, WebP muxing. */
const Core = (() => {
'use strict';

/* ---------- byte writer ---------- */
class Bytes {
  constructor(n = 1 << 16) { this.a = new Uint8Array(n); this.n = 0; }
  ensure(k) {
    if (this.n + k <= this.a.length) return;
    let m = this.a.length * 2; while (m < this.n + k) m *= 2;
    const b = new Uint8Array(m); b.set(this.a.subarray(0, this.n)); this.a = b;
  }
  u8(v) { this.ensure(1); this.a[this.n++] = v & 255; }
  u16(v) { this.ensure(2); this.a[this.n++] = v & 255; this.a[this.n++] = (v >> 8) & 255; }
  u24(v) { this.ensure(3); this.a[this.n++] = v & 255; this.a[this.n++] = (v >> 8) & 255; this.a[this.n++] = (v >> 16) & 255; }
  u32(v) { this.ensure(4); for (let i = 0; i < 4; i++) this.a[this.n++] = (v >>> (8 * i)) & 255; }
  str(s) { this.ensure(s.length); for (let i = 0; i < s.length; i++) this.a[this.n++] = s.charCodeAt(i); }
  bytes(b, len = b.length) { this.ensure(len); this.a.set(len === b.length ? b : b.subarray(0, len), this.n); this.n += len; }
  out() { return this.a.slice(0, this.n); }
}

/* ---------- timing ---------- */
// Browsers show GIF delays of 0 or 1 centisecond as 100 ms.
const effMs = cs => (cs <= 1 ? 100 : cs * 10);
// A dropped frame's display time goes to the kept frame before it, so total duration stays the same.
function addDelay(f, cs) { f.ms += effMs(cs); f.delay = Math.min(65535, f.ms / 10); }
// Size that keeps W×H×n stored pixels within maxPix (same aspect ratio; never upscales).
function fitSize(W, H, n, maxPix) {
  const f = Math.sqrt(maxPix / (W * H * n));
  return f >= 1 ? [W, H] : [Math.max(1, Math.round(W * f)), Math.max(1, Math.round(H * f))];
}

/* ---------- GIF decoding ---------- */
function lzwDecode(minCode, data, npix) {
  const out = new Uint8Array(npix);
  const clear = 1 << minCode, eoi = clear + 1;
  const prefix = new Int16Array(4096), suffix = new Uint8Array(4096), first = new Uint8Array(4096), len = new Uint16Array(4096);
  for (let i = 0; i < clear; i++) { prefix[i] = -1; suffix[i] = i; first[i] = i; len[i] = 1; }
  let size = minCode + 1, mask = (1 << size) - 1, next = eoi + 1, prev = -1;
  let acc = 0, bits = 0, dp = 0, op = 0;
  const dl = data.length;
  outer: while (op < npix) {
    while (bits < size) { if (dp >= dl) break outer; acc |= data[dp++] << bits; bits += 8; }
    const code = acc & mask; acc >>>= size; bits -= size;
    if (code === clear) { size = minCode + 1; mask = (1 << size) - 1; next = eoi + 1; prev = -1; continue; }
    if (code === eoi) break;
    if (prev === -1) {
      if (code >= clear) break;
      out[op++] = code; prev = code; continue;
    }
    if (code > next || (code === next && next >= 4096)) break;
    if (next < 4096) {
      prefix[next] = prev;
      suffix[next] = code < next ? first[code] : first[prev];
      first[next] = first[prev];
      len[next] = len[prev] + 1;
      next++;
      if (next === mask + 1 && size < 12) { size++; mask = (1 << size) - 1; }
    }
    const L = len[code], lim = Math.min(op + L, npix);
    let k = code, o = op + L - 1;
    while (o >= lim) { k = prefix[k]; o--; }
    while (o >= op) { out[o--] = suffix[k]; k = prefix[k]; }
    op = lim; prev = code;
  }
  return { idx: out, n: op };
}

function interlaceRows(h) {
  const rows = new Int32Array(h); let j = 0;
  for (const [s, st] of [[0, 8], [4, 8], [2, 4], [1, 2]]) for (let y = s; y < h; y += st) rows[j++] = y;
  return rows;
}

const GRAY_CT = (() => { const t = new Uint8Array(768); for (let i = 0; i < 256; i++) t[i * 3] = t[i * 3 + 1] = t[i * 3 + 2] = i; return t; })();

// opts limit memory before anything big is allocated: maxSide rejects (TOO_LARGE), maxFrames keeps every
// step-th frame, maxPix downscales the stored frames. The work canvas stays full size for correct disposal.
function decodeGIF(input, { maxPix = Infinity, maxFrames = Infinity, maxSide = Infinity } = {}) {
  const u8 = input instanceof Uint8Array ? input : new Uint8Array(input);
  if (u8.length < 13 || u8[0] !== 0x47 || u8[1] !== 0x49 || u8[2] !== 0x46 || u8[3] !== 0x38) throw new Error('NOT_GIF');
  const end = u8.length; let pos = 6;
  const rd = () => { if (pos >= end) throw new Error('EOF'); return u8[pos++]; };
  const rd16 = () => rd() | (rd() << 8);
  const readSubs = () => {
    const parts = []; let total = 0;
    for (;;) {
      if (pos >= end) return { data: join(parts, total), ok: false };
      const n = u8[pos++];
      if (n === 0) return { data: join(parts, total), ok: true };
      const e = Math.min(end, pos + n);
      parts.push(u8.subarray(pos, e)); total += e - pos;
      const short = e < pos + n; pos = e;
      if (short) return { data: join(parts, total), ok: false };
    }
  };
  let W = rd16(), H = rd16();
  const pk = rd(); rd(); rd();
  let gct = null;
  if (pk & 0x80) { const n = 3 * (2 << (pk & 7)); gct = u8.subarray(pos, Math.min(end, pos + n)); pos += n; }
  const raws = []; let loop = null, gce = null, truncated = false;
  try {
    while (pos < end) {
      const b = u8[pos++];
      if (b === 0x3B) break;
      if (b === 0x21) {
        const label = rd();
        const blk = readSubs(); const d = blk.data;
        if (label === 0xF9 && d.length >= 4) gce = { disposal: (d[0] >> 2) & 7, trans: (d[0] & 1) ? d[3] : -1, delay: d[1] | (d[2] << 8) };
        else if (label === 0xFF && d.length >= 14) {
          const id = String.fromCharCode(...d.subarray(0, 11));
          if ((id === 'NETSCAPE2.0' || id === 'ANIMEXTS1.0') && d[11] === 1) loop = d[12] | (d[13] << 8);
        }
        if (!blk.ok) { truncated = true; break; }
      } else if (b === 0x2C) {
        const x = rd16(), y = rd16(), w = rd16(), h = rd16(), p = rd();
        let ct = gct;
        if (p & 0x80) { const n = 3 * (2 << (p & 7)); if (pos + n > end) throw new Error('EOF'); ct = u8.subarray(pos, pos + n); pos += n; }
        const minCode = rd();
        const blk = readSubs();
        raws.push({ x, y, w, h, ct, inter: !!(p & 0x40), minCode, data: blk.data, gce });
        gce = null;
        if (!blk.ok) { truncated = true; break; }
      } else if (b === 0x00) { continue; }
      else { truncated = true; break; }
    }
  } catch (e) { truncated = true; }
  if (!raws.length) throw new Error('NO_FRAMES');
  if (!W || !H) { for (const r of raws) { W = Math.max(W, r.x + r.w); H = Math.max(H, r.y + r.h); } }
  if (W > maxSide || H > maxSide || raws.some(r => r.w > maxSide || r.h > maxSide)) throw new Error('TOO_LARGE');
  const n = raws.length, step = Math.max(1, Math.ceil(n / maxFrames));
  const [W2, H2] = fitSize(W, H, Math.ceil(n / step), maxPix), scaled = W2 !== W || H2 !== H;
  const N = W * H, canvas = new Uint8ClampedArray(N * 4), frames = [];
  let prev = null, saved = null;
  for (let i = 0; i < n; i++) {
    const r = raws[i];
    if (prev) {
      if (prev.disp === 2) clearRect(canvas, W, H, prev.x, prev.y, prev.w, prev.h);
      else if (prev.disp === 3 && saved) canvas.set(saved);
    }
    const disp = r.gce ? r.gce.disposal : 0;
    saved = disp === 3 ? canvas.slice() : null;
    if (r.w > 0 && r.h > 0 && r.minCode >= 1 && r.minCode <= 11) {
      const { idx, n } = lzwDecode(r.minCode, r.data, r.w * r.h);
      const rows = r.inter ? interlaceRows(r.h) : null;
      const ct = r.ct && r.ct.length >= 6 ? r.ct : GRAY_CT, ncol = (ct.length / 3) | 0;
      const tr = r.gce ? r.gce.trans : -1;
      for (let j = 0; j < r.h; j++) {
        const yy = r.y + (rows ? rows[j] : j); if (yy >= H) continue;
        const rowBase = j * r.w;
        for (let i = 0; i < r.w; i++) {
          const k = rowBase + i; if (k >= n) break;
          const xx = r.x + i; if (xx >= W) break;
          const ci = idx[k]; if (ci === tr || ci >= ncol) continue;
          const o = (yy * W + xx) * 4;
          canvas[o] = ct[ci * 3]; canvas[o + 1] = ct[ci * 3 + 1]; canvas[o + 2] = ct[ci * 3 + 2]; canvas[o + 3] = 255;
        }
      }
    }
    const delay = r.gce ? r.gce.delay : 0;
    if (i % step) addDelay(frames[frames.length - 1], delay);
    else frames.push({ rgba: scaled ? scaleRGBA(canvas, W, H, W2, H2) : canvas.slice(), delay, ms: effMs(delay) });
    prev = { disp, x: r.x, y: r.y, w: r.w, h: r.h };
  }
  return { width: W2, height: H2, frames, loop, truncated, srcW: W, srcH: H, srcN: n };
}
function join(parts, total) {
  if (parts.length === 1) return parts[0];
  const o = new Uint8Array(total); let p = 0; for (const a of parts) { o.set(a, p); p += a.length; } return o;
}
function clearRect(c, W, H, x, y, w, h) {
  for (let yy = Math.max(0, y); yy < Math.min(H, y + h); yy++) c.fill(0, (yy * W + Math.max(0, x)) * 4, (yy * W + Math.min(W, x + w)) * 4);
}

/* ---------- colour ---------- */
const LIN = new Float32Array(256);
for (let i = 0; i < 256; i++) { const c = i / 255; LIN[i] = c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); }
const fl = t => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
function labOf(r, g, b, out, o) {
  const R = LIN[r], G = LIN[g], B = LIN[b];
  const fx = fl((0.4124564 * R + 0.3575761 * G + 0.1804375 * B) / 0.95047);
  const fy = fl(0.2126729 * R + 0.7151522 * G + 0.0721750 * B);
  const fz = fl((0.0193339 * R + 0.1191920 * G + 0.9503041 * B) / 1.08883);
  out[o] = 116 * fy - 16; out[o + 1] = 500 * (fx - fy); out[o + 2] = 200 * (fy - fz);
}
let labStore = new Float32Array(3 * 65536), labN = 0;
const labIdx = new Map();
function labKey(key) {
  let i = labIdx.get(key);
  if (i === undefined) {
    if (labIdx.size > 1500000) { labIdx.clear(); labN = 0; }
    if ((labN + 1) * 3 > labStore.length) { const n = new Float32Array(labStore.length * 2); n.set(labStore); labStore = n; }
    i = labN++; labOf(key >> 16, (key >> 8) & 255, key & 255, labStore, i * 3); labIdx.set(key, i);
  }
  return i * 3;
}
function lab(r, g, b) { const o = new Float32Array(3); labOf(r, g, b, o, 0); return o; }
function deltaE(a, b) { const x = a[0] - b[0], y = a[1] - b[1], z = a[2] - b[2]; return Math.sqrt(x * x + y * y + z * z); }
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/* ---------- background analysis ---------- */
function detectBackground(frames, W, H) {
  const pick = [];
  const n = frames.length, m = Math.min(n, 6);
  for (let i = 0; i < m; i++) pick.push(Math.round(i * (n - 1) / Math.max(1, m - 1)));
  const bins = new Map(); let opaque = 0, transp = 0;
  const samples = [];
  const depth = Math.min(2, W, H);
  const visit = (rgba, x, y) => {
    const o = (y * W + x) * 4;
    if (rgba[o + 3] < 128) { transp++; return; }
    opaque++;
    const r = rgba[o], g = rgba[o + 1], b = rgba[o + 2];
    const k = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
    let e = bins.get(k); if (!e) { e = [0, 0, 0, 0]; bins.set(k, e); }
    e[0]++; e[1] += r; e[2] += g; e[3] += b;
    if (samples.length < 40000) samples.push((r << 16) | (g << 8) | b);
  };
  for (const fi of [...new Set(pick)]) {
    const rgba = frames[fi].rgba;
    for (let d = 0; d < depth; d++) {
      for (let x = 0; x < W; x++) { visit(rgba, x, d); visit(rgba, x, H - 1 - d); }
      for (let y = depth; y < H - depth; y++) { visit(rgba, d, y); visit(rgba, W - 1 - d, y); }
    }
  }
  const sorted = [...bins.values()].sort((a, b) => b[0] - a[0]);
  const cl = [];
  for (const e of sorted) {
    const r = e[1] / e[0], g = e[2] / e[0], b = e[3] / e[0], L = lab(Math.round(r), Math.round(g), Math.round(b));
    let best = null, bd = 12;
    for (const c of cl) { const dd = deltaE(L, c.lab); if (dd < bd) { bd = dd; best = c; } }
    if (best) { best.n += e[0]; best.r += e[1]; best.g += e[2]; best.b += e[3]; }
    else if (cl.length < 12) cl.push({ n: e[0], r: e[1], g: e[2], b: e[3], lab: L });
  }
  const keys = cl.filter(c => c.n / Math.max(1, opaque) >= 0.05).sort((a, b) => b.n - a.n).slice(0, 3)
    .map(c => ({ r: Math.round(c.r / c.n), g: Math.round(c.g / c.n), b: Math.round(c.b / c.n), share: c.n / opaque }));
  const coverage = keys.reduce((s, k) => s + k.share, 0);
  let tol = 12;
  if (keys.length && samples.length) {
    const kl = keys.map(k => lab(k.r, k.g, k.b));
    const ds = [];
    for (const v of samples) {
      const L = lab(v >> 16, (v >> 8) & 255, v & 255); let mn = 1e9;
      for (const k of kl) mn = Math.min(mn, deltaE(L, k));
      if (mn < 30) ds.push(mn);
    }
    ds.sort((a, b) => a - b);
    if (ds.length) tol = Math.round(Math.min(30, Math.max(8, ds[Math.floor(ds.length * 0.92)] + 6)));
  }
  return { keys, coverage, transparentShare: transp / Math.max(1, opaque + transp), tol };
}

function computePlate(frames, W, H) {
  const N = W * H, n = frames.length, m = Math.min(n, 31), idx = [];
  for (let i = 0; i < m; i++) idx.push(Math.round(i * (n - 1) / Math.max(1, m - 1)));
  const rgb = new Uint8Array(N * 3), labA = new Float32Array(N * 3);
  const lum = new Float32Array(m), ord = new Int32Array(m);
  for (let p = 0; p < N; p++) {
    let c = 0;
    for (let j = 0; j < m; j++) {
      const s = frames[idx[j]].rgba, o = p * 4;
      if (s[o + 3] < 128) continue;
      lum[c] = s[o] * 0.299 + s[o + 1] * 0.587 + s[o + 2] * 0.114; ord[c] = idx[j]; c++;
    }
    if (!c) continue;
    for (let a = 1; a < c; a++) { const v = lum[a], f = ord[a]; let b = a - 1; while (b >= 0 && lum[b] > v) { lum[b + 1] = lum[b]; ord[b + 1] = ord[b]; b--; } lum[b + 1] = v; ord[b + 1] = f; }
    const s = frames[ord[c >> 1]].rgba, o = p * 4;
    rgb[p * 3] = s[o]; rgb[p * 3 + 1] = s[o + 1]; rgb[p * 3 + 2] = s[o + 2];
    labOf(s[o], s[o + 1], s[o + 2], labA, p * 3);
  }
  // Blurred plate + per-pixel noise floor (median distance over frames) make the
  // comparison robust against GIF dithering and palette shimmer between frames.
  const blab = boxLab(labA, W, H), m2 = Math.min(n, 12), D = new Uint8Array(m2 * N), noise = new Float32Array(N), tmp = new Uint8Array(m2);
  for (let j = 0; j < m2; j++) {
    const L = boxLab(frameLab(frames[Math.round(j * (n - 1) / Math.max(1, m2 - 1))].rgba, N, labA), W, H);
    for (let p = 0; p < N; p++) { const q = p * 3, a = L[q] - blab[q], b = L[q + 1] - blab[q + 1], c = L[q + 2] - blab[q + 2]; D[j * N + p] = Math.min(255, Math.round(Math.sqrt(a * a + b * b + c * c) * 4)); }
  }
  for (let p = 0; p < N; p++) { for (let j = 0; j < m2; j++) tmp[j] = D[j * N + p]; tmp.sort(); noise[p] = tmp[m2 >> 1] / 4; }
  return { rgb, lab: labA, blab, noise };
}
function frameLab(rgba, N, fallback) {
  const L = new Float32Array(N * 3);
  for (let p = 0, o = 0; p < N; p++, o += 4) {
    const q = p * 3;
    if (rgba[o + 3] < 128) { L[q] = fallback[q]; L[q + 1] = fallback[q + 1]; L[q + 2] = fallback[q + 2]; continue; }
    const li = labKey((rgba[o] << 16) | (rgba[o + 1] << 8) | rgba[o + 2]);
    L[q] = labStore[li]; L[q + 1] = labStore[li + 1]; L[q + 2] = labStore[li + 2];
  }
  return L;
}
function boxLab(L, W, H) {
  const T = new Float32Array(L.length), O = new Float32Array(L.length);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const x0 = Math.max(0, x - 1), x1 = Math.min(W - 1, x + 1), q = (y * W + x) * 3, k = 1 / (x1 - x0 + 1);
    for (let c = 0; c < 3; c++) { let v = 0; for (let xx = x0; xx <= x1; xx++) v += L[(y * W + xx) * 3 + c]; T[q + c] = v * k; }
  }
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const y0 = Math.max(0, y - 1), y1 = Math.min(H - 1, y + 1), q = (y * W + x) * 3, k = 1 / (y1 - y0 + 1);
    for (let c = 0; c < 3; c++) { let v = 0; for (let yy = y0; yy <= y1; yy++) v += T[(yy * W + x) * 3 + c]; O[q + c] = v * k; }
  }
  return O;
}

/* ---------- matting pipeline ---------- */
const DEFAULTS = Object.freeze({ mode: 'flood', tol: 12, edge: 2, shift: 0, feather: 0, decon: true, minIsland: 8, minHole: 0, sharpen: 20, denoise: 0, scale: 1, pixel: false });

function flipSmall(bg, val, limit, W, H, prot, conn8, skipBorder) {
  const N = W * H, seen = new Uint8Array(N), stack = new Int32Array(N), comp = new Int32Array(N);
  for (let s0 = 0; s0 < N; s0++) {
    if (seen[s0] || bg[s0] !== val) continue;
    let sp = 0, cn = 0, protect = false, border = false;
    stack[sp++] = s0; seen[s0] = 1;
    while (sp) {
      const p = stack[--sp]; comp[cn++] = p;
      if (!protect && prot(p)) protect = true;
      const x = p % W, y = (p - x) / W;
      if (x === 0 || y === 0 || x === W - 1 || y === H - 1) border = true;
      for (let dy = -1; dy <= 1; dy++) {
        const yy = y + dy; if (yy < 0 || yy >= H) continue;
        for (let dx = -1; dx <= 1; dx++) {
          if (!dx && !dy) continue; if (!conn8 && dx && dy) continue;
          const xx = x + dx; if (xx < 0 || xx >= W) continue;
          const q = yy * W + xx;
          if (!seen[q] && bg[q] === val) { seen[q] = 1; stack[sp++] = q; }
        }
      }
    }
    if (cn < limit && !protect && !(skipBorder && border)) for (let i = 0; i < cn; i++) bg[comp[i]] = 1 - val;
  }
}

function chamfer(bg, W, H) {
  const N = W * H, D = new Float32Array(N), S2 = Math.SQRT2;
  for (let p = 0; p < N; p++) D[p] = bg[p] ? 0 : 1e9;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const p = y * W + x; let v = D[p]; if (!v) continue;
    if (x > 0) v = Math.min(v, D[p - 1] + 1);
    if (y > 0) { v = Math.min(v, D[p - W] + 1); if (x > 0) v = Math.min(v, D[p - W - 1] + S2); if (x < W - 1) v = Math.min(v, D[p - W + 1] + S2); }
    D[p] = v;
  }
  for (let y = H - 1; y >= 0; y--) for (let x = W - 1; x >= 0; x--) {
    const p = y * W + x; let v = D[p]; if (!v) continue;
    if (x < W - 1) v = Math.min(v, D[p + 1] + 1);
    if (y < H - 1) { v = Math.min(v, D[p + W] + 1); if (x < W - 1) v = Math.min(v, D[p + W + 1] + S2); if (x > 0) v = Math.min(v, D[p + W - 1] + S2); }
    D[p] = v;
  }
  return D;
}

function morph(A, W, H, grow, square) {
  const B = new Float32Array(A.length);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const p = y * W + x; let v = A[p];
    for (let dy = -1; dy <= 1; dy++) {
      const yy = y + dy; if (yy < 0 || yy >= H) continue;
      for (let dx = -1; dx <= 1; dx++) {
        if ((!dx && !dy) || (!square && dx && dy)) continue;
        const xx = x + dx; if (xx < 0 || xx >= W) continue;
        const q = A[yy * W + xx];
        v = grow ? (q > v ? q : v) : (q < v ? q : v);
      }
    }
    B[p] = v;
  }
  return B;
}

function gaussBlur(A, W, H, sigma) {
  if (sigma <= 0) return A;
  const r = Math.max(1, Math.ceil(sigma * 2.5)), k = new Float32Array(2 * r + 1);
  let s = 0; for (let i = -r; i <= r; i++) { k[i + r] = Math.exp(-(i * i) / (2 * sigma * sigma)); s += k[i + r]; }
  for (let i = 0; i < k.length; i++) k[i] /= s;
  const tmp = new Float32Array(A.length);
  for (let y = 0; y < H; y++) { const b = y * W;
    for (let x = 0; x < W; x++) { let v = 0; for (let i = -r; i <= r; i++) v += A[b + Math.min(W - 1, Math.max(0, x + i))] * k[i + r]; tmp[b + x] = v; } }
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let v = 0; for (let i = -r; i <= r; i++) v += tmp[Math.min(H - 1, Math.max(0, y + i)) * W + x] * k[i + r]; A[y * W + x] = v; }
  return A;
}

function pad(col, valid, A, W, H, K, src) {
  const N = W * H, mark = new Int32Array(N);
  let front = [];
  for (let p = 0; p < N; p++) {
    if (!valid[p]) continue;
    const x = p % W, y = (p - x) / W;
    if ((x > 0 && !valid[p - 1]) || (x < W - 1 && !valid[p + 1]) || (y > 0 && !valid[p - W]) || (y < H - 1 && !valid[p + W])) front.push(p);
  }
  for (let layer = 1; layer <= K && front.length; layer++) {
    const next = [];
    for (const p of front) {
      const x = p % W, y = (p - x) / W;
      for (let dy = -1; dy <= 1; dy++) { const yy = y + dy; if (yy < 0 || yy >= H) continue;
        for (let dx = -1; dx <= 1; dx++) { const xx = x + dx; if (xx < 0 || xx >= W) continue;
          const q = yy * W + xx; if (!valid[q] && mark[q] !== layer) { mark[q] = layer; next.push(q); } } }
    }
    const tmp = new Float32Array(next.length * 3);
    next.forEach((q, i) => {
      const x = q % W, y = (q - x) / W; let r = 0, g = 0, b = 0, c = 0;
      for (let dy = -1; dy <= 1; dy++) { const yy = y + dy; if (yy < 0 || yy >= H) continue;
        for (let dx = -1; dx <= 1; dx++) { const xx = x + dx; if (xx < 0 || xx >= W) continue;
          const s = yy * W + xx; if (valid[s]) { r += col[s * 3]; g += col[s * 3 + 1]; b += col[s * 3 + 2]; c++; } } }
      tmp[i * 3] = r / c; tmp[i * 3 + 1] = g / c; tmp[i * 3 + 2] = b / c;
    });
    next.forEach((q, i) => { col[q * 3] = tmp[i * 3]; col[q * 3 + 1] = tmp[i * 3 + 1]; col[q * 3 + 2] = tmp[i * 3 + 2]; valid[q] = 1; });
    front = next;
  }
  for (let p = 0; p < N; p++) if (A[p] > 0 && !valid[p]) { col[p * 3] = src[p * 4]; col[p * 3 + 1] = src[p * 4 + 1]; col[p * 3 + 2] = src[p * 4 + 2]; }
}

function bilateral(col, A, W, H, strength) {
  const sr = 6 + strength * 0.28, inv = 1 / (2 * sr * sr), out = new Float32Array(col.length);
  out.set(col);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const p = y * W + x; if (A[p] <= 0) continue;
    const cr = col[p * 3], cg = col[p * 3 + 1], cb = col[p * 3 + 2];
    let r = 0, g = 0, b = 0, ws = 0;
    for (let dy = -1; dy <= 1; dy++) { const yy = y + dy; if (yy < 0 || yy >= H) continue;
      for (let dx = -1; dx <= 1; dx++) { const xx = x + dx; if (xx < 0 || xx >= W) continue;
        const q = yy * W + xx; if (A[q] <= 0) continue;
        const qr = col[q * 3], qg = col[q * 3 + 1], qb = col[q * 3 + 2];
        const d2 = ((qr - cr) ** 2 + (qg - cg) ** 2 + (qb - cb) ** 2) / 3;
        const w = (dx && dy ? 0.45 : dx || dy ? 0.7 : 1) * Math.exp(-d2 * inv) * A[q];
        r += qr * w; g += qg * w; b += qb * w; ws += w; } }
    out[p * 3] = r / ws; out[p * 3 + 1] = g / ws; out[p * 3 + 2] = b / ws;
  }
  col.set(out);
}

function cubic(x) { x = Math.abs(x); return x < 1 ? 1.5 * x * x * x - 2.5 * x * x + 1 : x < 2 ? -0.5 * x * x * x + 2.5 * x * x - 4 * x + 2 : 0; }
function weights1D(n, n2) {
  const f = n2 / n, sc = f < 1 ? f : 1, sup = 2 / sc;
  const start = new Int32Array(n2 + 1), idx = [], w = [];
  for (let i = 0; i < n2; i++) {
    start[i] = idx.length;
    const c = (i + 0.5) / f - 0.5, lo = Math.ceil(c - sup), hi = Math.floor(c + sup);
    let sum = 0; const s0 = idx.length;
    for (let j = lo; j <= hi; j++) { const v = cubic((j - c) * sc); if (!v) continue; idx.push(Math.min(n - 1, Math.max(0, j))); w.push(v); sum += v; }
    for (let k = s0; k < w.length; k++) w[k] /= sum;
  }
  start[n2] = idx.length;
  return { start, idx: Int32Array.from(idx), w: Float32Array.from(w) };
}
function resample(src, W, H, W2, H2) {
  const N = W * H, P = new Float32Array(N * 4);
  for (let p = 0, o = 0; p < N; p++, o += 4) { const a = src[o + 3] / 255; P[o] = src[o] * a; P[o + 1] = src[o + 1] * a; P[o + 2] = src[o + 2] * a; P[o + 3] = src[o + 3]; }
  const wx = weights1D(W, W2), wy = weights1D(H, H2);
  const T = new Float32Array(W2 * H * 4);
  for (let y = 0; y < H; y++) for (let i = 0; i < W2; i++) {
    let r = 0, g = 0, b = 0, a = 0;
    for (let k = wx.start[i]; k < wx.start[i + 1]; k++) { const o = (y * W + wx.idx[k]) * 4, w = wx.w[k]; r += P[o] * w; g += P[o + 1] * w; b += P[o + 2] * w; a += P[o + 3] * w; }
    const o = (y * W2 + i) * 4; T[o] = r; T[o + 1] = g; T[o + 2] = b; T[o + 3] = a;
  }
  const out = new Uint8ClampedArray(W2 * H2 * 4);
  for (let j = 0; j < H2; j++) for (let x = 0; x < W2; x++) {
    let r = 0, g = 0, b = 0, a = 0;
    for (let k = wy.start[j]; k < wy.start[j + 1]; k++) { const o = (wy.idx[k] * W2 + x) * 4, w = wy.w[k]; r += T[o] * w; g += T[o + 1] * w; b += T[o + 2] * w; a += T[o + 3] * w; }
    const o = (j * W2 + x) * 4;
    a = Math.min(255, Math.max(0, a));
    if (a < 0.5) { out[o + 3] = 0; continue; }
    const k = 255 / a; out[o] = r * k; out[o + 1] = g * k; out[o + 2] = b * k; out[o + 3] = a;
  }
  return out;
}
function nearest(src, W, H, W2, H2) {
  const out = new Uint8ClampedArray(W2 * H2 * 4), u = new Uint32Array(src.buffer, src.byteOffset, W * H), v = new Uint32Array(out.buffer);
  for (let j = 0; j < H2; j++) { const sy = Math.min(H - 1, Math.floor((j + 0.5) * H / H2));
    for (let i = 0; i < W2; i++) v[j * W2 + i] = u[sy * W + Math.min(W - 1, Math.floor((i + 0.5) * W / W2))]; }
  return out;
}
function sharpen(out, W, H, amount, sigma) {
  const N = W * H, Cr = new Float32Array(N), Cg = new Float32Array(N), Cb = new Float32Array(N), Aa = new Float32Array(N);
  for (let p = 0, o = 0; p < N; p++, o += 4) { const a = out[o + 3] / 255; Aa[p] = a; Cr[p] = out[o] * a; Cg[p] = out[o + 1] * a; Cb[p] = out[o + 2] * a; }
  for (const ch of [Cr, Cg, Cb, Aa]) gaussBlur(ch, W, H, sigma);
  for (let p = 0, o = 0; p < N; p++, o += 4) {
    if (out[o + 3] === 0 || Aa[p] < 1e-4) continue;
    const ia = 1 / Aa[p];
    for (let c = 0; c < 3; c++) {
      const v = out[o + c], bl = (c === 0 ? Cr : c === 1 ? Cg : Cb)[p] * ia, d = v - bl;
      if (Math.abs(d) > 2) out[o + c] = v + amount * d;
    }
  }
}

/* Brush overlay for one frame: strokes for this frame (f) win over strokes for all frames (g). 0 none, 1 keep, 2 remove. */
function mergeOv(g, f) {
  if (!f) return g; if (!g) return f;
  const m = g.slice(); for (let p = 0; p < m.length; p++) if (f[p]) m[p] = f[p]; return m;
}

/* env: { keys:[{r,g,b}], cache:Map, plate:{rgb,lab}|null, ov:Uint8Array|null } */
function processFrame(src, W, H, s, env) {
  const N = W * H, T = s.tol, R = s.pixel ? 0 : s.edge, ov = env.ov || null;
  const plate = s.mode === 'plate' ? env.plate : null;
  const keys = env.keys || [], kc = env.cache || new Map();
  for (const k of keys) if (!k.lab) k.lab = lab(k.r, k.g, k.b);
  const d = new Float32Array(N), tr = new Uint8Array(N);
  const FL = plate ? boxLab(frameLab(src, N, plate.lab), W, H) : null, PL = plate ? plate.blab : null;
  for (let p = 0, o = 0; p < N; p++, o += 4) {
    if (src[o + 3] < 128) { tr[p] = 1; continue; }
    const key = (src[o] << 16) | (src[o + 1] << 8) | src[o + 2];
    if (plate) {
      const q = p * 3, a = FL[q] - PL[q], b = FL[q + 1] - PL[q + 1], c = FL[q + 2] - PL[q + 2];
      d[p] = Math.max(0, Math.sqrt(a * a + b * b + c * c) - 1.5 * plate.noise[p]);
    } else {
      let v = kc.get(key);
      if (v === undefined) {
        v = 1e9; const li = labKey(key);
        for (const k of keys) { const a = labStore[li] - k.lab[0], b = labStore[li + 1] - k.lab[1], c = labStore[li + 2] - k.lab[2]; const e = Math.sqrt(a * a + b * b + c * c); if (e < v) v = e; }
        kc.set(key, v);
      }
      d[p] = v;
    }
  }
  const keep = p => ov !== null && ov[p] === 1 && !tr[p];
  const forced = p => ov !== null && ov[p] === 2;
  const bg = new Uint8Array(N);
  if (s.mode === 'flood' && !plate) {
    const q = new Int32Array(N); let qh = 0, qt = 0;
    const push = p => { if (!bg[p] && !keep(p) && (tr[p] || d[p] <= T || forced(p))) { bg[p] = 1; q[qt++] = p; } };
    for (let x = 0; x < W; x++) { push(x); push((H - 1) * W + x); }
    for (let y = 0; y < H; y++) { push(y * W); push(y * W + W - 1); }
    for (let p = 0; p < N; p++) if ((tr[p] || forced(p)) && !bg[p] && !keep(p)) { bg[p] = 1; q[qt++] = p; }
    while (qh < qt) {
      const p = q[qh++], x = p % W;
      if (x > 0) push(p - 1); if (x < W - 1) push(p + 1); if (p >= W) push(p - W); if (p < N - W) push(p + W);
    }
  } else {
    for (let p = 0; p < N; p++) bg[p] = keep(p) ? 0 : (tr[p] || forced(p) || d[p] <= T) ? 1 : 0;
  }
  if (s.minIsland > 0) flipSmall(bg, 0, s.minIsland, W, H, keep, true, false);
  if (s.minHole > 0) flipSmall(bg, 1, s.minHole, W, H, p => tr[p] || forced(p), false, true);

  const A = new Float32Array(N), col = new Float32Array(N * 3), valid = new Uint8Array(N);
  for (let p = 0, o = 0; p < N; p++, o += 4) if (!bg[p]) { A[p] = 1; valid[p] = 1; col[p * 3] = src[o]; col[p * 3 + 1] = src[o + 1]; col[p * 3 + 2] = src[o + 2]; }

  if (R > 0) {
    const dist = chamfer(bg, W, H);
    const rb = Math.max(2, Math.ceil(R) + 1), rf = Math.ceil(R) + 2, S2 = Math.max(6, T * 0.75);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const p = y * W + x, isBg = bg[p];
      if (!isBg) { if (dist[p] > R) continue; }
      else {
        if (tr[p] || forced(p)) continue;
        let nb = false;
        for (let dy = -1; dy <= 1 && !nb; dy++) { const yy = y + dy; if (yy < 0 || yy >= H) continue;
          for (let dx = -1; dx <= 1; dx++) { const xx = x + dx; if (xx < 0 || xx >= W) continue; if (!bg[yy * W + xx]) { nb = true; break; } } }
        if (!nb) continue;
      }
      const o = p * 4, Cr = src[o], Cg = src[o + 1], Cb = src[o + 2];
      let Br = 0, Bg = 0, Bb = 0, bn = 0;
      if (plate) { Br = plate.rgb[p * 3]; Bg = plate.rgb[p * 3 + 1]; Bb = plate.rgb[p * 3 + 2]; bn = 1; }
      else {
        for (let dy = -rb; dy <= rb; dy++) { const yy = y + dy; if (yy < 0 || yy >= H) continue;
          for (let dx = -rb; dx <= rb; dx++) { const xx = x + dx; if (xx < 0 || xx >= W) continue;
            const q = yy * W + xx; if (!bg[q] || tr[q] || forced(q) || d[q] > T) continue;
            Br += src[q * 4]; Bg += src[q * 4 + 1]; Bb += src[q * 4 + 2]; bn++; } }
        if (bn) { Br /= bn; Bg /= bn; Bb /= bn; }
        else if (keys.length) {
          let bk = keys[0], bd = 1e9; const L = lab(Cr, Cg, Cb);
          for (const k of keys) { const e = deltaE(L, k.lab); if (e < bd) { bd = e; bk = k; } }
          Br = bk.r; Bg = bk.g; Bb = bk.b; bn = 1;
        }
      }
      if (!bn) continue;
      // Core candidates (fully inside the subject) prefer the explanation with the highest alpha;
      // without any core pixel nearby (hair-thin lines) unmix toward the farthest collinear colour.
      let best = 1e18, bt = 1, bres = 1e18, Fr = Cr, Fg = Cg, Fb = Cb;
      let best2 = 1e18, bt2 = 1, bres2 = 1e18, Fr2 = Cr, Fg2 = Cg, Fb2 = Cb;
      for (let dy = -rf; dy <= rf; dy++) { const yy = y + dy; if (yy < 0 || yy >= H) continue;
        for (let dx = -rf; dx <= rf; dx++) { const xx = x + dx; if (xx < 0 || xx >= W) continue;
          const q = yy * W + xx; if (q === p || bg[q]) continue;
          const qr = src[q * 4], qg = src[q * 4 + 1], qb = src[q * 4 + 2];
          const vr = qr - Br, vg = qg - Bg, vb = qb - Bb, vv = vr * vr + vg * vg + vb * vb;
          if (vv < 64) continue;
          let t = ((Cr - Br) * vr + (Cg - Bg) * vg + (Cb - Bb) * vb) / vv;
          t = t < 0 ? 0 : t > 1 ? 1 : t;
          const er = Cr - Br - t * vr, eg = Cg - Bg - t * vg, eb = Cb - Bb - t * vb, res = er * er + eg * eg + eb * eb;
          const sp = (dx * dx + dy * dy) * 6;
          if (dist[q] > R) { const cost = res + (1 - t) * 120 + sp; if (cost < best) { best = cost; bt = t; bres = res; Fr = qr; Fg = qg; Fb = qb; } }
          else { const cost = res + t * 160 + sp; if (cost < best2) { best2 = cost; bt2 = t; bres2 = res; Fr2 = qr; Fg2 = qg; Fb2 = qb; } } } }
      if (bres > 2500 && bres2 <= 2500) { best = best2; bt = bt2; bres = bres2; Fr = Fr2; Fg = Fg2; Fb = Fb2; }
      let a, cr = Cr, cg = Cg, cb = Cb;
      if (best >= 1e18 || bres > 2500) {
        a = isBg ? 0 : smooth(T, T + S2, d[p]);
      } else {
        a = isBg ? Math.min(bt, 0.6) : bt;
        if (a > 0.004 && a < 0.995 && s.decon) {
          const w = smooth(0.12, 0.55, a);
          const ur = Math.min(255, Math.max(0, Br + (Cr - Br) / a)), ug = Math.min(255, Math.max(0, Bg + (Cg - Bg) / a)), ub = Math.min(255, Math.max(0, Bb + (Cb - Bb) / a));
          cr = Fr + (ur - Fr) * w; cg = Fg + (ug - Fg) * w; cb = Fb + (ub - Fb) * w;
        }
      }
      if (a < 0.04) a = 0; else if (a > 0.97) a = 1;
      A[p] = a;
      if (a > 0) { valid[p] = 1; col[p * 3] = cr; col[p * 3 + 1] = cg; col[p * 3 + 2] = cb; }
      else valid[p] = 0;
    }
  }
  let AA = A;
  if (s.shift) { const r = Math.abs(s.shift); for (let i = 0; i < r; i++) AA = morph(AA, W, H, s.shift > 0, i % 2 === 1); }
  if (s.feather > 0 && !s.pixel) { gaussBlur(AA, W, H, s.feather); for (let p = 0; p < N; p++) if (AA[p] < 0.015) AA[p] = 0; }
  pad(col, valid, AA, W, H, Math.max(0, s.shift) + Math.ceil((s.pixel ? 0 : s.feather) * 3) + 2, src);
  if (s.denoise > 0 && !s.pixel) { bilateral(col, AA, W, H, s.denoise); if (s.denoise > 60) bilateral(col, AA, W, H, s.denoise - 40); }
  let out = new Uint8ClampedArray(N * 4);
  for (let p = 0, o = 0; p < N; p++, o += 4) {
    const a = Math.round(AA[p] * 255); if (!a) continue;
    out[o] = col[p * 3]; out[o + 1] = col[p * 3 + 1]; out[o + 2] = col[p * 3 + 2]; out[o + 3] = a;
  }
  let w2 = W, h2 = H;
  if (s.scale && s.scale !== 1) {
    w2 = Math.max(1, Math.round(W * s.scale)); h2 = Math.max(1, Math.round(H * s.scale));
    out = s.pixel ? nearest(out, W, H, w2, h2) : resample(out, W, H, w2, h2);
  }
  if (s.sharpen > 0 && !s.pixel) sharpen(out, w2, h2, s.sharpen / 100 * 1.4, 0.75 * Math.max(1, s.scale || 1));
  return { data: out, w: w2, h: h2 };
}

function scaleRGBA(src, W, H, W2, H2) { return resample(src, W, H, W2, H2); }

/* ---------- palette quantization ---------- */
const WR = 2, WG = 4, WB = 3;
function quantize(cnt, sr, sg, sb, K) {
  const ids = []; for (let i = 0; i < cnt.length; i++) if (cnt[i]) ids.push(i);
  const M = ids.length, R = new Float64Array(M), G = new Float64Array(M), B = new Float64Array(M), Wt = new Float64Array(M);
  ids.forEach((i, k) => { Wt[k] = cnt[i]; R[k] = sr[i] / cnt[i]; G[k] = sg[i] / cnt[i]; B[k] = sb[i] / cnt[i]; });
  if (M <= K) { const pal = new Uint8Array(M * 3); for (let k = 0; k < M; k++) { pal[k * 3] = Math.round(R[k]); pal[k * 3 + 1] = Math.round(G[k]); pal[k * 3 + 2] = Math.round(B[k]); } return pal; }
  const perm = new Int32Array(M); for (let i = 0; i < M; i++) perm[i] = i;
  const CH = [R, G, B], CW = [WR, WG, WB];
  const stat = (lo, hi) => {
    let w = 0; const s = [0, 0, 0], q = [0, 0, 0];
    for (let i = lo; i < hi; i++) { const k = perm[i], ww = Wt[k]; w += ww; for (let c = 0; c < 3; c++) { const v = CH[c][k]; s[c] += ww * v; q[c] += ww * v * v; } }
    let err = 0, ax = 0, bv = -1;
    for (let c = 0; c < 3; c++) { const v = CW[c] * (q[c] - s[c] * s[c] / w); err += v; if (v > bv) { bv = v; ax = c; } }
    return { lo, hi, w, err, ax };
  };
  const boxes = [stat(0, M)];
  const pw = new Float64Array(M + 1), ps = [new Float64Array(M + 1), new Float64Array(M + 1), new Float64Array(M + 1)], pq = new Float64Array(M + 1);
  while (boxes.length < K) {
    let bi = -1, be = 0;
    boxes.forEach((b, i) => { if (b.hi - b.lo >= 2 && b.err > be) { be = b.err; bi = i; } });
    if (bi < 0) break;
    const b = boxes[bi], ch = CH[b.ax];
    const seg = Array.from(perm.subarray(b.lo, b.hi)).sort((x, y) => ch[x] - ch[y]); perm.set(seg, b.lo);
    const n = b.hi - b.lo;
    for (let i = 0; i < n; i++) {
      const k = perm[b.lo + i], ww = Wt[k]; pw[i + 1] = pw[i] + ww; let qq = 0;
      for (let c = 0; c < 3; c++) { const v = CH[c][k]; ps[c][i + 1] = ps[c][i] + ww * v; qq += CW[c] * ww * v * v; }
      pq[i + 1] = pq[i] + qq;
    }
    let bestS = 1, bestE = Infinity;
    for (let sIdx = 1; sIdx < n; sIdx++) {
      let e = pq[sIdx] + (pq[n] - pq[sIdx]);
      const wl = pw[sIdx], wr = pw[n] - pw[sIdx];
      for (let c = 0; c < 3; c++) { const sl = ps[c][sIdx], srr = ps[c][n] - sl; e -= CW[c] * (sl * sl / wl + srr * srr / wr); }
      if (e < bestE) { bestE = e; bestS = sIdx; }
    }
    boxes.splice(bi, 1, stat(b.lo, b.lo + bestS), stat(b.lo + bestS, b.hi));
  }
  const P = boxes.length, pr = new Float64Array(P), pg = new Float64Array(P), pb = new Float64Array(P);
  boxes.forEach((b, i) => { let w = 0, r = 0, g = 0, bb = 0; for (let j = b.lo; j < b.hi; j++) { const k = perm[j], ww = Wt[k]; w += ww; r += ww * R[k]; g += ww * G[k]; bb += ww * B[k]; } pr[i] = r / w; pg[i] = g / w; pb[i] = bb / w; });
  for (let it = 0; it < 3; it++) {
    const ar = new Float64Array(P), ag = new Float64Array(P), ab = new Float64Array(P), aw = new Float64Array(P);
    for (let k = 0; k < M; k++) {
      let bi = 0, bd = Infinity;
      for (let j = 0; j < P; j++) { const dr = R[k] - pr[j], dg = G[k] - pg[j], db = B[k] - pb[j]; const dd = WR * dr * dr + WG * dg * dg + WB * db * db; if (dd < bd) { bd = dd; bi = j; } }
      const ww = Wt[k]; aw[bi] += ww; ar[bi] += ww * R[k]; ag[bi] += ww * G[k]; ab[bi] += ww * B[k];
    }
    for (let j = 0; j < P; j++) if (aw[j]) { pr[j] = ar[j] / aw[j]; pg[j] = ag[j] / aw[j]; pb[j] = ab[j] / aw[j]; }
  }
  const pal = new Uint8Array(P * 3);
  for (let j = 0; j < P; j++) { pal[j * 3] = Math.round(pr[j]); pal[j * 3 + 1] = Math.round(pg[j]); pal[j * 3 + 2] = Math.round(pb[j]); }
  return pal;
}
function nearestIdx(pal, r, g, b) {
  let bi = 0, bd = Infinity;
  for (let j = 0, n = pal.length / 3; j < n; j++) { const dr = r - pal[j * 3], dg = g - pal[j * 3 + 1], db = b - pal[j * 3 + 2]; const dd = WR * dr * dr + WG * dg * dg + WB * db * db; if (dd < bd) { bd = dd; bi = j; if (!dd) break; } }
  return bi;
}

/* ---------- GIF encoding ---------- */
function lzwEncode(indices, colorDepth, bw) {
  const initCodeSize = Math.max(2, colorDepth);
  bw.u8(initCodeSize);
  const BITS = 12, HSIZE = 5003, MAXMAX = 4096;
  const htab = new Int32Array(HSIZE).fill(-1), codetab = new Int32Array(HSIZE), accum = new Uint8Array(256);
  let aCount = 0, curAccum = 0, curBits = 0;
  const gInit = initCodeSize + 1, ClearCode = 1 << initCodeSize, EOFCode = ClearCode + 1;
  let nBits = gInit, maxcode = (1 << nBits) - 1, freeEnt = ClearCode + 2, clearFlg = false;
  const flush = () => { if (aCount > 0) { bw.u8(aCount); bw.bytes(accum, aCount); aCount = 0; } };
  const charOut = c => { accum[aCount++] = c; if (aCount >= 254) flush(); };
  const output = code => {
    curAccum &= (1 << curBits) - 1;
    curAccum = curBits > 0 ? (curAccum | (code << curBits)) : code;
    curBits += nBits;
    while (curBits >= 8) { charOut(curAccum & 0xff); curAccum >>= 8; curBits -= 8; }
    if (freeEnt > maxcode || clearFlg) {
      if (clearFlg) { nBits = gInit; maxcode = (1 << nBits) - 1; clearFlg = false; }
      else { nBits++; maxcode = nBits === BITS ? MAXMAX : (1 << nBits) - 1; }
    }
    if (code === EOFCode) { while (curBits > 0) { charOut(curAccum & 0xff); curAccum >>= 8; curBits -= 8; } flush(); }
  };
  output(ClearCode);
  let ent = indices[0];
  const n = indices.length;
  outer: for (let k = 1; k < n; k++) {
    const c = indices[k], fcode = (c << BITS) + ent;
    let i = (c << 4) ^ ent;
    if (htab[i] === fcode) { ent = codetab[i]; continue; }
    if (htab[i] >= 0) {
      let disp = HSIZE - i; if (i === 0) disp = 1;
      do { if ((i -= disp) < 0) i += HSIZE; if (htab[i] === fcode) { ent = codetab[i]; continue outer; } } while (htab[i] >= 0);
    }
    output(ent); ent = c;
    if (freeEnt < MAXMAX) { codetab[i] = freeEnt++; htab[i] = fcode; }
    else { htab.fill(-1); freeEnt = ClearCode + 2; clearFlg = true; output(ClearCode); }
  }
  output(ent); output(EOFCode);
  bw.u8(0);
}

// Returns {x,y,w,h,px:Int32Array} where px = packed rgb or -1 (transparent).
function prepFrame(rgba, W, H, thr, matte) {
  let x0 = W, y0 = H, x1 = -1, y1 = -1;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (rgba[(y * W + x) * 4 + 3] >= thr) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  if (x1 < 0) return { x: 0, y: 0, w: 1, h: 1, px: Int32Array.of(-1) };
  const w = x1 - x0 + 1, h = y1 - y0 + 1, px = new Int32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const o = ((y + y0) * W + x + x0) * 4, a = rgba[o + 3];
    if (a < thr) { px[y * w + x] = -1; continue; }
    let r = rgba[o], g = rgba[o + 1], b = rgba[o + 2];
    if (matte && a < 255) { const t = a / 255; r = Math.round(r * t + matte[0] * (1 - t)); g = Math.round(g * t + matte[1] * (1 - t)); b = Math.round(b * t + matte[2] * (1 - t)); }
    px[y * w + x] = (r << 16) | (g << 8) | b;
  }
  return { x: x0, y: y0, w, h, px };
}
function histAdd(h, px) {
  for (let i = 0; i < px.length; i++) { const v = px[i]; if (v < 0) continue; const r = v >> 16, g = (v >> 8) & 255, b = v & 255, k = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3); h.cnt[k]++; h.sr[k] += r; h.sg[k] += g; h.sb[k] += b; }
}
const newHist = () => ({ cnt: new Uint32Array(32768), sr: new Float64Array(32768), sg: new Float64Array(32768), sb: new Float64Array(32768) });
function exactPalette(list, K) {
  const m = new Map();
  for (const px of list) for (let i = 0; i < px.length; i++) { const v = px[i]; if (v >= 0 && !m.has(v)) { if (m.size >= K) return null; m.set(v, m.size); } }
  const pal = new Uint8Array(m.size * 3); for (const [v, i] of m) { pal[i * 3] = v >> 16; pal[i * 3 + 1] = (v >> 8) & 255; pal[i * 3 + 2] = v & 255; }
  return { pal, map: m };
}
function mapFrame(f, pal, exact, dither) {
  const { w, h, px } = f, idx = new Uint8Array(w * h);
  if (exact) { for (let i = 0; i < px.length; i++) idx[i] = px[i] < 0 ? 0 : exact.get(px[i]) + 1; return idx; }
  if (!dither) {
    const cache = new Map();
    for (let i = 0; i < px.length; i++) { const v = px[i]; if (v < 0) continue; let j = cache.get(v); if (j === undefined) { j = nearestIdx(pal, v >> 16, (v >> 8) & 255, v & 255); cache.set(v, j); } idx[i] = j + 1; }
    return idx;
  }
  const lut = new Int16Array(262144).fill(-1);
  const er = new Float32Array((w + 2) * 3 * 2);
  let cur = 0, nxt = (w + 2) * 3;
  for (let y = 0; y < h; y++) {
    er.fill(0, nxt, nxt + (w + 2) * 3);
    const ltr = (y & 1) === 0;
    for (let k = 0; k < w; k++) {
      const x = ltr ? k : w - 1 - k, i = y * w + x, v = px[i];
      if (v < 0) continue;
      const e = cur + (x + 1) * 3;
      const r = Math.min(255, Math.max(0, (v >> 16) + er[e])), g = Math.min(255, Math.max(0, ((v >> 8) & 255) + er[e + 1])), b = Math.min(255, Math.max(0, (v & 255) + er[e + 2]));
      const lk = ((r >> 2) << 12) | ((g >> 2) << 6) | (b >> 2);
      let j = lut[lk]; if (j < 0) { j = nearestIdx(pal, r, g, b); lut[lk] = j; }
      idx[i] = j + 1;
      const dr = Math.max(-48, Math.min(48, r - pal[j * 3])), dg = Math.max(-48, Math.min(48, g - pal[j * 3 + 1])), db = Math.max(-48, Math.min(48, b - pal[j * 3 + 2]));
      const dir = ltr ? 1 : -1;
      const spread = (xx, base, f) => {
        if (xx < 0 || xx >= w) return; const yy = base === cur ? y : y + 1; if (yy >= h || px[yy * w + xx] < 0) return;
        const o = base + (xx + 1) * 3; er[o] += dr * f; er[o + 1] += dg * f; er[o + 2] += db * f;
      };
      spread(x + dir, cur, 7 / 16); spread(x - dir, nxt, 3 / 16); spread(x, nxt, 5 / 16); spread(x + dir, nxt, 1 / 16);
    }
    const t = cur; cur = nxt; nxt = t;
  }
  return idx;
}
function writeTable(bw, pal, bits, matte) {
  const n = 1 << bits;
  bw.u8(matte ? matte[0] : 0); bw.u8(matte ? matte[1] : 0); bw.u8(matte ? matte[2] : 0);
  bw.bytes(pal);
  for (let i = pal.length / 3 + 1; i < n; i++) { bw.u8(0); bw.u8(0); bw.u8(0); }
}
const bitsFor = n => { let b = 1; while ((1 << b) < n) b++; return b; };

/* frames: [{rgba, delay(cs)}]; opt: {loop:null|n, colors, dither, thr, matte:[r,g,b]|null, palette:'local'|'global'} */
async function encodeGIF(frames, W, H, opt, tick) {
  const K = Math.max(2, Math.min(256, opt.colors || 256)) - 1;
  const thr = Math.max(1, Math.min(255, opt.thr || 128)), matte = opt.matte || null;
  const bw = new Bytes(1 << 20);
  const preps = frames.map(f => prepFrame(f.rgba, W, H, thr, matte));
  let gPal = null, gExact = null, gBits = 0;
  if (opt.palette === 'global') {
    const ex = exactPalette(preps.map(p => p.px), K);
    if (ex) { gPal = ex.pal; gExact = ex.map; }
    else { const h = newHist(); for (const p of preps) histAdd(h, p.px); gPal = quantize(h.cnt, h.sr, h.sg, h.sb, K); }
    gBits = bitsFor(gPal.length / 3 + 1);
  }
  bw.str('GIF89a'); bw.u16(W); bw.u16(H);
  bw.u8(gPal ? 0xF0 | (gBits - 1) : 0x70); bw.u8(0); bw.u8(0);
  if (gPal) writeTable(bw, gPal, gBits, matte);
  if (opt.loop !== null && opt.loop !== undefined) {
    bw.u8(0x21); bw.u8(0xFF); bw.u8(11); bw.str('NETSCAPE2.0'); bw.u8(3); bw.u8(1); bw.u16(opt.loop); bw.u8(0);
  }
  for (let i = 0; i < preps.length; i++) {
    const f = preps[i];
    let pal = gPal, exact = gExact, bits = gBits, local = false;
    if (!gPal) {
      const ex = exactPalette([f.px], K);
      if (ex) { pal = ex.pal; exact = ex.map; }
      else { const h = newHist(); histAdd(h, f.px); pal = quantize(h.cnt, h.sr, h.sg, h.sb, K); exact = null; }
      bits = bitsFor(pal.length / 3 + 1); local = true;
    }
    const idx = mapFrame(f, pal, exact, !!opt.dither && !exact);
    bw.u8(0x21); bw.u8(0xF9); bw.u8(4); bw.u8((2 << 2) | 1); bw.u16(frames[i].delay); bw.u8(0); bw.u8(0);
    bw.u8(0x2C); bw.u16(f.x); bw.u16(f.y); bw.u16(f.w); bw.u16(f.h);
    if (local) { bw.u8(0x80 | (bits - 1)); writeTable(bw, pal, bits, matte); } else bw.u8(0);
    lzwEncode(idx, bits, bw);
    if (tick) await tick(i + 1, preps.length);
  }
  bw.u8(0x3B);
  return bw.out();
}
/* Re-reads an encoded GIF and compares it with the frames it was made from: count, delays, loop, 1-bit alpha at thr. */
function checkGIF(bytes, frames, thr, loop) {
  const d = decodeGIF(bytes), okN = d.frames.length === frames.length; let bad = 0;
  if (okN) d.frames.forEach((f, i) => { const s = frames[i].rgba; for (let p = 3; p < s.length; p += 4) if ((s[p] >= thr) !== (f.rgba[p] === 255)) bad++; });
  return { n: d.frames.length, ms: d.frames.reduce((s, f) => s + f.ms, 0), loop: d.loop, okN, okD: okN && d.frames.every((f, i) => f.delay === frames[i].delay), okL: d.loop === loop, bad };
}

/* ---------- WebP (animated) muxing ---------- */
const s4 = (u, p) => String.fromCharCode(u[p], u[p + 1], u[p + 2], u[p + 3]);
const r32 = (u, p) => (u[p] | (u[p + 1] << 8) | (u[p + 2] << 16) | (u[p + 3] << 24)) >>> 0;
function webpChunks(u8) {
  if (u8.length < 20 || s4(u8, 0) !== 'RIFF' || s4(u8, 8) !== 'WEBP') throw new Error('NOT_WEBP');
  const out = []; let p = 12;
  while (p + 8 <= u8.length) {
    const id = s4(u8, p), sz = r32(u8, p + 4);
    if (id === 'ALPH' || id === 'VP8 ' || id === 'VP8L') out.push({ id, data: u8.subarray(p + 8, Math.min(u8.length, p + 8 + sz)) });
    p += 8 + sz + (sz & 1);
  }
  if (!out.some(c => c.id !== 'ALPH')) throw new Error('NO_BITSTREAM');
  return out;
}
// frames: [{bytes (still WebP), x, y (even), w, h}]. Each frame replaces its rectangle (no blending)
// and is cleared to transparent afterwards, so cropped frames composite exactly like full ones.
function muxWebP(frames, W, H, durs, loop) {
  const bw = new Bytes(1 << 20);
  bw.str('RIFF'); bw.u32(0); bw.str('WEBP');
  bw.str('VP8X'); bw.u32(10); bw.u8(0x10 | 0x02); bw.u24(0); bw.u24(W - 1); bw.u24(H - 1);
  bw.str('ANIM'); bw.u32(6); bw.u32(0); bw.u16(loop);
  frames.forEach((f, i) => {
    const ch = webpChunks(f.bytes);
    const size = 16 + ch.reduce((s, c) => s + 8 + c.data.length + (c.data.length & 1), 0);
    bw.str('ANMF'); bw.u32(size); bw.u24(f.x >> 1); bw.u24(f.y >> 1); bw.u24(f.w - 1); bw.u24(f.h - 1);
    bw.u24(Math.max(1, Math.min(0xFFFFFF, Math.round(durs[i])))); bw.u8(0x03);
    for (const c of ch) { bw.str(c.id); bw.u32(c.data.length); bw.bytes(c.data); if (c.data.length & 1) bw.u8(0); }
  });
  const out = bw.out(); const sz = out.length - 8;
  out[4] = sz & 255; out[5] = (sz >> 8) & 255; out[6] = (sz >> 16) & 255; out[7] = (sz >>> 24) & 255;
  return out;
}
function inspectWebP(u8) {
  const res = { frames: 0, durs: [], loop: null, animated: false };
  let p = 12;
  while (p + 8 <= u8.length) {
    const id = s4(u8, p), sz = r32(u8, p + 4);
    if (id === 'ANIM') { res.loop = u8[p + 12] | (u8[p + 13] << 8); res.animated = true; }
    if (id === 'ANMF') { res.frames++; res.durs.push(u8[p + 20] | (u8[p + 21] << 8) | (u8[p + 22] << 16)); }
    p += 8 + sz + (sz & 1);
  }
  res.sizeOk = r32(u8, 4) === u8.length - 8;
  return res;
}

return { Bytes, effMs, addDelay, fitSize, decodeGIF, lzwDecode, detectBackground, computePlate, processFrame, mergeOv, DEFAULTS, encodeGIF, checkGIF, lzwEncode, quantize, muxWebP, inspectWebP, webpChunks, scaleRGBA, lab, deltaE };
})();
if (typeof module !== 'undefined') module.exports = Core;
