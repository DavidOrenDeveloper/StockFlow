// "Install as app". The browser hands over its install permission in an event (caught in index.html, because it can come before the app has loaded).
import { S } from '../store.js';
import { t } from '../i18n.js';
import { esc, toast } from '../util.js';
import { ic } from '../icons.js';
import { openModal, alertDlg } from '../modal.js';
const L = (he, en) => (S.cfg.lang === 'he' ? he : en);

async function ask() {   // must run straight from a tap
  const ev = window.__pwaInstall; if (!ev) return; window.__pwaInstall = null;
  try { await ev.prompt(); await ev.userChoice; } catch (e) { /* closed */ }
  window.dispatchEvent(new Event('sc-install'));
}
export async function installApp() {
  if (matchMedia('(display-mode: standalone)').matches || navigator.standalone) return toast(L('האפליקציה כבר מותקנת במכשיר הזה', 'The app is already installed on this device'));
  if (window.__pwaInstall) return ask();
  const ua = navigator.userAgent, android = /Android/i.test(ua);
  if (/iPhone|iPad|iPod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)) return alertDlg(L('באייפון: פתח את הקישור ב-Safari, לחץ על כפתור השיתוף (ריבוע עם חץ) ובחר "הוסף למסך הבית".', 'iPhone: open the link in Safari, tap the Share button (square with an arrow) and choose "Add to Home Screen".'));
  let have = []; try { have = await navigator.getInstalledRelatedApps?.() || []; } catch (e) { /* not supported */ }
  if (have.length) return alertDlg(L('האפליקציה כבר מותקנת במכשיר הזה. חפש את "ספירת מלאי" במסך הבית או ברשימת האפליקציות.', 'The app is already installed on this device. Look for its icon on the home screen or in the app list.'));
  const chrome = /Chrome\/\d/.test(ua) && !/SamsungBrowser|OPR\/|EdgA?\/|YaBrowser|MiuiBrowser|HuaweiBrowser|DuckDuckGo|; wv\)|FBAN|FBAV|Instagram/i.test(ua), toChrome = android && !chrome;
  const m = openModal({ title: L('התקנה כאפליקציה', 'Install as app'), onClose: () => window.removeEventListener('sc-install', upd),
    content: `<p class="msg" data-st></p>${toChrome ? `<p class="hint">${esc(L('הדפדפן הזה לא תמיד מאפשר התקנה. אפשר לפתוח ב-Chrome ולהתקין משם. הנתונים נשמרים בכל דפדפן בנפרד: אם כבר יש כאן ספירות או שינויים, עשה קודם גיבוי מלא ושחזר אותו ב-Chrome.', 'This browser does not always allow installing. You can open the app in Chrome and install from there. Each browser keeps its own data: if you already have counts or changes here, make a full backup first and restore it in Chrome.'))}</p>` : ''}
      <p class="hint">${esc(L('אפשר גם ידנית: בתפריט הדפדפן (⋮) בחר "הוספה למסך הבית" או "התקנת אפליקציה".', 'You can also do it by hand: in the browser menu (⋮) choose "Add to Home screen" or "Install app".'))}</p>`,
    actions: `${toChrome ? `<a class="btn" href="intent://${esc(location.host + location.pathname)}#Intent;scheme=https;package=com.android.chrome;end">${esc(L('פתח ב-Chrome', 'Open in Chrome'))}</a>` : ''}<span class="grow"></span><button class="btn primary" type="button" data-go>${ic('download', 18)} ${esc(L('התקן', 'Install'))}</button>` });
  function upd() {
    const ok = !!window.__pwaInstall; m.$('[data-go]').disabled = !ok;
    m.$('[data-st]').textContent = ok ? L('מוכן. לחץ על "התקן".', 'Ready. Tap "Install".') : L('ממתין לאישור הדפדפן. בפעם הראשונה זה לוקח עד כ-30 שניות של שימוש. השאר את החלון פתוח, והכפתור "התקן" יופעל לבד.', 'Waiting for the browser. The first time this takes up to about 30 seconds of use. Keep this window open and the "Install" button turns on by itself.');
  }
  window.addEventListener('sc-install', upd); upd();
  m.$('[data-go]').onclick = () => { ask(); m.close(); };
}
