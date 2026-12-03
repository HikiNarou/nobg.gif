{
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const nf1 = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 1 });
const nf2 = new Intl.NumberFormat('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fmtBytes = b => b < 1024 ? b + ' B' : b < 1048576 ? nf1.format(b / 1024) + ' KB' : nf1.format(b / 1048576) + ' MB';
const fmtSec = ms => nf2.format(ms / 1000) + ' dtk';
const loopTxt = l => l === null || l === undefined ? 'putar 1×' : l === 0 ? 'loop terus' : `putar ${l + 1}×`;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const hex = (r, g, b) => '#' + [r, g, b].map(v => v.toString(16).padStart(2, '0')).join('');
const unhex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const MAX_PIX = 48e6;
const MB_URL = 'https://cdn.jsdelivr.net/npm/mediabunny@1.66.0/dist/bundles/mediabunny.min.mjs';

const S = {
  name: '', size: 0, W: 0, H: 0, frames: [], loop: null, sample: false,
  set: { ...Core.DEFAULTS }, auto: null, keys: [], keyCache: new Map(), plate: null,
  ovG: null, ovF: new Map(), undo: [], cache: [], cur: 0, playing: true, acc: 0,
  view: { mode: 'slider', split: 0.5, zoom: 'fit', z: 1, px: 0, py: 0 },
  tool: 'view', brush: 14, scope: 'all', exporting: false,
};
const stage = $('#stage'), paneA = $('#paneA'), paneB = $('#paneB');
const cvB = $('#cvB'), cvA = $('#cvA'), cvO = $('#cvO');
const cxB = cvB.getContext('2d'), cxA = cvA.getContext('2d'), cxO = cvO.getContext('2d');

/* ---------- messages ---------- */
let toastT = 0;
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), 3200); }
function alertMsg(msg, info) { const a = $('#alert'); a.hidden = !msg; a.textContent = msg || ''; a.classList.toggle('info', !!info); a.setAttribute('role', info ? 'status' : 'alert'); }
function pill(msg) { $('#pill').textContent = msg; }

/* ---------- loading ---------- */
function sniff(u8) {
  if (u8[0] === 0x47 && u8[1] === 0x49 && u8[2] === 0x46) return 'image/gif';
  if (u8[0] === 0x89 && u8[1] === 0x50 && u8[2] === 0x4E) return 'image/png';
  if (u8[0] === 0x52 && u8[1] === 0x49 && u8[2] === 0x46 && u8[8] === 0x57 && u8[9] === 0x45) return 'image/webp';
  if (u8[0] === 0xFF && u8[1] === 0xD8) return 'image/jpeg';
  return '';
}
async function decodeOther(u8, type) {
  const t = sniff(u8) || type;
  if (!t || !t.startsWith('image/')) throw new Error('NOT_IMAGE');
  if ('ImageDecoder' in window && await ImageDecoder.isTypeSupported(t).catch(() => false)) {
    const dec = new ImageDecoder({ data: u8, type: t });
    await dec.completed; await dec.tracks.ready;
    const tr = dec.tracks.selectedTrack, n = Math.max(1, tr.frameCount);
    let W = 0, H = 0, cv, cx; const frames = [];
    for (let i = 0; i < n; i++) {
      const { image } = await dec.decode({ frameIndex: i });
      if (!cv) { W = image.displayWidth; H = image.displayHeight; cv = document.createElement('canvas'); cv.width = W; cv.height = H; cx = cv.getContext('2d', { willReadFrequently: true }); }
      cx.clearRect(0, 0, W, H); cx.drawImage(image, 0, 0, W, H);
      const cs = Math.max(0, Math.round((image.duration || 0) / 10000));
      frames.push({ rgba: cx.getImageData(0, 0, W, H).data, delay: cs, ms: Core.effMs(cs) });
      image.close();
    }
    dec.close();
    const rc = tr.repetitionCount;
    return { width: W, height: H, frames, loop: n < 2 ? null : rc === Infinity ? 0 : rc > 0 ? rc : null, truncated: false };
  }
  const bmp = await createImageBitmap(new Blob([u8], { type: t }));
  const cv = document.createElement('canvas'); cv.width = bmp.width; cv.height = bmp.height;
  const cx = cv.getContext('2d'); cx.drawImage(bmp, 0, 0);
  return { width: bmp.width, height: bmp.height, frames: [{ rgba: cx.getImageData(0, 0, bmp.width, bmp.height).data, delay: 0, ms: 100 }], loop: null, truncated: false };
}
function errText(e) {
  const m = String(e && e.message || e);
  if (m === 'NOT_GIF' || m === 'NOT_IMAGE') return 'Format file tidak dikenali. Pilih file GIF (WebP atau PNG animasi juga bisa).';
  if (m === 'NO_FRAMES') return 'GIF ini tidak berisi frame gambar yang bisa dibaca.';
  return 'File tidak bisa dibaca: ' + m;
}
async function loadBytes(u8, name, type, sample) {
  if (S.exporting) { toast('Tunggu ekspor selesai sebelum memuat file baru.'); return; }
  pill('Membaca file…');
  let dec;
  try { dec = sniff(u8) === 'image/gif' ? Core.decodeGIF(u8) : await decodeOther(u8, type); }
  catch (e) { if (!/^(NOT_GIF|NOT_IMAGE|NO_FRAMES)$/.test(e.message)) console.error(e); alertMsg(errText(e)); if (S.frames.length) showReady(); else pill('Belum ada file'); return; }
  let { width: W, height: H, frames } = dec; const notes = [];
  if (dec.truncated) notes.push('File ini tampak terpotong atau sedikit rusak; semua frame yang terbaca tetap dimuat.');
  const total = W * H * frames.length;
  if (total > MAX_PIX) {
    const f = Math.sqrt(MAX_PIX / total), W2 = Math.max(1, Math.round(W * f)), H2 = Math.max(1, Math.round(H * f));
    for (const fr of frames) fr.rgba = Core.scaleRGBA(fr.rgba, W, H, W2, H2);
    notes.push(`GIF ini sangat besar (${frames.length} frame, ${W}×${H}), jadi resolusinya diperkecil ke ${W2}×${H2} agar muat di memori browser. Jumlah frame dan durasinya tetap.`);
    W = W2; H = H2;
  }
  Object.assign(S, { name, size: u8.length, W, H, frames, loop: dec.loop, sample, plate: null, ovG: null, ovF: new Map(), undo: [], cur: 0, acc: 0 });
  S.view.zoom = 'fit'; S.view.px = S.view.py = 0; $$('input[name=zoom]').forEach(r => r.checked = r.value === 'fit');
  autoSettings(true, notes);
  alertMsg(notes.join(' '), true);
  $('#sampleTag').hidden = !sample;
  cvB.width = cvO.width = W; cvB.height = cvO.height = H;
  renderInfo(); buildTimeline(); updUndo();
  invalidate(); layout(); draw();
}
function autoSettings(fresh, notes) {
  const det = Core.detectBackground(S.frames, S.W, S.H);
  const set = { ...Core.DEFAULTS, scale: fresh ? 1 : S.set.scale, pixel: fresh ? false : S.set.pixel, tol: det.tol };
  if (det.coverage < 0.6 && S.frames.length >= 4 && det.transparentShare < 0.5) {
    Object.assign(set, { mode: 'plate', tol: 14, minHole: 40, minIsland: 24 });
    notes && notes.push('Latar terdeteksi bertekstur, jadi metode Latar statis dipilih: latar dihitung dari semua frame. Jika kamera bergerak, ganti ke Warna tepi dan ambil warna latar secara manual.');
  }
  if (det.transparentShare >= 0.5 && notes) notes.push('File ini sudah punya latar transparan. Anda tetap bisa merapikan tepi, menghapus sisa latar, atau mengonversinya.');
  S.set = set; S.auto = { ...set }; S.detTol = det.tol;
  setKeys(det.keys);
  syncControls();
}
async function loadFile(file) {
  if (!file) return;
  try { await loadBytes(new Uint8Array(await file.arrayBuffer()), file.name || 'animasi.gif', file.type, false); }
  catch (e) { console.error(e); alertMsg(errText(e)); }
}
$('#file').addEventListener('change', e => { loadFile(e.target.files[0]); e.target.value = ''; });
let dragN = 0;
addEventListener('dragenter', e => { if ([...(e.dataTransfer?.types || [])].includes('Files')) { dragN++; $('#veil').classList.add('on'); } });
addEventListener('dragleave', () => { dragN = Math.max(0, dragN - 1); if (!dragN) $('#veil').classList.remove('on'); });
addEventListener('dragover', e => e.preventDefault());
addEventListener('drop', e => { e.preventDefault(); dragN = 0; $('#veil').classList.remove('on'); const f = e.dataTransfer?.files?.[0]; if (f) loadFile(f); });
addEventListener('paste', e => { const f = [...(e.clipboardData?.files || [])].find(f => f.type.startsWith('image/')); if (f) { e.preventDefault(); loadFile(f); } });

