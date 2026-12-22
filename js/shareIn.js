// Files shared INTO the app from another app (Android share menu: WhatsApp, Gmail, My Files...).
// manifest "share_target" -> sw.js keeps the files in SHARE_CACHE and opens the app -> openShared() loads them. Works offline, nothing is uploaded.
import { S } from './store.js';
import { t } from './i18n.js';
import { SHARE_CACHE } from './config.js';
import { alertDlg } from './modal.js';
import { importFiles } from './views/docs.js';
import { catalogFlow, restoreFlow } from './views/settings.js';

const LL = (he, en) => (S.cfg.lang === 'he' ? he : en);
async function takeFiles() {
  if (!('caches' in window) || !(await caches.has(SHARE_CACHE))) return null;
  const c = await caches.open(SHARE_CACHE), out = [];
  for (const k of await c.keys()) { const r = await c.match(k); out.push(new File([await r.blob()], decodeURIComponent(r.headers.get('X-Name') || 'file'))); }
  await caches.delete(SHARE_CACHE);   // taken once: a reload never loads the same file again
  return out;
}
export async function openShared() {
  let files; try { files = await takeFiles(); } catch (e) { console.error(e); return; }
  if (!files) return;
  if (!files.length) return alertDlg(t('bad_file'));
  const docs = [];
  for (const f of files) {
    let b = null; try { b = JSON.parse(await f.text()); } catch { /* not our file */ }
    if (b && b.kind === 'catalog' && Array.isArray(b.items)) await catalogFlow(b);
    else if (b && b.kind === 'backup' && Array.isArray(b.items) && Array.isArray(b.docs)) await restoreFlow(b);
    else if (b && b.kind === 'updates') await alertDlg(LL('זה קובץ עדכוני קטלוג, לא ספירה או הזמנה. הוא מיועד למנהל ולא נטען באפליקציה.', 'This is a catalog updates file, not a count or an order. It is meant for the manager and is not loaded in the app.'));
    else if (b && b.kind === 'doc') docs.push(f);
    else await alertDlg(`${f.name}: ${t('bad_file')}`);
  }
  if (docs.length) await importFiles(docs, got => { if (got.length) { const to = got.every(d => d.type === 'order') ? '#/orders' : got.every(d => d.type === 'count') ? '#/counts' : '#/files'; if (location.hash === to) dispatchEvent(new Event('sc-rerender')); else location.hash = to; } });
}
