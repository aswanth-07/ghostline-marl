// A canvas that draws nothing but counts, so the shell runs anywhere Node does.
export function stubContext(width = 1280, height = 720) {
  const calls = { n: 0, bad: 0 }, gradient = { addColorStop() {} }, canvas = { width, height };
  const props = { canvas, measureText: (s) => ({ width: String(s).length * 6 }), createLinearGradient: () => gradient, createRadialGradient: () => gradient, createPattern: () => ({ setTransform() {} }), createConicGradient: () => gradient,
    getImageData: (x, y, w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }), createImageData: (w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }), getTransform: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }) };
  const ctx = new Proxy(props, { get(t, k) { if (k in t) return t[k]; return (...a) => { calls.n++; for (const v of a) if (typeof v === 'number' && !Number.isFinite(v)) calls.bad++; }; }, set(t, k, v) { t[k] = v; return true; } });
  return { ctx, calls, canvas };
}
globalThis.document ??= { createElement: () => { const s = stubContext(1, 1); s.canvas.getContext = () => s.ctx; return s.canvas; } };
globalThis.OffscreenCanvas ??= class { constructor(w, h) { const s = stubContext(w, h); s.canvas.getContext = () => s.ctx; return s.canvas; } };
export const memory = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)) }; };
