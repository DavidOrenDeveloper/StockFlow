// Search by photo: compares a picture with the photos of all catalog items, fully on the device (no server).
// The engine (vision/*, about 8MB) is downloaded once and kept offline. Vectors of the built-in photos ship ready in data/vindex.*; photos the user adds are computed on the device.
import * as db from './db.js';
import { S, imgOf } from './store.js';
import { isGenImg } from './util.js';
import { VIS_CACHE } from './config.js';
const FILES = ['vision/ort.wasm.min.js', 'vision/runtime.bin', 'vision/model.bin'], SIZE = 224, ROT = 4;
const MEAN = [.485, .456, .406], STD = [.229, .224, .225];
export const supported = () => typeof Worker !== 'undefined' && typeof DecompressionStream !== 'undefined' && typeof WebAssembly !== 'undefined';
export const enabled = () => S.cfg.photoFind !== false && supported();

// ---------- engine files ----------
export async function engineReady() { try { const c = await caches.open(VIS_CACHE); for (const f of FILES) if (!(await c.match(f))) return false; return true; } catch (e) { return false; } }
let dl = null;
export const downloadEngine = () => (dl ||= (async () => {
  const c = await caches.open(VIS_CACHE);
  for (const f of FILES) if (!(await c.match(f))) { const r = await fetch(f, { cache: 'no-cache' }); if (!r.ok) throw new Error('download'); if (!(await c.match(f))) await c.put(f, r); }
})().finally(() => { dl = null; }));
/** background preparation after start: download the engine once, then prepare photos the user added */
export async function prepareVision() {
  if (!enabled()) return;
  try { if (!(await engineReady())) { if (!navigator.onLine) return; await downloadEngine(); } if ((await missing()).length) await indexMissing(); } catch (e) { /* next start */ }
}

// ---------- worker ----------
let wk = null, seq = 0, idle = 0; const wait = new Map();
function ask(px, n) {
  if (!wk) {
    wk = new Worker(new URL('./visionWorker.js', import.meta.url));
    const fail = e => { for (const p of wait.values()) p.rej(new Error(e)); wait.clear(); wk?.terminate(); wk = null; };
    wk.onmessage = ({ data }) => { const p = wait.get(data.id); wait.delete(data.id); if (p) data.ok ? p.res(data.v) : p.rej(new Error(data.err)); };
    wk.onerror = e => fail(e.message || 'worker');
  }
  clearTimeout(idle); idle = setTimeout(() => { if (!wait.size && wk) { wk.terminate(); wk = null; } }, 120000);   // frees the memory when not in use
  return new Promise((res, rej) => { const id = ++seq; wait.set(id, { res, rej }); wk.postMessage({ id, base: new URL('./', document.baseURI).href, px, n, size: SIZE }, px ? [px.buffer] : []); });
}
export const warmUp = () => ask(null, 0).catch(() => {});

