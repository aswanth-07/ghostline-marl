// Keyboard, mouse, gamepad and touch, all turned into the one input the
// simulation takes. A tap between two ticks is kept until a tick reads it.

const KEYS = {
  up: ['KeyW', 'ArrowUp'], down: ['KeyS', 'ArrowDown'], left: ['KeyA', 'ArrowLeft'], right: ['KeyD', 'ArrowRight'],
  sneak: ['ShiftLeft', 'ShiftRight', 'ControlLeft', 'KeyC'], dash: ['Space'], interact: ['KeyE', 'Enter'], tool: ['KeyQ'], strike: ['KeyF', 'KeyJ'],
  nextTool: ['KeyX'], map: ['Tab', 'KeyM'], pause: ['Escape', 'KeyP'], restart: ['KeyR'], take: ['KeyT'], speed: ['KeyV'], sight: ['KeyG'],
};
const ACTION = new Map(Object.entries(KEYS).flatMap(([a, codes]) => codes.map((c) => [c, a])));
export const actionOf = (code) => ACTION.get(code) || (/^Digit[1-9]$/.test(code) ? `slot${code.slice(5)}` : null);

// Standard gamepad layout.
const PAD = { 0: 'dash', 1: 'tool', 2: 'interact', 3: 'nextTool', 4: 'sneak', 6: 'sneak', 5: 'strike', 7: 'strike', 8: 'map', 9: 'pause' };
const PAD_MENU = { 0: 'accept', 1: 'back', 12: 'up', 13: 'down', 14: 'left', 15: 'right', 9: 'pause', 3: 'restart' };
const DEAD = 0.22, GENTLE = 0.62; // a gently held stick sneaks
export function stick(x, y, dead = DEAD) {
  const m = Math.hypot(x, y);
  if (m <= dead) return { x: 0, y: 0, m: 0 };
  const k = Math.min(1, (m - dead) / (0.95 - dead));
  return { x: x / m, y: y / m, m: k };
}

