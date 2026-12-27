// Settings > photo search: the photos that were linked to items ("this is the item in the photo"): view, mark, delete, link to another item.
import { S, nm, imgOf, runSearch } from '../store.js';
import { t, genTag } from '../i18n.js';
import { esc, fmtDate, toast, debounce } from '../util.js';
import { ic } from '../icons.js';
import { openModal, confirmDlg, zoomImg } from '../modal.js';
import * as vision from '../vision.js';
const LL = (he, en) => (S.cfg.lang === 'he' ? he : en);

/** choose one catalog item by typing; resolves to the item id or null */
const pickItem = title => new Promise(res => {
  let id = null;
  const m = openModal({ title, wide: true, onClose: () => res(id), content: `<div class="searchbox">${ic('search', 18)}<input type="search" placeholder="${esc(t('search_ph'))}" autocomplete="off"></div><div class="exl"></div>` });
  const inp = m.$('input'), box = m.$('.exl');
  const draw = () => {
    const r = inp.value.trim() ? runSearch(inp.value) : null, its = r ? [...r.exact, ...r.approx].slice(0, 30).map(x => x.it) : [];
    box.innerHTML = its.map(it => `<button class="exr" type="button" data-id="${esc(it.id)}"><span class="thumb">${imgOf(it) ? `<img src="${esc(imgOf(it))}" alt="">` : ic('image', 22)}${genTag(imgOf(it))}</span><span class="ext"><b>${esc(nm(it))}</b><small>${esc(it.sku || '')}</small></span></button>`).join('')
      || `<p class="hint">${esc(r ? LL('לא נמצאו פריטים', 'No items found') : LL('כתוב שם או מק"ט ובחר את הפריט הנכון.', 'Type a name or SKU and choose the right item.'))}</p>`;
  };
  inp.oninput = debounce(draw, 150); draw(); setTimeout(() => inp.focus(), 50);
  box.onclick = e => { const b = e.target.closest('[data-id]'); if (b) { id = b.dataset.id; m.close(); } };
});

export async function learnedManager(onDone) {
  let list = []; const sel = new Set();   // marked photos
  const key = p => p.id + '|' + p.v;
  const m = openModal({ title: LL('צילומים שנלמדו', 'Learned photos'), wide: true, onClose: onDone,
    actions: `<button class="btn" type="button" data-x>${esc(t('close'))}</button><span class="grow"></span><button class="btn danger" type="button" data-del></button>` });
  const box = m.$('.mbody'), del = m.$('[data-del]');
  const marks = () => {
    del.innerHTML = `${ic('trash', 16)} ${esc(t('delete'))}${sel.size ? ` (${sel.size})` : ''}`; del.disabled = !sel.size;
    const all = m.$('[data-all]'); if (all) { all.checked = sel.size === list.length; all.indeterminate = sel.size > 0 && sel.size < list.length; }
  };
  const draw = async () => {
    list = await vision.learnedList(); const has = new Set(list.map(key)); for (const k of [...sel]) if (!has.has(k)) sel.delete(k);
    box.innerHTML = !list.length ? `<p class="hint">${esc(LL('אין צילומים שנלמדו.', 'No learned photos.'))}</p>`
      : `<p class="hint">${esc(LL('צילומים שקישרת לפריט עם "זה הפריט שצילמתי". צילום שקושר לפריט הלא נכון אפשר להעביר לפריט אחר (עיפרון) או למחוק. התמונות בקטלוג לא נמחקות.', 'Photos you linked with "This is the item". If a photo is linked to the wrong item, move it to another item (pencil) or delete it. Catalog photos are not deleted.'))}</p>
      <label class="chk"><input type="checkbox" data-all><b>${esc(LL(`סמן הכול (${list.length})`, `Select all (${list.length})`))}</b></label>
      <div class="list">${list.map((p, i) => {
        const it = S.byId.get(p.id), sub = [it?.sku, p.at && fmtDate(p.at, S.cfg.lang), !p.pic && LL('נלמד לפני גרסה 1.8.3, התמונה לא נשמרה', 'Learned before version 1.8.3, picture not kept')].filter(Boolean).join(' · ');
        return `<div class="lrow logrow lph"><input type="checkbox" data-c="${i}" aria-label="${esc(LL('סמן', 'Select'))}"><button class="thumb" type="button" data-z="${i}" ${p.pic ? '' : 'disabled'} aria-label="${esc(t('zoom'))}">${p.pic ? `<img src="${esc(p.pic)}" alt="">` : ic('image', 22)}</button><span class="grow"><b>${esc(it ? nm(it) : LL('פריט שנמחק מהקטלוג', 'Item deleted from the catalog'))}</b><small>${esc(sub)}</small></span><button class="icon-btn" type="button" data-e="${i}" aria-label="${esc(LL('העבר לפריט אחר', 'Move to another item'))}">${ic('edit', 18)}</button></div>`;
      }).join('')}</div>`;
    m.$$('[data-c]').forEach(c => { c.checked = sel.has(key(list[+c.dataset.c])); });
    marks();
  };
  box.onchange = e => {
    if (e.target.matches('[data-all]')) { sel.clear(); if (e.target.checked) list.forEach(p => sel.add(key(p))); m.$$('[data-c]').forEach(c => { c.checked = e.target.checked; }); }
    else if (e.target.dataset.c) { const k = key(list[+e.target.dataset.c]); e.target.checked ? sel.add(k) : sel.delete(k); }
    marks();
  };
  box.onclick = async e => {
    const z = e.target.closest('[data-z]'), ed = e.target.closest('[data-e]');
    if (z) { const p = list[+z.dataset.z], it = S.byId.get(p.id); zoomImg(p.pic, it ? nm(it) : ''); }
    if (ed) { const p = list[+ed.dataset.e], to = await pickItem(LL('לאיזה פריט הצילום שייך?', 'Which item is in the photo?')); if (to && to !== p.id) { await vision.movePhoto(p, to); toast(LL('הצילום הועבר לפריט', 'Photo moved to the item')); await draw(); } }
  };
  m.$('[data-x]').onclick = () => m.close();
  del.onclick = async () => {
    const n = sel.size; if (!(await confirmDlg(n === 1 ? LL('למחוק את הצילום שסומן?', 'Delete the selected photo?') : LL(`למחוק ${n} צילומים שסומנו?`, `Delete ${n} selected photos?`), { danger: true, ok: t('delete') }))) return;
    await vision.forgetPhotos(list.filter(p => sel.has(key(p)))); await draw(); toast(LL('נמחק', 'Deleted'));
  };
  await draw();
}
