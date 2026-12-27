// Application state + all data operations. Views read S and call these functions; nothing here touches the DOM.
import * as db from './db.js';
import { uid, today, blobToDataURL, dataURLToBlob } from './util.js';
import { buildIndex, search } from './search.js';
import { suggestTr } from './lexicon.js';
import { APP_ID, APP_VERSION } from './config.js';

export const DOC_STATUS = { count: ['draft', 'completed'], order: ['draft', 'submitted', 'partial', 'completed', 'cancelled'] };
const DEFAULT_CFG = { lang: 'he', worker: '', workerMode: false, synOn: true, fuzzy: true, theme: 'auto', seeded: false, lastBackup: null, lastSite: '', view: 'cards', photoFind: true };
export const S = { items: [], byId: new Map(), cats: [], units: [], sites: [], folders: [], groups: [], docs: [], cfg: { ...DEFAULT_CFG }, img: new Map(), index: [], log: [] };
const subs = new Set();
export const onChange = fn => { subs.add(fn); return () => subs.delete(fn); };
const emit = () => subs.forEach(f => f());

export const uiLang = () => (S.cfg.lang === 'he' ? 'he' : 'en');
// display name of anything with {he,en,tr}; translit mode falls back to auto-transliteration
export function nm(e, lg = S.cfg.lang) {
  if (!e) return '';
  if (lg === 'en') return e.en || e.tr || e.he || '';
  if (lg === 'tr') return e.tr || (e.he ? suggestTr(e.he) : '') || e.en || '';
  return e.he || e.en || e.tr || '';
}
// category order used everywhere (chips, headings, pickers, exports) = the order of S.cats
export const orderedCats = () => S.cats;   // the order is the user's own (Settings > Categories); default order starts with power tools
export const catOf = id => S.cats.find(c => c.id === id);
export const unitOf = id => S.units.find(u => u.id === id);
export const siteOf = id => S.sites.find(s => s.id === id);

function reindex() {
  S.items.sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  S.byId = new Map(S.items.map(i => [i.id, i]));
  S.index = buildIndex(S.items, it => ({ he: it.he, en: it.en, tr: it.tr || suggestTr(it.he) }));
}
export function runSearch(q) { return search(S.index, q, { groups: S.groups, synOn: S.cfg.synOn, fuzzy: S.cfg.fuzzy }); }

const LISTS = { cats: 'cats', units: 'units', sites: 'sites', folders: 'folders', groups: 'groups' };
export const saveList = async n => { await db.kvSet(n, S[n]); emit(); };
export async function setCfg(patch) { Object.assign(S.cfg, patch); await db.kvSet('cfg', S.cfg); emit(); }

export async function log(action, text, ref) {
  const e = { id: uid('l'), ts: new Date().toISOString(), action, text, ref: ref || null, by: S.cfg.worker || '' };
  S.log.unshift(e); if (S.log.length > 800) S.log.length = 800;
  await db.put('log', e);
}

