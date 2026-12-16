import * as THREE from 'three';
import { CharacterAnimator } from '../game/CharacterAnimator';
import { mobs, type MobKind, type MobMotion } from '../game/MobRig';
import type { AnimPose } from './ProceduralAnimator';

/** Subset of ProceduralAnimator that EnemyBase and the bosses use. */
export interface EnemyAnimator {
  readonly root: THREE.Group;
  setPose(pose: AnimPose, duration?: number): void;
  triggerHitFlash(colorHex?: number, duration?: number): void;
  setFrozen(frozen: boolean): void;
  update(dt: number, horizontalSpeed?: number, turnRate?: number): void;
}

export const isMobKind = (key: string): key is MobKind => key in mobs;

/**
 * Drives the four field mobs with our shared CharacterAnimator + MobRig (limb gaits, per-mob attacks,
 * hit, stagger, frozen tint, death fade) behind the ProceduralAnimator API that EnemyBase expects.
 */
export class MobAnimator implements EnemyAnimator {
  readonly root = new THREE.Group();
  /** 0 = melee attack (bite/charge/dive/combo), 1 = ranged/second attack. Set before setPose('lunge'). */
  variant = 0;
  private readonly character: CharacterAnimator;
  private ready = false;
  private motion: MobMotion = 'idle';
  private frozen = false;
  private hit = 0;
  private lastPose: AnimPose = 'idle';

  constructor(readonly kind: MobKind) {
    this.character = new CharacterAnimator(kind, this.root, []);
    this.character.load().then(() => { this.ready = true; }).catch((e) => console.warn('Mob load failed', kind, e));
  }

  private play(motion: MobMotion, force = false): void {
    if (force || motion !== this.motion) {
      this.motion = motion;
      this.character.restartMotion();
    }
  }

  setPose(pose: AnimPose, _duration = 0.4): void {
    if (pose === this.lastPose && pose !== 'lunge' && pose !== 'heavy_attack' && pose !== 'cast_release' && pose !== 'stagger') return;
    this.lastPose = pose;
    this.hit = 0;
    const attacks = mobs[this.kind].attacks;
    switch (pose) {
      case 'walk': case 'run': case 'fly': this.play('walk'); break;
      case 'windup': case 'cast_prep': this.play('windup'); break;
      case 'lunge': this.play(attacks[this.variant], true); break;
      case 'heavy_attack': this.play(attacks[0], true); break;
      case 'cast_release': this.play(attacks[Math.min(1, attacks.length - 1)], true); break;
      case 'stagger': this.play('stagger', true); break;
      case 'dead': this.play('death'); break;
      case 'recover':
      default: this.play('idle');
    }
  }

  triggerHitFlash(): void {
    if (this.motion === 'death' || this.motion === 'stagger') return;
    this.hit = 0.34;
    this.character.restartMotion();
  }

  setFrozen(frozen: boolean): void {
    this.frozen = frozen;
  }

  update(dt: number): void {
    if (!this.ready || !this.root.visible) return;
    if (this.frozen) {
      this.character.mobPose(this.motion, 0, true);
      return;
    }
    if (this.hit > 0) {
      this.hit -= dt;
      if (this.hit <= 0) this.character.restartMotion();
      this.character.mobPose(this.hit > 0 ? 'hit' : this.motion, dt, false);
      return;
    }
    this.character.mobPose(this.motion, dt, false);
  }
}
