// High-DPI native viewport canvas: renders crisp architectural visuals,
// smooth analytic visibility cones, and cleaned 3/4 sprites at full Retina
// resolution with zero blocky 360p pixel mud.

export class Screen {
  constructor(canvas, crt) {
    this.canvas = canvas;
    this.crt = crt;
    this.ctx = canvas.getContext('2d', { alpha: false });
    this.width = 1280;
    this.height = 720;
    this.dpr = 1;
    this.scale = 1;
    this.listeners = [];
    const resize = () => this.resize();
    window.addEventListener('resize', resize);
    window.addEventListener('orientationchange', () => setTimeout(resize, 120));
    if (window.visualViewport) window.visualViewport.addEventListener('resize', resize);
    this.resize();
  }

  onResize(listener) {
    this.listeners.push(listener);
  }

  get portrait() {
    return this.height > this.width * 1.05;
  }

  resize() {
    const dpr = Math.max(1, Math.min(2, window.devicePixelRatio || 1));
    const viewport = window.visualViewport;
    const cssW = Math.max(1, Math.round(viewport ? viewport.width : window.innerWidth));
    const cssH = Math.max(1, Math.round(viewport ? viewport.height : window.innerHeight));
    const backingW = Math.round(cssW * dpr);
    const backingH = Math.round(cssH * dpr);
    const changed = cssW !== this.width || cssH !== this.height || dpr !== this.dpr;
    this.width = cssW;
    this.height = cssH;
    this.dpr = dpr;
    this.scale = dpr;
    if (this.canvas.width !== backingW) this.canvas.width = backingW;
    if (this.canvas.height !== backingH) this.canvas.height = backingH;
    this.canvas.style.width = `${cssW}px`;
    this.canvas.style.height = `${cssH}px`;
    if (this.crt) {
      this.crt.style.width = `${cssW}px`;
      this.crt.style.height = `${cssH}px`;
      this.crt.style.setProperty('--px', '2px');
    }
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (changed) for (const listener of this.listeners) listener(this);
  }

  toGame(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();
    return [clientX - rect.left, clientY - rect.top];
  }

  setCrt(enabled) {
    if (this.crt) this.crt.classList.toggle('on', Boolean(enabled));
  }
}