// ---------- pictures -> vectors ----------
const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
const ctxOf = c => c.getContext('2d', { willReadFrequently: true });
/** square SIZE x SIZE pixels of a part of the source; shrinks in steps, so large photos stay sharp */
function square(src, x, y, w, h, bg) {
  let k = Math.max(w, h), cur = src;
  while (k > SIZE * 2) { const f = .5, c = canvas(Math.max(1, Math.round(w * f)), Math.max(1, Math.round(h * f))); ctxOf(c).drawImage(cur, x, y, w, h, 0, 0, c.width, c.height); cur = c; x = y = 0; w = c.width; h = c.height; k = Math.max(w, h); }
  const o = canvas(SIZE, SIZE), g = ctxOf(o), s = SIZE / k; g.fillStyle = bg; g.fillRect(0, 0, SIZE, SIZE); g.imageSmoothingQuality = 'high';
  g.drawImage(cur, x, y, w, h, (SIZE - w * s) / 2, (SIZE - h * s) / 2, w * s, h * s);
  return g.getImageData(0, 0, SIZE, SIZE).data;
}
const N = SIZE * SIZE;
function fill(out, at, d, rot = 0) {
  const L = SIZE - 1;
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
    const sx = rot === 0 ? x : rot === 1 ? L - y : rot === 2 ? L - x : y, sy = rot === 0 ? y : rot === 1 ? x : rot === 2 ? L - y : L - x, p = (sy * SIZE + sx) * 4, q = y * SIZE + x;
    for (let c = 0; c < 3; c++) out[at + c * N + q] = (d[p + c] / 255 - MEAN[c]) / STD[c];
  }
}
/** white studio background -> neutral grey with a soft edge (closer to a real photo) */
function greyBg(b) {
  const k = Math.min(1, 640 / Math.max(b.width, b.height)), w = Math.max(1, Math.round(b.width * k)), h = Math.max(1, Math.round(b.height * k)), c = canvas(w, h), g = ctxOf(c);
  g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); g.imageSmoothingQuality = 'high'; g.drawImage(b, 0, 0, w, h);
  const im = g.getImageData(0, 0, w, h), d = im.data; let m = new Float32Array(w * h);
  for (let i = 0; i < m.length; i++) m[i] = Math.min(d[i * 4], d[i * 4 + 1], d[i * 4 + 2]) < 238 ? 1 : 0;
  for (const st of [1, w, 1, w]) { const o = new Float32Array(m.length); for (let i = 0; i < m.length; i++) o[i] = (m[i] * 2 + (m[i - st] ?? m[i]) + (m[i + st] ?? m[i])) / 4; m = o; }
  for (let i = 0; i < m.length; i++) for (let ch = 0; ch < 3; ch++) d[i * 4 + ch] = d[i * 4 + ch] * m[i] + 128 * (1 - m[i]);
  g.putImageData(im, 0, 0); return c;
}
/** catalog photo -> Int8Array (4 rotations) */
export async function embedCatalogPhoto(blob) {
  const b = await createImageBitmap(blob), o = greyBg(b), d = square(o, 0, 0, o.width, o.height, '#808080'), px = new Float32Array(ROT * 3 * N); b.close();
  for (let r = 0; r < ROT; r++) fill(px, r * 3 * N, d, r);
  return Int8Array.from(await ask(px, ROT), v => Math.round(v * 254));   // components are small: scaled so int8 keeps the detail
}
/** camera / gallery picture -> two vectors (whole picture + its centre) */
export async function embedQuery(src, whole = false) {
  const w = src.videoWidth || src.width, h = src.videoHeight || src.height, m = Math.min(w, h), c = whole ? m : m * .75, px = new Float32Array(2 * 3 * N);
  fill(px, 0, whole ? square(src, 0, 0, w, h, '#808080') : square(src, (w - m) / 2, (h - m) / 2, m, m, '#808080'));
  fill(px, 3 * N, square(src, (w - c) / 2, (h - c) / 2, c, c, '#808080'));
  return ask(px, 2);
}

// ---------- index ----------
const b64 = a => { let s = ''; for (const x of new Uint8Array(a.buffer, a.byteOffset, a.byteLength)) s += String.fromCharCode(x); return btoa(s); };
const unb64 = s => Int8Array.from(atob(s), c => c.charCodeAt(0));
let ix = null, user = null, learn = null;
async function load() {
  if (!ix) { const [j, b] = await Promise.all([fetch('data/vindex.json').then(r => r.json()), fetch('data/vindex.bin').then(r => r.arrayBuffer())]), a = new Int8Array(b), n = j.dim * ROT; ix = new Map(j.keys.map((k, i) => [k, a.subarray(i * n, (i + 1) * n)])); }
  if (!user) user = new Map(Object.entries(await db.kvGet('visUser', {})).map(([k, v]) => [k, unb64(v)]));
}
const loadLearn = async () => (learn = await db.kvGet('visLearn', {}));   // always read: a restored backup replaces it
/** photo key -> items that show this photo. Own photos: id + file size, so a replaced photo is computed again */
async function keyMap() {
  const size = new Map((await db.getAll('images')).map(r => [r.id, r.blob.size])), m = new Map();
  for (const it of S.items) { if (isGenImg(imgOf(it))) continue; const k = it.imgId && size.has(it.imgId) ? `${it.imgId}:${size.get(it.imgId)}` : it.imgUrl; if (k) m.has(k) ? m.get(k).push(it) : m.set(k, [it]); }
  return m;
}
async function missing(m) { await load(); return [...(m || await keyMap()).keys()].filter(k => !ix.has(k) && !user.has(k)); }
let run = null;
const indexMissing = () => (run ||= (async () => {
  const m = await keyMap(), todo = await missing(m); let n = 0;
  const save = () => db.kvSet('visUser', Object.fromEntries([...user].filter(([k]) => m.has(k)).map(([k, v]) => [k, b64(v)])));
  for (const k of todo) {
    const it = m.get(k)[0];
    try { const own = it.imgId && k.startsWith(it.imgId + ':'), blob = own ? (await db.get('images', it.imgId)).blob : await (await fetch(k)).blob(); user.set(k, await embedCatalogPhoto(blob)); } catch (e) { continue; /* unreadable photo: skipped */ }
    if (++n % 10 === 0) await save(); await new Promise(r => setTimeout(r, 30));
  }
  if (n) await save();
})().finally(() => { run = null; }));

