/** Keyboard and mouse, gamepad, and touch. Every action works with each of them. */
export type Action = 'forward' | 'back' | 'left' | 'right' | 'run' | 'use' | 'other' | 'phone' | 'camera' | 'sit' | 'jump' | 'enter' | 'horn' | 'skip' | 'menu' | 'map' | 'lights' | 'hurry' | 'photo' | 'wave';
export const KEYS: Record<Action, string> = { forward: 'KeyW', back: 'KeyS', left: 'KeyA', right: 'KeyD', run: 'ShiftLeft', use: 'KeyE', other: 'KeyQ', phone: 'KeyP', camera: 'KeyV', sit: 'KeyC', jump: 'Space', enter: 'KeyF', horn: 'KeyH', skip: 'KeyK', menu: 'Escape', map: 'KeyM', lights: 'KeyL', hurry: 'KeyT', photo: 'KeyO', wave: 'KeyG' };
export const LABEL: Record<Action, string> = { forward: 'Walk forward / accelerate', back: 'Walk back / brake', left: 'Left', right: 'Right', run: 'Run', use: 'Use, board, talk', other: 'Next choice here', phone: 'Phone', camera: 'First or third person', sit: 'Sit or stand up', jump: 'Jump / hand brake', enter: 'Get in or out of a car', horn: 'Horn or bell', skip: 'Skip to your stop', menu: 'Menu', map: 'Map', lights: 'Headlights', hurry: 'Hold to let time run', photo: 'Take a photo', wave: 'Greet' };
const PAD: Partial<Record<Action, number>> = { use: 0, jump: 1, enter: 2, phone: 3, skip: 4, horn: 5, camera: 11, run: 10, menu: 9, map: 8, sit: 13, other: 6, lights: 12, hurry: 14, photo: 15 };
export const PAD_NAME: Partial<Record<Action, string>> = { use: 'A', jump: 'B', enter: 'X', phone: 'Y', skip: 'LB', horn: 'RB', camera: 'R3', run: 'L3', menu: 'Menu', map: 'View', sit: '↓', other: 'LT', lights: '↑', hurry: '←', photo: '→' };

export class Input {
  keys: Record<Action, string> = { ...KEYS };
  mode: 'keys' | 'pad' | 'touch' = 'keys';
  move = { x: 0, y: 0 };
  look = { x: 0, y: 0 };
  speed = 1;
  invert = false;
  /** Panels and menus take the keyboard while they are open. */
  blocked = false;
  /** The phone is out: the mouse stays free, dragging still turns the view. */
  free = false;
  onPress: (a: Action) => void = () => {};
  onMode: () => void = () => {};
  private readonly down = new Set<string>();
  private readonly held = new Set<Action>();
  private readonly pads = new Set<number>();
  private stick = { x: 0, y: 0 };
  private pad = { x: 0, y: 0 };
  private wait: ((code: string) => void) | null = null;