function renderInfo() {
  const dur = S.frames.reduce((s, f) => s + f.ms, 0);
  const items = [[S.name, ''], [`${S.W}×${S.H}`, ' px'], [S.frames.length, ' frame'], [fmtSec(dur), ''], [loopTxt(S.loop), ''], [fmtBytes(S.size), '']];
  $('#fileinfo').replaceChildren(...items.map(([v, u], i) => { const s = document.createElement('span'); if (i === 0) { s.textContent = v; s.style.fontWeight = 600; } else { const b = document.createElement('b'); b.textContent = v; s.append(b, u); } return s; }));
  $('#tlR').textContent = `total ${fmtSec(dur)}`;
}

/* ---------- background keys ---------- */
function setKeys(list) {
  S.keys = list.slice(0, 6).map(k => ({ r: k.r, g: k.g, b: k.b }));
  S.keyCache = new Map();
  const box = $('#keys');
  if (!S.keys.length) { box.innerHTML = '<span class="hint" style="margin:0">Belum ada warna latar. Klik "Ambil warna dari gambar".</span>'; return; }
  box.replaceChildren(...S.keys.map((k, i) => {
    const c = document.createElement('span'); c.className = 'chip';
    const sw = document.createElement('i'); sw.className = 'sw'; sw.style.background = hex(k.r, k.g, k.b);
    const t = document.createElement('span'); t.textContent = hex(k.r, k.g, k.b);
    const x = document.createElement('button'); x.type = 'button'; x.textContent = '×'; x.setAttribute('aria-label', 'Hapus warna ' + hex(k.r, k.g, k.b));
    x.onclick = () => { setKeys(S.keys.filter((_, j) => j !== i)); changed(true); };
    c.append(sw, t, x); return c;
  }));
}
$('#redetect').onclick = () => { const det = Core.detectBackground(S.frames, S.W, S.H); setKeys(det.keys); S.detTol = det.tol; if (S.set.mode !== 'plate') S.set.tol = det.tol; syncControls(); changed(true); toast(det.keys.length ? `Terdeteksi ${det.keys.length} warna latar.` : 'Tidak ada warna latar dominan di tepi gambar.'); };
$('#pick').onclick = () => setTool(S.tool === 'pick' ? 'view' : 'pick');

/* ---------- settings ---------- */
const MODE_HINT = {
  flood: 'Menghapus latar yang tersambung ke tepi gambar. Warna serupa di dalam subjek, misalnya mata putih, tetap aman.',
  global: 'Menghapus semua piksel yang mirip warna latar, termasuk yang terkurung di dalam subjek (celah di antara lengan, lubang huruf).',
  plate: 'Untuk GIF dari video dengan kamera diam: latar dihitung dari median semua frame, lalu bagian yang bergerak dipertahankan.',
};
const fmtVal = {
  tol: v => String(v), edge: v => v ? v + ' px' : 'tajam', shift: v => v > 0 ? `+${v} px (melebar)` : v < 0 ? `−${-v} px (menyusut)` : '0',
  feather: v => v ? nf1.format(v) + ' px' : 'mati', minIsland: v => v ? `< ${v} px` : 'mati', minHole: v => v ? `< ${v} px` : 'mati',
  sharpen: v => v ? v + '%' : 'mati', denoise: v => v ? v + '%' : 'mati',
};
function syncControls() {
  const s = S.set;
  for (const el of $$('[data-k]')) { const k = el.dataset.k; if (el.type === 'checkbox') el.checked = !!s[k]; else el.value = s[k]; const o = $('#' + k + 'V'); if (o) o.textContent = fmtVal[k](+el.value); }
  $$('input[name=mode]').forEach(r => r.checked = r.value === s.mode);
  $$('input[name=scale]').forEach(r => r.checked = +r.value === s.scale);
  $('#modeHint').textContent = MODE_HINT[s.mode];
  $('#keyBox').hidden = s.mode === 'plate';
  $('#scaleV').textContent = `${Math.round(S.W * s.scale)}×${Math.round(S.H * s.scale)} px`;
  $$('[data-px]').forEach(el => { el.classList.toggle('off', s.pixel); el.querySelectorAll('input').forEach(i => i.disabled = s.pixel); });
}
let chT = 0;
function changed(now) {
  clearTimeout(chT);
  const run = () => { invalidate(); draw(); };
  if (now) run(); else chT = setTimeout(run, 90);
}
for (const el of $$('[data-k]')) el.addEventListener('input', () => {
  const k = el.dataset.k; S.set[k] = el.type === 'checkbox' ? el.checked : +el.value;
  const o = $('#' + k + 'V'); if (o) o.textContent = fmtVal[k](+el.value);
  if (k === 'pixel') syncControls();
  changed(el.type === 'checkbox');
});
$$('input[name=mode]').forEach(r => r.addEventListener('change', () => {
  const was = S.set.mode; S.set.mode = r.value;
  if (r.value === 'plate' && was !== 'plate') { S.set.tol = 14; if (!S.set.minHole) S.set.minHole = 40; S.set.minIsland = Math.max(S.set.minIsland, 24); }
  if (was === 'plate' && r.value !== 'plate') S.set.tol = S.detTol || 12;
  if (r.value === 'plate' && S.frames.length < 3) toast('Latar statis paling akurat untuk GIF dengan banyak frame dan subjek yang bergerak.');
  syncControls(); changed(true);
}));
$$('input[name=scale]').forEach(r => r.addEventListener('change', () => { S.set.scale = +r.value; syncControls(); changed(true); }));
$('#reset').onclick = () => { autoSettings(false); changed(true); toast('Pengaturan dikembalikan ke hasil deteksi otomatis.'); };