export class Input {
  constructor() {
    this.held = new Set(); this.taps = new Set(); this.commands = [];
    this.pad = { move: { x: 0, y: 0, m: 0 }, aim: { x: 0, y: 0, m: 0 }, down: new Set(), menu: new Set(), on: false, repeat: 0 };
    this.touch = { id: null, ox: 0, oy: 0, x: 0, y: 0, move: { x: 0, y: 0, m: 0 }, down: new Map(), on: false };
    this.mouse = null; this.sneakToggle = false; this.sneaking = false; this.device = 'keys'; this.pointed = false;
  }
  clear() {
    this.held.clear(); this.taps.clear(); this.commands.length = 0; this.touch.down.clear(); this.touch.id = null;
    this.touch.move = { x: 0, y: 0, m: 0 }; this.sneaking = false;
  }
  press(action, device, pointed = false) {
    this.device = device;
    if (['dash', 'interact', 'tool', 'strike'].includes(action)) this.taps.add(action); if (action === 'strike') this.pointed = pointed;
    if (action === 'sneak' && this.sneakToggle) this.sneaking = !this.sneaking;
    if (!['up', 'down', 'left', 'right', 'sneak', 'dash', 'interact', 'tool', 'strike'].includes(action)) this.commands.push(action);
  }
  key(code, isDown, repeat = false) {
    const action = actionOf(code);
    if (!action) return false;
    if (!isDown) { this.held.delete(code); return true; }
    if (!repeat) { this.held.add(code); this.press(action, 'keys'); }
    return true;
  }
  isHeld(action) {
    return (KEYS[action] || []).some((c) => this.held.has(c)) || this.pad.down.has(action) || [...this.touch.down.values()].includes(action);
  }
  // pads: navigator.getGamepads(). In menus the pad steers the menu instead, and the steps are returned.
  poll(pads, dt, menu) {
    const p = [...(pads || [])].find((g) => g && g.connected !== false && g.buttons?.length >= 10), steps = [];
    if (!p) { if (this.pad.on) { this.pad.on = false; this.pad.down.clear(); this.pad.menu.clear(); this.pad.move = this.pad.aim = { x: 0, y: 0, m: 0 }; } return steps; }
    this.pad.on = true;
    const down = (b) => { const v = p.buttons[b]; return Boolean(v && (v.pressed || v.value > 0.4)); };
    const move = stick(p.axes[0] || 0, p.axes[1] || 0), now = new Set(), list = menu ? PAD_MENU : PAD;
    for (const b of Object.keys(list)) if (down(b)) now.add(list[b]);
    if (menu) {
      if (move.m > 0.35) now.add(Math.abs(move.x) > Math.abs(move.y) ? (move.x > 0 ? 'right' : 'left') : move.y > 0 ? 'down' : 'up');
      for (const a of now) if (!this.pad.menu.has(a)) { steps.push(a); this.pad.repeat = 0.38; this.device = 'pad'; }
      // Hold a direction to keep stepping: the slider has fifty of them.
      const dirs = ['up', 'down', 'left', 'right'].filter((d) => now.has(d) && this.pad.menu.has(d));
      if (dirs.length && (this.pad.repeat -= dt) <= 0) { steps.push(dirs[0]); this.pad.repeat = 0.07; }
      this.pad.menu = now; this.pad.down.clear(); this.pad.move = { x: 0, y: 0, m: 0 };
      return steps;
    }
    if (!down(12) && !down(13) && !down(14) && !down(15)) this.pad.move = move;
    else this.pad.move = stick((down(15) ? 1 : 0) - (down(14) ? 1 : 0), (down(13) ? 1 : 0) - (down(12) ? 1 : 0));
    this.pad.aim = stick(p.axes[2] || 0, p.axes[3] || 0);
    // A button still held from the menu must be let go before it acts in the game.
    for (const a of now) if (!this.pad.down.has(a) && !(this.pad.menu.size && (a === 'dash' || a === 'pause' || a === 'tool' || a === 'strike' || a === 'nextTool'))) this.press(a, 'pad');
    if (this.pad.menu.size && now.size) now.delete('dash'); else this.pad.menu.clear();
    if (move.m) this.device = 'pad';
    this.pad.down = now;
    return steps;
  }
  // Touch: the stick appears under the first thumb on the left half.
  touchStart(id, x, y, action, radius = 44) {
    this.touch.on = true; this.device = 'touch';
    if (action) { this.touch.down.set(id, action); this.press(action, 'touch'); return; }
    if (this.touch.id !== null) return;
    Object.assign(this.touch, { id, ox: x, oy: y, x, y, radius });
  }
  touchMove(id, x, y) {
    const t = this.touch;
    if (t.id !== id) return;
    const dx = x - t.ox, dy = y - t.oy, m = Math.hypot(dx, dy);
    // The base trails a thumb that slides past the rim, so turning back is instant.
    if (m > t.radius) { t.ox += (dx / m) * (m - t.radius); t.oy += (dy / m) * (m - t.radius); }
    t.x = x; t.y = y;
    t.move = stick((x - t.ox) / t.radius, (y - t.oy) / t.radius, 0.16);
  }
  touchEnd(id) {
    this.touch.down.delete(id);
    if (this.touch.id === id) { this.touch.id = null; this.touch.move = { x: 0, y: 0, m: 0 }; }
  }
  movement() {
    const kx = (this.isHeld('right') ? 1 : 0) - (this.isHeld('left') ? 1 : 0), ky = (this.isHeld('down') ? 1 : 0) - (this.isHeld('up') ? 1 : 0);
    if (kx || ky) { const m = Math.hypot(kx, ky); return { x: kx / m, y: ky / m, m: 1, gentle: false }; }
    const s = this.touch.move.m ? this.touch.move : this.pad.move;
    return { ...s, gentle: s.m > 0 && s.m < GENTLE };
  }
  // One tick's input. Reads and forgets the taps.
  sample({ tool = null, aim = null } = {}) {
    const m = this.movement(), tap = (a) => this.taps.has(a) || (a !== 'tool' && this.isHeld(a)), hit = tap('strike');
    if (hit && !this.taps.has('tool') && !this.pointed && !this.pad.aim.m) aim = null; // a key has no direction of its own: the hands find who is nearest
    const out = {
      moveX: m.x, moveY: m.y, sneak: m.gentle || (this.sneakToggle ? this.sneaking : this.isHeld('sneak')),
      dash: tap('dash'), interact: tap('interact'), tool: this.taps.has('tool') ? tool : null, aimX: aim?.x ?? 0, aimY: aim?.y ?? 0, strike: hit,
    };
    this.taps.clear();
    return out;
  }
  takeCommands() { const c = this.commands; this.commands = []; return c; }
}
