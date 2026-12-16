import { PLAYER_PHYSICS } from '../combat/CombatConstants';
import { bus } from './EventBus';

export type BufferedAction =
  | 'attack'
  | 'dodge'
  | 'parry'
  | 'jump'
  | 'interact'
  | 'flask'
  | 'spell1'
  | 'spell2'
  | 'spell3'
  | 'flight'
  | 'lockOn';

export interface SliceLineScreen {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

/**
 * Pointer Lock, Keyboard/Mouse state, 150ms Input Buffer, Dimension Cleave drag lines,
 * and Showcase/UI hotkeys.
 */
export class InputManager {
  readonly keys = new Set<string>();
  private readonly buffer = new Map<BufferedAction, number>();
  private readonly canvas: HTMLCanvasElement;

  mouseDeltaX = 0;
  mouseDeltaY = 0;
  leftMouseDown = false;
  rightMouseDown = false;
  pointerLocked = false;
  enabled = false;
  cleaveDragMode = false;
  sensitivity = 1.0;

  // Tap vs hold Shift tracking for Dodge vs Sprint
  private shiftDownTime = 0;
  private shiftHeld = false;

  // Dimension Cleave drag tracking (normalized 0..1 screen coords, y bottom=0 for GLSL UVs)
  private draggingSlice = false;
  private currentSlice: SliceLineScreen | null = null;
  readonly pendingSlices: SliceLineScreen[] = [];
  onSliceLinesChanged?: (lines: SliceLineScreen[], activeLine: SliceLineScreen | null) => void;
  onSliceRelease?: (lines: SliceLineScreen[]) => void;

  // Callbacks for global UI hotkeys
  onTogglePause?: () => void;
  onToggleInfoModal?: () => void;
  onToggleF3?: () => void;
  onToggleWorldInspect?: () => void;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.bindEvents();
  }