/* ---------- processing ---------- */
function ensurePlate() { if (!S.plate) S.plate = Core.computePlate(S.frames, S.W, S.H); return S.plate; }
function ovFor(i) {
  const g = S.ovG, f = S.ovF.get(i);
  if (!f) return g; if (!g) return f;
  const m = g.slice(); for (let p = 0; p < m.length; p++) if (f[p]) m[p] = f[p]; return m;
}
function proc(i) {
  const r = Core.processFrame(S.frames[i].rgba, S.W, S.H, S.set, { keys: S.keys, cache: S.keyCache, plate: S.set.mode === 'plate' ? ensurePlate() : null, ov: ovFor(i) });
  return new ImageData(r.data, r.w, r.h);
}
const outOf = i => S.cache[i] || (S.cache[i] = proc(i));
function invalidate(i) {
  if (i === undefined) S.cache = new Array(S.frames.length).fill(null);
  else S.cache[i] = null;
  markTimeline(); pump();
}
let pumping = false;
async function pump() {
  if (pumping) return; pumping = true;
  try {
    let t = performance.now();
    for (;;) {
      const n = S.frames.length; let i = -1;
      for (let k = 0; k < n; k++) { const j = (S.cur + k) % n; if (!S.cache[j]) { i = j; break; } }
      if (i < 0) break;
      S.cache[i] = proc(i);
      tlSeg[i]?.classList.add('ready');
      if (performance.now() - t > 28) { showReady(); await sleep(0); t = performance.now(); }
    }
  } catch (e) { console.error(e); alertMsg('Pemrosesan gagal: ' + e.message); }
  finally { pumping = false; showReady(); }
}
function showReady() {
  const n = S.frames.length, r = S.cache.filter(Boolean).length;
  pill(r === n ? (n > 1 ? `Siap · ${n} frame diproses` : 'Siap') : `Memproses ${r}/${n} frame…`);
}

/* ---------- timeline & drawing ---------- */
let tlSeg = [];
function buildTimeline() {
  const tl = $('#timeline');
  tl.replaceChildren(...S.frames.map((f, i) => { const b = document.createElement('button'); b.type = 'button'; b.style.flexGrow = f.ms; b.title = `Frame ${i + 1}: ${f.ms} ms`; b.setAttribute('aria-label', b.title); b.onclick = () => seek(i); return b; }));
  tlSeg = [...tl.children];
  $('#scrub').max = Math.max(0, S.frames.length - 1);
}
function markTimeline() { tlSeg.forEach((b, i) => b.classList.toggle('ready', !!S.cache[i])); }
let lastOn = -1;
function draw() {
  if (!S.frames.length) return;
  const i = S.cur, f = S.frames[i];
  cxB.putImageData(new ImageData(f.rgba, S.W, S.H), 0, 0);
  let o; try { o = outOf(i); } catch (e) { console.error(e); alertMsg('Pemrosesan gagal: ' + e.message); return; }
  if (cvA.width !== o.width || cvA.height !== o.height) { cvA.width = o.width; cvA.height = o.height; }
  cxA.putImageData(o, 0, 0);
  tlSeg[i]?.classList.add('ready');
  $('#flabel').textContent = `Frame ${i + 1}/${S.frames.length} · ${f.ms} ms`;
  $('#scrub').value = i;
  if (lastOn !== i) { tlSeg[lastOn]?.classList.remove('on'); tlSeg[i]?.classList.add('on'); lastOn = i; }
  if (!cvO.hidden) drawOverlay();
}
function seek(i) { S.cur = (i + S.frames.length) % S.frames.length; S.acc = 0; draw(); }
function setPlaying(p) {
  S.playing = p;
  $('#play').setAttribute('aria-label', p ? 'Jeda' : 'Putar');
  $('#playIcon').setAttribute('d', p ? 'M7 5h4v14H7zM13 5h4v14h-4z' : 'M7 4v16l13-8z');
}
$('#play').onclick = () => setPlaying(!S.playing);
$('#prev').onclick = () => { setPlaying(false); seek(S.cur - 1); };
$('#next').onclick = () => { setPlaying(false); seek(S.cur + 1); };
$('#scrub').addEventListener('input', e => { setPlaying(false); seek(+e.target.value); });
let lastT = 0;
function tick(t) {
  const dt = lastT ? Math.min(250, t - lastT) : 0; lastT = t;
  if (S.playing && S.frames.length > 1 && !document.hidden) {
    S.acc += dt; let moved = false, guard = 0;
    while (S.acc >= S.frames[S.cur].ms && guard++ < 20) { S.acc -= S.frames[S.cur].ms; S.cur = (S.cur + 1) % S.frames.length; moved = true; }
    if (guard >= 20) S.acc = 0;
    if (moved) draw();
  }
  requestAnimationFrame(tick);
}