// ---------- init / seed ----------
export async function init() {
  const [cfg, items, docs, logs] = await Promise.all([db.kvGet('cfg', null), db.getAll('items'), db.getAll('docs'), db.getAll('log')]);
  S.cfg = { ...DEFAULT_CFG, ...(cfg || {}) };
  for (const n of Object.keys(LISTS)) S[n] = await db.kvGet(n, []);
  S.items = items; S.docs = docs; S.log = logs.sort((a, b) => b.ts.localeCompare(a.ts));
  if (!S.cfg.seeded && !items.length) await seed();
  await loadImages(); reindex();
  await applyUnitFix();
  await applyShapirImport();
  await applyExtra();
  await applyUpdate170();
  await applyCats171();
  await applyUpdate172();
  await applyUpdate176();
  await applyUpdate180();
  await applyUpdate190();
  await applyRemovals();
}
// One-time: cables/wires/conduits etc. were all 'unit'; set them to meters (only where the user did not change the unit).
async function applyUnitFix() {
  if (S.cfg.unitFix140) return;
  try {
    const fix = await (await fetch('data/unit_fix.json', { cache: 'no-cache' })).json(), now = new Date().toISOString(), ch = [];
    for (const [id, [from, to]] of Object.entries(fix)) { const it = S.byId.get(id); if (it && it.unit === from && S.units.some(u => u.id === to)) { it.unit = to; it.updatedAt = now; ch.push(it); } }
    if (ch.length) { await db.putMany('items', ch); await log('units', `updated ${ch.length}`); }
    S.cfg.unitFix140 = true; await db.kvSet('cfg', S.cfg);
  } catch (e) { /* offline: retry next start */ }
}
// One-time per device: puts the whole Shapir catalog (data/shapir.json) into the main catalog, grouped by category. Items whose SKU is already in the catalog are skipped.
async function applyShapirImport() {
  if (S.cfg.shapirAll150) return;
  try {
    const j = await (await fetch('data/shapir.json', { cache: 'no-cache' })).json();
    let catsChanged = false;
    for (const c of j.cats || []) if (!S.cats.some(x => x.id === c.id)) { S.cats.push({ ...c }); catsChanged = true; }
    if (catsChanged) await db.kvSet('cats', S.cats);
    const haveSku = new Set(S.items.map(i => String(i.sku || '').trim()).filter(Boolean)), haveKey = new Set(S.items.map(i => i.srcKey).filter(Boolean));
    const now = new Date().toISOString(), add = [], unit0 = S.units[0]?.id || 'u_unit'; let order = S.items.reduce((m, i) => Math.max(m, i.order || 0), 0);
    for (const [sku, name, unit, img, cat, alts] of j.items) {
      const id = 'sh_' + sku;
      if (haveSku.has(sku) || haveKey.has(sku + '|' + name) || S.byId.has(id)) continue;
      add.push({ id, sku, he: name, en: '', tr: '', cat, unit: S.units.some(u => u.id === unit) ? unit : unit0, syn: alts || [], imgId: null, imgUrl: img ? `data/img/${img}.webp` : '', note: '', order: ++order, src: 'shapir', srcKey: sku + '|' + name, createdAt: now, updatedAt: now });
    }
    if (add.length) { await db.putMany('items', add); S.items.push(...add); reindex(); await log('shapir', `imported ${add.length}`); }
    S.cfg.shapirAll150 = true; await db.kvSet('cfg', S.cfg);
  } catch (e) { /* offline: retry next start */ }
}
// One-time per device: additions made by the owner after a release (new items + their photos, corrected names/SKUs/categories, photos, English/Latin names, synonym groups).
// Never overwrites anything the user changed on this device: a field is replaced only if it still has the old default value (or one of a list of old values).
// Used for data/extra.json (flag extra163), update170/172/176.json (flags upd170/upd172/upd176). Optional keys: synAdd {id:[words]} appends synonyms.
async function applyPack(flag, file) {
  if (S.cfg[flag]) return;
  try {
    const j = await (await fetch(file, { cache: 'no-cache' })).json(), now = new Date().toISOString(), ch = [];
    let catsChanged = false; for (const c of j.cats || []) if (!S.cats.some(x => x.id === c.id)) { S.cats.push({ ...c }); catsChanged = true; }
    for (const [id, p] of Object.entries(j.catPatch || {})) { const c = catOf(id); if (!c) continue; for (const [k, [from, to]] of Object.entries(p)) if ((c[k] || '') === from) { c[k] = to; catsChanged = true; } }
    if (catsChanged) await db.kvSet('cats', S.cats);
    let unitChanged = false; for (const u of j.units || []) if (!S.units.some(x => x.id === u.id)) { S.units.push({ ...u }); unitChanged = true; }
    if (unitChanged) await db.kvSet('units', S.units);
    let grpChanged = false; for (const g of j.groups || []) if (!S.groups.some(x => x.id === g.id)) { S.groups.push({ ...g }); grpChanged = true; }
    if (grpChanged) await db.kvSet('groups', S.groups);
    let order = S.items.reduce((m, i) => Math.max(m, i.order || 0), 0);
    for (const it of j.items || []) if (!S.byId.has(it.id) && !(it.sku && S.items.some(x => String(x.sku || '').trim() === it.sku))) { const n = { ...it, order: ++order, imgId: null, createdAt: now, updatedAt: now }; ch.push(n); S.items.push(n); }
    for (const [id, p] of Object.entries(j.patches || {})) { const it = S.byId.get(id); if (!it) continue; let hit = false; for (const [k, [from, to]] of Object.entries(p)) if ([].concat(from).includes(it[k] || '') && it[k] !== to) { it[k] = to; hit = true; } if (hit) { it.updatedAt = now; ch.push(it); } }
    for (const [id, add] of Object.entries(j.synAdd || {})) { const it = S.byId.get(id); if (!it) continue; const cur = it.syn || [], nw = add.filter(x => !cur.includes(x)); if (nw.length) { it.syn = [...cur, ...nw]; it.updatedAt = now; ch.push(it); } }
    for (const [id, [en, tr]] of Object.entries(j.fill || {})) { const it = S.byId.get(id); if (!it) continue; let hit = false; if (en && !it.en) { it.en = en; hit = true; } if (tr && !it.tr) { it.tr = tr; hit = true; } if (hit) { it.updatedAt = now; ch.push(it); } }
    for (const [id, url] of Object.entries(j.imgs || {})) { const it = S.byId.get(id); if (it && !it.imgId && !it.imgUrl) { it.imgUrl = url; it.updatedAt = now; ch.push(it); } }
    if (ch.length) { await db.putMany('items', [...new Set(ch)]); reindex(); await log('catalog', `${flag} ${ch.length}`); }
    S.cfg[flag] = true; await db.kvSet('cfg', S.cfg);
  } catch (e) { /* offline: retry next start */ }
}
// One-time per device (v1.7.1): new default category order, "שונות ושירותים" -> "שונות", the "תליה ובטיחות" category is removed (its items move to "שונות").
// Categories the user added keep their relative order after the listed ones.
async function applyCats171() {
  if (S.cfg.cats171) return;
  try {
    const ORDER = ['c_etools', 'c_tools', 'c_conduit', 'c_wire', 'c_box', 'c_lug', 'c_nail', 'c_screw', 'c_acc', 'c_board'], now = new Date().toISOString(), ch = [];
    const misc = S.cats.find(c => c.id === 'c_misc');
    if (misc) { if (misc.he === 'שונות ושירותים') misc.he = 'שונות'; if (misc.en === 'Misc & services') misc.en = 'Misc'; }
    if (S.cats.some(c => c.id === 'c_hang')) {
      const to = S.cats.some(c => c.id === 'c_misc') ? 'c_misc' : S.cats.some(c => c.id === 'c_acc') ? 'c_acc' : '';
      if (to) { for (const it of S.items) if (it.cat === 'c_hang') { it.cat = to; it.updatedAt = now; ch.push(it); } S.cats = S.cats.filter(c => c.id !== 'c_hang'); }
    }
    const rank = id => { const i = ORDER.indexOf(id); return i < 0 ? 999 : i; };
    S.cats = S.cats.map((c, i) => [c, i]).sort((a, b) => rank(a[0].id) - rank(b[0].id) || a[1] - b[1]).map(x => x[0]);
    await db.kvSet('cats', S.cats); if (ch.length) { await db.putMany('items', ch); reindex(); await log('catalog', `cats171 ${ch.length}`); }
    S.cfg.cats171 = true; await db.kvSet('cfg', S.cfg);
  } catch (e) { /* retry next start */ }
}
const applyExtra = () => applyPack('extra163', 'data/extra.json');
const applyUpdate170 = () => applyPack('upd170', 'data/update170.json');
const applyUpdate176 = () => applyPack('upd176', 'data/update176.json');   // v1.7.6: new Shapir items (Dec 2026 SKU file), clearer photos, worker edits
const applyUpdate172 = () => applyPack('upd172', 'data/update172.json');   // SKUs moved onto the clear-photo wire items (their Shapir duplicates are removed by remove.json v2)
const applyUpdate180 = () => applyPack('upd180', 'data/update180.json');   // v1.8.0: worker edits + new items (22 Dec 2026), new category, corrected English / Latin-letter names
const applyUpdate190 = () => applyPack('upd190', 'data/update190.json');   // v1.9.0: 484 items from the general materials list + generic pictures (data/img/g_*) for items without a photo
// Removes catalog items listed in data/remove.json (moving quantities already entered in documents to the replacement item).
async function applyRemovals() {
  try {
    const j = await (await fetch('data/remove.json', { cache: 'no-cache' })).json();
    if ((S.cfg.removeV || 0) >= (j.v || 1)) return;
    for (const [from, to] of Object.entries(j.map || {})) {
      if (!S.byId.has(from)) continue;
      if (to && S.byId.has(to)) for (const d of S.docs) if (d.lines[from] != null) { if (d.lines[to] == null) d.lines[to] = d.lines[from]; delete d.lines[from]; await saveDoc(d, { quiet: true }); }
      await deleteItem(from);
    }
    S.cfg.removeV = j.v || 1; await db.kvSet('cfg', S.cfg);
  } catch (e) { /* offline: retry next start */ }
}
export async function addSite(name) {   // free-text site / location typed by the user
  name = String(name || '').trim(); if (!name) return '';
  let s = S.sites.find(x => (x.he || '').trim() === name);
  if (!s) { s = { id: uid('s'), he: name, en: '' }; S.sites.push(s); await saveList('sites'); }
  return s.id;
}
// Warms the image cache in the background so photos also work offline on site.
export async function prefetchImages() {
  if (S.cfg.imgPre190 || !navigator.onLine || !(navigator.serviceWorker && navigator.serviceWorker.controller)) return;
  const urls = [...new Set(S.items.map(i => i.imgUrl).filter(Boolean))]; let k = 0;
  const run = async () => { while (k < urls.length) { const u = urls[k++]; try { await fetch(u); } catch (e) { /* skip */ } } };
  await Promise.all([run(), run(), run()]);
  S.cfg.imgPre190 = true; await db.kvSet('cfg', S.cfg);
}
async function seed() {
  const seed = await (await fetch('data/seed.json', { cache: 'no-cache' })).json();
  S.cats = seed.categories; S.units = seed.units; S.sites = seed.sites; S.folders = seed.folders; S.groups = seed.synonyms;
  for (const n of Object.keys(LISTS)) await db.kvSet(n, S[n]);
  const now = new Date().toISOString(), imgs = [];
  S.items = seed.items.map(r => { if (r.img) imgs.push([r.id, r.img]); const { img, ...it } = r; return { ...it, imgId: r.img ? r.id : null, createdAt: now, updatedAt: now }; });
  await db.putMany('items', S.items);
  for (let i = 0; i < imgs.length; i += 24) await Promise.all(imgs.slice(i, i + 24).map(async ([id, url]) => { try { const b = await (await fetch(url)).blob(); await db.put('images', { id, blob: b }); } catch (e) { /* offline during first run: item simply has no image */ } }));
  S.cfg.seeded = true; await db.kvSet('cfg', S.cfg);
  await log('seed', `catalog imported (${S.items.length})`);
}
async function loadImages() {
  S.img.forEach(u => URL.revokeObjectURL(u)); S.img.clear();
  for (const r of await db.getAll('images')) S.img.set(r.id, URL.createObjectURL(r.blob));
}
export const imgOf = it => (it && ((it.imgId && S.img.get(it.imgId)) || it.imgUrl)) || '';
export async function setImage(item, blob) {
  const id = item.imgId || ('img_' + item.id);
  await db.put('images', { id, blob }); const old = S.img.get(id); if (old) URL.revokeObjectURL(old);
  S.img.set(id, URL.createObjectURL(blob)); item.imgId = id;
}
export async function removeImage(item) { if (item.imgId) { await db.del('images', item.imgId); S.img.delete(item.imgId); item.imgId = null; } item.imgUrl = ''; }

