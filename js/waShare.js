// WhatsApp-friendly sharing: the order/count is drawn as PNG picture(s) (photo + name + SKU + qty) that open instantly
// inside WhatsApp on any phone, plus a plain-text version via wa.me. No server involved.
import { S, nm, siteOf } from './store.js';
import { t, dir } from './i18n.js';
import { docLines, docTitle, toDataUrl } from './exporter.js';
import { fmtQty, fmtDate, safeName, download, shareOrDownload, isGenImg } from './util.js';

const W = 1000, ROW = 104, HEAD = 190, PER = 13;
const loadImg = async src => { if (!src) return null; try { const u = await toDataUrl(src); return await new Promise(r => { const i = new Image(); i.onload = () => r(i); i.onerror = () => r(null); i.src = u; }); } catch (e) { return null; } };
// shrink to fit one line, then (for long codes) wrap onto two lines — never cut with "…"
const fitFont = (g, s, max, sizes, face, bold = 'bold') => { for (const z of sizes) { g.font = `${bold} ${z}px ${face}`; if (g.measureText(s).width <= max) return z; } return 0; };
function drawCode(g, s, x, y, max) {
  const z = fitFont(g, s, max, [28, 24, 21, 18, 16, 14, 12], 'monospace');
  if (z) { g.fillText(s, x, y); return; }
  g.font = 'bold 14px monospace'; const h = Math.ceil(s.length / 2); g.fillText(s.slice(0, h), x, y - 11); g.fillText(s.slice(h), x, y + 11);
}
const fit = (ctx, s, max) => { s = String(s ?? ''); if (ctx.measureText(s).width <= max) return s; while (s.length > 1 && ctx.measureText(s + '…').width > max) s = s.slice(0, -1); return s + '…'; };

export async function docImages(d, o = {}) {
  const lines = docLines(d, o);
  const rtl = dir() === 'rtl', pages = Math.max(1, Math.ceil(lines.length / PER)), blobs = [];
  const imgs = await Promise.all(lines.map(l => loadImg(l.img)));
  const X = (x, w = 0) => rtl ? W - x - w : x;            // mirror helper
  for (let p = 0; p < pages; p++) {
    const part = lines.slice(p * PER, (p + 1) * PER), H = HEAD + part.length * ROW + 50;
    const c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, W, H); g.direction = rtl ? 'rtl' : 'ltr';
    g.fillStyle = '#1f5fbf'; g.fillRect(0, 0, W, 120);
    g.fillStyle = '#fff'; g.font = 'bold 40px Arial'; g.textAlign = rtl ? 'right' : 'left'; g.textBaseline = 'middle';
    g.fillText(fit(g, docTitle(d), W - 60), rtl ? W - 30 : 30, 48);
    g.font = '28px Arial'; g.fillText(fit(g, [d.worker, pages > 1 ? `${p + 1}/${pages}` : ''].filter(Boolean).join(' · '), W - 60), rtl ? W - 30 : 30, 92);
    g.fillStyle = '#52607a'; g.font = '24px Arial';
    const hdr = [[t('image'), 30, 100, 'c'], [t('name_he'), 140, 470, 'l'], [t('sku'), 620, 200, 'l'], [t('qty_order'), 830, 140, 'c']];
    hdr.forEach(([txt, x, w, a]) => { g.textAlign = a === 'c' ? 'center' : (rtl ? 'right' : 'left'); g.fillText(txt, a === 'c' ? X(x, w) + w / 2 : (rtl ? X(x, w) + w : X(x, w)), 152); });
    part.forEach((l, i) => {
      const y = HEAD + i * ROW; g.fillStyle = i % 2 ? '#f5f8fc' : '#fff'; g.fillRect(0, y, W, ROW);
      g.strokeStyle = '#dde4ef'; g.beginPath(); g.moveTo(0, y + ROW); g.lineTo(W, y + ROW); g.stroke();
      const im = imgs[p * PER + i];
      if (im) { const s = Math.min(84 / im.width, 84 / im.height); g.drawImage(im, X(34, 84) + (84 - im.width * s) / 2, y + 10 + (84 - im.height * s) / 2, im.width * s, im.height * s); if (isGenImg(l.img)) { g.fillStyle = '#fff3d6'; g.fillRect(X(30, 92), y + 78, 92, 22); g.fillStyle = '#7a4b00'; g.font = 'bold 17px Arial'; g.textAlign = 'center'; g.fillText(t('gen'), X(30, 92) + 46, y + 90); } }
      g.textAlign = rtl ? 'right' : 'left'; g.fillStyle = '#16202e'; g.font = 'bold 30px Arial';
      const tx = rtl ? X(140, 470) + 470 : X(140, 470);
      { const nmx = nm({ he: l.he, en: l.en, tr: l.tr }); const z = fitFont(g, nmx, 460, [30, 26, 22], 'Arial'); g.fillText(z ? nmx : fit(g, nmx, 460), tx, y + 38); }
      g.font = '22px Arial'; g.fillStyle = '#64748b'; const sec = S.cfg.lang === 'he' ? [o.en && l.en, o.tr && l.tr] : [l.he]; g.fillText(fit(g, [...sec, l.unit, l.note].filter(Boolean).join(' · '), 460), tx, y + 76);
      g.font = 'bold 28px monospace'; g.fillStyle = '#16202e'; g.textAlign = rtl ? 'right' : 'left'; if (l.sku) { g.font = '20px Arial'; g.fillStyle = '#64748b'; g.fillText(t('sku'), rtl ? X(620, 200) + 200 : X(620, 200), y + ROW / 2 - 24); g.font = 'bold 28px monospace'; g.fillStyle = '#16202e'; } drawCode(g, l.sku || '—', rtl ? X(620, 200) + 200 : X(620, 200), y + ROW / 2 + (l.sku ? 12 : 0), 200);
      g.textAlign = 'center'; g.fillStyle = '#1f5fbf'; g.font = 'bold 44px Arial'; g.fillText(l.qty == null ? '—' : fmtQty(l.qty), X(830, 140) + 70, y + ROW / 2);
    });
    g.fillStyle = '#8a97ad'; g.font = '20px Arial'; g.textAlign = 'center'; g.fillText(`${fmtDate(d.date, 'en')} · ${nm(siteOf(d.site), 'he')}`, W / 2, H - 22);
    blobs.push(await new Promise(r => c.toBlob(r, 'image/png')));
  }
  return blobs;
}
export async function shareImages(d, o) {
  const blobs = await docImages(d, o), base = `${d.type}_${safeName(nm(siteOf(d.site), 'he'))}_${d.date}`;
  const files = blobs.map((b, i) => new File([b], `${base}${blobs.length > 1 ? '_' + (i + 1) : ''}.png`, { type: 'image/png' }));
  try { if (navigator.canShare && navigator.canShare({ files })) { await navigator.share({ files, title: docTitle(d) }); return 'shared'; } } catch (e) { if (e.name === 'AbortError') return 'cancel'; }
  files.forEach(f => download(f, f.name)); return 'downloaded';
}
export function waText(d, o = {}) {
  const lines = docLines(d, o), he = S.cfg.lang === 'he';
  return `*${docTitle(d)}*${d.worker ? '\n' + d.worker : ''}\n\n` + lines.map(l => `• ${nm({ he: l.he, en: l.en, tr: l.tr })}${he && o.en && l.en ? ' / ' + l.en : ''}${he && o.tr && l.tr ? ' / ' + l.tr : ''}${l.sku ? ' | ' + t('sku') + ' ' + l.sku : ''} — *${l.qty == null ? '—' : fmtQty(l.qty)}* ${l.unit}${l.note ? ' (' + l.note + ')' : ''}`).join('\n');
}
export const openWhatsApp = text => window.open('https://wa.me/?text=' + encodeURIComponent(text.slice(0, 3800)), '_blank');