/* ---------- view: layout, zoom, pan, split ---------- */
function layout() {
  stage.dataset.mode = S.view.mode;
  const r = paneB.getBoundingClientRect();
  if (!r.width || !S.W) return;
  const fit = Math.min((r.width - 16) / S.W, (r.height - 16) / S.H);
  const z = S.view.zoom === 'fit' ? fit : +S.view.zoom; S.view.z = z;
  const w = S.W * z, h = S.H * z;
  const mx = Math.max(0, (w - r.width) / 2 + 24), my = Math.max(0, (h - r.height) / 2 + 24);
  S.view.px = Math.max(-mx, Math.min(mx, S.view.px)); S.view.py = Math.max(-my, Math.min(my, S.view.py));
  const left = (r.width - w) / 2 + S.view.px, top = (r.height - h) / 2 + S.view.py;
  for (const c of [cvB, cvA, cvO]) Object.assign(c.style, { width: w + 'px', height: h + 'px', left: left + 'px', top: top + 'px' });
  stage.classList.toggle('pix', z >= 2);
  stage.classList.toggle('panning', S.tool === 'view' && (w > r.width || h > r.height));
  paneA.style.clipPath = S.view.mode === 'slider' ? `inset(0 ${(1 - S.view.split) * 100}% 0 0)` : '';
  $('#divider').style.left = S.view.split * 100 + '%';
}
const ro = new ResizeObserver(() => layout()); ro.observe(stage);
$$('input[name=vmode]').forEach(r => r.addEventListener('change', () => { S.view.mode = r.value; layout(); }));
$$('input[name=zoom]').forEach(r => r.addEventListener('change', () => { S.view.zoom = r.value; S.view.px = S.view.py = 0; layout(); }));
function setBg(v) { stage.dataset.bg = v; save('pvbg', v); }
$$('input[name=vbg]').forEach(r => r.addEventListener('change', () => setBg(r.value)));
$('#pvColor').addEventListener('input', e => { stage.style.setProperty('--pv', e.target.value); $('#pvSw').style.background = e.target.value; $$('input[name=vbg]').forEach(r => r.checked = r.value === 'color'); setBg('color'); });

function setTool(t) {
  S.tool = t;
  $$('input[name=tool]').forEach(r => r.checked = r.value === t);
  $('#pick').setAttribute('aria-pressed', t === 'pick');
  $('#pick').textContent = t === 'pick' ? 'Klik latar di pratinjau…' : 'Ambil warna dari gambar';
  const brush = t === 'keep' || t === 'remove' || t === 'erase';
  stage.classList.toggle('tool', brush || t === 'pick');
  cvO.hidden = !brush;
  if (brush) drawOverlay();
  $('#cursor').style.display = 'none';
  layout();
}
$$('input[name=tool]').forEach(r => r.addEventListener('change', () => setTool(r.value)));
$('#brush').addEventListener('input', e => { S.brush = +e.target.value; $('#brushV').textContent = S.brush + ' px'; });
$$('input[name=scope]').forEach(r => r.addEventListener('change', () => { S.scope = r.value; }));

function toImg(e, cv) { const r = cv.getBoundingClientRect(); return { x: (e.clientX - r.left) / r.width * S.W, y: (e.clientY - r.top) / r.height * S.H }; }
let drag = null;
stage.addEventListener('pointerdown', e => {
  if (!S.frames.length || e.button > 0) return;
  const pane = e.target.closest('.pane'), cv = pane === paneA ? cvB : cvA, pt = toImg(e, cv);
  if (e.target.closest('#grip')) drag = { type: 'split' };
  else if (S.tool === 'pick') { pickAt(pt); return; }
  else if (cvO.hidden === false) { if (S.exporting) return; beginStroke(pt); drag = { type: 'brush', cv, last: pt }; }
  else if (stage.classList.contains('panning')) drag = { type: 'pan', x: e.clientX, y: e.clientY, px: S.view.px, py: S.view.py };
  else if (S.view.mode === 'slider') { drag = { type: 'split' }; setSplit(e); }
  if (drag) { stage.setPointerCapture(e.pointerId); e.preventDefault(); }
});
stage.addEventListener('pointermove', e => {
  if (!cvO.hidden) moveCursor(e);
  if (!drag) return;
  if (drag.type === 'split') setSplit(e);
  else if (drag.type === 'pan') { S.view.px = drag.px + e.clientX - drag.x; S.view.py = drag.py + e.clientY - drag.y; layout(); }
  else if (drag.type === 'brush') { const pt = toImg(e, drag.cv); strokeTo(drag.last, pt); drag.last = pt; }
});
const endDrag = () => { if (drag && drag.type === 'brush') endStroke(); drag = null; };
stage.addEventListener('pointerup', endDrag); stage.addEventListener('pointercancel', endDrag);
stage.addEventListener('pointerleave', () => { $('#cursor').style.display = 'none'; });
function setSplit(e) { const r = stage.getBoundingClientRect(); S.view.split = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)); layout(); }
function moveCursor(e) {
  const c = $('#cursor'), r = stage.getBoundingClientRect(), d = S.brush * S.view.z;
  Object.assign(c.style, { display: 'block', left: e.clientX - r.left + 'px', top: e.clientY - r.top + 'px', width: d + 'px', height: d + 'px', borderColor: S.tool === 'keep' ? '#2f7bff' : S.tool === 'remove' ? '#ff2e7e' : '#fff' });
}
$('#grip').addEventListener('keydown', e => { if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { S.view.split = Math.max(0, Math.min(1, S.view.split + (e.key === 'ArrowLeft' ? -0.05 : 0.05))); layout(); e.preventDefault(); e.stopPropagation(); } });
stage.addEventListener('keydown', e => {
  if (e.key === ' ') { setPlaying(!S.playing); e.preventDefault(); }
  else if (e.key === 'ArrowLeft') { setPlaying(false); seek(S.cur - 1); e.preventDefault(); }
  else if (e.key === 'ArrowRight') { setPlaying(false); seek(S.cur + 1); e.preventDefault(); }
});
addEventListener('keydown', e => { if ((e.ctrlKey || e.metaKey) && e.key === 'z' && !/INPUT|SELECT|TEXTAREA/.test(document.activeElement?.tagName || '')) { if (S.undo.length) { doUndo(); e.preventDefault(); } } });

function pickAt(pt) {
  const x = Math.floor(pt.x), y = Math.floor(pt.y);
  if (x < 0 || y < 0 || x >= S.W || y >= S.H) return;
  const o = (y * S.W + x) * 4, f = S.frames[S.cur].rgba;
  if (f[o + 3] < 128) { toast('Piksel ini sudah transparan.'); return; }
  const c = { r: f[o], g: f[o + 1], b: f[o + 2] }, L = Core.lab(c.r, c.g, c.b);
  if (S.keys.some(k => Core.deltaE(Core.lab(k.r, k.g, k.b), L) < 3)) { toast('Warna ini sudah ada di daftar.'); setTool('view'); return; }
  if (S.keys.length >= 6) { toast('Maksimal 6 warna latar. Hapus salah satu dulu.'); setTool('view'); return; }
  setKeys([...S.keys, c]);
  if (S.set.mode === 'plate') { S.set.mode = 'flood'; S.set.tol = Math.min(S.set.tol, 14); syncControls(); toast(`Warna ${hex(c.r, c.g, c.b)} ditambahkan. Metode diganti ke Warna tepi.`); }
  else toast(`Warna ${hex(c.r, c.g, c.b)} ditambahkan.`);
  setTool('view'); changed(true);
}

