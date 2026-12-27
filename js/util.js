export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const uid = (p = 'x') => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
export const isGenImg = u => /(^|\/)data\/img\/g_/.test(u || '');   // generic picture (data/img/g_*.webp): shown with a "for illustration only" label until a real photo replaces it
export const pad = n => String(n).padStart(2, '0');
export const today = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
export const stamp = () => { const d = new Date(); return `${today()}_${pad(d.getHours())}${pad(d.getMinutes())}`; };
export const debounce = (fn, ms = 250) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
export const safeName = s => String(s || '').trim().replace(/[\\/:*?"<>|\s]+/g, '_').replace(/^_+|_+$/g, '') || 'x';
export const fmtDate = (iso, lang = 'he') => { if (!iso) return ''; const d = new Date(iso.length === 10 ? iso + 'T00:00:00' : iso); return d.toLocaleDateString(lang === 'he' ? 'he-IL' : 'en-GB', { day: '2-digit', month: '2-digit', year: 'numeric' }); };
export const fmtDateTime = (iso, lang = 'he') => iso ? new Date(iso).toLocaleString(lang === 'he' ? 'he-IL' : 'en-GB', { dateStyle: 'short', timeStyle: 'short' }) : '';
export const num = v => (v === '' || v == null || isNaN(Number(v))) ? null : Number(v);
export const fmtQty = v => v == null ? '' : (Number.isInteger(v) ? String(v) : String(Math.round(v * 1000) / 1000));

export function download(blob, name) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
}
export async function shareOrDownload(blob, name, title) {
  const tryShare = async (b, n) => { const file = new File([b], n, { type: b.type || 'application/octet-stream' }); if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: title || n }); return true; } return false; };
  try {
    if (await tryShare(blob, name)) return 'shared';
    // some phones refuse to share ".json" files: retry as a text file (same content, name ends with .json.txt)
    if (/json/.test(blob.type) && await tryShare(new Blob([blob], { type: 'text/plain' }), name.replace(/\.json$/i, '.json.txt'))) return 'shared';
  } catch (e) { if (e.name === 'AbortError') return 'cancel'; }
  download(blob, name); return 'downloaded';
}
export const blobToDataURL = b => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(b); });
export const dataURLToBlob = async u => (await fetch(u)).blob();
export const readFileText = f => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsText(f); });

// resize picked photo -> webp blob (max side px)
export async function resizeImage(file, max = 640) {
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  const ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height); ctx.drawImage(bmp, 0, 0, c.width, c.height);
  return new Promise(r => c.toBlob(b => r(b), 'image/webp', 0.82));
}
let toastT;
export function toast(msg, ms = 2400) {
  let t = $('#toast'); if (!t) { t = document.createElement('div'); t.id = 'toast'; document.body.appendChild(t); }
  t.textContent = msg; t.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), ms);
}

