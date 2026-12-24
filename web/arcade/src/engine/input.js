// Zero-focus-trap keyboard, mouse-peek, wheel-zoom, and pointer input.
// Keyboard movement works continuously during gameplay even after clicking HUD
// controls — only pausing while a modal dialog or text/select control has focus.

const GAME_KEYS = new Set([
  'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'ShiftLeft', 'ShiftRight', 'Tab',
  'KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyE', 'KeyT', 'KeyV', 'KeyO', 'KeyG', 'KeyI', 'KeyR', 'KeyM', 'KeyF', 'KeyP', 'Escape',
]);

function isEditableTarget(target) {
  if (!target || !(target instanceof Element)) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

export class Input {
  constructor(screen) {
    this.screen = screen;
    this.held = new Set();
    this.pressed = [];
    this.pointers = new Map();
    this.clicks = [];
    this.lastPointer = null;
    this.mouseScreen = null;
    this.wheelDelta = 0;
    this.touchMode = matchMedia('(pointer: coarse)').matches;
    this.hover = null;
    this.isActive = () => true;
    const canvas = screen.canvas;

    window.addEventListener('keydown', (event) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (isEditableTarget(event.target)) return;
      if (!this.isActive()) return;
      // Avoid triggering Space/Enter clicks on focused toolbar buttons during play.
      if ((event.code === 'Space' || event.code === 'ArrowUp' || event.code === 'ArrowDown' || event.code === 'ArrowLeft' || event.code === 'ArrowRight') && document.activeElement instanceof HTMLButtonElement) {
        document.activeElement.blur();
      }
      if (GAME_KEYS.has(event.code)) event.preventDefault();
      if (!event.repeat) this.pressed.push(event.code);
      this.held.add(event.code);
      this.touchMode = false;
    });

    window.addEventListener('keyup', (event) => this.held.delete(event.code));
    window.addEventListener('blur', () => {
      this.held.clear();
      this.pointers.clear();
    });

    const point = (event) => this.screen.toGame(event.clientX, event.clientY);

    window.addEventListener('pointermove', (event) => {
      if (event.pointerType === 'mouse') {
        const [x, y] = point(event);
        this.mouseScreen = { x, y };
        this.hover = { x, y };
      }
    });

    canvas.addEventListener('wheel', (event) => {
      if (!this.isActive()) return;
      event.preventDefault();
      this.wheelDelta += event.deltaY;
    }, { passive: false });

    canvas.addEventListener('pointerdown', (event) => {
      event.preventDefault();
      canvas.focus({ preventScroll: true });
      try { canvas.setPointerCapture(event.pointerId); } catch (_) {}
      const [x, y] = point(event);
      this.touchMode = event.pointerType === 'touch' || event.pointerType === 'pen';
      this.pointers.set(event.pointerId, { id: event.pointerId, x, y, startX: x, startY: y, fresh: true, type: event.pointerType });
      this.lastPointer = { x, y };
    });

    canvas.addEventListener('pointermove', (event) => {
      const [x, y] = point(event);
      const pointer = this.pointers.get(event.pointerId);
      if (pointer) { pointer.x = x; pointer.y = y; }
    });

    const release = (event) => {
      const pointer = this.pointers.get(event.pointerId);
      if (!pointer) return;
      const [x, y] = point(event);
      this.pointers.delete(event.pointerId);
      if (event.type === 'pointerup') this.clicks.push({ x, y, startX: pointer.startX, startY: pointer.startY, id: event.pointerId, consumed: pointer.consumed });
    };
    canvas.addEventListener('pointerup', release);
    canvas.addEventListener('pointercancel', release);
    canvas.addEventListener('pointerleave', (event) => {
      if (event.pointerType === 'mouse') this.hover = null;
    });
    canvas.addEventListener('contextmenu', (event) => event.preventDefault());
  }

  isHeld(...codes) {
    return codes.some((code) => this.held.has(code));
  }

  clear() {
    this.held.clear();
    this.pressed.length = 0;
    this.pointers.clear();
    this.clicks.length = 0;
    this.wheelDelta = 0;
  }

  wasPressed(...codes) {
    return this.pressed.some((code) => codes.includes(code));
  }

  consume(...codes) {
    const index = this.pressed.findIndex((code) => codes.includes(code));
    if (index < 0) return false;
    this.pressed.splice(index, 1);
    return true;
  }

  consumeWheel() {
    const d = this.wheelDelta;
    this.wheelDelta = 0;
    return d;
  }

  endFrame() {
    this.pressed.length = 0;
    this.clicks.length = 0;
    this.wheelDelta = 0;
    for (const pointer of this.pointers.values()) pointer.fresh = false;
  }

  movement() {
    const up = this.isHeld('KeyW', 'ArrowUp');
    const down = this.isHeld('KeyS', 'ArrowDown');
    const left = this.isHeld('KeyA', 'ArrowLeft');
    const right = this.isHeld('KeyD', 'ArrowRight');
    const vertical = (down ? 1 : 0) - (up ? 1 : 0);
    const horizontal = (right ? 1 : 0) - (left ? 1 : 0);
    return MOVE_LOOKUP[`${horizontal},${vertical}`];
  }
}

export const MOVE_LOOKUP = {
  '0,0': 0, '0,-1': 1, '1,-1': 2, '1,0': 3, '1,1': 4, '0,1': 5, '-1,1': 6, '-1,0': 7, '-1,-1': 8,
};

export function moveFromVector(dx, dy, deadzone) {
  if (Math.hypot(dx, dy) < deadzone) return 0;
  const sector = ((Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) % 8) + 8) % 8;
  return [3, 4, 5, 6, 7, 8, 1, 2][sector];
}