/* ---------- manual brush ---------- */
function target() {
  const N = S.W * S.H;
  if (S.scope === 'all') return S.ovG || (S.ovG = new Uint8Array(N));
  let f = S.ovF.get(S.cur); if (!f) { f = new Uint8Array(N); S.ovF.set(S.cur, f); } return f;
}
let strokeArr = null, ovRaf = 0;
function beginStroke(pt) {
  strokeArr = target();
  S.undo.push({ scope: S.scope === 'all' ? 'all' : S.cur, prev: strokeArr.slice() }); if (S.undo.length > 30) S.undo.shift();
  stamp(pt.x, pt.y);
}
function stamp(x, y) {
  const r = S.brush / 2, v = S.tool === 'keep' ? 1 : S.tool === 'remove' ? 2 : 0, W = S.W, H = S.H;
  for (let yy = Math.max(0, Math.floor(y - r)); yy <= Math.min(H - 1, Math.ceil(y + r)); yy++)
    for (let xx = Math.max(0, Math.floor(x - r)); xx <= Math.min(W - 1, Math.ceil(x + r)); xx++)
      if ((xx + 0.5 - x) ** 2 + (yy + 0.5 - y) ** 2 <= r * r) strokeArr[yy * W + xx] = v;
  if (!ovRaf) ovRaf = requestAnimationFrame(() => { ovRaf = 0; drawOverlay(); });
}
function strokeTo(a, b) { const d = Math.hypot(b.x - a.x, b.y - a.y), st = Math.max(1, S.brush / 4), n = Math.ceil(d / st); for (let i = 1; i <= n; i++) stamp(a.x + (b.x - a.x) * i / n, a.y + (b.y - a.y) * i / n); }
function endStroke() { if (S.scope === 'all') invalidate(); else invalidate(S.cur); draw(); updUndo(); strokeArr = null; }
function drawOverlay() {
  const ov = ovFor(S.cur), img = cxO.createImageData(S.W, S.H), d = img.data;
  if (ov) for (let p = 0; p < ov.length; p++) { const v = ov[p]; if (!v) continue; const o = p * 4; if (v === 1) { d[o] = 47; d[o + 1] = 123; d[o + 2] = 255; } else { d[o] = 255; d[o + 1] = 46; d[o + 2] = 126; } d[o + 3] = 120; }
  cxO.putImageData(img, 0, 0);
}
function doUndo() {
  const u = S.undo.pop(); if (!u) return;
  if (u.scope === 'all') { S.ovG = u.prev; invalidate(); } else { S.ovF.set(u.scope, u.prev); invalidate(u.scope); }
  draw(); updUndo();
}
function updUndo() { $('#undo').disabled = !S.undo.length; $('#clearOv').disabled = !S.ovG && !S.ovF.size; }
$('#undo').onclick = doUndo;
$('#clearOv').onclick = () => { S.ovG = null; S.ovF = new Map(); S.undo = []; invalidate(); draw(); updUndo(); toast('Semua coretan dihapus.'); };

/* ---------- export ---------- */
const store = (() => { try { return window.localStorage; } catch { return null; } })();
function save(k, v) { try { store && store.setItem('gifbg.' + k, JSON.stringify(v)); } catch {} }
function load(k, d) { try { const v = store && store.getItem('gifbg.' + k); return v ? JSON.parse(v) : d; } catch { return d; } }
const FMT = {
  gif: { label: 'GIF', note: 'Didukung di mana saja. Durasi tiap frame dan loop asli disalin persis. Transparansinya hanya penuh atau tidak sama sekali.' },
  webp: { label: 'WebP', note: 'Transparansi penuh dengan tepi semi-transparan yang halus, dan biasanya lebih kecil dari GIF. Didukung di semua browser modern.' },
  webm: { label: 'WebM', note: 'Video VP9 dengan kanal alfa: transparan di Chrome, Edge, dan Firefox. Cocok untuk web dan editor video.' },
  mp4: { label: 'MP4', note: 'H.264, paling kompatibel untuk media sosial dan pemutar video. MP4 tidak mendukung transparansi, jadi latar diganti warna pilihan Anda.' },
};
const cap = { webp: false, video: 'VideoEncoder' in window };
let fmt = 'gif';
function setFmt(f) {
  if ((f === 'webp' && !cap.webp) || ((f === 'webm' || f === 'mp4') && !cap.video)) f = 'gif';
  fmt = f; save('fmt', f);
  $$('input[name=fmt]').forEach(r => r.checked = r.value === f);
  $$('.opts').forEach(o => o.hidden = !(o.dataset.f === f || (o.dataset.f === 'video' && (f === 'webm' || f === 'mp4'))));
  $('#vBgRow').hidden = f === 'webm' && $('#vAlpha').checked;
  $('#fmtNote').textContent = FMT[f].note;
  $('#go').textContent = 'Ekspor ' + FMT[f].label;
}
$$('input[name=fmt]').forEach(r => r.addEventListener('change', () => setFmt(r.value)));
$('#vAlpha').addEventListener('change', () => setFmt(fmt));
$('#gMatte').addEventListener('change', e => { $('#gMatteRow').hidden = !e.target.checked; });
const thrTxt = () => { $('#gThrV').textContent = Math.round(+$('#gThr').value / 255 * 100) + '% opasitas'; };
$('#gThr').addEventListener('input', thrTxt); thrTxt();
const wqTxt = () => { const v = +$('#wQ').value; $('#wQV').textContent = v >= 100 ? 'lossless' : String(v); };
$('#wQ').addEventListener('input', wqTxt); wqTxt();
const SW = [['#ffffff', 'Putih'], ['#000000', 'Hitam'], ['#00b140', 'Hijau chroma'], ['#0047bb', 'Biru chroma']];
$('#vSw').replaceChildren(...SW.map(([c, n]) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'swb'; b.style.background = c; b.title = n; b.setAttribute('aria-label', n); b.onclick = () => { $('#vBg').value = c; markSw(); }; return b; }));
const markSw = () => $$('#vSw .swb').forEach((b, i) => b.setAttribute('aria-pressed', SW[i][0] === $('#vBg').value));
$('#vBg').addEventListener('input', markSw); markSw();

