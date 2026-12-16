export type Action = 'attack' | 'parry' | 'dodge' | 'jump' | 'lock';
const keys: Record<string, Action> = {
  Space: 'dodge', KeyQ: 'jump', KeyE: 'lock', KeyJ: 'attack', KeyK: 'parry',
};

export class InputManager {
  private held = new Set<string>();
  private pending = new Map<Action, number>();
  lookX = 0;
  lookY = 0;

  constructor(canvas: HTMLCanvasElement, active: () => boolean, pause: () => void) {
    addEventListener('keydown', e => {
      if (!active() || e.repeat) return;
      if (e.code === 'Escape' || e.code === 'KeyP') return pause();
      this.held.add(e.code);
      const action = keys[e.code];
      if (action) {
        e.preventDefault();
        this.queue(action);
      }
    });
    addEventListener('keyup', e => this.held.delete(e.code));
    canvas.addEventListener('contextmenu', e => e.preventDefault());
    canvas.addEventListener('mousedown', e => {
      if (!active()) return;
      if (e.button === 0 || e.button === 2) this.queue(e.button === 0 ? 'attack' : 'parry');
      if (!document.pointerLockElement) canvas.requestPointerLock?.()?.catch(() => {});
    });
    document.addEventListener('mousemove', e => {
      if (active() && document.pointerLockElement === canvas) {
        this.lookX += e.movementX;
        this.lookY += e.movementY;
      }
    });
    document.addEventListener('pointerlockchange', () => {
      if (active() && !document.pointerLockElement) pause();
    });
    addEventListener('blur', () => { if (active()) pause(); });
  }

  axis(positive: string, negative: string) {
    return Number(this.held.has(positive)) - Number(this.held.has(negative));
  }
  get sprint() { return this.held.has('ShiftLeft') || this.held.has('ShiftRight'); }
  queue(action: Action) { this.pending.set(action, performance.now() + 150); }
  take(action: Action) {
    const until = this.pending.get(action);
    this.pending.delete(action);
    return until !== undefined && performance.now() <= until;
  }
  clear() {
    this.held.clear();
    this.pending.clear();
    this.lookX = this.lookY = 0;
  }
}
