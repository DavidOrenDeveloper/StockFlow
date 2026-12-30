// Stock-count / order editor. Empty = not checked yet; 0 = checked, none. Auto-saves as draft after every change.
import { S, nm, unitOf, imgOf, runSearch, saveDoc, siteOf, DOC_STATUS, lastCount, log, newItem, addSite, orderedCats, saveItem, setImage } from '../store.js';
import { t, msdW, genTag } from '../i18n.js';
import { openModal as openModalU, confirmDlg as confirmDlgU } from '../modal.js';
import { resizeImage as resizeImageU, blobToDataURL as blobToDataURLU, isGenImg } from '../util.js';
import { esc, debounce, num, fmtQty, fmtDateTime, toast, bidi, dropImages, pasteImages } from '../util.js';
import { ic, icCam, icGal } from '../icons.js';
import * as vision from '../vision.js';
import { photoFind } from './photoFind.js';
import { zoomImg, promptDlg } from '../modal.js';
import { editItem } from './itemEditor.js';
import { exportDialog } from './exportDialog.js';

export function render(root, { id }) {
  const doc = S.docs.find(d => d.id === id);
  if (!doc) { root.innerHTML = `<div class="page"><div class="empty"><p>${esc(t('not_found'))}</p><a class="btn primary" href="#/files">${esc(t('back'))}</a></div></div>`; return; }
  const isCount = doc.type === 'count';
  const prev = isCount ? null : lastCount(doc.site, doc.id);   // previous count of the site: shows "in stock" in orders
  let q = '', cat = '', flt = 'all', inCart = false, saved = doc.updatedAt, progTxt = '';
  const he_ = S.cfg.lang === 'he', uiKey = 'sf_ui_' + doc.id;
  root.innerHTML = `<div class="page editor">
    <div class="stk">
    <div class="bar tight"><a class="icon-btn" href="#/${isCount ? 'counts' : 'orders'}" aria-label="${esc(t('back'))}">${ic('back', 22)}</a>
      <div class="ttl"><b id="ttl"></b><small id="sub"></small></div><span class="grow"></span><button class="btn sm" id="undoBtn" disabled><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 14L4 9l5-5"/><path d="M4 9h10a6 6 0 010 12h-3"/></svg> <span>${S.cfg.lang === 'he' ? 'בטל' : 'Undo'}</span></button><span class="st" id="stChip"></span></div>
    <div class="bar tight"><div class="searchbox">${ic('search', 18)}<input id="q" type="search" placeholder="${esc(t('search_ph'))}" autocomplete="off"><button class="icon-btn" id="qx" hidden>${ic('x', 16)}</button>${vision.enabled() ? `<button class="icon-btn" id="camBtn" type="button" title="${he_ ? 'חיפוש לפי צילום' : 'Find by photo'}" aria-label="${he_ ? 'חיפוש לפי צילום' : 'Find by photo'}">${icCam(24)}</button>` : ''}</div><button class="btn" id="newItemBtn" title="${he_ ? 'פריט חדש (שאינו בקטלוג)' : 'New item (not in catalog)'}">${ic('plus', 20)}</button><button class="btn" id="cartBtn" title="${S.cfg.lang === 'he' ? 'סל: רק מה שנוסף עד עכשיו' : 'Basket: only what was added so far'}">${ic('cart', 20)} <b id="cartN">0</b></button></div>
    <div class="pthin"><i id="pfill"></i></div></div>
    <details class="card meta" id="meta"><summary>${ic('sliders', 18)} ${esc(t('details'))}</summary><div class="metagrid">
      <label class="fld"><span>${esc(t('site'))}</span><select data-m="site">${S.sites.map(s => `<option value="${s.id}">${esc(nm(s, 'he'))}${s.en ? ' · ' + esc(s.en) : ''}</option>`).join('')}<option value="__new">${he_ ? '✎ אחר — כתיבה חופשית…' : '✎ Other — type…'}</option></select></label>
      <label class="fld"><span>${esc(t('date'))}</span><input type="date" data-m="date"></label>
      <label class="fld"><span>${esc(t('worker'))}</span><input data-m="worker"></label>
      <label class="fld"><span>${esc(t('status'))}</span><select data-m="status">${DOC_STATUS[doc.type].map(s => `<option value="${s}">${esc(t('st_' + s))}</option>`).join('')}</select></label>
      <label class="fld"><span>${esc(t('folder'))}</span><select data-m="folder"><option value="">${esc(t('no_folder'))}</option>${S.folders.map(f => `<option value="${f.id}">${esc(f.name)}</option>`).join('')}</select></label>
      <label class="fld wide"><span>${esc(t('note'))}</span><input data-m="note"></label></div></details>
    <div class="chips-row" id="fl"></div><div class="chips-row" id="cats"></div>
    <div id="list"></div>
    <div class="footbar slim"><button class="btn primary" id="saveBtn">${ic('check', 18)} <span>${he_ ? 'שמור וצא' : 'Save & exit'}</span></button>
      <button class="btn" id="exp">${ic('download', 18)} <span>${esc(t('export'))}</span></button></div></div>`;
  const $ = s => root.querySelector(s);
  // meta bindings
  $$('[data-m]').forEach(el => { el.value = doc[el.dataset.m] ?? ''; el.onchange = async () => { if (el.dataset.m === 'site' && el.value === '__new') { const n = await promptDlg(he_ ? 'שם האתר / המיקום' : 'Site / location name', ''); const id = n && await addSite(n); if (id) { el.insertAdjacentHTML('afterbegin', `<option value="${id}">${esc(n)}</option>`); el.value = id; } else { el.value = doc.site; return; } } doc[el.dataset.m] = el.value; if (el.dataset.m === 'status') await log('status', el.value, doc.id); await persist(); head(); }; });
  function $$(s) { return [...root.querySelectorAll(s)]; }
  const head = () => { $('#ttl').textContent = `${isCount ? t('count') : t('order')} · ${nm(siteOf(doc.site), 'he') || ''}`; $('#sub').textContent = `${doc.date}${doc.worker ? ' · ' + doc.worker : ''}${progTxt ? ' · ' + progTxt : ''}`; const c = $('#stChip'); c.className = 'st st-' + doc.status; c.textContent = t('st_' + doc.status); };
  const persist = async () => { await saveDoc(doc, { quiet: true }); saved = doc.updatedAt; const sv = $('#saved'); if (sv) sv.textContent = t('saved_at', { x: fmtDateTime(saved, S.cfg.lang).split(', ').pop() }); };
  const autosave = debounce(persist, 450);
  const undo = []; let typed = null;
  const push = e => { undo.push(e); if (undo.length > 100) undo.shift(); $('#undoBtn').disabled = false; };
  function undoLast() {
    const e = undo.pop(); $('#undoBtn').disabled = !undo.length; if (!e) return;
    if ('h' in e) { if (e.h) (doc.hidden ||= {})[e.id] = true; else if (doc.hidden) delete doc.hidden[e.id]; if (!hidN()) flt = flt === 'hidden' ? 'all' : flt; persist(); filters(); draw(); progress(); return; }
    const row = root.querySelector(`.row[data-id="${e.id}"]`);
    if (row) setQty(row, e.v ?? null); else { if (e.v == null) delete doc.lines[e.id]; else doc.lines[e.id] = e.v; progress(); autosave(); }
    toast(S.cfg.lang === 'he' ? 'הפעולה האחרונה בוטלה' : 'Last action undone');
  }
  let pic = null;   // find by photo: { thumb, busy | err | groups, vec, open:Set } = the current picture and its matches
  const catList = orderedCats;   // same order as the catalog: power tools right after "All"
  const hidN = () => Object.keys(doc.hidden || {}).filter(id => S.byId.has(id)).length;
  const hidPill = () => [['hidden', `${S.cfg.lang === 'he' ? 'מוסתרים' : 'Hidden'} (${hidN()})`]];
  // items of this document that are not in this device's catalog (e.g. new items a worker created on his phone, kept in the document snapshot) are shown too
  const catIdByName = n => (S.cats.find(c => c.he === n) || {}).id || '__x';
  const snapItems = () => Object.keys(doc.lines).filter(id => !S.byId.has(id) && doc.snap?.[id]).map((id, i) => { const s = doc.snap[id]; return { id, sku: s.sku || '', he: s.he || '', en: s.en || '', tr: s.tr || '', cat: catIdByName(s.cat), unit: '', imgUrl: s.img || '', unitObj: { he: s.unit || '', en: s.unitEn || '', tr: s.unitTr || '' }, syn: [], snapOnly: true, order: 1e9 + i }; });
  const imgFor = it => imgOf(it) || doc.snap?.[it.id]?.img || '';   // photo of the item, or the one that travelled with the received file
  const poolAll = () => [...S.items, ...snapItems()];
  const getIt = id => S.byId.get(id) || snapItems().find(x => x.id === id);
  const inCartF = it => { const v = doc.lines[it.id]; return !doc.hidden?.[it.id] && (isCount ? v != null : v > 0); };
  const hideBtn = it => `<button class="btn sm" style="padding:1px 8px;font-size:11px;margin-top:3px" ${doc.hidden?.[it.id] ? 'data-unhide' : 'data-hide'}>${S.cfg.lang === 'he' ? (doc.hidden?.[it.id] ? 'החזר למסמך' : 'הסתר ממסמך זה') : (doc.hidden?.[it.id] ? 'Restore' : 'Hide from this doc')}</button>`;
  const stats = () => { const sn = snapItems().filter(i => !doc.hidden?.[i.id]).length, n = Object.keys(doc.lines).filter(id => !doc.hidden?.[id]).length, tot = S.items.length - hidN() + sn; return { n, tot, ord: Object.values(doc.lines).filter(v => v > 0).length }; };
  function progress() {
    const s = stats(), pct = isCount ? s.n / (s.tot || 1) : Math.min(1, s.ord / 12);
    { const cn = $('#cartN'); if (cn) cn.textContent = isCount ? s.n : s.ord; }
    $('#pfill').style.width = (isCount ? pct * 100 : (s.ord ? 100 : 0)) + '%';
    progTxt = isCount ? t('counted_of', { n: s.n, t: s.tot }) : t('ordered_lines', { n: s.ord }); head();
  }
  function filters() {
    const s = stats(); { const cb = $('#cartBtn'); if (cb) cb.classList.toggle('primary', inCart); } root.firstElementChild.classList.toggle('incart', inCart);
    if (inCart) {
      const cl = poolAll().filter(inCartF), cnt = id => cl.filter(i => i.cat === id).length;
      $('#fl').innerHTML = `<div class="cartbar">${ic('cart', 18)} <b>${he_ ? 'אתה בתוך העגלה' : 'You are inside the basket'}</b><span>${he_ ? `${cl.length} פריטים · מוצגים רק הפריטים שנוספו` : `${cl.length} items · only added items are shown`}</span><button class="btn sm" data-exitcart type="button">${he_ ? 'יציאה לקטלוג' : 'Back to catalog'}</button></div>`;
      $('#cats').innerHTML = `<button class="pill ${!cat ? 'on' : ''}" data-c="">${esc(t('all_cats'))} (${cl.length})</button>` + [...catList(), { id: '__x', he: 'אחר', en: 'Other' }].filter(c => cnt(c.id)).map(c => `<button class="pill ${cat === c.id ? 'on' : ''}" data-c="${c.id}">${esc(nm(c))} (${cnt(c.id)})</button>`).join('');
      return;
    }
    $('#fl').innerHTML = isCount
      ? [['all', t('all')], ['uncounted', `${t('show_uncounted')} (${s.tot - s.n})`], ['counted', t('counted')], ['img', S.cfg.lang === 'he' ? 'רק עם תמונה' : 'With image only'], ['sku', S.cfg.lang === 'he' ? 'רק עם מק"ט' : 'With SKU only'], ...hidPill()].map(([k, l]) => `<button class="pill ${flt === k ? 'on' : ''}" data-fl="${k}">${esc(l)}</button>`).join('')
      : [['all', t('all')], ['ordered', `${t('ordered')} (${s.ord})`], ['img', S.cfg.lang === 'he' ? 'רק עם תמונה' : 'With image only'], ['sku', S.cfg.lang === 'he' ? 'רק עם מק"ט' : 'With SKU only'], ...hidPill()].map(([k, l]) => `<button class="pill ${flt === k ? 'on' : ''}" data-fl="${k}">${esc(l)}</button>`).join('');
    $('#cats').innerHTML = `<button class="pill ${!cat ? 'on' : ''}" data-c="">${esc(t('all_cats'))}</button>` + catList().map(c => `<button class="pill ${cat === c.id ? 'on' : ''}" data-c="${c.id}">${esc(nm(c))}</button>`).join('');
  }
  const passes = it => {
    if (cat && it.cat !== cat) return false; const v = doc.lines[it.id];
    if (flt === 'hidden') return !!doc.hidden?.[it.id]; if (doc.hidden?.[it.id]) return false;
    if (inCart && !inCartF(it)) return false;
    if (flt === 'img' && !imgFor(it)) return false; if (flt === 'sku' && !it.sku) return false;
    if (flt === 'uncounted') return v == null; if (flt === 'counted') return v != null; if (flt === 'ordered') return v > 0;
    return true;
  };
  const noteRow = v => `<div class="rnote"><input data-note-in value="${esc(v)}" placeholder="${he_ ? 'הערה לפריט…' : 'Item note…'}" autocomplete="off"></div>`;
  function rowHtml(it) {
    const v = doc.lines[it.id], u = imgFor(it), pc = prev?.lines[it.id];
    const note = doc.notes?.[it.id] || '';
    return `<div class="row ${v == null ? '' : v === 0 ? 'zero' : 'has'}" data-id="${it.id}">
      <button class="thumb" data-zoom="${it.id}">${u ? `<img loading="lazy" src="${u}" alt="">` : ic('image', 24)}${genTag(u)}</button>
      <div class="info"><div class="n1">${bidi(nm(it))} ${it.snapOnly ? `<small class="notcat">${he_ ? 'לא בקטלוג' : 'not in catalog'}</small>` : ''}<button class="rowed" data-edit type="button" aria-label="${he_ ? 'עריכת פריט' : 'Edit item'}" title="${it.snapOnly ? (he_ ? 'עריכה והוספה לקטלוג' : 'Edit and add to catalog') : ''}">${ic('edit', 14)}</button></div>${it.sku ? `<div class="sku${String(it.sku).length > 11 ? ' long' : ''}">${esc(t('sku'))}: <span class="mono">${esc(it.sku)}</span></div>` : ''}<div class="n2">${S.cfg.lang === 'he' ? 'יחידת מידה' : 'Unit'}: <b>${esc(nm(it.unitObj || unitOf(it.unit)))}</b>${!isCount && pc != null ? ` · ${esc(t('in_stock'))} ${fmtQty(pc)}` : ''}</div>
        ${pic?.vec && !it.snapOnly ? `<button class="btn sm lnkb teach" data-teach type="button">${ic('check', 12)} ${he_ ? 'זה הפריט שצילמתי' : 'This is the item'}</button> ` : ''}${hideBtn(it)} <button class="btn sm lnkb" data-note type="button">${note ? (he_ ? 'ערוך הערה' : 'Edit note') : (he_ ? '+ הערה' : '+ Note')}</button>${isCount && it.cat === 'c_etools' ? ` <button class="btn sm lnkb msdb" data-msd type="button">${msdW('pl')}${(doc.units?.[it.id] || []).length ? ` (${doc.units[it.id].length}) ${ic('edit', 12)}` : ''}</button>` : ''}${isCount && (doc.units?.[it.id] || []).length ? `<div class="uchips">${doc.units[it.id].map(u => `<button class="uchip${u.img ? '' : ' noimg'}" data-msd type="button" title="${he_ ? 'עריכה' : 'Edit'}">${u.img ? `<img src="${u.img}" alt="">` : ''}<span class="ul">${msdW()}</span><b dir="ltr">${esc(u.msd || '—')}</b></button>`).join('')}</div>` : ''}</div>
      <div class="qty"><button data-dec aria-label="-">${ic('minus', 18)}</button><input inputmode="decimal" autocomplete="off" value="${v == null ? '' : fmtQty(v)}" placeholder="${isCount ? '—' : '0'}" aria-label="${esc(nm(it))}"><button data-inc aria-label="+">${ic('plus', 18)}</button>${isCount ? `<button class="clr" data-clr style="visibility:${v != null ? 'visible' : 'hidden'}" title="${esc(t('uncount'))}">${ic('x', 14)}</button>` : ''}</div>${note ? noteRow(note) : ''}</div>`;
  }
  // power tools: every physical tool = one photo + ITS OWN MSD number (the number engraved on that tool). Stored only inside this count (never in the catalog); can be copied from the last count of the same site.
  function unitsDlg(id) {
    const it = getIt(id); if (!it) return;
    let us = structuredClone(doc.units?.[id] || []);
    const prevU = lastCount(doc.site, doc.id)?.units?.[id] || [];
    const m = openModalU({ title: `${nm(it)} – ${he_ ? 'מס"ד לכל כלי' : msdW() + ' per tool'}`, wide: true, content: '<div data-ul></div>',
      actions: `<button class="btn" data-no>${esc(t('cancel'))}</button><span class="grow"></span><button class="btn primary" data-ok>${esc(t('save'))}</button>` });
    const addPhotos = async files => { for (const f of files) us.push({ msd: '', img: await blobToDataURLU(await resizeImageU(f, 900)) }); draw(); setTimeout(() => m.$('[data-n]')?.scrollIntoView({ block: 'nearest' }), 30); };
    const draw = () => {
      m.$('[data-ul]').innerHTML = `<p class="hint">${esc(he_ ? 'צלם או בחר תמונה של כל כלי (אפשר כמה תמונות בבת אחת), ורשום ליד כל תמונה את המס"ד שנראה עליה. כל תמונה והמס"ד שלה הם כלי אחד, וכך הם יוצאים גם בקובץ הספירה.' : `Take or choose a photo of each tool (several photos at once is fine) and type next to each photo the ${msdW()} number visible on it. Each photo with its number is one tool, and that is how they appear in the exported count.`)}<br><span class="drophint">${esc(he_ ? 'במחשב: אפשר גם לגרור תמונות לחלון הזה (או להדביק עם Ctrl+V). גרירה על תמונה של כלי קיים מחליפה אותה.' : 'On a computer: you can also drag photos into this window (or paste with Ctrl+V). Dropping on an existing tool\'s photo replaces it.')}</span></p>
        <div class="btnrow wrap"><button class="btn" type="button" data-cam>${icCam(20)} ${esc(he_ ? 'צלם כלי' : 'Take photo')}</button><button class="btn" type="button" data-gal>${icGal(20)} ${esc(he_ ? 'הוסף תמונות' : 'Add photos')}</button><button class="btn" type="button" data-add>${ic('plus', 16)} ${esc(he_ ? 'כלי בלי תמונה' : 'Tool without photo')}</button>${prevU.length ? `<button class="btn" type="button" data-prev>${esc(he_ ? `העתק מהספירה האחרונה באתר (${prevU.length})` : `Copy from last count at this site (${prevU.length})`)}</button>` : ''}</div>
        ${us.map((u, i) => `<div class="urow"><button class="uimg" type="button" data-zoom="${i}" title="${esc(he_ ? 'הגדלה' : 'Enlarge')}">${u.img ? `<img src="${u.img}" alt="">` : ic('image', 26)}</button><div class="ucol"><label class="fld" style="margin:0"><span>${esc(he_ ? `כלי ${i + 1} – מס"ד` : `Tool ${i + 1} – ${msdW()}`)}</span><input data-n="${i}" dir="ltr" inputmode="numeric" value="${esc(u.msd || '')}" autocomplete="off"></label><div class="uact"><button class="btn sm" type="button" data-rcam="${i}">${icCam(16)} ${esc(u.img ? (he_ ? 'צלם מחדש' : 'Retake') : (he_ ? 'צלם' : 'Take photo'))}</button><button class="btn sm" type="button" data-rgal="${i}">${icGal(16)} ${esc(u.img ? (he_ ? 'החלף מהגלריה' : 'Replace') : (he_ ? 'מהגלריה' : 'From gallery'))}</button>${u.img ? `<button class="btn sm" type="button" data-rimg="${i}">${esc(he_ ? 'הסר תמונה' : 'Remove photo')}</button>` : ''}</div></div><button class="icon-btn" type="button" data-rm="${i}" aria-label="${esc(he_ ? 'מחק כלי' : 'Delete tool')}">${ic('trash', 18)}</button></div>`).join('')}
        <input type="file" accept="image/*" capture="environment" hidden data-fcam><input type="file" accept="image/*" multiple hidden data-fgal><input type="file" accept="image/*" capture="environment" hidden data-frcam><input type="file" accept="image/*" hidden data-frgal>`;
      m.$$('[data-n]').forEach(x => x.oninput = () => { us[+x.dataset.n].msd = x.value; });
      m.$$('[data-rm]').forEach(b => b.onclick = () => { us.splice(+b.dataset.rm, 1); draw(); });
      // edit a tool's photo any time: take / replace / remove (also for a tool that was added without a photo)
      const setImg = async (i, f) => { if (!f || !us[i]) return; us[i].img = await blobToDataURLU(await resizeImageU(f, 900)); draw(); };
      let ri = -1;
      m.$$('[data-rcam]').forEach(b => b.onclick = () => { ri = +b.dataset.rcam; m.$('[data-frcam]').click(); });
      m.$$('[data-rgal]').forEach(b => b.onclick = () => { ri = +b.dataset.rgal; m.$('[data-frgal]').click(); });
      m.$$('[data-rimg]').forEach(b => b.onclick = () => { us[+b.dataset.rimg].img = ''; draw(); });
      m.$('[data-frcam]').onchange = e => { const f = e.target.files[0]; e.target.value = ''; setImg(ri, f); };
      m.$('[data-frgal]').onchange = e => { const f = e.target.files[0]; e.target.value = ''; setImg(ri, f); };
      m.$$('[data-zoom]').forEach(b => b.onclick = () => { const u = us[+b.dataset.zoom]; if (!u?.img) { m.$(`[data-rcam="${b.dataset.zoom}"]`)?.click(); return; } const z = openModalU({ title: u.msd ? `${msdW()} ${u.msd}` : nm(it), wide: true, content: `<img src="${u.img}" alt="" style="width:100%;border-radius:10px">`, actions: `<span class="grow"></span><button class="btn primary" data-x>${esc(he_ ? 'סגור' : 'Close')}</button>` }); z.$('[data-x]').onclick = () => z.close(); });
      m.$('[data-cam]').onclick = () => m.$('[data-fcam]').click(); m.$('[data-gal]').onclick = () => m.$('[data-fgal]').click();
      m.$('[data-fcam]').onchange = e => { const f = [...e.target.files]; e.target.value = ''; addPhotos(f); };
      m.$('[data-fgal]').onchange = e => { const f = [...e.target.files]; e.target.value = ''; addPhotos(f); };
      m.$('[data-add]').onclick = () => { us.push({ msd: '', img: '' }); draw(); setTimeout(() => m.$$('[data-n]').pop()?.focus(), 30); };
      const pv = m.$('[data-prev]'); if (pv) pv.onclick = () => { const have = new Set(us.map(u => u.msd)); prevU.forEach(u => { if (!u.msd || !have.has(u.msd)) us.push(structuredClone(u)); }); draw(); };
    };
    draw();
    // drag & drop: onto a tool row = replace that tool's photo; anywhere else in the dialog = add new tools (one per photo). Paste adds too.
    dropImages(m.$('.modal'), async (files, e) => {
      const r = e.target.closest && e.target.closest('.urow'), i = r ? [...m.$$('.urow')].indexOf(r) : -1;
      if (i >= 0 && us[i]) { us[i].img = await blobToDataURLU(await resizeImageU(files[0], 900)); draw(); if (files.length > 1) addPhotos(files.slice(1)); }
      else addPhotos(files);
    });
    pasteImages(m.$('.modal'), f => addPhotos(f));
    m.$('[data-no]').onclick = () => m.close();
    m.$('[data-ok]').onclick = async () => {
      us = us.filter(u => String(u.msd || '').trim() || u.img).map(u => ({ ...u, msd: String(u.msd || '').trim() }));
      const noNum = us.filter(u => !u.msd).length, nums = us.map(u => u.msd).filter(Boolean), dup = nums.find((v, i) => nums.indexOf(v) !== i);
      if (dup && !(await confirmDlgU(he_ ? `המס"ד ${dup} מופיע יותר מפעם אחת. לשמור בכל זאת?` : `${msdW()} ${dup} appears more than once. Save anyway?`))) return;
      if (noNum && !(await confirmDlgU(he_ ? `ל-${noNum} תמונות אין מס"ד. לשמור בכל זאת?` : `${noNum} photo(s) have no ${msdW()} number. Save anyway?`))) return;
      if (us.length) (doc.units ||= {})[id] = us; else if (doc.units) { delete doc.units[id]; if (!Object.keys(doc.units).length) delete doc.units; }
      m.close(); persist(); draw0(); const row = root.querySelector(`.row[data-id="${id}"]`); if (row && us.length && (doc.lines[id] ?? 0) < us.length) setQty(row, us.length);
    };
  }
  // ---------- find by photo ----------
  const SURE = .6, LOW = .33;   // similarity levels (0-1): above SURE = shown as a match, below LOW = not shown
  const visBar = (txt, sub = '') => `<div class="visbar"><img src="${pic.thumb}" alt=""><div class="vt"><b>${esc(txt)}</b>${sub ? `<small>${esc(sub)}</small>` : ''}<div class="btnrow wrap"><button class="btn sm" type="button" data-vagain>${icCam(16)} ${he_ ? 'צילום חדש' : 'New photo'}</button>${q.trim() ? '' : `<button class="btn sm" type="button" data-vtype>${ic('search', 14)} ${he_ ? 'כתיבה' : 'Type instead'}</button>`}</div></div><button class="icon-btn" type="button" data-vx aria-label="${esc(t('close'))}">${ic('x', 18)}</button></div>`;
  function visHtml() {
    if (pic.busy) return visBar(he_ ? 'מזהה את הפריט…' : 'Recognizing…', pic.busy.trim()) + '<div class="spinner" style="margin:24px auto"></div>';
    if (pic.err) return visBar(he_ ? 'הזיהוי לא זמין כרגע' : 'Recognition is not available right now', pic.err);
    const g = pic.groups, sure = g[0]?.score >= SURE;
    if (!g.length) return visBar(he_ ? 'לא נמצא פריט מתאים' : 'No matching item', he_ ? 'אפשר לחפש בכתיבה או לצלם שוב מקרוב' : 'Type a name or take a closer photo');
    return visBar(pic.taught ? (he_ ? 'נשמר: הצילום קושר לפריט' : 'Saved: the photo is linked to the item') : sure ? (he_ ? 'הפריטים הכי דומים לצילום' : 'Most similar items') : (he_ ? 'אין זיהוי ודאי, אלה הכי קרובים' : 'Not sure, these are the closest'), pic.pending ? (he_ ? `${pic.pending} תמונות שהוספת עדיין בהכנה לזיהוי` : `${pic.pending} of your photos are still being prepared`) : '')
      + g.map((x, i) => {
        const its = pic.open.has(x.key) ? x.items : x.items.slice(0, 5), left = x.items.length - its.length;
        return `<h3 class="grp ${i ? 'soft' : ''}">${esc(pic.taught ? (he_ ? 'הפריט' : 'The item') : i ? `${he_ ? 'אפשרות' : 'Option'} ${i + 1}` : (he_ ? 'ההתאמה הקרובה ביותר' : 'Closest match'))} <b>${x.items.length}</b></h3>${its.map(rowHtml).join('')}${left ? `<button class="btn" type="button" data-vmore="${esc(x.key)}" style="width:100%">${he_ ? `עוד ${left} פריטים עם אותה תמונה` : `${left} more items with the same photo`}</button>` : ''}`;
      }).join('');
  }
  const typeInstead = () => $('#q').focus();
  const openCam = () => { vision.engineReady().then(ok => ok && vision.warmUp()); photoFind({ onShot: shot, onType: typeInstead }); };
  async function shot({ canvas, whole }) {
    const me = pic = { thumb: canvas.toDataURL('image/webp', .8), busy: ' ', open: new Set(), canvas };
    q = ''; $('#q').value = ''; $('#qx').hidden = true; inCart = false; cat = ''; flt = 'all'; filters(); draw(); scrollTo(0, 0);
    try {
      if (!(await vision.engineReady())) {
        if (!navigator.onLine) { me.busy = ''; me.err = he_ ? 'מנוע הזיהוי עוד לא ירד למכשיר. צריך חיבור לאינטרנט פעם אחת.' : 'The recognition engine is not on this device yet. An internet connection is needed once.'; if (pic === me) draw(); return; }
        me.busy = he_ ? 'הורדה חד-פעמית של מנוע הזיהוי (כ-8MB)' : 'One-time download of the engine (about 8MB)'; if (pic === me) draw();
        await vision.downloadEngine();
      }
      const r = await vision.identify(canvas, { whole }); if (pic !== me || !root.contains($('#list'))) return;
      const top = r.groups[0]?.score ?? 0;
      Object.assign(me, { busy: '', vec: r.vec, pending: r.pending, groups: r.groups.filter(g => g.score >= LOW && g.score >= top - .22).slice(0, 6) }); draw();
      if (top >= SURE + .1 && me.groups[0].items.length === 1 && top - (me.groups[1]?.score ?? 0) > .08) $('#list').querySelector('.row .qty input')?.focus();   // one clear item: straight to "how many"
    } catch (e) { console.error(e); if (pic === me) { me.busy = ''; me.err = he_ ? 'אפשר לחפש בכתיבה כרגיל' : 'You can type a name as usual'; draw(); } }
  }
  // "this is the item in the photo": remembered on this device, so the same item is recognized next time (also items without a catalog photo)
  async function teachItem(id) {
    const it = S.byId.get(id), cur = pic; if (!it || !cur?.vec) return;
    await vision.teach(id, cur.vec, cur.canvas);
    if ((!imgOf(it) || isGenImg(imgOf(it))) && await confirmDlgU(imgOf(it) ? (he_ ? 'לפריט הזה יש רק תמונה להמחשה. להחליף אותה בצילום?' : 'This item only has an example picture. Replace it with your photo?') : he_ ? 'לפריט הזה אין תמונה. לשמור את הצילום גם כתמונת הפריט בקטלוג?' : 'This item has no photo. Save the picture as its catalog photo too?', { ok: he_ ? 'שמור תמונה' : 'Save photo' })) {
      const o = structuredClone(it); await setImage(o, await resizeImageU(await new Promise(res => cur.canvas.toBlob(res, 'image/webp', .9)))); await saveItem(o);
    }
    pic = { ...cur, vec: null, taught: true, pending: 0, groups: [{ key: 'taught', score: 1, items: [S.byId.get(id)] }] }; q = ''; $('#q').value = ''; $('#qx').hidden = true; draw(); scrollTo(0, 0);
  }
  { const cb = $('#camBtn'); if (cb) cb.onclick = openCam; }
  const draw0 = () => draw();
  function draw() {
    let html = '';
    const pool = poolAll();
    root.firstElementChild.classList.toggle('picmode', !!pic && !q.trim()); root.firstElementChild.classList.toggle('searching', !!q.trim());
    if (pic && !q.trim()) { $('#list').innerHTML = visHtml(); return; }
    if (q.trim()) {
      if (pic?.vec) html = visBar(he_ ? 'מצאת את הפריט בכתיבה?' : 'Found it by typing?', he_ ? 'לחיצה על "זה הפריט שצילמתי" תזהה אותו בפעם הבאה' : 'Tap "This is the item" and it will be recognized next time');
      const r = runSearch(q), ql = q.trim().toLowerCase(), ex = r.exact.filter(x => passes(x.it)), ap = r.approx.filter(x => passes(x.it));
      const sx = snapItems().filter(i => passes(i) && `${i.he} ${i.en} ${i.tr} ${i.sku}`.toLowerCase().includes(ql));
      const exr = [...ex.map(x => x.it), ...sx];
      if (exr.length) html += `<h3 class="grp">${esc(t('exact_matches'))}</h3>${exr.map(rowHtml).join('')}`;
      if (ap.length) html += `<h3 class="grp soft">${esc(t('similar_matches'))}</h3>${ap.map(x => rowHtml(x.it)).join('')}`;
      if (!exr.length && !ap.length) html += `<div class="empty"><p>${esc(t('no_results'))}</p></div>`;
    } else {
      for (const c of [...catList(), { id: '__x', he: 'אחר', en: 'Other' }]) { const its = pool.filter(i => i.cat === c.id && passes(i)); if (its.length) html += `<h3 class="grp">${esc(nm(c))} <b>${its.length}</b></h3>${its.map(rowHtml).join('')}`; }
      if (!html) html = `<div class="empty"><p>${esc(inCart ? (he_ ? 'העגלה ריקה בקטגוריה הזו' : 'Nothing in the basket for this category') : flt === 'uncounted' ? t('all_counted') : t('no_results'))}</p></div>`;
    }
    $('#list').innerHTML = html;
  }
  // search results start right under the search box, so they are never left behind the keyboard or above the screen
  const toResults = () => { if (!q.trim()) return; const s = $('.stk'); scrollTo(0, Math.max(0, scrollY + $('#list').getBoundingClientRect().top - parseFloat(getComputedStyle(s).top) - s.offsetHeight - 8)); };
  function setQty(rowEl, v) {
    const id = rowEl.dataset.id; if (v == null) delete doc.lines[id]; else doc.lines[id] = v;
    rowEl.classList.toggle('has', v != null && v !== 0); rowEl.classList.toggle('zero', v === 0);
    const inp = rowEl.querySelector('input'); if (document.activeElement !== inp) inp.value = v == null ? '' : fmtQty(v);
    const clr = rowEl.querySelector('.clr'); if (clr) clr.style.visibility = v != null ? 'visible' : 'hidden';
    progress(); autosave(); const sv = $('#saved'); if (sv) sv.textContent = '…';
  }
  $('#list').addEventListener('input', e => { if (e.target.tagName !== 'INPUT') return; if (e.target.matches('[data-note-in]')) { const id = e.target.closest('.row').dataset.id, v = e.target.value; if (v.trim()) (doc.notes ||= {})[id] = v; else if (doc.notes) delete doc.notes[id]; autosave(); return; } const row = e.target.closest('.row'); if (typed !== row.dataset.id) { push({ id: row.dataset.id, v: doc.lines[row.dataset.id] }); typed = row.dataset.id; } const raw = e.target.value.replace(',', '.'); setQty(row, raw.trim() === '' ? null : (num(raw) != null && num(raw) >= 0 ? num(raw) : doc.lines[row.dataset.id] ?? null)); });
  $('#list').addEventListener('focusout', e => { if (e.target.tagName === 'INPUT' && !e.target.matches('[data-note-in]')) { const row = e.target.closest('.row'), v = doc.lines[row.dataset.id]; e.target.value = v == null ? '' : fmtQty(v); } });
  $('#list').addEventListener('focusin', e => { if (e.target.tagName === 'INPUT' && !e.target.matches('[data-note-in]')) { typed = null; e.target.select(); } });
  // keep the keyboard / focus while tapping +, -, etc. while the search box is active (no layout jumps)
  $('#list').addEventListener('mousedown', e => { if (document.activeElement === $('#q') && e.target.closest('button')) e.preventDefault(); });
  $('#list').addEventListener('click', async e => {
    // touch screens: a tap on a button leaves the text field, otherwise the phone opens the keyboard again and moves the page
    if (e.target.closest('button') && matchMedia('(pointer:coarse)').matches && document.activeElement?.matches('input')) document.activeElement.blur();
    if (e.target.closest('[data-vx]')) { pic = null; draw(); return; }
    if (e.target.closest('[data-vagain]')) { openCam(); return; }
    if (e.target.closest('[data-vtype]')) { typeInstead(); return; }
    { const b = e.target.closest('[data-vmore]'); if (b) { pic.open.add(b.dataset.vmore); draw(); return; } }
    { const b = e.target.closest('[data-teach]'); if (b) { teachItem(b.closest('.row').dataset.id); return; } }
    const row = e.target.closest('.row'); if (!row) return; const id = row.dataset.id, cur = doc.lines[id];
    if (e.target.closest('[data-inc],[data-dec],[data-clr]')) push({ id, v: cur });
    if (e.target.closest('[data-hide]')) push({ id, h: false }); if (e.target.closest('[data-unhide]')) push({ id, h: true });
    if (e.target.closest('[data-zoom]')) { const it = getIt(id); if (imgFor(it)) zoomImg(imgFor(it), nm(it)); }
    else if (e.target.closest('[data-edit]')) {
      const cur = S.byId.get(id), done = () => { filters(); draw(); progress(); };
      if (cur) { editItem(cur, { onDone: done }); }
      else {   // item that exists only in this document: edit it here (kept in the document); adding it to the catalog is optional
        const sn = getIt(id); if (!sn) return;
        const u0 = S.units.find(u => (sn.unitObj.he && u.he === sn.unitObj.he) || (sn.unitObj.en && u.en === sn.unitObj.en));
        const tmp = { ...newItem(), id: sn.id, imgUrl: sn.imgUrl || '', sku: sn.sku, he: sn.he, en: sn.en, tr: sn.tr, cat: sn.cat === '__x' ? (S.cats[S.cats.length - 1]?.id || '') : sn.cat, unit: u0?.id || S.units[0]?.id || '' };
        editItem(tmp, { local: {
          save: async (o, img) => { const c = S.cats.find(x => x.id === o.cat), u = S.units.find(x => x.id === o.unit); doc.snap[id] = { ...doc.snap[id], sku: o.sku, he: o.he, en: o.en, tr: o.tr, cat: c?.he || doc.snap[id]?.cat || '', catEn: c?.en || '', catTr: c?.tr || '', unit: u?.he || doc.snap[id]?.unit || '', unitEn: u?.en || '', unitTr: u?.tr || '', img: img || '' }; await persist(); },
          remove: async () => { delete doc.lines[id]; delete doc.snap[id]; if (doc.units) delete doc.units[id]; if (doc.notes) delete doc.notes[id]; await persist(); },
        }, onDone: done });
      }
    }
    else if (e.target.closest('[data-msd]')) unitsDlg(id);
    else if (e.target.closest('[data-note]')) { let ni = row.querySelector('[data-note-in]'); if (!ni) { row.insertAdjacentHTML('beforeend', noteRow('')); ni = row.querySelector('[data-note-in]'); } ni.focus(); }
    else if (e.target.closest('[data-inc]')) setQty(row, (cur ?? 0) + 1);
    else if (e.target.closest('[data-dec]')) setQty(row, Math.max(0, (cur ?? 1) - 1));
    else if (e.target.closest('[data-clr]')) setQty(row, null);
    else if (e.target.closest('[data-hide]')) { (doc.hidden ||= {})[id] = true; persist(); filters(); draw(); progress(); }
    else if (e.target.closest('[data-unhide]')) { delete doc.hidden[id]; if (!hidN()) flt = 'all'; persist(); filters(); draw(); progress(); }
  });
  $('#fl').onclick = e => { if (e.target.closest('[data-exitcart]')) { inCart = false; cat = ''; filters(); draw(); saveUi(); return; } const b = e.target.closest('[data-fl]'); if (b) { pic = null; flt = b.dataset.fl; filters(); draw(); saveUi(); } };
  $('#cats').onclick = e => { const b = e.target.closest('[data-c]'); if (b) { pic = null; cat = b.dataset.c; filters(); draw(); saveUi(); } };
  $('#q').oninput = debounce(e => { q = e.target.value; $('#qx').hidden = !q; draw(); toResults(); saveUi(); }, 120);
  $('#qx').onmousedown = e => e.preventDefault();   // clearing must not close the keyboard
  $('#qx').onclick = () => { $('#q').value = ''; q = ''; $('#qx').hidden = true; draw(); saveUi(); $('#q').focus(); };
  // new item that is not in the catalog yet (goes into the catalog and straight into this sheet)
  $('#newItemBtn').onclick = () => { const it = newItem(); it.he = q.trim(); editItem(it, { isNew: true, withMsd: isCount, onDone: (o, x) => { if (!o) return; if (!isCount) doc.lines[o.id] = 1; if (isCount && x?.msd) { (doc.units ||= {})[o.id] = [{ msd: x.msd, img: '' }]; doc.lines[o.id] = 1; } q = o.he || o.en || ''; $('#q').value = q; $('#qx').hidden = !q; persist(); filters(); draw(); toResults(); progress(); } }); };
  $('#undoBtn').onclick = undoLast;
  $('#cartBtn').onclick = () => { pic = null; inCart = !inCart; cat = ''; filters(); draw(); progress(); saveUi(); scrollTo(0, 0); };
  $('#saveBtn').onclick = async () => { await persist(); toast(t('draft_saved')); location.hash = '#/' + (isCount ? 'counts' : 'orders'); };
  $('#exp').onclick = async () => { await persist(); exportDialog({ kind: 'doc', doc }); };
  const vis = () => { if (document.hidden) persist(); }; document.addEventListener('visibilitychange', vis);
  const saveUi = debounce(() => { try { localStorage.setItem(uiKey, JSON.stringify({ q, cat, flt, cart: inCart, y: Math.round(scrollY) })); } catch (e) { /* ignore */ } }, 300);
  let restoreY = 0;
  try { const u = JSON.parse(localStorage.getItem(uiKey) || 'null'); if (u) { q = u.q || ''; cat = u.cat || ''; flt = u.flt || 'all'; inCart = !!u.cart || flt === 'added'; if (flt === 'added') flt = 'all'; if (flt === 'hidden' && !hidN()) flt = 'all'; restoreY = u.y || 0; $('#q').value = q; $('#qx').hidden = !q; } } catch (e) { /* ignore */ }
  window.addEventListener('scroll', saveUi, { passive: true });
  head(); filters(); progress(); draw(); if (restoreY) setTimeout(() => scrollTo(0, restoreY), 80);
  return () => { document.removeEventListener('visibilitychange', vis); window.removeEventListener('scroll', saveUi); persist(); };
}