function progress(frac, txt) { $('#prog').hidden = false; $('#progBar').style.width = Math.round(frac * 100) + '%'; $('#progTxt').textContent = txt; }
let tok = null;
$('#cancel').onclick = () => { if (tok) tok.cancel = true; };
const check = t => { if (t.cancel) throw new Error('CANCEL'); };
function baseName() { const b = (S.name || 'animasi').replace(/\.[a-z0-9]+$/i, '').replace(/[^\p{L}\p{N} ._-]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 80); return (b || 'animasi') + '-nobg'; }

$('#go').onclick = async () => {
  if (S.exporting || !S.frames.length) return;
  S.exporting = true; tok = { cancel: false }; const t = tok;
  $('#go').disabled = true; $('#cancel').hidden = false; $('#side').inert = true; $('#file').disabled = true;
  const n = S.frames.length;
  try {
    const outs = [];
    for (let i = 0; i < n; i++) { outs.push(outOf(i)); progress(0.3 * (i + 1) / n, `Memproses frame ${i + 1}/${n}`); if (i % 2) await sleep(0); check(t); }
    const w = outs[0].width, h = outs[0].height;
    let res;
    if (fmt === 'gif') res = await exportGIF(outs, w, h, t);
    else if (fmt === 'webp') res = await exportWebP(outs, w, h, t);
    else res = await exportVideo(outs, w, h, t, fmt);
    progress(1, 'Selesai');
    showResult(res);
  } catch (e) {
    if (e.message === 'CANCEL') { toast('Ekspor dibatalkan.'); }
    else { console.error(e); showFail(exportErr(e)); }
  } finally {
    S.exporting = false; $('#go').disabled = false; $('#cancel').hidden = true; $('#side').inert = false; $('#file').disabled = false;
    setTimeout(() => { if (!S.exporting) $('#prog').hidden = true; }, 900);
  }
};
function exportErr(e) {
  const m = String(e && e.message || e);
  if (m === 'MB_LOAD') return 'Modul video tidak bisa dimuat (perlu koneksi ke cdn.jsdelivr.net). Coba lagi, atau ekspor ke GIF atau WebP yang bekerja tanpa koneksi.';
  if (m === 'NO_CODEC') return 'Browser ini tidak punya encoder video yang cocok untuk format ini. Coba Chrome atau Edge versi terbaru, atau pilih format lain.';
  if (m === 'NO_WEBP') return 'Browser ini belum bisa membuat WebP. Gunakan Chrome, Edge, atau Firefox, atau pilih GIF/WebM.';
  return 'Ekspor gagal: ' + m;
}

