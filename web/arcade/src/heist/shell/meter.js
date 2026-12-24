// How smooth is it? Add &fps=1 to the address. The numbers cover the last ten
// seconds and also stand in ghostline.frames, for checks in a real browser.
const KEEP = 600;
const clock = () => globalThis.performance?.now?.() ?? Date.now();
export class Meter {
  constructor(page, put) {
    this.gap = []; this.work = []; this.at = 0; this.put = put; const draw = page.frame.bind(page); let last = 0;
    page.frame = (now) => {
      const t = clock(); draw(now); const w = clock() - t;
      if (last && now > last && now - last < 1000) { this.gap.push(now - last); this.work.push(w); if (this.gap.length > KEEP) { this.gap.shift(); this.work.shift(); } }
      last = now; if (++this.at % 30 === 0) this.put(this.words(this.read(page)));
    };
  }
  clear() { this.gap.length = this.work.length = 0; }
  read(page) {
    const part = (l) => { const s = [...l].sort((a, b) => a - b), q = (k) => +(s[Math.min(s.length - 1, Math.floor(s.length * k))] || 0).toFixed(1); return { median: q(0.5), p95: q(0.95), p99: q(0.99), worst: q(1) }; };
    const sum = this.gap.reduce((a, b) => a + b, 0); // work is our own script's time; gap also holds what the browser does after it
    return { frames: this.gap.length, fps: +(1000 * this.gap.length / (sum || 1)).toFixed(1), gap: part(this.gap), work: part(this.work), late: this.gap.filter((g) => g > 25).length, size: [page.canvas.width, page.canvas.height], quality: page.quality, screen: page.app.screen };
  }
  words(r) { return `${r.fps} fps over ${r.frames} frames, ${r.late} late\ngap ms   ${r.gap.median} / ${r.gap.p95} / ${r.gap.p99} / ${r.gap.worst}\nscript ms ${r.work.median} / ${r.work.p95} / ${r.work.p99} / ${r.work.worst}\n(median / 95% / 99% / worst)  ${r.size.join('x')}  ${r.screen}`; }
}