  constructor(private readonly canvas: HTMLElement, touch: HTMLElement) {
    addEventListener('keydown', (e) => {
      if (this.wait) {
        e.preventDefault();
        const w = this.wait;
        this.wait = null;
        return w(e.code);
      }
      const typing = /INPUT|TEXTAREA|SELECT/.test((e.target as HTMLElement)?.tagName ?? '');
      if (typing && e.code !== 'Escape') return;
      this.set('keys');
      const a = this.actionOf(e.code);
      if (!e.repeat && a && (!this.blocked || a === 'menu' || a === 'phone' || a === 'map')) this.onPress(a);
      if (!this.blocked && !e.ctrlKey && !e.metaKey) {
        this.down.add(e.code);
        if (a || /^Arrow|Tab|Space/.test(e.code)) e.preventDefault();
      }
    });
    addEventListener('keyup', (e) => this.down.delete(e.code));
    addEventListener('blur', () => this.down.clear());
    // mouse: click the picture to look around, Esc lets go
    canvas.addEventListener('click', () => {
      if (this.blocked || this.free || this.mode === 'touch') return;
      try {
        void (canvas.requestPointerLock() as unknown as Promise<void> | undefined)?.catch?.(() => {});
      } catch {
        /* not allowed here: drag instead */
      }
    });
    let drag = false;
    canvas.addEventListener('mousedown', () => (drag = true));
    addEventListener('mouseup', () => (drag = false));
    addEventListener('mousemove', (e) => {
      if (document.pointerLockElement !== canvas && !drag) return;
      if (this.blocked) return;
      this.look.x += e.movementX * 0.0022 * this.speed;
      this.look.y += e.movementY * 0.0022 * this.speed * (this.invert ? -1 : 1);
    });
    canvas.addEventListener('wheel', (e) => (this.zoom += Math.sign(e.deltaY)), { passive: true });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    this.touch(touch);
  }
  zoom = 0;
  private set(m: Input['mode']): void {
    if (this.mode === m) return;
    this.mode = m;
    this.onMode();
  }
  actionOf(code: string): Action | null {
    const alias: Record<string, string> = { ArrowUp: this.keys.forward, ArrowDown: this.keys.back, ArrowLeft: this.keys.left, ArrowRight: this.keys.right, ShiftRight: this.keys.run, Tab: this.keys.phone };
    const c = alias[code] ?? code;
    return (Object.keys(this.keys) as Action[]).find((a) => this.keys[a] === c) ?? null;
  }
  on(a: Action): boolean {
    if (this.blocked) return false;
    if (this.held.has(a) || this.down.has(this.keys[a])) return true;
    const more: Partial<Record<Action, string>> = { forward: 'ArrowUp', back: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight', run: 'ShiftRight' };
    if (more[a] && this.down.has(more[a]!)) return true;
    const p = PAD[a];
    return p !== undefined && this.pads.has(p);
  }
  /** The name of the key or button to show in a hint. */
  hint(a: Action): string {
    if (this.mode === 'touch') return 'Tap';
    if (this.mode === 'pad') return PAD_NAME[a] ?? '?';
    return this.keys[a].replace(/^Key|^Digit/, '').replace('ShiftLeft', 'Shift').replace('Escape', 'Esc');
  }
  /** Ask for a new key for an action. */
  async rebind(a: Action): Promise<string> {
    const code = await new Promise<string>((ok) => (this.wait = ok));
    if (code !== 'Escape') {
      for (const b of Object.keys(this.keys) as Action[]) if (this.keys[b] === code) this.keys[b] = this.keys[a];
      this.keys[a] = code;
    }
    return this.keys[a];
  }

  poll(): void {
    const g = navigator.getGamepads?.().find((p) => p?.connected);
    this.pad = { x: 0, y: 0 };
    if (g) {
      const dead = (v: number) => (Math.abs(v) < 0.16 ? 0 : v);
      const [x, y, lx, ly] = [0, 1, 2, 3].map((i) => dead(g.axes[i] ?? 0));
      this.pad = { x, y: -y };
      this.look.x += lx * 0.045 * this.speed;
      this.look.y += ly * 0.035 * this.speed * (this.invert ? -1 : 1);
      if (x || y || lx || ly) this.set('pad');
      g.buttons.forEach((b, i) => {
        if (b.pressed && !this.pads.has(i)) {
          this.set('pad');
          this.pads.add(i);
          const a = (Object.keys(PAD) as Action[]).find((k) => PAD[k] === i);
          if (a) this.onPress(a);
        } else if (!b.pressed) this.pads.delete(i);
      });
      // triggers drive the car
      const [brake, gas] = [g.buttons[6]?.value ?? 0, g.buttons[7]?.value ?? 0];
      if (gas || brake) this.pad.y = gas - brake;
    }
    const k = (a: Action) => (this.on(a) ? 1 : 0);
    this.move.x = Math.max(-1, Math.min(1, k('right') - k('left') + this.stick.x + (this.blocked ? 0 : this.pad.x)));
    this.move.y = Math.max(-1, Math.min(1, k('forward') - k('back') + this.stick.y + (this.blocked ? 0 : this.pad.y)));
  }

  private touch(root: HTMLElement): void {
    const knob = root.querySelector<HTMLElement>('.knob')!;
    const base = root.querySelector<HTMLElement>('.stick')!;
    let id = -1;
    const at = (t: Touch) => {
      const r = base.getBoundingClientRect();
      const [x, y] = [(t.clientX - r.left - r.width / 2) / (r.width / 2), (t.clientY - r.top - r.height / 2) / (r.height / 2)];
      const l = Math.max(1, Math.hypot(x, y));
      this.stick = { x: x / l, y: -y / l };
      knob.style.transform = `translate(${(x / l) * 34}px, ${(y / l) * 34}px)`;
      if (Math.hypot(x, y) > 1.5) this.held.add('run');
      else this.held.delete('run');
    };
    base.addEventListener('touchstart', (e) => {
      e.preventDefault();
      id = e.changedTouches[0].identifier;
      at(e.changedTouches[0]);
    }, { passive: false });
    addEventListener('touchmove', (e) => {
      for (const t of e.changedTouches) if (t.identifier === id) at(t);
    });
    const end = (e: TouchEvent) => {
      for (const t of e.changedTouches) if (t.identifier === id) {
        id = -1;
        this.stick = { x: 0, y: 0 };
        this.held.delete('run');
        knob.style.transform = '';
      }
    };
    addEventListener('touchend', end);
    addEventListener('touchcancel', end);
    // the rest of the screen turns the view
    let look: { id: number; x: number; y: number } | null = null;
    this.canvas.addEventListener('touchstart', (e) => {
      this.set('touch');
      const t = e.changedTouches[0];
      if (!look) look = { id: t.identifier, x: t.clientX, y: t.clientY };
      e.preventDefault();
    }, { passive: false });
    this.canvas.addEventListener('touchmove', (e) => {
      for (const t of e.changedTouches) if (look && t.identifier === look.id) {
        this.look.x += (t.clientX - look.x) * 0.006 * this.speed;
        this.look.y += (t.clientY - look.y) * 0.006 * this.speed * (this.invert ? -1 : 1);
        [look.x, look.y] = [t.clientX, t.clientY];
      }
      e.preventDefault();
    }, { passive: false });
    const drop = (e: TouchEvent) => {
      for (const t of e.changedTouches) if (look?.id === t.identifier) look = null;
    };
    this.canvas.addEventListener('touchend', drop);
    this.canvas.addEventListener('touchcancel', drop);
    for (const b of root.querySelectorAll<HTMLElement>('[data-act]')) {
      const a = b.dataset.act as Action;
      b.addEventListener('touchstart', (e) => {
        e.preventDefault();
        this.set('touch');
        this.held.add(a);
        this.onPress(a);
      }, { passive: false });
      b.addEventListener('touchend', () => this.held.delete(a));
      b.addEventListener('click', () => this.mode !== 'touch' && this.onPress(a));
    }
  }
}
