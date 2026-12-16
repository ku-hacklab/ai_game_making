import { CharacterAnimator } from './CharacterAnimator';
import * as T from 'three';
import type { Input } from './Input';
import type { Block } from './TestScene';

const radius = 0.3;
const up = new T.Vector3(0, 1, 0);

export class Player {
  readonly root = new T.Group();
  readonly animator: CharacterAnimator;
  private dodge = 0;
  private velocity = new T.Vector3();
  private desired = new T.Vector3();
  private grounded = true;
  private grace = 0;
  private buffer = 0;


  constructor(private blocks: Block[]) {
    this.animator = new CharacterAnimator('hero_boy', this.root, blocks);
    this.root.position.set(0, 0, 7);
    this.root.rotation.y = Math.PI;
  }

  load() { return this.animator.load(); }

  get evading() { return this.dodge > 0.58; }
  react() { this.animator.react('hit'); }

  reset() {
    this.root.position.set(0, 0, 7);
    this.root.rotation.y = Math.PI;
    this.velocity.setScalar(0);
    this.grounded = true;
    this.grace = this.buffer = 0;
    this.dodge = 0;
    this.animator.reset();
  }

  // Highest support beneath the square footprint, including the uphill edge.
  private support(x: number, z: number) {
    let height = 0;
    for (const { bounds: { min, max }, ramp } of this.blocks) {
      if (x + radius <= min.x || x - radius >= max.x ||
          z + radius <= min.z || z - radius >= max.z) continue;
      const slope = Math.min(1, (max.z - z + radius) / (max.z - min.z));
      height = Math.max(height, ramp ? max.y * slope : max.y);
    }
    return height;
  }

  step(input: Input, dt: number) {
    const p = this.root.position;
    const v = this.velocity;
    this.desired.set(input.x, 0, input.z).normalize().multiplyScalar(input.speed)
      .applyAxisAngle(up, input.yaw);
    const acceleration = this.grounded ? 32 : 15;
    v.x += T.MathUtils.clamp(this.desired.x - v.x, -acceleration * dt, acceleration * dt);
    v.z += T.MathUtils.clamp(this.desired.z - v.z, -acceleration * dt, acceleration * dt);

    this.grace = this.grounded ? 0.1 : this.grace - dt;
    this.buffer = input.jump ? 0.1 : this.buffer - dt;
    input.jump = false;
    if (this.buffer > 0 && this.grace > 0) {
      v.y = 9;
      this.grounded = false;
      this.grace = this.buffer = 0;
    }

    // Resolve independently so a blocked axis leaves tangent motion intact.
    const stepUp = this.grounded ? 0.3 : 0;
    for (const axis of ['x', 'z'] as const) {
      const old = p[axis];
      p[axis] += v[axis] * dt;
      if (Math.abs(p[axis]) > 50 - radius || this.support(p.x, p.z) > p.y + stepUp) {
        p[axis] = old;
        v[axis] = 0;
      }
    }
    const floor = this.support(p.x, p.z);
    v.y -= 25 * dt;
    p.y += v.y * dt;
    this.grounded = v.y <= 0 && p.y <= floor + stepUp;
    if (this.grounded) {
      p.y = floor;
      v.y = 0;
    }

    const speed = Math.hypot(v.x, v.z);
    if (speed > 0.05) {
      const delta = Math.atan2(v.x, v.z) - this.root.rotation.y;
      this.root.rotation.y += Math.atan2(Math.sin(delta), Math.cos(delta)) * (1 - Math.exp(-16 * dt));
    }
    this.dodge = Math.max(0, this.dodge - dt);
    if (input.dodge && !this.dodge && this.grounded) {
      this.dodge = 0.88;
      this.animator.react('dodge');
    }
    input.dodge = false;
  }

  animate(dt: number, stage = 0, phase = 0, dead = false) {
    const v = this.velocity;
    this.animator.update(dt, Math.hypot(v.x, v.z), v.y, this.grounded, stage, phase, dead);
  }

  debug() {
    const format = (v: T.Vector3) => v.toArray().map(n => n.toFixed(2)).join(' ');
    return `position ${format(this.root.position)}\nvelocity ${format(this.velocity)}\ngrounded ${this.grounded}`;
  }
}