async function exportGIF(outs, w, h, t) {
  const thr = +$('#gThr').value, matte = $('#gMatte').checked ? unhex($('#gMatteC').value) : null;
  const frames = outs.map((o, i) => ({ rgba: o.data, delay: S.frames[i].delay }));
  const bytes = await Core.encodeGIF(frames, w, h, { loop: S.loop, colors: +$('#gColors').value, dither: $('#gDither').checked, thr, matte, palette: $('input[name=gPal]:checked').value },
    async (k, n) => { progress(0.3 + 0.6 * k / n, `Mengode GIF ${k}/${n}`); check(t); await sleep(0); });
  progress(0.95, 'Memeriksa hasil…'); await sleep(0);
  const d = Core.decodeGIF(bytes); let bad = 0;
  if (d.frames.length === outs.length) d.frames.forEach((f, i) => { const s = outs[i].data; for (let p = 3; p < s.length; p += 4) if ((s[p] >= thr) !== (f.rgba[p] === 255)) bad++; });
  const okN = d.frames.length === outs.length, okD = okN && d.frames.every((f, i) => f.delay === S.frames[i].delay), okL = d.loop === S.loop;
  const okAll = okN && okD && okL && bad === 0;
  return { blob: new Blob([bytes], { type: 'image/gif' }), ext: 'gif', w, h, frames: d.frames.length, ms: d.frames.reduce((s, f) => s + f.ms, 0), loop: loopTxt(d.loop),
    ok: okAll, check: okAll ? `Diperiksa ulang: ${d.frames.length} frame, durasi tiap frame, loop, dan transparansi sama persis dengan pratinjau.` : `Ada selisih: frame ${d.frames.length}/${outs.length}, durasi ${okD ? 'cocok' : 'berbeda'}, loop ${okL ? 'cocok' : 'berbeda'}, ${bad} piksel transparansi berbeda.` };
}
async function webpSupported() {
  const c = document.createElement('canvas'); c.width = c.height = 2;
  const b = await new Promise(r => c.toBlob(r, 'image/webp', 0.8)).catch(() => null);
  return !!b && b.type === 'image/webp';
}
async function exportWebP(outs, w, h, t) {
  const q = +$('#wQ').value / 100, cv = document.createElement('canvas');
  const cx = cv.getContext('2d'); const stills = []; let lossless = 0;
  for (let i = 0; i < outs.length; i++) {
    const d = outs[i].data; let x0 = w, y0 = h, x1 = -1, y1 = -1;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (d[(y * w + x) * 4 + 3]) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    if (x1 < 0) { x0 = y0 = 0; x1 = y1 = 0; }
    x0 &= ~1; y0 &= ~1;
    const fw = x1 - x0 + 1, fh = y1 - y0 + 1;
    cv.width = fw; cv.height = fh;
    cx.putImageData(outs[i], -x0, -y0, x0, y0, fw, fh);
    const enc = qq => new Promise(r => cv.toBlob(r, 'image/webp', qq));
    let b = await enc(q);
    if (!b || b.type !== 'image/webp') throw new Error('NO_WEBP');
    if (q < 1) { const l = await enc(1); if (l && l.type === 'image/webp' && l.size < b.size) { b = l; lossless++; } } else lossless++;
    stills.push({ bytes: new Uint8Array(await b.arrayBuffer()), x: x0, y: y0, w: fw, h: fh });
    progress(0.3 + 0.6 * (i + 1) / outs.length, `Mengode WebP ${i + 1}/${outs.length}`); check(t);
  }
  const loopW = S.loop === null ? 1 : S.loop === 0 ? 0 : Math.min(65535, S.loop + 1);
  const bytes = Core.muxWebP(stills, w, h, outs.map((_, i) => S.frames[i].ms), loopW);
  progress(0.95, 'Memeriksa hasil…');
  const info = Core.inspectWebP(bytes);
  let decN = info.frames, bad = 0;
  if ('ImageDecoder' in window) {
    try {
      const dec = new ImageDecoder({ data: bytes, type: 'image/webp' }); await dec.completed; await dec.tracks.ready; decN = dec.tracks.selectedTrack.frameCount;
      const vc = document.createElement('canvas'); vc.width = w; vc.height = h; const vx = vc.getContext('2d', { willReadFrequently: true });
      for (let i = 0; i < Math.min(decN, outs.length); i++) {
        const { image } = await dec.decode({ frameIndex: i }); vx.clearRect(0, 0, w, h); vx.drawImage(image, 0, 0); image.close();
        const a = vx.getImageData(0, 0, w, h).data, s = outs[i].data;
        for (let p = 3; p < a.length; p += 4) if (Math.abs(a[p] - s[p]) > 64) bad++;
        check(t);
      }
      dec.close();
    } catch (e) { if (e.message === 'CANCEL') throw e; console.warn(e); decN = -1; }
  }
  const okA = bad <= outs.length * w * h * 0.002;
  const okD = info.durs.every((d, i) => d === S.frames[i].ms), okAll = info.sizeOk && info.frames === outs.length && decN === outs.length && okD && okA;
  return { blob: new Blob([bytes], { type: 'image/webp' }), ext: 'webp', w, h, frames: info.frames, ms: info.durs.reduce((s, d) => s + d, 0), loop: loopTxt(S.loop),
    ok: okAll, codec: lossless === outs.length ? 'lossless' : lossless ? `campuran (${lossless} lossless)` : 'lossy', check: okAll ? `Diperiksa ulang: ${info.frames} frame dibaca kembali oleh browser; transparansi, durasi tiap frame, dan loop sesuai aslinya.` : `Ada selisih: ${info.frames} frame ditulis, ${decN} terbaca, durasi ${okD ? 'cocok' : 'berbeda'}, ${bad} piksel transparansi berbeda.` };
}
let MBp = null;
const loadMB = () => MBp || (MBp = import(MB_URL).catch(e => { MBp = null; console.error(e); throw new Error('MB_LOAD'); }));
async function exportVideo(outs, w0, h0, t, kind) {
  progress(0.3, 'Memuat modul video…');
  const MB = await loadMB(); check(t);
  const w = w0 + (w0 & 1), h = h0 + (h0 & 1);
  const quality = { medium: MB.QUALITY_MEDIUM, high: MB.QUALITY_HIGH, vhigh: MB.QUALITY_VERY_HIGH }[$('#vQ').value];
  let alpha = kind === 'webm' && $('#vAlpha').checked, codec = null, note = '';
  const cands = kind === 'mp4' ? ['avc', 'hevc', 'vp9', 'av1'] : ['vp9', 'vp8', 'av1'];
  const find = async a => { for (const c of cands) if (await MB.canEncodeVideo(c, { width: w, height: h, quality, ...(a ? { alpha: 'keep' } : {}) }).catch(() => false)) return c; return null; };
  codec = await find(alpha);
  if (!codec && alpha) { codec = await find(false); if (codec) { alpha = false; note = ' Browser ini tidak bisa menyimpan alfa di WebM, jadi latar diisi warna pilihan.'; } }
  if (!codec) throw new Error('NO_CODEC');
  const bg = $('#vBg').value, reps = +$('#vRep').value;
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  const cx = cv.getContext('2d', { alpha: true });
  const tmp = document.createElement('canvas'); tmp.width = w0; tmp.height = h0; const tx = tmp.getContext('2d');
  const output = new MB.Output({ format: kind === 'mp4' ? new MB.Mp4OutputFormat({ fastStart: 'in-memory' }) : new MB.WebMOutputFormat(), target: new MB.BufferTarget() });
  const src = new MB.CanvasSource(cv, { codec, quality, alpha: alpha ? 'keep' : 'discard', keyFrameInterval: 2 });
  output.addVideoTrack(src);
  await output.start();
  let ts = 0; const total = outs.length * reps; let k = 0;
  try {
    for (let r = 0; r < reps; r++) for (let i = 0; i < outs.length; i++) {
      cx.clearRect(0, 0, w, h);
      if (!alpha) { cx.fillStyle = bg; cx.fillRect(0, 0, w, h); }
      tx.putImageData(outs[i], 0, 0); cx.drawImage(tmp, 0, 0);
      const dur = S.frames[i].ms / 1000;
      await src.add(ts, dur); ts += dur; k++;
      progress(0.3 + 0.6 * k / total, `Mengode ${kind.toUpperCase()} ${k}/${total}`);
      check(t);
    }
    await output.finalize();
  } catch (e) { try { await output.cancel(); } catch {} throw e; }
  const buf = output.target.buffer;
  progress(0.95, 'Memeriksa hasil…');
  let pkts = -1, dur = -1;
  try {
    const input = new MB.Input({ source: new MB.BufferSource(buf), formats: MB.ALL_FORMATS });
    const vt = await input.getPrimaryVideoTrack();
    pkts = (await vt.computePacketStats()).packetCount; dur = await input.computeDuration();
  } catch (e) { console.warn(e); }
  const expMs = S.frames.reduce((s, f) => s + f.ms, 0) * reps;
  const okAll = pkts === total && Math.abs(dur * 1000 - expMs) < 2;
  const cname = { avc: 'H.264', hevc: 'HEVC', vp9: 'VP9', vp8: 'VP8', av1: 'AV1' }[codec];
  return { blob: new Blob([buf], { type: kind === 'mp4' ? 'video/mp4' : 'video/webm' }), ext: kind, w, h, frames: total, ms: expMs, loop: reps > 1 ? `diputar ${reps}×` : 'sekali putar',
    ok: okAll, codec: cname + (alpha ? ' + alfa' : ''),
    check: (okAll ? `Diperiksa ulang: ${total} frame video, durasi ${fmtSec(expMs)} sama dengan aslinya${reps > 1 ? ` × ${reps}` : ''}. Codec ${cname}${alpha ? ' dengan alfa' : ''}.` : `Ada selisih: ${pkts} dari ${total} frame, durasi ${dur >= 0 ? fmtSec(dur * 1000) : 'tidak terbaca'} (harusnya ${fmtSec(expMs)}).`) + note };
}

