import * as T from 'three';
import { CharacterAnimator } from './CharacterAnimator';
import { mobs, type MobKind, type MobMotion, type Strike } from './MobRig';

type State = 'idle' | 'chase' | 'return' | 'telegraph' | 'attack' | 'recover' | 'hit' | 'stagger' | 'dead';
const ring = new T.RingGeometry(0.94,1,48);
const gold = new T.MeshBasicMaterial({color:0xffca45});
const red = new T.MeshBasicMaterial({color:0xff3520});

export class Mob {
  readonly root = new T.Group();
  readonly animator: CharacterAnimator;
  readonly marker = { x: 0, z: 0, kind: 'enemy' as const };
  private warning = new T.Mesh(ring,gold);
  private state: State = 'idle';
  private timer = 0;
  private frozen = 0;
  private attackIndex = 0;
  private preview?: MobMotion;

  constructor(readonly model: MobKind, readonly home: T.Vector3) {
    this.root.name = model;
    this.animator = new CharacterAnimator(model, this.root, []);
    this.warning.rotation.x = -Math.PI / 2;
    this.warning.position.y = 0.02;
    this.root.add(this.warning);
    this.root.position.copy(home);
    this.root.rotation.y = Math.atan2(-home.x,-home.z);
    this.warning.visible = false;
  }

  get dead() { return this.state === 'dead'; }
  get attack(): Strike { return mobs[this.model].attacks[this.attackIndex]; }
  private enter(state: State) {
    this.state = state;
    this.timer = 0;
    this.warning.visible = state === 'telegraph';
    if (this.warning.visible) {
      this.warning.material = this.attackIndex === 0 && this.attack !== 'dive' ? gold : red;
      this.warning.scale.setScalar(this.attackIndex ? 3.3 : 2.7);
    }
  }

  takeHit() {
    if (!this.dead) {
      this.frozen = 0;
      if (this.preview === 'frozen') this.preview = 'idle';
      this.enter('hit');
    }
  }

  freeze(seconds: number) {
    if (!this.dead && seconds > 0) this.frozen = seconds;
  }

  kill() {
    this.frozen = 0;
    this.enter('dead');
  }

  respawn() {
    this.enter('idle');
    this.attackIndex = this.frozen = 0;
    this.root.visible = true;
    this.animator.reset();
    if (!this.preview) {
      this.root.position.copy(this.home);
      this.root.rotation.y = Math.atan2(-this.home.x, -this.home.z);
    }
  }

  play(motion?: MobMotion) {
    if (!motion && !this.preview) return;
    const hold = motion === 'frozen' && !this.dead;
    this.preview = motion;
    if (hold) {
      this.freeze(Infinity);
      return;
    }
    this.respawn();
    if (motion === 'death') this.kill();
    if (motion === 'windup') this.enter('telegraph');
  }

  private advance(dt: number, player: T.Vector3): MobMotion {
    const p = this.root.position;
    const distance = p.distanceTo(player);
    if (this.dead) return 'death';
    if (this.state === 'hit') {
      if (this.timer < 0.34) return 'hit';
      this.enter('stagger');
    }
    if (this.state === 'stagger') {
      if (this.timer < 1.1) return 'stagger';
      this.enter('idle');
    }
    if (this.preview) {
      return this.preview;
    }
    if (this.state === 'idle' && distance <= 10) this.enter('chase');
    if (this.state !== 'idle' && this.state !== 'return' &&
        (distance > 18 || player.distanceToSquared(this.home) > 18*18)) this.enter('return');
    const dest = this.state === 'return' ? this.home : player;
    const dx = dest.x - p.x, dz = dest.z - p.z;
    const d = Math.hypot(dx,dz);
    if (this.state === 'idle') return 'idle';
    if (this.state === 'chase' || this.state === 'return') {
      if (this.state === 'return' && d < 0.05) {
        p.copy(this.home);
        this.enter('idle');
        return 'idle';
      }
      const delta = Math.atan2(dx,dz) - this.root.rotation.y;
      this.root.rotation.y += Math.atan2(Math.sin(delta), Math.cos(delta)) * (1 - Math.exp(-10*dt));
      const reach = this.attackIndex ? 4.2 : 2.65;
      if (this.state === 'chase' && d <= reach) {
        if (d > 0.01 && Math.cos(delta) < 0.97) return 'walk';
        this.enter('telegraph');
      }
      else {
        const travel = Math.min(1, mobs[this.model].speed * dt / d);
        p.x += dx * travel;
        p.z += dz * travel;
        return 'walk';
      }
    }
    if (this.state === 'telegraph') {
      if (this.timer < 0.45) return 'windup';
      this.enter('attack');
    }
    if (this.state === 'attack') {
      if (this.timer < (this.attack === 'combo' ? 1.5 : 0.75)) return this.attack;
      this.enter('recover');
    }
    if (this.timer >= 0.85) {
      this.attackIndex = 1 - this.attackIndex;
      this.enter('chase');
    }
    return 'recover';
  }

  update(dt: number, player: T.Vector3) {
    const near = this.root.position.distanceToSquared(player) <= 3600;
    this.root.visible = near;
    if (this.frozen > 0) {
      this.frozen -= dt;
      if (near) this.animator.mobPose('idle', 0, true);
      return;
    }
    this.timer += dt;
    const motion = this.advance(dt, player);
    const loop = motion === 'combo' ? 1.5 : motion === 'stagger' ? 1.2 : 0.85;
    if (this.preview === motion && this.timer >= loop && !this.dead &&
        motion !== 'idle' && motion !== 'walk') {
      this.timer = 0;
      this.animator.restartMotion();
    }
    if (near) this.animator.mobPose(motion, dt, false);
    this.marker.x = this.dead ? Infinity : this.root.position.x;
    this.marker.z = this.root.position.z;
    if (this.dead && this.timer > 1.6) this.root.visible = false;
  }

  dispose() {
    this.animator.dispose();
    this.root.removeFromParent();
  }
}
