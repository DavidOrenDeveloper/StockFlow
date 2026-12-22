// Photo recognition engine (runs off the main thread). Classic worker: loads the runtime + model from vision/ (kept in the device cache) and turns pictures into vectors.
/* global ort, importScripts */
let sess = null;
const gunzip = async url => { const r = await fetch(url); if (!r.ok) throw new Error('download ' + r.status); return new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer(); };
const init = base => (sess ||= (async () => {
  importScripts(base + 'vision/ort.wasm.min.js');
  const [wasm, model] = await Promise.all([gunzip(base + 'vision/runtime.bin'), gunzip(base + 'vision/model.bin')]);
  ort.env.wasm.numThreads = 1; ort.env.wasm.proxy = false;
  ort.env.wasm.wasmPaths = { 'ort-wasm-simd.wasm': URL.createObjectURL(new Blob([wasm], { type: 'application/wasm' })) };
  return ort.InferenceSession.create(new Uint8Array(model), { executionProviders: ['wasm'] });
})().catch(e => { sess = null; throw e; }));
self.onmessage = async ({ data: { id, base, px, n, size } }) => {
  try {
    const s = await init(base); if (!n) { self.postMessage({ id, ok: true }); return; }
    const out = await s.run({ x: new ort.Tensor('float32', px, [n, 3, size, size]) });
    self.postMessage({ id, ok: true, v: new Float32Array(out.v.data) });
  } catch (e) { self.postMessage({ id, ok: false, err: String((e && e.message) || e) }); }
};