// ---------- items ----------
export const newItem = () => ({ id: uid('i'), sku: '', he: '', en: '', tr: '', cat: S.cats[0]?.id || '', unit: S.units[0]?.id || '', syn: [], imgId: null, note: '', order: Math.max(0, ...S.items.map(i => i.order || 0)) + 1, createdAt: new Date().toISOString() });
export async function saveItem(it) {
  it.updatedAt = it.editedAt = new Date().toISOString(); it.sku = String(it.sku ?? '').trim();   // editedAt = a real user edit (used by "send catalog updates to the manager")
  const isNew = !S.byId.has(it.id);
  if (isNew) S.items.push(it); else S.items[S.items.findIndex(x => x.id === it.id)] = it;
  await db.put('items', it); reindex(); await log(isNew ? 'item+' : 'item~', it.he || it.en, it.id); emit();
}
export async function deleteItem(id) {
  const it = S.byId.get(id); if (!it) return;
  await removeImage(it); await db.del('items', id); S.items = S.items.filter(x => x.id !== id); reindex(); await log('item-', it.he, id); emit();
}
export async function bulkItems(ids, patch) {
  for (const id of ids) { const it = S.byId.get(id); if (it) { Object.assign(it, patch, { updatedAt: new Date().toISOString() }); await db.put('items', it); } }
  reindex(); await log('bulk', `${ids.length} items`); emit();
}

