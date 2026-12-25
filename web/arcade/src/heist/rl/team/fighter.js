// A sparring partner for the runner: the plain explorer (explorer.js) with a
// fighter's hands. It plays by the same senses and nothing else, so whatever it
// does can be shown to the trained runner. It finds its way like the explorer,
// and when somebody comes for it:
//
//   - it meets a swing with a shove just before it lands, and rolls through
//     whatever cannot be met: a lunge, a dog, a dart;
//   - somebody who lost their balance is put on the floor, and whoever lies
//     there is put to sleep while they do;
//   - with two or more of them on it, it lets off its pulse, or smoke once it is
//     hurt, and it drops glue for whoever runs behind it;
//   - in a locker it stays until it is well again and nobody is looking for it, and
//     when a guard has the handle it pushes past them in the moment the door gives;
//   - it takes the baton or the stun gun off whoever it put to sleep, if its own
//     hands are empty.
//
// Nothing in here looks at the building or at the guards' heads.
//
// With `quiet` (shade.js) it has manners as well, for as long as nobody is after it.
import { Exact } from '../../level/exact.js';
import * as V from '../adapter.js';
import { HANDS } from '../env.js';
import { explorer } from './explorer.js';
import { MOVES, SENSES, VIEW, senseSlot } from './sense.js';

const F = Object.fromEntries(SENSES.map((l) => [l.name, l])), at = (field, column) => senseSlot(field, column) - F[field].at;
const P = Object.fromEntries(Object.entries({ x: 'dx', y: 'dy', blow: 'about to strike', soon: 'seconds until the blow', far: 'how far it reaches', swing: 'blow is a swing', dart: 'blow is a dart', hound: 'is hound', drone: 'is drone', staff: 'is staff', hunts: 'mood hunting', out: 'mood out', open: 'off balance', floor: 'on the floor' }).map(([k, c]) => [k, at('people', c)]));
const S = { hidden: senseSlot('self', 'hidden'), duct: senseSlot('self', 'crawling through a duct'), haul: senseSlot('self', 'dragging someone'), reel: senseSlot('self', 'reeling from a hit'), roll: senseSlot('self', 'can dash'), energy: senseSlot('self', 'energy'), health: senseSlot('self', 'health'), opened: senseSlot('self', 'my locker is being opened'), blow: senseSlot('self', 'my own blow, how far along'), patches: senseSlot('self', 'takedowns left /3'), pulse: senseSlot('self', 'pulse left /3'), smoke: senseSlot('self', 'smoke left /3'), glue: senseSlot('self', 'glue left /3'), baton: senseSlot('self', 'in my hand: baton'), stun: senseSlot('self', 'in my hand: stun'),
  down: senseSlot('hands', 'button still down'), knock: senseSlot('hands', 'interact would: takedown'), lift: senseSlot('hands', 'interact would: pocket'), wall: F.walls.at, dart: F.darts.at, passes: at('darts', 'seconds until it passes me') };
const ACT = Object.fromEntries(HANDS.map((h, i) => [h, i])), ROLL = 2;
const DART = 430, RUSH = 440; // units a second, a dart and somebody who throws himself at you
const toward = (x, y) => { let best = 0, bd = -Infinity; for (let m = 1; m < 9; m++) { const d = MOVES[m][0] * x + MOVES[m][1] * y; if (d > bd) { bd = d; best = m; } } return best; };