let resURL = null;
function showResult(r) {
  if (resURL) URL.revokeObjectURL(resURL);
  resURL = URL.createObjectURL(r.blob);
  const box = $('#result'); box.replaceChildren();
  const pv = document.createElement('div'); pv.className = 'rprev';
  const media = r.ext === 'mp4' || r.ext === 'webm' ? Object.assign(document.createElement('video'), { src: resURL, autoplay: true, loop: true, muted: true, playsInline: true, controls: true }) : Object.assign(document.createElement('img'), { src: resURL, alt: 'Hasil ekspor' });
  pv.append(media);
  const stats = document.createElement('div'); stats.className = 'stats';
  const pct = Math.round((r.blob.size / S.size - 1) * 100);
  const rows = [['Ukuran', fmtBytes(r.blob.size)], ['Dibanding asli', (pct > 0 ? '+' : pct < 0 ? '−' : '') + Math.abs(pct) + '%'], ['Dimensi', `${r.w}×${r.h}`], ['Frame', String(r.frames)], ['Durasi', fmtSec(r.ms)], ['Putaran', r.loop]];
  if (r.codec) rows.push([r.ext === 'webp' ? 'Kompresi' : 'Codec', r.codec]);
  stats.replaceChildren(...rows.map(([k, v]) => { const d = document.createElement('div'); const s = document.createElement('small'); s.textContent = k; const b = document.createElement('b'); b.textContent = v; d.append(s, b); return d; }));
  const v = document.createElement('p'); v.className = 'verify' + (r.ok ? '' : ' bad');
  const ic = document.createElement('i'); ic.textContent = r.ok ? '✓' : '!'; const tx = document.createElement('span'); tx.textContent = r.check; v.append(ic, tx);
  const name = baseName() + '.' + r.ext;
  const row = document.createElement('div'); row.className = 'exrow'; row.style.marginTop = '0';
  const btn = document.createElement('button'); btn.className = 'btn pri'; btn.type = 'button'; btn.textContent = `Unduh ${name}`;
  btn.onclick = () => saveFile(name, r.blob);
  row.append(btn);
  box.append(pv, stats, v, row);
}
function showFail(msg) {
  const box = $('#result'); box.replaceChildren();
  const p = document.createElement('p'); p.className = 'verify bad'; const i = document.createElement('i'); i.textContent = '!'; const s = document.createElement('span'); s.textContent = msg; p.append(i, s); box.append(p);
}
const dlP = window.claude && typeof window.claude.use === 'function' ? window.claude.use('downloads').catch(() => null) : Promise.resolve(null);
async function saveFile(name, blob) {
  const dl = await dlP;
  if (dl) {
    try { await dl.save({ filename: name, data: blob }); toast('File disimpan: ' + name); }
    catch (e) {
      const c = e && e.code;
      if (c === 'declined') toast('Unduhan dibatalkan.');
      else if (c === 'rate_limited') toast('Masih ada konfirmasi yang terbuka. Coba lagi sebentar lagi.');
      else if (c === 'host_unavailable') toast('Aplikasi ini tidak bisa menyimpan file. Buka halaman ini di browser atau komputer.');
      else toast('Unduhan tidak tersedia di tampilan ini' + (c ? ` (${c})` : '') + '.');
    }
    return;
  }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

/* ---------- sample animation ---------- */
async function makeSample() {
  const W = 240, H = 220, N = 16, cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const c = cv.getContext('2d', { willReadFrequently: true }); const frames = [];
  const star = (x, y, r, rot, col) => { c.save(); c.translate(x, y); c.rotate(rot); c.beginPath(); for (let i = 0; i < 8; i++) { const rr = i % 2 ? r * 0.38 : r, a = i * Math.PI / 4; c.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); } c.closePath(); c.fillStyle = col; c.fill(); c.restore(); };
  for (let k = 0; k < N; k++) {
    const t = k / N, hop = Math.abs(Math.sin(t * Math.PI)), sq = 1 - 0.14 * Math.max(0, 1 - hop * 4);
    c.fillStyle = '#ffffff'; c.fillRect(0, 0, W, H);
    const cx = 120, cy = 150 - hop * 58, rx = 58 / sq * 0.96, ry = 52 * sq;
    c.lineWidth = 6; c.strokeStyle = '#2a1a12';
    c.beginPath(); c.ellipse(cx - 20, cy - ry + 4, 9, 20, -0.4, 0, 7); c.fillStyle = '#ff8a3d'; c.fill(); c.stroke();
    c.beginPath(); c.ellipse(cx + 20, cy - ry + 4, 9, 20, 0.4, 0, 7); c.fill(); c.stroke();
    c.beginPath(); c.ellipse(cx, cy, rx, ry, 0, 0, 7); c.fillStyle = '#ff8a3d'; c.fill(); c.stroke();
    c.beginPath(); c.ellipse(cx, cy + ry * 0.35, rx * 0.55, ry * 0.45, 0, 0, 7); c.fillStyle = '#ffd3a6'; c.fill();
    for (const s of [-1, 1]) {
      c.beginPath(); c.arc(cx + s * 21, cy - 10, 12, 0, 7); c.fillStyle = '#ffffff'; c.fill(); c.lineWidth = 3; c.stroke();
      c.beginPath(); c.arc(cx + s * 21 + 3, cy - 8, 5.5, 0, 7); c.fillStyle = '#2a1a12'; c.fill();
      c.beginPath(); c.arc(cx + s * 34, cy + 8, 6, 0, 7); c.fillStyle = 'rgba(255,90,120,.55)'; c.fill();
    }
    c.beginPath(); c.arc(cx, cy + 6, 10, 0.15 * Math.PI, 0.85 * Math.PI); c.lineWidth = 3; c.strokeStyle = '#2a1a12'; c.stroke();
    star(48, 60 + 8 * Math.sin(t * 6.283), 13, t * 3, '#2f7bff');
    star(196, 48 + 8 * Math.cos(t * 6.283), 10, -t * 3, '#ffb800');
    star(200, 120 + 6 * Math.sin(t * 6.283 + 1), 7, t * 4, '#ff2e7e');
    c.beginPath(); c.ellipse(cx, 204, 44 - hop * 16, 6, 0, 0, 7); c.fillStyle = '#d9d2cc'; c.fill();
    frames.push({ rgba: c.getImageData(0, 0, W, H).data, delay: 7 });
  }
  const bytes = await Core.encodeGIF(frames, W, H, { loop: 0, colors: 256, thr: 128, palette: 'local' });
  await loadBytes(bytes, 'contoh-maskot.gif', 'image/gif', true);
}

/* ---------- boot ---------- */
(async () => {
  $('#brushV').textContent = S.brush + ' px';
  const bgSaved = load('pvbg', 'checker'); $$('input[name=vbg]').forEach(r => r.checked = r.value === bgSaved); stage.dataset.bg = bgSaved;
  cap.webp = await webpSupported();
  if (!cap.webp) { const r = $('input[name=fmt][value=webp]'); r.disabled = true; r.parentElement.title = 'Browser ini belum bisa membuat WebP'; }
  if (!cap.video) for (const v of ['webm', 'mp4']) { const r = $(`input[name=fmt][value=${v}]`); r.disabled = true; r.parentElement.title = 'Browser ini belum mendukung WebCodecs'; }
  setFmt(load('fmt', 'gif'));
  requestAnimationFrame(tick);
  try { await makeSample(); } catch (e) { console.error(e); pill('Belum ada file'); }
})();
}
