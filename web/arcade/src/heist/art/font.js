// Night Shift, a small alphabet drawn for this game: capitals seven pixels tall,
// every letter as wide as it needs to be. Each letter is a list of columns, two
// base-32 digits a column, lowest bit at the top.
const DATA = '01u29251u 1023v 2322h2926 32129291m 40o0k0i3v 51725251p 61u29291g 701310p07 81m29291m 90629291u A3u09093u B3v29291m C1u212112 D3v21211u E3v2921 F3v0901 G1u21293q H3v08083v I213v21 J10201v K3v080k33 L3v2020 M3v020c023v N3v060o3v O1u21211u P3v090906 Q1u21313u R3v090p36 S2629291h T013v01 U1v20201v V0v30300v W3v100o103v X330s0s33 Y073o07 Z3h292523 a102k2k3o b3v24241o c1o2424 d1o24243v e1o2k2k2o f3u0505 g1oa4a47s h3v04043o i3t j807t k3v0g1824 l1v20 m3s043s043o n3s04043o o1o24241o pfs24241o q1o2424fs r3s0804 s282k2k14 t1v2424 u1s20203s v1s201s w1s201s201s x3c0g3c y1sa0a07s z342k2k2c .40 ,4020 !2v ?012p0906 \'03 :14 -0g0g0g /300s03 (1u21 )211u *0a040a +080s08 "030003 %310o0c23 &1i2d2l122g';
const GLYPH = new Map(DATA.split(' ').map((q) => [q[0], q.slice(1).match(/../g).map((v) => parseInt(v, 32))]));
const columns = (ch) => GLYPH.get(ch) || GLYPH.get(ch.toUpperCase()) || (ch === ' ' ? null : GLYPH.get('?'));

export const LINE = 11; // from one baseline to the next
export function widthOf(text) { let w = 0; for (const ch of text) { const q = columns(ch); w += (q ? q.length : 2) + 1; } return Math.max(0, w - 1); }
// Writes text at x, y (top of a capital) in the current fill colour; answers where it ended.
export function write(g, text, x, y) {
  for (const ch of text) {
    const q = columns(ch); if (q) for (let i = 0; i < q.length; i++) for (let v = q[i], j = 0; v; ) { if (!(v & 1)) { v >>= 1; j++; continue; } let n = 0; while (v & 1) { v >>= 1; n++; } g.fillRect(x + i, y + j, 1, n); j += n; }
    x += (q ? q.length : 2) + 1;
  }
  return x;
}
// Breaks a sentence into lines of about the same length, none wider than most.
export function wrap(text, most) {
  const words = text.split(' '), pour = (max) => { const out = []; let line = ''; for (const w of words) { const next = line ? `${line} ${w}` : w; if (line && widthOf(next) > max) { out.push(line); line = w; } else line = next; } out.push(line); return out; };
  const n = pour(most).length; let max = most; while (max > 24 && pour(max - 4).length === n) max -= 4; return pour(max);
}