// ---------- documents (counts & orders) ----------
const defaultFolder = type => (S.folders.find(f => f.type === type) || {}).id || '';
export function newDoc(type) {
  const site = S.cfg.lastSite && siteOf(S.cfg.lastSite) ? S.cfg.lastSite : (S.sites[0]?.id || '');
  return { id: uid('d'), type, site, date: today(), worker: S.cfg.worker || '', status: 'draft', folder: defaultFolder(type), note: '', lines: {}, snap: {}, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), exportedAt: null, imported: null };
}
const snapOf = id => { const it = S.byId.get(id); return it ? { sku: it.sku, he: it.he, en: it.en, tr: it.tr, unit: nm(unitOf(it.unit), 'he'), unitEn: nm(unitOf(it.unit), 'en'), unitTr: nm(unitOf(it.unit), 'tr'), cat: nm(catOf(it.cat), 'he'), catEn: nm(catOf(it.cat), 'en'), catTr: nm(catOf(it.cat), 'tr') } : null; };
export async function saveDoc(d, { quiet = false } = {}) {
  d.updatedAt = new Date().toISOString();
  for (const id of Object.keys(d.lines)) { if (d.lines[id] == null) delete d.lines[id]; else if (!d.snap[id]) { const s = snapOf(id); if (s) d.snap[id] = s; } }
  const i = S.docs.findIndex(x => x.id === d.id); if (i < 0) S.docs.push(d); else S.docs[i] = d;
  await db.put('docs', d); if (d.site) S.cfg.lastSite = d.site;
  if (!quiet) emit();
}
export async function deleteDoc(id) { S.docs = S.docs.filter(d => d.id !== id); await db.del('docs', id); await log('doc-', id); emit(); }
export async function setStatus(d, st) { d.status = st; await saveDoc(d); await log('status', `${d.type}:${st}`, d.id); }
export const docItems = d => { // rows for a doc: catalog items (ordered) + deleted items kept via snapshot
  const rows = S.items.filter(it => !d.hidden?.[it.id]).map(it => ({ id: it.id, it, snap: null }));
  for (const id of Object.keys(d.lines)) if (!S.byId.has(id) && d.snap[id] && !d.hidden?.[id]) rows.push({ id, it: null, snap: d.snap[id] });
  return rows;
};
export function lastCount(siteId, excludeId) {
  return S.docs.filter(d => d.type === 'count' && d.site === siteId && d.id !== excludeId && Object.keys(d.lines).length).sort((a, b) => (b.date + b.updatedAt).localeCompare(a.date + a.updatedAt))[0] || null;
}
// what is different between my document and the received one (same id): used by the import question
export function compareDocs(ex, inc) {
  const a = ex.lines || {}, b = inc.lines || {}, ids = Object.keys(b).filter(id => b[id] != null);
  const added = ids.filter(id => a[id] == null).length, diff = ids.filter(id => a[id] != null && Number(a[id]) !== Number(b[id])).length;
  const canon = v => (v && typeof v === 'object' ? (Array.isArray(v) ? v.map(canon) : Object.fromEntries(Object.keys(v).filter(k => v[k] != null && v[k] !== '' && !(Array.isArray(v[k]) && !v[k].length)).sort().map(k => [k, canon(v[k])]))) : v);
  const key = d => JSON.stringify(canon({ l: d.lines || {}, n: d.notes || {}, u: d.units || {}, h: d.hidden || {}, t: d.note || '', s: d.site || '', d: d.date || '', w: d.worker || '', st: d.status || '' }));
  return { added, diff, same: key(ex) === key(inc) };
}
// adds what is missing in my document; deletes nothing and never sums quantities. fileWins = where both have a different value, take the one from the file
function mergeDoc(ex, inc, fileWins) {
  const d = structuredClone(ex); d.snap ||= {};
  for (const [id, s] of Object.entries(inc.snap || {})) d.snap[id] = { ...s, ...(d.snap[id] || {}) };
  for (const [id, v] of Object.entries(inc.lines || {})) if (v != null && (d.lines[id] == null || fileWins)) { d.lines[id] = v; if (d.hidden) delete d.hidden[id]; }
  for (const [id, v] of Object.entries(inc.notes || {})) if (v && (!d.notes?.[id] || fileWins)) (d.notes ||= {})[id] = v;
  for (const [id, us] of Object.entries(inc.units || {})) {   // tools: matched by their MSD number (or by the photo when there is no number)
    const cur = (d.units ||= {})[id] ||= [];
    for (const u of us || []) { const m = cur.find(x => (u.msd ? x.msd === u.msd : x.img === u.img)); if (!m) cur.push(u); else if (u.img && (!m.img || fileWins)) m.img = u.img; }
    if (cur.length && (d.lines[id] ?? 0) < cur.length) d.lines[id] = cur.length;
  }
  if (inc.note && (!d.note || fileWins)) d.note = inc.note;
  return d;
}
export async function importDocEnvelope(env, { onConflict } = {}) {
  if (!env || env.app !== APP_ID || env.kind !== 'doc' || !env.doc) throw new Error('not-doc');
  const d = env.doc; d.snap = { ...(d.snap || {}), ...(env.snap || {}) };
  for (const [id, url] of Object.entries(env.images || {})) if (typeof url === 'string' && url.startsWith('data:')) d.snap[id] = { ...(d.snap[id] || {}), img: url };   // photos travel with the file; kept inside this document
  const ex = S.docs.find(x => x.id === d.id);
  if (ex) { const act = onConflict ? await onConflict(ex, d) : 'replace'; if (act === 'skip') return null; if (act === 'copy') { d.id = uid('d'); }
    if (act === 'mergeMine' || act === 'mergeFile') { const md = mergeDoc(ex, d, act === 'mergeFile'); await saveDoc(md); await log('import', `merge ${md.type} ${md.worker} ${md.date}`, md.id); return md; } }
  d.imported = { by: env.exportedBy || d.worker || '', at: new Date().toISOString() };
  if (!d.folder || !S.folders.find(f => f.id === d.folder)) d.folder = defaultFolder(d.type);
  await saveDoc(d); await log('import', `${d.type} ${d.worker} ${d.date}`, d.id); return d;
}
// the file also carries the MAIN PHOTOS of the counted items (previously only names + MSD photos travelled, so the receiver saw no item photo)
export async function docEnvelope(d) {
  const snap = {}, images = {};
  for (const [k, v] of Object.entries(d.snap || {})) { const { img, ...r } = v; snap[k] = r; if (img) images[k] = img; }
  const want = Object.keys(d.lines || {}).filter(id => { const it = S.byId.get(id); return it && it.imgId && !images[id]; });
  if (want.length) { const set = new Set(want.map(id => S.byId.get(id).imgId)), byImg = {}; for (const id of want) byImg[S.byId.get(id).imgId] = id; for (const r of await db.getAll('images')) if (set.has(r.id)) images[byImg[r.id]] = await blobToDataURL(r.blob); }
  return { app: APP_ID, kind: 'doc', schema: 1, appVersion: APP_VERSION, exportedAt: new Date().toISOString(), exportedBy: S.cfg.worker || d.worker || '', doc: { ...d, snap }, snap, images };
}

