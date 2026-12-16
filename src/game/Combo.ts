import * as T from 'three';

const durations = [0.44, 0.48, 0.7];
const multipliers = [1, 1.15, 1.75];

export class Combo {
  stage = 0;
  phase = 0;
  stamina = 100;
  aether = 0;
  hits = 0;
  damage = 0;
  private queued = 0;
  private grace = 0;
  private freeze = 0;
  private last = 0;
  private idle = 0;

  reset(max: number) {
    this.stage = this.phase = this.hits = this.damage = this.queued = this.last = 0;
    this.grace = this.freeze = this.idle = this.aether = 0;
    this.stamina = max;
  }

  click() {
    if ((this.stage || this.last) + this.queued < 3) this.queued++;
  }

  step(dt: number, max: number, damage: number, inReach: boolean) {
    this.idle += dt;
    if (this.idle > 1.4) this.hits = 0;
    if (this.freeze > 0) {
      this.freeze -= dt;
      return false;
    }
    if (!this.stage) {
      this.grace -= dt;
      if (this.grace <= 0) this.last = 0;
      if (this.queued && damage && this.stamina >= 10) {
        this.stage = this.last + 1;
        this.queued--;
        this.stamina -= 10;
        this.phase = 0;
      } else {
        this.queued = 0;
        this.stamina = Math.min(max, this.stamina + 34 * dt);
        return false;
      }
    }
    const prev = this.phase;
    this.phase += dt / durations[this.stage - 1];
    if (prev < 0.48 && this.phase >= 0.48 && inReach && damage > 0) {
      this.damage = Math.round(damage * multipliers[this.stage - 1] * 100) / 100;
      this.hits++;
      this.idle = 0;
      this.aether = Math.min(100, this.aether + 10);
      this.freeze = 0.04;
      return true;
    }
    if (this.phase >= 1) {
      this.last = this.stage % 3;
      this.stage = 0;
      this.grace = 0.36;
    }
    return false;
  }
}

// A stationary sparring target, outside the three traversal lanes.
export class PracticeTarget {
  readonly root = new T.Group();
  private face = new T.MeshStandardMaterial({ color: 0x842925 });
  private flash = 0;
  hp = 300;

  constructor() {
    const wood = new T.MeshStandardMaterial({ color: 0x603923 });
    const straw = new T.MeshStandardMaterial({ color: 0xe1ba73 });
    const post = new T.Mesh(new T.BoxGeometry(0.16, 1.3, 0.16), wood);
    post.position.y = 0.65;
    this.root.add(post);
    for (let i = 0; i < 5; i++) {
      const radius = 0.58 - i * 0.113;
      const ring = new T.Mesh(new T.CylinderGeometry(radius, radius, i ? 0.02 : 0.2, 32),
        i === 0 ? wood : i % 2 ? straw : this.face);
      ring.rotation.x = Math.PI / 2;
      ring.position.set(0, 1.2, i ? 0.1 + i * 0.014 : 0);
      this.root.add(ring);
    }
    this.root.children.forEach(child => child.castShadow = true);
    this.root.position.set(2.6, 0, 4.4);
    this.root.rotation.y = -Math.PI / 4;
  }

  update(dt: number, hit: number) {
    if (hit) {
      this.flash = 1;
      this.hp = Math.max(0, this.hp - hit);
    }
    if (this.flash > 0) {
      this.flash = Math.max(0, this.flash - dt * 5);
      this.face.emissive.setRGB(this.flash, this.flash * 0.45, 0);
      this.root.rotation.x = -0.12 * Math.sin(this.flash * Math.PI);
      if (!this.flash && !this.hp) this.hp = 300;
    }
  }
}