/** -> {vec, groups: [{key, score, items, learned}], pending} best first */
export async function identify(src, { whole = false } = {}) {
  await loadLearn(); const m = await keyMap(), miss = await missing(m), job = miss.length ? indexMissing() : null;
  if (job && miss.length <= 5) await job;
  const q = await embedQuery(src, whole), dim = q.length / 2, a = q.subarray(0, dim), b = q.subarray(dim), res = [];
  const sim = v => { let A = -1, B = -1; for (let o = 0; o < v.length; o += dim) { let x = 0, y = 0, z = 0; for (let i = 0; i < dim; i++) { const t = v[o + i]; x += a[i] * t; y += b[i] * t; z += t * t; } z = Math.sqrt(z) || 1; A = Math.max(A, x / z); B = Math.max(B, y / z); } return (A + B) / 2; };
  for (const [k, items] of m) { const v = ix.get(k) || user.get(k); if (v) res.push({ key: k, score: sim(v), items, v }); }
  for (const [id, arr] of Object.entries(learn)) { const it = S.byId.get(id); if (it) res.push({ key: 'learn:' + id, score: Math.max(...arr.map(s => sim(unb64(s)))), items: [it], learned: true }); }
  const same = (u, w) => { let x = 0, y = 0, z = 0; for (let i = 0; i < dim; i++) { x += u[i] * w[i]; y += u[i] * u[i]; z += w[i] * w[i]; } return x / Math.sqrt(y * z || 1) > .97; };
  res.sort((x, y) => y.score - x.score);
  const seen = new Set(), groups = []; for (const g of res) { const items = g.items.filter(i => !seen.has(i.id)); items.forEach(i => seen.add(i.id)); if (!items.length) continue; const twin = g.v && groups.length < 15 && groups.find(x => x.v && same(x.v, g.v)); twin ? twin.items = [...twin.items, ...items] : groups.push({ ...g, items }); }   // the same photo saved under two names = one group
  return { vec: q, groups, pending: (await missing(m)).length };
}

// ---------- learning: "this is the item in the photo" ----------
// visLearn: {itemId: [vector, ...]} (newest first). visPics: small pictures for the list in Settings, {start of the vector: {p, at}}; photos learned before 1.8.3 have none.
const MAXL = 6, picKey = v => v.slice(0, 48);
async function saveLearn(add = {}) {
  for (const id of Object.keys(learn)) if (!learn[id].length) delete learn[id];
  const used = new Set(Object.values(learn).flat().map(picKey)), pics = { ...await db.kvGet('visPics', {}), ...add };
  await db.kvSet('visLearn', learn); await db.kvSet('visPics', Object.fromEntries(Object.entries(pics).filter(([k]) => used.has(k))));
}
function small(src) { const k = Math.min(1, 480 / Math.max(src.width, src.height)), c = canvas(Math.max(1, Math.round(src.width * k)), Math.max(1, Math.round(src.height * k))), g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(src, 0, 0, c.width, c.height); return c.toDataURL('image/jpeg', .75); }
export async function teach(id, vec, src) { await loadLearn(); const v = b64(Int8Array.from(vec, x => Math.round(x * 254))); learn[id] = [v, ...(learn[id] || [])].slice(0, MAXL); await saveLearn(src ? { [picKey(v)]: { p: small(src), at: new Date().toISOString() } } : {}); }
/** -> [{id, v, pic, at}] every learned photo, including those of items that were deleted from the catalog */
export async function learnedList() { await loadLearn(); const pics = await db.kvGet('visPics', {}); return Object.entries(learn).flatMap(([id, a]) => a.map(v => ({ id, v, pic: pics[picKey(v)]?.p || '', at: pics[picKey(v)]?.at || '' }))).sort((x, y) => y.at.localeCompare(x.at)); }
export async function forgetPhotos(list) { await loadLearn(); for (const { id, v } of list) if (learn[id]) learn[id] = learn[id].filter(x => x !== v); await saveLearn(); }
export async function movePhoto({ id, v }, to) { await loadLearn(); learn[id] = (learn[id] || []).filter(x => x !== v); learn[to] = [v, ...(learn[to] || []).filter(x => x !== v)].slice(0, MAXL); await saveLearn(); }
export const learnedCount = async () => { await loadLearn(); return Object.values(learn).reduce((n, a) => n + a.length, 0); };