// ---------- catalog only: send to others / restore factory default ----------
export async function exportCatalogBlob() {
  const images = []; for (const r of await db.getAll('images')) images.push({ id: r.id, data: await blobToDataURL(r.blob) });
  const kv = { cats: S.cats, units: S.units, sites: S.sites, groups: S.groups };
  return new Blob([JSON.stringify({ app: APP_ID, kind: 'catalog', appVersion: APP_VERSION, createdAt: new Date().toISOString(), kv, items: S.items, images })], { type: 'application/json' });
}
async function replaceCatalog({ items, images, cats, units, groups, sites, reimportShapir = false }) {
  await db.clear('items'); await db.clear('images'); await db.putMany('items', items);
  for (const im of images) await db.put('images', { id: im.id, blob: im.blob });
  const uni = (cur, base) => [...base, ...cur.filter(x => !base.some(b => b.id === x.id))];
  await db.kvSet('cats', uni(S.cats, cats)); await db.kvSet('units', uni(S.units, units)); await db.kvSet('groups', uni(S.groups, groups));
  await db.kvSet('sites', [...S.sites, ...sites.filter(x => !S.sites.some(c => c.id === x.id))]);
  S.cfg.unitFix140 = true; S.cfg.extra163 = !reimportShapir; S.cfg.upd170 = !reimportShapir; S.cfg.cats171 = !reimportShapir; S.cfg.upd172 = !reimportShapir; S.cfg.upd176 = !reimportShapir; S.cfg.upd180 = !reimportShapir; S.cfg.upd190 = !reimportShapir; if (reimportShapir) S.cfg.removeV = 0; S.cfg.shapirAll150 = !reimportShapir; S.cfg.imgPre190 = false; await db.kvSet('cfg', S.cfg);
  await init(); emit();
}
export async function importCatalog(b) {
  if (!b || b.app !== APP_ID || b.kind !== 'catalog') throw new Error('not-catalog');
  const images = []; for (const im of b.images || []) images.push({ id: im.id, blob: await dataURLToBlob(im.data) });
  await replaceCatalog({ items: b.items, images, cats: b.kv.cats || [], units: b.kv.units || [], groups: b.kv.groups || [], sites: b.kv.sites || [] });
  await log('catalog', `imported (${b.items.length})`);
}
export async function restoreDefaultCatalog() {
  const seed = await (await fetch('data/seed.json', { cache: 'no-cache' })).json(), now = new Date().toISOString(), images = [];
  const items = seed.items.map(r => { const { img, ...it } = r; return { ...it, imgId: img ? r.id : null, createdAt: now, updatedAt: now, _img: img }; });
  for (let i = 0; i < items.length; i += 24) await Promise.all(items.slice(i, i + 24).map(async it => { if (!it._img) return; try { images.push({ id: it.id, blob: await (await fetch(it._img)).blob() }); } catch (e) { it.imgId = null; } }));
  items.forEach(it => { delete it._img; });
  await replaceCatalog({ items, images, cats: seed.categories, units: seed.units, groups: seed.synonyms, sites: seed.sites, reimportShapir: true });
  await log('catalog', 'default restored');
}

