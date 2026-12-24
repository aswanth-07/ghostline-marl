// Who goes where. Every blank room gets a use that fits its size, its windows
// and how deep it lies, with neighbours that belong together: the kitchen by
// the canteen, the plant room by the servers.
import { Exact } from './exact.js';
import { ROOMS } from './catalog.js';
import { dist } from './geom.js';

const FIT = (p, use) => {
  const k = ROOMS[use], a = p.area;
  let s = 0;
  if (a < k.area[0]) s -= 5 * Exact.log(k.area[0] / a) + 0.4;
  if (a > k.area[1]) s -= 4 * Exact.log(a / k.area[1]) + 0.4;
  s -= [0, 1.6, 4.5][Math.abs(k.access - p.level)];
  s += k.day * (p.day > 60 ? 0.6 : -0.9);
  return s;
};
const linked = (p, use) => [...p.links.keys()].some((q) => q.use === use);

// How deep each room lies between the front door (0) and the vault (1).
export function depths(plan, front, vault) {
  const from = (s) => {
    const best = new Map([[s, 0]]), open = [s];
    while (open.length) {
      open.sort((p, q) => best.get(p) - best.get(q));
      const v = open.shift();
      for (const u of v.links.keys()) {
        if (u.role === 'void') continue;
        const l = best.get(v) + dist(v.hub, u.hub) + (u.role === 'hall' ? 0 : 160);
        if (l < (best.get(u) ?? Infinity) - 1e-6) { best.set(u, l); if (!open.includes(u)) open.push(u); }
      }
    }
    return best;
  };
  const a = from(front), b = from(vault), open = 0.42 - 0.14 * plan.t, tight = 0.74 - 0.16 * plan.t;
  for (const p of plan.rooms) {
    const u = a.get(p) ?? 1e4, v = b.get(p) ?? 1e4;
    p.deep = u / (u + v + 1);
    p.level = p.access ?? (p.deep < open ? 0 : p.deep < tight ? 1 : 2);
  }
}

export function programme(plan, list) {
  const r = plan.r.fork('programme'), blank = plan.rooms.filter((p) => !p.use), count = {};
  for (const p of plan.rooms) if (p.use) count[p.use] = (count[p.use] || 0) + 1;
  const give = (p, use) => { p.use = use; count[use] = (count[use] || 0) + 1; blank.splice(blank.indexOf(p), 1); };
  const best = (use, bonus = () => 0) => {
    let top = null, ts = -Infinity;
    for (const p of blank) { const s = FIT(p, use) + bonus(p) + r() * 0.8; if (s > ts) { ts = s; top = p; } }
    return ts > -2.6 ? top : null;
  };
  const near = (use) => (p) => (linked(p, use) ? 3 : 0);
  for (const [use, partner] of list.must) {
    if (count[use] || !blank.length) continue;
    const p = best(use);
    if (!p) continue;
    give(p, use);
    if (partner && !count[partner] && blank.length) { const q = best(partner, near(use)); if (q && linked(q, use)) give(q, partner); }
  }
  blank.sort((p, q) => q.area - p.area || p.id - q.id);
  for (const p of blank.slice()) {
    let top = 'store', ts = -Infinity;
    for (const [use, weight] of Object.entries(list.fill)) {
      const k = ROOMS[use], n = count[use] || 0;
      if (k.limit && n >= k.limit) continue;
      const s = FIT(p, use) + Exact.log(weight) - n * (k.repeat ? 0.35 : 1.3) + (k.near.some((q) => linked(p, q)) ? 1.2 : 0) - (linked(p, use) && !k.repeat ? 1 : 0) + r() * 1.5;
      if (s > ts) { ts = s; top = use; }
    }
    give(p, top);
  }
  const used = {};
  for (const p of plan.rooms) {
    const own = (plan.names && plan.names[p.use]) || ROOMS[p.use].names;
    const u = used[p.use] ||= { n: 0, turn: r.int(own.length) }, n = u.n++;
    p.name ||= own[(n + u.turn) % own.length] + (n < own.length ? '' : ` ${Math.floor(n / own.length) + 1}`);
  }
}
