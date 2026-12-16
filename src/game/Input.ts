export class Input {
  private keys = new Set<string>();
  yaw = 0;
  pitch = 0.29;
  jump = false;
  dodge = false;
  reset = false;

  constructor(canvas: HTMLCanvasElement) {
    canvas.addEventListener('click', () => {
      canvas.requestPointerLock?.()?.catch(() => {}); // Esc can briefly block re-entry
    });
    addEventListener('mousemove', e => {
      if (document.pointerLockElement !== canvas) return;
      this.yaw -= e.movementX * 0.0025;
      this.pitch = Math.max(-0.45, Math.min(1.2, this.pitch + e.movementY * 0.0025));
    });
    addEventListener('keydown', e => {
      if (e.repeat) return;
      this.keys.add(e.code);
      if (e.code === 'KeyC') this.dodge = true;
      if (e.code === 'Space') this.jump = true;
      if (e.code === 'KeyR') this.reset = true;
    });
    addEventListener('keyup', e => this.keys.delete(e.code));
    addEventListener('blur', () => this.clear());
  }

  clear() {
    this.keys.clear();
    this.dodge = this.jump = this.reset = false;
  }

  get x() { return +this.keys.has('KeyD') - +this.keys.has('KeyA'); }
  get z() { return +this.keys.has('KeyS') - +this.keys.has('KeyW'); }
  get speed() { return this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') ? 7 : 4; }
}