// ---------- catalog updates a worker sends to the manager (only what was added/changed since the last send) ----------
export const pendingUpdates = () => S.items.filter(i => i.editedAt && i.editedAt > (S.cfg.updSentAt || ''));
export async function exportUpdatesBlob(items = pendingUpdates()) {
  const ids = new Set(items.map(i => i.imgId).filter(Boolean)), images = [];
  for (const r of await db.getAll('images')) if (ids.has(r.id)) images.push({ id: r.id, data: await blobToDataURL(r.blob) });
  const cats = S.cats.filter(c => items.some(i => i.cat === c.id)), units = S.units.filter(u => items.some(i => i.unit === u.id));   // names of the categories / units in use, so a new one is not lost
  return new Blob([JSON.stringify({ app: APP_ID, kind: 'updates', appVersion: APP_VERSION, createdAt: new Date().toISOString(), by: S.cfg.worker || '', cats, units, items, images })], { type: 'application/json' });
}
export const itemsFromIds = ids => [...new Set(ids)].map(id => S.byId.get(id)).filter(Boolean);
export async function markUpdatesSent(items = pendingUpdates()) {   // also writes the send log (date, how many, which items) so it can be re-sent later
  const ts = new Date().toISOString(); S.cfg.updSentAt = ts;
  S.cfg.updLog = [{ ts, ids: items.map(i => i.id), n: items.length, names: items.slice(0, 3).map(i => i.he || i.en || '') }, ...(S.cfg.updLog || [])].slice(0, 40);
  await db.kvSet('cfg', S.cfg); emit();
}

