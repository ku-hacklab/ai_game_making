import * as T from 'three';
import { Mob } from './Mob';
import { mobs, type MobKind, type MobMotion } from './MobRig';

const types = Object.keys(mobs) as MobKind[];

export class MobManager {
  readonly actors: Mob[] = [];
  private selected?: Mob;
  private crowd: Mob[] = [];
  private testing = false;

  constructor(private scene: T.Scene) {}

  async load() {
    for (let i = 0; i < types.length; i++) {
      const home = new T.Vector3(i % 2 ? 28 : -28, 0, i < 2 ? -28 : 28);
      this.actors.push(new Mob(types[i], home));
    }
    await Promise.all(this.actors.map(m => m.animator.load()));
    for (const mob of this.actors) this.scene.add(mob.root);
  }

  show(actor?: Mob, motion: MobMotion = 'idle') {
    if (actor !== this.selected) this.selected?.play();
    this.selected = actor;
    actor?.play(motion);
  }

  // F4 stress view replaces the corner population temporarily. Keep originals
  // intact so that testing or clearing the display doesn't reset gameplay.
  async stress(enable: boolean) {
    this.testing = enable;
    this.show();
    for (const mob of this.crowd) mob.dispose();
    this.crowd = [];
    for (const mob of this.actors) mob.root.visible = !enable;
    if (!enable) return;
    const batch: Mob[] = [];
    for (let i = 0; i < 12; i++) {
      const mob = new Mob(types[i % 4], new T.Vector3());
      batch.push(mob);
    }
    this.crowd = batch;
    await Promise.all(batch.map(m => m.animator.load()));
    if (!this.testing || batch !== this.crowd) {
      for (const mob of batch) mob.dispose();
      return;
    }
    for (const mob of batch) {
      mob.play('walk');
      this.scene.add(mob.root);
    }
  }

  update(dt: number, player: T.Vector3, yaw: number) {
    const list = this.testing ? this.crowd : this.actors;
    const sin = Math.sin(yaw), cos = Math.cos(yaw);
    for (let i = 0; i < list.length; i++) {
      const mob = list[i];
      if (!mob.root.parent) continue;
      if (mob === this.selected || this.testing) {
        const side = this.testing ? (i%4 - 1.5) * (2.8 + Math.floor(i/4)) : 1.65;
        const forward = this.testing ? 3 + Math.floor(i/4)*4 : 0.85;
        mob.root.position.set(player.x + side*cos - forward*sin, player.y,
          player.z - side*sin - forward*cos);
        mob.root.rotation.y = yaw - (this.testing ? 0.38 : 0.68);
      }
      mob.update(dt, player);
    }
  }

  dispose() {
    for (const mob of this.actors) mob.dispose();
    for (const mob of this.crowd) mob.dispose();
    this.actors.length = 0;
    this.crowd = [];
  }
}