// A real PDF file (one page per picture of the list) so it can be attached through the phone share menu (Gmail, Outlook, WhatsApp…). No library needed.
async function pdfFromImages(blobs) {
  const pages = [];
  for (const b of blobs) {
    const bm = await createImageBitmap(b), c = document.createElement('canvas'); c.width = bm.width; c.height = bm.height;
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(bm, 0, 0);
    const jb = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.9)); pages.push({ w: c.width, h: c.height, jpg: new Uint8Array(await jb.arrayBuffer()) });
  }
  const enc = new TextEncoder(), parts = [], offs = []; let len = 0;
  const push = x => { const u = typeof x === 'string' ? enc.encode(x) : x; parts.push(u); len += u.length; };
  const obj = (n, body) => { offs[n] = len; push(`${n} 0 obj\n${body}\nendobj\n`); };
  push('%PDF-1.4\n');
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
  obj(2, `<< /Type /Pages /Kids [${pages.map((_, i) => `${3 + i * 3} 0 R`).join(' ')}] /Count ${pages.length} >>`);
  pages.forEach((p, i) => {
    const n = 3 + i * 3, pw = 595, ph = Math.round(p.h * pw / p.w * 100) / 100, cs = `q ${pw} 0 0 ${ph} 0 0 cm /Im0 Do Q`;
    obj(n, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pw} ${ph}] /Resources << /XObject << /Im0 ${n + 2} 0 R >> >> /Contents ${n + 1} 0 R >>`);
    obj(n + 1, `<< /Length ${cs.length} >>\nstream\n${cs}\nendstream`);
    offs[n + 2] = len; push(`${n + 2} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${p.w} /Height ${p.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpg.length} >>\nstream\n`); push(p.jpg); push('\nendstream\nendobj\n');
  });
  const size = 3 + pages.length * 3, xref = len; let x = `xref\n0 ${size}\n0000000000 65535 f \n`;
  for (let n = 1; n < size; n++) x += String(offs[n]).padStart(10, '0') + ' 00000 n \n';
  push(x + `trailer\n<< /Size ${size} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`);
  return new Blob(parts, { type: 'application/pdf' });
}
export async function sharePdf(d, o) {
  const pdf = await pdfFromImages(await docImages(d, o));
  return shareOrDownload(pdf, `${d.type}_${safeName(nm(siteOf(d.site), 'he'))}_${d.date}.pdf`, docTitle(d));
}