// ---------- full backup ----------
export async function backupAll() {
  const images = []; for (const r of await db.getAll('images')) images.push({ id: r.id, data: await blobToDataURL(r.blob) });
  const kv = {}; for (const r of await db.getAll('kv')) kv[r.k] = r.v;
  S.cfg.lastBackup = new Date().toISOString(); await db.kvSet('cfg', S.cfg); kv.cfg = S.cfg;
  return { app: APP_ID, kind: 'backup', schema: 1, appVersion: APP_VERSION, createdAt: new Date().toISOString(), kv, items: S.items, docs: S.docs, log: S.log, images };
}
export async function restoreAll(b, mode = 'replace', policy = 'newer') {   // policy (merge only): 'newer' = newer update wins, 'mine' = keep what I have, 'file' = file wins
  if (!b || b.app !== APP_ID || b.kind !== 'backup') throw new Error('not-backup');
  if (mode === 'replace') for (const s of db.stores) await db.clear(s);
  const newer = (a, c) => !a || (c.updatedAt || '') >= (a.updatedAt || '');
  const take = (cur, rec) => mode === 'replace' || !cur || (policy === 'file' ? true : policy === 'mine' ? false : newer(cur, rec));
  const keep = [];
  for (const it of b.items) if (take(S.byId.get(it.id), it)) keep.push(it);
  await db.putMany('items', keep);
  const dk = b.docs.filter(d => take(S.docs.find(x => x.id === d.id), d)); await db.putMany('docs', dk);
  const keepImg = new Set(keep.map(i => i.imgId).filter(Boolean));
  for (const im of b.images) if (mode === 'replace' || !S.img.has(im.id) || (keepImg.has(im.id) && policy !== 'mine')) await db.put('images', { id: im.id, blob: await dataURLToBlob(im.data) });
  if (mode === 'replace') { await db.putMany('log', b.log || []); for (const [k, v] of Object.entries(b.kv)) await db.kvSet(k, v); }
  else { for (const n of ['cats', 'units', 'sites', 'folders', 'groups']) { const cur = S[n], add = (b.kv[n] || []).filter(x => !cur.find(c => c.id === x.id)); if (add.length) await db.kvSet(n, [...cur, ...add]); } }
  await log('restore', mode);
  await init(); emit();
}