/** HTML-safe text where every Latin / number run (e.g. "CEE 3X16", "N-1A") is isolated, so it keeps its typed order inside Hebrew text */
export const bidi = x => String(x ?? '').split(/([A-Za-z0-9](?:[A-Za-z0-9.,:;/\\\-*×+()%#_&'"]| (?=[A-Za-z0-9(]))*)/).map((p, i) => {
  if (i % 2 === 0) return esc(p);
  // brackets must NOT end up half-inside the LTR island (that is what flipped "(" and ")"): push a trailing "(" / unmatched ")" / space back out
  let tail = '';
  for (;;) {
    const c = p.slice(-1), o = (p.match(/\(/g) || []).length, cl = (p.match(/\)/g) || []).length;
    if (c === ' ' || c === '(' || (c === ')' && cl > o)) { tail = c + tail; p = p.slice(0, -1); } else break;
  }
  return `<bdi dir="ltr">${esc(p)}</bdi>${esc(tail)}`;
}).join('');
/** copy text to the clipboard (with a fallback for browsers/pages where navigator.clipboard is unavailable) */
export async function copyText(txt) {
  try { await navigator.clipboard.writeText(txt); return true; } catch (e) { /* fall through */ }
  try { const ta = document.createElement('textarea'); ta.value = txt; ta.style.cssText = 'position:fixed;opacity:0;top:0'; document.body.appendChild(ta); ta.select(); const ok = document.execCommand('copy'); ta.remove(); return ok; } catch (e) { return false; }
}

/** image files from a drop / paste event (also an image dragged from another browser tab, when the site allows fetching it) */
export function imageFiles(dt) {
  if (!dt) return [];
  const files = [...(dt.files || [])].filter(f => /^image\//.test(f.type) || /\.(jpe?g|png|webp|gif|bmp|heic|heif|avif)$/i.test(f.name || ''));
  if (files.length) return files;
  for (const it of [...(dt.items || [])]) if (it.kind === 'file' && /^image\//.test(it.type)) { const f = it.getAsFile(); if (f) files.push(f); }
  return files;
}
export async function imagesFrom(dt) {
  const files = imageFiles(dt); if (files.length || !dt) return files;
  const html = dt.getData && dt.getData('text/html'), m = html && html.match(/<img[^>]+src=["']([^"']+)["']/i);
  const url = (m && m[1]) || ((dt.getData && dt.getData('text/uri-list')) || '').split(/\r?\n/).find(s => s && !s.startsWith('#'));
  if (url && /^(https?:|data:image\/|blob:)/i.test(url)) { try { const b = await (await fetch(url)).blob(); if (/^image\//.test(b.type)) return [b]; } catch (e) { /* blocked by the other site */ } }
  return [];
}
/** drag & drop images onto el (desktop + tablets). onFiles(files, event). Adds .dropping while an image hovers. Returns an off() function. */
let innerDrag = false;   // text/images dragged inside the app itself are not "dropped photos"
if (typeof document !== 'undefined') { document.addEventListener('dragstart', () => { innerDrag = true; }); document.addEventListener('dragend', () => { innerDrag = false; }); }
export function dropImages(el, onFiles, { cls = 'dropping' } = {}) {
  if (!el) return () => {};
  let n = 0;
  const has = e => !innerDrag && [...(e.dataTransfer?.types || [])].some(t => t === 'Files' || t === 'text/uri-list' || t === 'text/html');
  const over = e => { if (!has(e)) return; e.preventDefault(); e.stopPropagation(); e.dataTransfer.dropEffect = 'copy'; };
  const enter = e => { if (!has(e)) return; e.preventDefault(); n++; el.classList.add(cls); };
  const leave = () => { n = Math.max(0, n - 1); if (!n) el.classList.remove(cls); };
  const drop = async e => { if (!has(e)) return; e.preventDefault(); e.stopPropagation(); n = 0; el.classList.remove(cls); const f = await imagesFrom(e.dataTransfer); if (f.length) onFiles(f, e); else toast(document.documentElement.lang === 'he' ? 'לא נמצאה תמונה בפריט שנגרר' : 'No image found in what was dropped'); };
  el.addEventListener('dragover', over); el.addEventListener('dragenter', enter); el.addEventListener('dragleave', leave); el.addEventListener('drop', drop);
  return () => { el.removeEventListener('dragover', over); el.removeEventListener('dragenter', enter); el.removeEventListener('dragleave', leave); el.removeEventListener('drop', drop); };
}
/** paste an image (Ctrl+V / long-press Paste) while the element's dialog is open; ignored when a text field has focus and the clipboard holds text only */
export function pasteImages(el, onFiles) {
  const h = e => { if (!el.isConnected) { document.removeEventListener('paste', h); return; } const cd = e.clipboardData, a = document.activeElement; if (a && a.matches('input,textarea,[contenteditable]') && [...(cd?.types || [])].includes('text/plain')) return; const f = imageFiles(cd); if (f.length) { e.preventDefault(); onFiles(f, e); } };
  document.addEventListener('paste', h); return () => document.removeEventListener('paste', h);
}
