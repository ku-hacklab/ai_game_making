import type * as THREE from 'three';
import type { AnimPose } from '../entities/ProceduralAnimator';
import type { HeroCutscenePose } from './HeroRig';

/** Anything the hero can strike: mobs, bosses, sparring dummy, breakable props. */
export interface CombatTarget {
  id: string;
  position: THREE.Vector3;
  height: number;
  radius: number;
  alive: boolean;
  isBoss?: boolean;
  takeDamage: (
    dmg: number,
    postureDmg: number,
    knockbackDir: THREE.Vector3,
    knockbackForce: number,
    source: 'melee' | 'ice' | 'cleave' | 'phoenix' | 'parry_reflect' | 'crush',
  ) => void;
}

export type Telegraph = 'GOLD' | 'CRIMSON' | 'CYAN';
export type AttackResult = 'DODGED' | 'PERFECT_PARRY' | 'BLOCKED' | 'PARENTS_GRACE' | 'HIT';

/** What enemies, bosses, spells and time-reverse need from the hero. */
export interface PlayerLike {
  readonly position: THREE.Vector3;
  readonly velocity: THREE.Vector3;
  /** Facing, radians around +Y (0 = +Z). */
  yaw: number;
  hp: number;
  readonly maxHp: number;
  stamina: number;
  readonly maxStamina: number;
  aether: number;
  readonly flasks: number;
  /** Input lock used by cutscenes. */
  controlsLocked: boolean;
  flying: boolean;
  readonly lockedTarget: CombatTarget | null;
  /** Gold = parryable, crimson = must dodge, cyan = projectile. */
  receiveAttack(damage: number, telegraph: Telegraph, attackerPos: THREE.Vector3, isProjectile?: boolean): AttackResult;
  addStylePoints(actionKey: string, basePts: number): void;
  spendAether(cost: number): boolean;
}

/** Extra surface used by StoryDirector cutscenes. */
export interface StoryPlayer extends PlayerLike {
  readonly animator: { setPose(pose: AnimPose, duration?: number): void };
  unlockedIce: boolean;
  unlockedCleave: boolean;
  unlockedPhoenix: boolean;
  unlockedFlight: boolean;
  unlockedTimeReverse: boolean;
  equipWeapon(tier: 0 | 1 | 2 | 3): void;
  setWeaponVisible(visible: boolean): void;
  restAtShrine(): void;
  iFrameTimer: number;
  /** Prologue cutscene body pose driven by CutsceneDirector. */
  cutscenePose: HeroCutscenePose;
  cutscenePoseProgress: number;
  cutsceneWalkSpeed: number;
  /** Clamp box while inside the prologue house, null outdoors. */
  interiorBounds: {
    minX: number; maxX: number; minZ: number; maxZ: number; floorY: number;
    blocks?: ReadonlyArray<{ minX: number; maxX: number; minZ: number; maxZ: number }>;
  } | null;
}