  private bindEvents(): void {
    window.addEventListener('keydown', (e) => {
      if (e.code === 'F3') {
        e.preventDefault();
        this.onToggleF3?.();
        return;
      }
      if (e.code === 'F5') { e.preventDefault(); bus.emit('system:warp', { zoneId: 1 }); return; }
      if (e.code === 'F6') { e.preventDefault(); bus.emit('system:warp', { zoneId: 2 }); return; }
      if (e.code === 'F7') { e.preventDefault(); bus.emit('system:warp', { zoneId: 3 }); return; }
      if (e.code === 'F8') { e.preventDefault(); bus.emit('system:warp', { zoneId: 4 }); return; }
      if (e.code === 'F9') { e.preventDefault(); bus.emit('system:triggerClimax', {}); return; }
      if (e.code === 'Escape') {
        this.onTogglePause?.();
        return;
      }
      if (e.code === 'KeyP' && !e.repeat) {
        this.onToggleInfoModal?.();
        return;
      }
      if (e.code === 'KeyG' && !e.repeat) {
        this.onToggleWorldInspect?.();
        return;
      }

      if (!this.enabled) return;

      if (e.code === 'Tab') {
        e.preventDefault();
        if (!e.repeat) this.pushBuffer('lockOn');
        return;
      }
      if (e.code === 'KeyR' && !e.repeat) {
        bus.emit('system:restoreScenery', {});
        return;
      }

      const wasDown = this.keys.has(e.code);
      this.keys.add(e.code);

      if (!wasDown) {
        if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') {
          this.shiftDownTime = performance.now() * 0.001;
          this.shiftHeld = true;
          this.pushBuffer('dodge');
        } else if (e.code === 'Space') {
          e.preventDefault();
          this.pushBuffer('jump');
        } else if (e.code === 'KeyE') {
          this.pushBuffer('interact');
        } else if (e.code === 'KeyQ') {
          this.pushBuffer('flask');
        } else if (e.code === 'Digit1') {
          this.pushBuffer('spell1');
        } else if (e.code === 'Digit2') {
          this.pushBuffer('spell2');
        } else if (e.code === 'Digit3') {
          this.pushBuffer('spell3');
        } else if (e.code === 'KeyF') {
          this.pushBuffer('flight');
        } else if (e.code === 'KeyJ') {
          // Trackpad-friendly alternates: J attack, K guard/parry, L lock-on.
          this.pushBuffer('attack');
        } else if (e.code === 'KeyK') {
          this.rightMouseDown = true;
          this.pushBuffer('parry');
        } else if (e.code === 'KeyL') {
          this.pushBuffer('lockOn');
        }
      }
    });

    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
      if (e.code === 'KeyK') this.rightMouseDown = false;
      if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') {
        this.shiftHeld = false;
      }
    });

    window.addEventListener('blur', () => {
      this.clear();
    });

    document.addEventListener('pointerlockchange', () => {
      this.pointerLocked = document.pointerLockElement === this.canvas;
    });

    this.canvas.addEventListener('mousedown', (e) => {
      if (!this.enabled) return;
      if (this.cleaveDragMode) {
        if (e.button === 0) {
          this.leftMouseDown = true;
          const pt = this.toNorm(e.clientX, e.clientY);
          this.draggingSlice = true;
          this.currentSlice = { x1: pt.x, y1: pt.y, x2: pt.x, y2: pt.y };
          this.onSliceLinesChanged?.(this.pendingSlices, this.currentSlice);
        }
        return;
      }

      if (!this.pointerLocked) {
        this.requestPointerLock();
      }
      if (e.button === 0) {
        this.leftMouseDown = true;
        this.pushBuffer('attack');
      } else if (e.button === 2) {
        this.rightMouseDown = true;
        this.pushBuffer('parry');
      } else if (e.button === 1) {
        e.preventDefault();
        this.pushBuffer('lockOn');
      }
    });

    window.addEventListener('mouseup', (e) => {
      if (e.button === 0) {
        this.leftMouseDown = false;
        if (this.cleaveDragMode && this.draggingSlice && this.currentSlice) {
          this.draggingSlice = false;
          const dx = this.currentSlice.x2 - this.currentSlice.x1;
          const dy = this.currentSlice.y2 - this.currentSlice.y1;
          if (Math.hypot(dx, dy) > 0.04) {
            this.pendingSlices.push(this.currentSlice);
            bus.emit('audio:sfx', { name: 'cleave_line', pitch: 0.9 + this.pendingSlices.length * 0.22 });
          }
          this.currentSlice = null;
          this.onSliceLinesChanged?.(this.pendingSlices, null);
          if (this.pendingSlices.length >= 3 || (!this.keys.has('Digit2') && this.pendingSlices.length >= 1)) {
            const committed = this.pendingSlices.splice(0, this.pendingSlices.length);
            this.onSliceRelease?.(committed);
          }
        }
      } else if (e.button === 2) {
        this.rightMouseDown = false;
      }
    });

    window.addEventListener('mousemove', (e) => {
      if (!this.enabled) return;
      if (this.cleaveDragMode && this.draggingSlice && this.currentSlice) {
        const pt = this.toNorm(e.clientX, e.clientY);
        this.currentSlice.x2 = pt.x;
        this.currentSlice.y2 = pt.y;
        this.onSliceLinesChanged?.(this.pendingSlices, this.currentSlice);
        return;
      }
      if (this.pointerLocked) {
        this.mouseDeltaX += e.movementX * this.sensitivity;
        this.mouseDeltaY += e.movementY * this.sensitivity;
      }
    });

    this.canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  private toNorm(clientX: number, clientY: number): { x: number; y: number } {
    const rect = this.canvas.getBoundingClientRect();
    const x = Math.min(1, Math.max(0, (clientX - rect.left) / Math.max(rect.width, 1)));
    const y = Math.min(1, Math.max(0, 1 - (clientY - rect.top) / Math.max(rect.height, 1)));
    return { x, y };
  }

  /** Clears all held keys, mouse deltas, and buffered inputs (used on pause/menu/blur). */
  clear(): void {
    this.keys.clear();
    this.buffer.clear();
    this.mouseDeltaX = 0;
    this.mouseDeltaY = 0;
    this.leftMouseDown = false;
    this.rightMouseDown = false;
    this.shiftHeld = false;
    this.draggingSlice = false;
    this.currentSlice = null;
    this.pendingSlices.length = 0;
    this.onSliceLinesChanged?.([], null); // never leave stale cut lines on screen
  }

  setCleaveDragMode(active: boolean): void {
    this.cleaveDragMode = active;
    this.draggingSlice = false;
    this.currentSlice = null;
    this.pendingSlices.length = 0;
    // Entering/leaving Dimension Cleave (release, 3.2s timeout, cancel) always wipes the 2D lines + 3D lasers
    this.onSliceLinesChanged?.([], null);
    if (active) {
      this.releasePointerLock();
      this.canvas.style.cursor = 'crosshair';
    } else {
      this.canvas.style.cursor = 'default';
    }
  }

  requestPointerLock(): void {
    if (!this.cleaveDragMode && document.pointerLockElement !== this.canvas && document.hasFocus()) {
      try {
        const res = this.canvas.requestPointerLock?.() as unknown as Promise<void> | undefined;
        if (res && typeof res.catch === 'function') {
          res.catch(() => { });
        }
      } catch {
        // Ignore pointer lock rejection in restricted/iframe contexts
      }
    }
  }

  releasePointerLock(): void {
    if (document.pointerLockElement) {
      document.exitPointerLock?.();
    }
  }

  pushBuffer(action: BufferedAction): void {
    this.buffer.set(action, PLAYER_PHYSICS.inputBufferSec);
  }

  consumeBuffer(action: BufferedAction): boolean {
    const t = this.buffer.get(action);
    if (t !== undefined && t > 0) {
      this.buffer.delete(action);
      return true;
    }
    return false;
  }

  hasBuffer(action: BufferedAction): boolean {
    const t = this.buffer.get(action);
    return t !== undefined && t > 0;
  }

  isSprinting(): boolean {
    if (!this.shiftHeld) return false;
    return performance.now() * 0.001 - this.shiftDownTime > 0.16;
  }

  isHoldingTimeReverse(): boolean {
    return this.enabled && (this.keys.has('KeyT') || this.keys.has('Digit4'));
  }

  getMoveAxes(): { x: number; z: number } {
    let x = 0;
    let z = 0;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) z += 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) z -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) x += 1;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) x -= 1;
    const len = Math.hypot(x, z);
    if (len > 1) {
      x /= len;
      z /= len;
    }
    return { x, z };
  }

  consumeMouseDelta(out: { x: number; y: number }): void {
    out.x = this.mouseDeltaX;
    out.y = this.mouseDeltaY;
    this.mouseDeltaX = 0;
    this.mouseDeltaY = 0;
  }

  update(dt: number): void {
    for (const [k, v] of this.buffer) {
      const next = v - dt;
      if (next <= 0) this.buffer.delete(k);
      else this.buffer.set(k, next);
    }
  }
}