export const HABITS = Object.freeze({ meet: [0.05, 0.26], through: 0.1, reach: 54, chase: 120, heal: 0.7 });
export function fighter(habits = HABITS, quiet = null) {
  const H = { ...HABITS, ...habits };
  return (seed, o) => {
    const still = quiet && quiet(seed, o), nav = explorer(false, still && still.make)(seed, o); let did = 0, hot = 0, inside = 0, about = 1;
    const room = (m, need) => o[S.wall + ((m - 1) * 4) * F.walls.cols] * VIEW > need;
    const people = () => { const out = []; for (let i = 0; i < F.people.rows; i++) { const k = F.people.at + i * F.people.cols; if (!o[k]) break; if (o[k + P.staff] || (o[k + P.out] && !o[k + P.floor])) continue; const x = o[k + P.x] * VIEW, y = o[k + P.y] * VIEW; out.push({ k, x, y, d: Exact.hypot(x, y), man: !o[k + P.hound] && !o[k + P.drone], open: o[k + P.open] > 0, floor: o[k + P.floor] > 0, hunts: o[k + P.hunts] > 0, blow: o[k + P.blow] > 0, soon: o[k + P.soon], far: o[k + P.far] * 300, swing: o[k + P.swing] > 0, dart: o[k + P.dart] > 0 }); } return out; };
    // the way to roll: past them if there is room, or else across
    const past = (x, y) => { let best = 0, bs = -Infinity; const d = Exact.hypot(x, y) || 1; for (let m = 1; m < 9; m++) { if (!room(m, 60)) continue; const on = (MOVES[m][0] * x + MOVES[m][1] * y) / d, s = on > 0.9 ? 0.8 : on > 0.5 ? 1 : on > -0.3 ? 0.6 : 0.2; if (s > bs) { bs = s; best = m; } } return best || toward(-y, x); };
    const wits = (go) => {
      if (o[S.duct] || o[S.haul]) return go; const near = people(), hunters = near.filter((q) => q.hunts || q.blow), hurt = o[S.health] < H.heal;
      hot = hunters.length ? 40 : Math.max(0, hot - 1);
      if (o[S.hidden]) { inside++; const quietly = still && still.lurk(), stay = !o[S.opened] && inside < 600 && (hurt || hot > 0 || quietly); return stay ? [0, 0, 0] : [0, 0, o[S.down] ? 0 : 1]; } inside = 0;
      // their weapon, or what is in their pocket: a moment's work, and nothing for it while somebody is about to be here
      if (o[S.lift] && !o[S.baton] && !o[S.stun] && !hunters.some((q) => !q.floor && q.d < 170)) { about = 1; return [0, 0, ACT.interact]; }
      if (still && !hot) { const a = still.calm(go, nav); about = a[2] > 1 ? 1 : 2; return a; }
      // what is on its way to me, and when does it arrive?
      let first = null, soon = 9; for (const q of near) if (q.blow && q.d < q.far + 30) { const t = q.soon + (q.swing ? 0 : q.dart ? q.d / DART : Math.max(0, q.d - 24) / RUSH); if (t < soon) { soon = t; first = q; } }
      if (o[S.dart] && o[S.passes] > -0.02 && o[S.passes] < soon) { soon = o[S.passes]; first = { x: o[S.dart + 1], y: o[S.dart + 2], flying: true }; }
      const free = o[S.blow] === 0 || o[S.blow] > 0.7, strong = o[S.energy] >= (o[S.baton] ? 0.13 : 0.17);
      if (first && !first.flying && free && strong && !o[S.reel] && first.man && first.d < H.reach && (first.dart ? first.soon > 0.08 : first.swing || o[S.baton]) && (first.dart || (soon > H.meet[0] && soon < H.meet[1]))) return [toward(first.x, first.y), 0, ACT.strike];
      if (first && soon < H.through && o[S.roll]) return [past(first.x, first.y), ROLL, 0];
      if (first && soon < 0.3 && first.man && first.swing) return [toward(first.x, first.y), 0, 0];
      if (o[S.knock] && !o[S.down]) return [0, 0, ACT.interact];
      // somebody to finish: whoever lies there, or cannot stand straight
      const alone = hunters.filter((q) => !q.open && !q.floor && q.d < 90).length < 2;
      for (const q of near) if (q.man && q.floor && q.d < H.chase && o[S.patches] && alone) return [q.d > 20 ? toward(q.x, q.y) : 0, 0, 0];
      for (const q of near) if (q.man && q.open && !q.floor && q.d < H.chase) return q.d < H.reach && free && strong ? [toward(q.x, q.y), 0, ACT.strike] : [toward(q.x, q.y), 0, 0];
      if (o[S.blow] === 0 && did) {
        const round = hunters.filter((q) => q.d < 105).length, crew = hunters.filter((q) => q.d < 105 && !q.open && !q.floor).length;
        if (o[S.pulse] && round > 1 && crew > 1) return [go[0], 0, ACT.pulse];
        if (o[S.glue] && hunters.some((q) => q.man && !q.open && !q.floor && q.d > 45 && q.d < 150 && (q.x * MOVES[did][0] + q.y * MOVES[did][1]) < -0.7 * q.d)) return [did, 0, ACT.glue];
        if (still && !hunters.length && hot < 34) { const a = still.lose(go); if (a) return a; }
        if (o[S.smoke] && hurt && hunters.filter((q) => q.d < 160).length > 1) return [go[0], 0, ACT.smoke];
      }
      if (o[S.stun] && free) for (const q of hunters) if (q.man && q.d > 45 && q.d < 190) return [toward(q.x, q.y), 0, ACT.strike];
      return go;
    };
    // `real`: the move that was really made since the last call, for when somebody else plays
    const act = (real = did) => { did = real; about = 1; const go = nav(did, hot > 0), a = wits(go); act.pressing = about > 1 ? 2 : a !== go ? 1 : 0; did = a[0]; return a; };
    act.pressing = 0; act.heading = nav.heading; return act;
    // pressing: what it said last is 1 about somebody who is after it, or a tool; 2 about the way, but its pace and its hands say how to stay unseen; 0 about the way alone
  };
}
