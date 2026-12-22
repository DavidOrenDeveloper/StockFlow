// List of counts / orders / all files (with folders, worker grouping, import of worker JSON files)
import { S, nm, siteOf, addSite, newDoc, saveDoc, deleteDoc, compareDocs, importDocEnvelope, DOC_STATUS, saveList, log, setStatus } from '../store.js';
import { t } from '../i18n.js';
import { esc, fmtDate, readFileText, toast, uid } from '../util.js';
import { ic } from '../icons.js';
import { openModal, confirmDlg, menu, promptDlg, navigate } from '../modal.js';
import { exportDialog } from './exportDialog.js';

const prog = d => {
  const n = Object.keys(d.lines).length;
  if (d.type === 'count') return `${n}/${S.items.length}`;
  const tot = Object.values(d.lines).reduce((a, b) => a + (b > 0 ? 1 : 0), 0); return t('n_lines', { n: tot });
};
export function createDocDialog(type, onCreate) {
  const m = openModal({
    title: type === 'count' ? t('new_count') : t('new_order'),
    content: `<label class="fld"><span>${esc(t('site'))}</span><select data-k="site">${S.sites.map(s => `<option value="${s.id}" ${s.id === S.cfg.lastSite ? 'selected' : ''}>${esc(nm(s, 'he'))}${s.en ? ' · ' + esc(s.en) : ''}</option>`).join('')}<option value="__new">${S.cfg.lang === 'he' ? '✎ אחר — כתיבה חופשית…' : '✎ Other — type…'}</option></select></label>
      <label class="fld" data-newsite hidden><span>${S.cfg.lang === 'he' ? 'שם האתר / המיקום' : 'Site / location name'}</span><input data-k="newsite"></label>
      <label class="fld"><span>${esc(t('worker'))}</span><input data-k="worker" value="${esc(S.cfg.worker)}" placeholder="${esc(t('worker_ph'))}"></label>
      <label class="fld"><span>${esc(t('note'))}</span><input data-k="note"></label>`,
    actions: `<button class="btn" data-no>${esc(t('cancel'))}</button><button class="btn primary" data-go>${esc(t('create'))}</button>`
  });
  m.$('[data-no]').onclick = () => m.close();
  m.$('[data-k="site"]').onchange = e => { const on = e.target.value === '__new'; m.$('[data-newsite]').hidden = !on; if (on) m.$('[data-k="newsite"]').focus(); };
  m.$('[data-go]').onclick = async () => {
    const d = newDoc(type), k = n => m.$(`[data-k="${n}"]`).value.trim();
    d.site = k('site'); if (d.site === '__new') { if (!k('newsite')) { m.$('[data-k="newsite"]').focus(); return; } d.site = await addSite(k('newsite')); } d.worker = k('worker'); d.note = k('note');
    if (d.worker && d.worker !== S.cfg.worker) S.cfg.worker = d.worker;
    await saveDoc(d); await log('doc+', `${type} ${d.date}`, d.id); m.close(); onCreate(d);
  };
}
// the received document already exists here: show what is different and let the user choose
const conflictDlg = (ex, inc) => new Promise(res => {
  const he = S.cfg.lang === 'he', L = (h, e) => (he ? h : e), c = compareDocs(ex, inc); let act = 'skip';
  const info = c.same ? L('הקובץ זהה לחלוטין למסמך שכבר נמצא אצלך. אין צורך לייבא אותו שוב.', 'The file is exactly the same as the document you already have. There is no need to import it again.')
    : c.added || c.diff ? L(`בקובץ יש ${c.added} פריטים שאין אצלך, ו-${c.diff} פריטים עם כמות שונה.`, `The file has ${c.added} items you do not have, and ${c.diff} items with a different quantity.`)
      : L('אין בקובץ פריטים חדשים או כמויות שונות, אבל יש הבדל אחר (למשל פריט שמופיע רק אצלך, הערה, מס"ד או סטטוס).', 'The file has no new items or different quantities, but something else differs (for example an item only you have, a note, a tool number or the status).');
  const row = (a, bg, icon, b, sm) => `<button class="exr" type="button" data-a="${a}"><span class="exc" style="background:${bg}">${ic(icon, 18)}</span><span class="ext"><b>${esc(b)}</b><small>${esc(sm)}</small></span></button>`;
  const keep = L('מוסיף למסמך שלך את מה שחסר בו. שום דבר לא נמחק והכמויות לא מסוכמות.', 'Adds what is missing to your document. Nothing is deleted and quantities are not summed.');
  const merge = c.same ? '' : c.diff ? row('mergeMine', '#1D7A46', 'plus', L('מיזוג – הכמות שלי קובעת', 'Merge – my quantity wins'), keep + ' ' + L('בכמות שונה נשארת הכמות שלך.', 'Where quantities differ, yours stays.'))
    + row('mergeFile', '#1D7A46', 'plus', L('מיזוג – הכמות מהקובץ קובעת', 'Merge – the file quantity wins'), keep + ' ' + L('בכמות שונה נכנסת הכמות מהקובץ.', 'Where quantities differ, the file one is used.'))
    : row('mergeMine', '#1D7A46', 'plus', L('מיזוג', 'Merge'), keep);
  const m = openModal({ title: t('import_conflict'), onClose: () => res(act), content: `<p class="msg">${esc(t('import_conflict_msg', { w: ex.worker || '-', d: fmtDate(ex.date, S.cfg.lang) }))}</p><p class="hint"><b>${esc(info)}</b></p>
    <div class="exl">${merge}${row('copy', '#2563eb', 'copy', L('שמירה כעותק נפרד', 'Keep as a separate copy'), L('המסמך שלך נשאר, והקובץ נשמר לידו כמסמך נוסף.', 'Your document stays and the file is saved next to it as another document.'))}
    ${row('replace', '#E5484D', 'refresh', L('החלפה', 'Replace'), L('המסמך שלך נמחק, ובמקומו נכנס המסמך מהקובץ.', 'Your document is deleted and the one from the file takes its place.'))}</div>`,
    actions: `<span class="grow"></span><button class="btn ${c.same ? 'primary' : ''}" type="button" data-a="skip">${esc(L('ביטול – לא לייבא', 'Cancel – do not import'))}</button>` });
  m.$$('[data-a]').forEach(b => b.onclick = () => { act = b.dataset.a; m.close(); });
});
export async function importFiles(files, after) {
  const got = [];
  for (const f of files) {
    try {
      const env = JSON.parse(await readFileText(f));
      const d = await importDocEnvelope(env, { onConflict: conflictDlg });
      if (d) got.push(d);
    } catch (e) { toast(`${f.name}: ${t('bad_file')}`, 4000); }
  }
  if (got.length) toast(t('imported_n', { n: got.length })); after && after(got);
}
export function render(root, { type = 'all' } = {}) {
  const f = { status: '', worker: '', site: '', group: type === 'all' ? 'folder' : 'worker', q: '' };
  root.innerHTML = `<div class="page"><div class="bar sticky">
      <h1 class="ptitle">${esc(type === 'count' ? t('counts') : type === 'order' ? t('orders') : t('files'))}</h1><span class="grow"></span>
      <button class="btn" id="imp">${ic('upload', 18)} <span>${esc(t('import_files'))}</span></button>
      ${type === 'all' ? `<button class="btn" id="fld">${ic('folder', 18)}</button>` : ''}
      <button class="btn" id="fltBtn" type="button">${ic('sliders', 18)} <span>${S.cfg.lang === 'he' ? 'סינון ומיון' : 'Filter & sort'}</span><i class="dot" id="fltDot" hidden></i></button>
      <input type="file" id="file" accept=".json,application/json,.txt,text/plain" multiple hidden></div>
    ${type === 'all' ? `<button class="btn primary bignew" id="nw">${ic('plus', 22)} <span>${S.cfg.lang === 'he' ? 'חדש' : 'New'}</span></button>`
        : `<button class="btn primary bignew" id="new">${ic('plus', 22)} <span>${esc(type === 'count' ? t('new_count') : t('new_order'))}</span></button>`}
    <div class="filters" id="filters" hidden></div><div id="list"></div></div>`;
  const $ = s => root.querySelector(s);
  const docs = () => S.docs.filter(d => (type === 'all' || d.type === type) && (!f.status || d.status === f.status) && (!f.worker || (d.worker || '') === f.worker) && (!f.site || d.site === f.site) &&
    (!f.q || [d.worker, d.note, nm(siteOf(d.site), 'he')].join(' ').toLowerCase().includes(f.q.toLowerCase()))).sort((a, b) => (b.date + b.updatedAt).localeCompare(a.date + a.updatedAt));
  const sel = (k, label, opts) => `<label class="sel"><span>${esc(label)}</span><select data-f="${k}"><option value="">${esc(t('all'))}</option>${opts.map(o => `<option value="${esc(o[0])}" ${f[k] === o[0] ? 'selected' : ''}>${esc(o[1])}</option>`).join('')}</select></label>`;
  const defGroup = type === 'all' ? 'folder' : 'worker';
  const activeN = () => ['status', 'worker', 'site', 'q'].filter(k => f[k]).length + (f.group !== defGroup ? 1 : 0);
  function drawFilters() {
    $('#fltDot').hidden = !activeN(); $('#fltBtn').classList.toggle('on', !$('#filters').hidden);
    const workers = [...new Set(S.docs.map(d => d.worker || ''))].filter(Boolean).sort();
    const sts = [...new Set(Object.values(DOC_STATUS).flat())];
    $('#filters').innerHTML = `<div class="searchbox sm fwide">${ic('search', 16)}<input data-f="q" value="${esc(f.q)}" placeholder="${esc(t('filter_ph'))}"></div>
      ${sel('status', t('status'), sts.map(s => [s, t('st_' + s)]))}${sel('worker', t('worker'), workers.map(w => [w, w]))}${sel('site', t('site'), S.sites.map(s => [s.id, nm(s, 'he')]))}
      <label class="sel"><span>${esc(t('group_by'))}</span><select data-f="group">${['folder', 'worker', 'site', 'status', 'month', 'none'].map(g => `<option value="${g}" ${f.group === g ? 'selected' : ''}>${esc(t('g_' + g))}</option>`).join('')}</select></label>${activeN() ? `<button class="btn fwide" type="button" data-clear>${S.cfg.lang === 'he' ? 'נקה סינון' : 'Clear filters'}</button>` : ''}`;
  }
  const keyOf = d => f.group === 'folder' ? (S.folders.find(x => x.id === d.folder)?.name || t('no_folder')) : f.group === 'worker' ? (d.worker || t('no_worker')) : f.group === 'site' ? nm(siteOf(d.site), 'he') : f.group === 'status' ? t('st_' + d.status) : f.group === 'month' ? d.date.slice(0, 7) : '';
  function row(d) {
    return `<div class="card doc" data-id="${d.id}"><span class="dicon ${d.type}${d.type === 'order' && d.status === 'submitted' ? ' sent' : ''}">${ic(d.type === 'count' ? 'clipboard' : 'cart', 22)}</span>
      <div class="info"><div class="n1">${esc(nm(siteOf(d.site), 'he') || '—')} · ${esc(fmtDate(d.date, S.cfg.lang))}</div>
      <div class="n2">${esc(d.worker || t('no_worker'))}${d.note ? ' · ' + esc(d.note) : ''}</div>
      <div class="tags"><span class="st st-${d.status}">${esc(t('st_' + d.status))}</span><span class="tag">${esc(d.type === 'count' ? t('count') : t('order'))}</span><span class="tag">${esc(prog(d))}</span>${d.imported ? `<span class="tag b-syn">${esc(t('imported'))}</span>` : ''}</div></div>
      <button class="icon-btn" data-more="${d.id}">${ic('more', 20)}</button></div>`;
  }
  function draw() {
    const list = docs();
    if (!list.length) { $('#list').innerHTML = `<div class="empty">${ic('folder', 40)}<p>${esc(t('no_docs'))}</p></div>`; return; }
    const groups = new Map(); list.forEach(d => { const k = keyOf(d); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(d); });
    $('#list').innerHTML = [...groups].map(([k, ds]) => `${k ? `<h3 class="grp">${ic('folder', 16)} ${esc(k)} <b>${ds.length}</b></h3>` : ''}<div class="grid wide">${ds.map(row).join('')}</div>`).join('');
  }
  $('#fltBtn').onclick = () => { const b = $('#filters'); b.hidden = !b.hidden; drawFilters(); };
  $('#filters').addEventListener('click', e => { if (!e.target.closest('[data-clear]')) return; Object.assign(f, { status: '', worker: '', site: '', q: '', group: defGroup }); drawFilters(); draw(); });
  $('#filters').addEventListener('input', e => { const k = e.target.dataset.f; if (!k) return; f[k] = e.target.value; if (k !== 'q') drawFilters(); else $('#fltDot').hidden = !activeN(); draw(); if (k === 'q') return; });
  $('#filters').addEventListener('change', e => { const k = e.target.dataset.f; if (k && k !== 'q') { f[k] = e.target.value; draw(); } });
  const go = d => navigate('#/doc/' + d.id);
  const mk = tp => () => createDocDialog(tp, go);
  if (type === 'all') { $('#nw').onclick = e => menu(e.currentTarget, [{ label: t('new_count'), icon: 'clipboard', onClick: mk('count') }, { label: t('new_order'), icon: 'cart', onClick: mk('order') }]); $('#fld').onclick = folderManager; } else $('#new').onclick = mk(type);
  $('#imp').onclick = () => $('#file').click();
  $('#file').onchange = e => { importFiles([...e.target.files], () => { drawFilters(); draw(); }); e.target.value = ''; };
  let lp = null, lpFired = false;
  $('#list').addEventListener('pointerdown', e => { const c = e.target.closest('.card.doc'); if (!c) return; lpFired = false; lp = setTimeout(() => { lpFired = true; c.querySelector('[data-more]')?.click(); }, 520); });
  ['pointerup', 'pointercancel', 'pointermove', 'scroll'].forEach(ev => $('#list').addEventListener(ev, () => clearTimeout(lp), { passive: true }));
  $('#list').addEventListener('contextmenu', e => { if (e.target.closest('.card.doc')) e.preventDefault(); });
  $('#list').onclick = e => {
    if (lpFired) { lpFired = false; return; }
    const mo = e.target.closest('[data-more]');
    if (mo) { const d = S.docs.find(x => x.id === mo.dataset.more); menu(mo, [
      { label: t('open'), icon: 'eye', onClick: () => go(d) }, { label: t('export'), icon: 'download', onClick: () => exportDialog({ kind: 'doc', doc: d }) },
      ...(d.type === 'order' ? [{ label: d.status === 'submitted' ? (S.cfg.lang === 'he' ? 'בטל סימון "נשלחה"' : 'Unmark as sent') : (S.cfg.lang === 'he' ? 'סמן כהוגשה / נשלחה למזמין' : 'Mark as submitted / sent'), icon: 'check', onClick: async () => { await setStatus(d, d.status === 'submitted' ? 'draft' : 'submitted'); draw(); } }] : []),
      { label: t('move_folder'), icon: 'folder', onClick: () => moveFolder(d) }, { label: t('duplicate'), icon: 'copy', onClick: async () => { const c = structuredClone(d); c.id = uid('d'); c.status = 'draft'; c.imported = null; c.exportedAt = null; await saveDoc(c); draw(); toast(t('saved')); } },
      { label: t('delete'), icon: 'trash', danger: true, onClick: async () => { if (await confirmDlg(t('confirm_delete_doc'), { danger: true, ok: t('delete') })) { await deleteDoc(d.id); drawFilters(); draw(); } } }]); return; }
    const c = e.target.closest('.card.doc'); if (c) location.hash = '#/doc/' + c.dataset.id;
  };
  function moveFolder(d) {
    const m = openModal({ title: t('move_folder'), content: `<div class="list">${[{ id: '', name: t('no_folder') }, ...S.folders].map(fl => `<button class="btn block ${d.folder === fl.id ? 'primary' : ''}" data-f="${fl.id}">${ic('folder', 16)} ${esc(fl.name)}</button>`).join('')}</div>` });
    m.$$('[data-f]').forEach(b => b.onclick = async () => { d.folder = b.dataset.f; await saveDoc(d); m.close(); draw(); });
  }
  drawFilters(); draw();
}
export function folderManager(onDone) {
  const draw = () => {
    m.$('.mbody').innerHTML = `<p class="hint">${esc(t('folders_hint'))}</p><div class="list">${S.folders.map(f => `<div class="lrow"><span class="grow">${ic('folder', 16)} ${esc(f.name)} <small>(${esc(f.type === 'count' ? t('count') : f.type === 'order' ? t('order') : t('all'))})</small></span><button class="icon-btn" data-ed="${f.id}">${ic('edit', 18)}</button><button class="icon-btn danger" data-rm="${f.id}">${ic('trash', 18)}</button></div>`).join('')}</div>
      <div class="btnrow g3"><button class="btn" data-add="count">${ic('plus', 16)} ${esc(t('count'))}</button><button class="btn" data-add="order">${ic('plus', 16)} ${esc(t('order'))}</button><button class="btn" data-add="any">${ic('plus', 16)} ${esc(t('all'))}</button></div>`;
    m.$$('[data-add]').forEach(b => b.onclick = async () => { const n = await promptDlg(t('folder_name'), ''); if (n) { S.folders.push({ id: uid('f'), name: n, type: b.dataset.add }); await saveList('folders'); draw(); } });
    m.$$('[data-ed]').forEach(b => b.onclick = async () => { const f = S.folders.find(x => x.id === b.dataset.ed), n = await promptDlg(t('folder_name'), f.name); if (n) { f.name = n; await saveList('folders'); draw(); } });
    m.$$('[data-rm]').forEach(b => b.onclick = async () => { if (await confirmDlg(t('confirm_delete_folder'), { danger: true, ok: t('delete') })) { const id = b.dataset.rm; S.folders = S.folders.filter(x => x.id !== id); for (const d of S.docs.filter(d => d.folder === id)) { d.folder = ''; await saveDoc(d, { quiet: true }); } await saveList('folders'); draw(); } });
  };
  const m = openModal({ title: t('folders'), content: '', onClose: () => onDone && onDone() }); draw();
}
