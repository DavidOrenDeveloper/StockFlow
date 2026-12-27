// Rebuilds data/vindex.json + data/vindex.bin (vectors of all built-in item photos for "find by photo"). Run after adding / replacing files in data/img.
// Needs Playwright + a static server of this folder:  node tools/build-vision-index.mjs http://localhost:8123/
// Skipping this is safe: photos that are missing from the index are computed on each device.
import fs from 'node:fs'; import { createRequire } from 'node:module';
const { chromium } = createRequire(process.env.PW_DIR || import.meta.url)('playwright'), url = process.argv[2] || 'http://localhost:8123/';
const b = await chromium.launch(), p = await b.newPage(); await p.goto(url); await p.waitForSelector('nav.nav', { timeout: 60000 });
const { keys, bin } = await p.evaluate(async () => {
  const { S } = await import('./js/store.js'), db = await import('./js/db.js'), v = await import('./js/vision.js');
  const own = new Map((await db.getAll('images')).map(r => [r.id, r.blob])), todo = new Map();
  for (const it of S.items) { if (it.imgId && own.has(it.imgId)) todo.set(`${it.imgId}:${own.get(it.imgId).size}`, own.get(it.imgId)); else if (it.imgUrl && !it.imgUrl.includes('/g_')) todo.set(it.imgUrl, null); }
  const keys = [], out = [];
  for (const [k, blob] of todo) { out.push(...await v.embedCatalogPhoto(blob || await (await fetch(k)).blob())); keys.push(k); }
  return { keys, bin: out };
});
fs.writeFileSync('data/vindex.json', JSON.stringify({ dim: bin.length / keys.length / 4, keys })); fs.writeFileSync('data/vindex.bin', Buffer.from(Int8Array.from(bin).buffer));
console.log(keys.length, 'photos', bin.length, 'bytes'); await b.close();
