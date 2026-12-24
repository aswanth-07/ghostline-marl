// A canvas that keeps the rules and draws nothing: enough to run the renderer
// in a plain Node test. It counts calls and refuses numbers that are not finite.
const fail = (name, args) => { throw new Error(`${name} got ${args.map((a) => (typeof a === 'object' ? a?.constructor?.name : a)).join(', ')}`); };
const NUMERIC = ['fillRect', 'clearRect', 'moveTo', 'lineTo', 'translate', 'rect', 'arc', 'ellipse', 'scale', 'rotate', 'setTransform'];
const PLAIN = ['save', 'restore', 'beginPath', 'closePath', 'fill', 'clip', 'stroke', 'resetTransform'];

export const drawn = { calls: 0 };
export function createCanvas(width, height) {
  if (!(width > 0 && height > 0 && Number.isInteger(width) && Number.isInteger(height))) fail('createCanvas', [width, height]);
  const canvas = { width, height, getContext: () => context };
  const context = {
    canvas, fillStyle: '#000', globalAlpha: 1, globalCompositeOperation: 'source-over', imageSmoothingEnabled: true,
    createImageData: (w, h) => { if (!(w > 0 && h > 0)) fail('createImageData', [w, h]); return { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }; },
    getImageData: (x, y, w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }),
    putImageData: (im, ...at) => { drawn.calls++; if (!im?.data || !at.every(Number.isFinite)) fail('putImageData', at); },
    drawImage: (src, ...at) => { drawn.calls++; if (!src?.getContext || !at.every(Number.isFinite)) fail('drawImage', [src, ...at]); },
    createPattern: (src) => { if (!src?.getContext) fail('createPattern', [src]); return { setTransform() {} }; },
    createLinearGradient: () => ({ addColorStop() {} }), createRadialGradient: () => ({ addColorStop() {} }),
  };
  for (const name of NUMERIC) context[name] = (...args) => { drawn.calls++; if (!args.every((a) => Number.isFinite(a) || typeof a === 'boolean')) fail(name, args); };
  for (const name of PLAIN) context[name] = () => { drawn.calls++; };
  return canvas;
}
