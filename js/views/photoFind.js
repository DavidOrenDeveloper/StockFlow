// Camera screen for "find by photo". Returns the picture to the caller; recognition itself is in vision.js.
import { S } from '../store.js';
import { openModal } from '../modal.js';
import { esc, toast } from '../util.js';
import { ic, icCam, icGal } from '../icons.js';

/** onShot({ canvas, whole }) after a picture was taken / chosen; onType() when the user prefers to type */
export function photoFind({ onShot, onType }) {
  const L = (he, en) => (S.cfg.lang === 'he' ? he : en); let stream = null, closed = false;
  const m = openModal({ title: L('חיפוש לפי צילום', 'Find by photo'), cls: 'cam', wide: true, onClose: () => { closed = true; stop(); },
    content: `<div class="camw"><video playsinline muted autoplay></video><i class="camf"></i><p class="cammsg" hidden></p></div><p class="hint camh">${esc(L('מקם את הפריט בתוך המסגרת, שימלא את רובה. רקע נקי ואור טוב משפרים את הזיהוי.', 'Place the item inside the frame so it fills most of it. A plain background and good light help.'))}</p>
      <input type="file" accept="image/*" capture="environment" hidden data-fc><input type="file" accept="image/*" hidden data-fg>`,
    actions: `<button class="btn" type="button" data-gal>${icGal(20)} ${esc(L('גלריה', 'Gallery'))}</button><button class="btn primary camgo" type="button" data-go>${icCam(24)} ${esc(L('צלם', 'Take photo'))}</button><button class="btn" type="button" data-type>${ic('search', 18)} ${esc(L('כתיבה', 'Type'))}</button>` });
  const v = m.$('video'), stop = () => { stream?.getTracks().forEach(t => t.stop()); stream = null; };
  const done = o => { m.close(); onShot(o); };
  const noCam = () => { m.$('.camf').hidden = true; v.hidden = true; const p = m.$('.cammsg'); p.hidden = false; p.textContent = L('אין גישה ישירה למצלמה. לחיצה על "צלם" תפתח את מצלמת המכשיר, או בחר תמונה מהגלריה.', 'No direct camera access. "Take photo" opens the device camera, or choose a picture from the gallery.'); };
  (async () => {
    try {
      const s = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 1280 } } });
      if (closed) { s.getTracks().forEach(t => t.stop()); return; }
      stream = s; v.srcObject = s; await v.play();
    } catch (e) { if (!closed && !stream) noCam(); }
  })();
  const fromFile = async e => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    try {
      const b = await createImageBitmap(f), k = Math.min(1, 1200 / Math.max(b.width, b.height)), c = document.createElement('canvas');
      c.width = Math.round(b.width * k); c.height = Math.round(b.height * k); c.getContext('2d').drawImage(b, 0, 0, c.width, c.height); b.close(); done({ canvas: c, whole: true });
    } catch (err) { toast(L('לא ניתן לקרוא את התמונה', 'Cannot read this picture')); }
  };
  m.$('[data-fc]').onchange = fromFile; m.$('[data-fg]').onchange = fromFile;
  m.$('[data-gal]').onclick = () => m.$('[data-fg]').click();
  m.$('[data-type]').onclick = () => { m.close(); onType(); };
  m.$('[data-go]').onclick = () => {
    if (!stream) { m.$('[data-fc]').click(); return; }
    if (!v.videoWidth) return;
    // exactly what is inside the frame (the video is shown centre-cropped to a square, the frame is 84% of it)
    const s = Math.min(v.videoWidth, v.videoHeight) * .84, c = document.createElement('canvas'); c.width = c.height = Math.round(Math.min(900, s));
    c.getContext('2d').drawImage(v, (v.videoWidth - s) / 2, (v.videoHeight - s) / 2, s, s, 0, 0, c.width, c.height); done({ canvas: c, whole: false });
  };
}
