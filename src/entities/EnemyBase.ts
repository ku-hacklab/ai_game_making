import * as THREE from 'three';
import type { AssetKey } from '../core/AssetManifest';
import type { AssetManager } from '../core/AssetManager';
import type { CombatTarget, PlayerLike } from '../game/PlayerLike';
import type { TerrainSystem } from '../world/TerrainSystem';
import type { VFXManager } from '../vfx/VFXManager';
import { ProceduralAnimator } from './ProceduralAnimator';
import { BossRig } from './BossRig';
import { MobAnimator, isMobKind, type EnemyAnimator } from './MobAnimator';
import { bus, type TelegraphColor } from '../core/EventBus';
import type { ProjectileKind, ProjectileSpawnRequest } from '../combat/ProjectileSystem';

export type EnemyState =
  | 'IDLE'
  | 'PATROL'
  | 'CHASE'
  | 'STRAFE'
  | 'TELEGRAPH'
  | 'SKILL_PREP'
  | 'SKILL_CAST'
  | 'ATTACK'
  | 'RECOVER'
  | 'STAGGERED'
  | 'FROZEN'
  | 'DEAD';

const _dir = new THREE.Vector3();
const _projOrigin = new THREE.Vector3();
const _projTarget = new THREE.Vector3();

/**
 * Shared AI State Machine for Fodder Mobs & Base Class hooks:
 * - Clean state transitions: IDLE -> PATROL -> CHASE -> STRAFE -> TELEGRAPH -> ATTACK -> RECOVER -> STAGGERED -> FROZEN -> DEAD
 * - 3-Color Telegraph Emitter (GOLD Parryable, CRIMSON Unblockable, CYAN Sliceable)
 * - Crystalline 3D Ice Prison (FROZEN) & BURNING DoT status effects
 * - Floating 3D-projected HP & Posture bar
 */
export class EnemyBase implements CombatTarget {
  readonly id: string;
  readonly assetKey: AssetKey;
  readonly zoneId: number;
  readonly position = new THREE.Vector3();
  readonly homePos = new THREE.Vector3();
  readonly velocity = new THREE.Vector3();
  readonly animator: EnemyAnimator;
  readonly isAerial: boolean;

  height: number;
  radius: number;
  maxHp: number;
  hp: number;
  maxPosture: number;
  posture = 0;
  speed: number;
  baseDamage: number;
  alive = true;
  isBoss = false;

  state: EnemyState = 'IDLE';
  stateTimer = 0;
  attackCooldown = 1.0;
  yaw = 0;

  // Status Effects
  frozenTimer = 0;
  burnTimer = 0;
  burnTickAcc = 0;
  slowMult = 1.0;

  // Visual helpers
  protected readonly scene: THREE.Scene;
  protected readonly vfx: VFXManager;
  protected readonly telegraphRing: THREE.Mesh;
  protected readonly castOrbMesh: THREE.Mesh;
  protected readonly icePrisonMesh: THREE.Mesh;
  protected readonly hpBarBg: THREE.Mesh;
  protected readonly hpBarFill: THREE.Mesh;
  protected activeTelegraph: TelegraphColor = 'GOLD';
  protected pendingAttackType: 'MELEE' | 'RANGED' | 'CHARGE' | 'PILLAR' = 'MELEE';
  protected attackRange = 3.2;
  protected aggroRange = 22;

  // Patrol & Skill Casting timeline state (zero allocations)
  private readonly patrolTarget = new THREE.Vector3();
  private patrolTimer = 1.5 + Math.random() * 2.0;
  private castPrepMax = 0.65;
  private castSparkAcc = 0;
  private castReleased = false;

  onSpawnProjectile?: (req: ProjectileSpawnRequest) => void;
  onDeathSliceable?: (enemy: EnemyBase) => void;

  constructor(
    scene: THREE.Scene,
    assets: AssetManager,
    vfx: VFXManager,
    cfg: {
      id: string;
      assetKey: AssetKey;
      zoneId: number;
      pos: THREE.Vector3;
      maxHp: number;
      maxPosture: number;
      speed: number;
      damage: number;
      radius: number;
      height: number;
      isAerial?: boolean;
      isBoss?: boolean;
    },
  ) {
    this.scene = scene;
    this.vfx = vfx;
    this.id = cfg.id;
    this.assetKey = cfg.assetKey;
    this.zoneId = cfg.zoneId;
    this.position.copy(cfg.pos);
    this.homePos.copy(cfg.pos);
    this.maxHp = cfg.maxHp;
    this.hp = cfg.maxHp;
    this.maxPosture = cfg.maxPosture;
    this.speed = cfg.speed;
    this.baseDamage = cfg.damage;
    this.radius = cfg.radius;
    this.height = cfg.height;
    this.isAerial = cfg.isAerial ?? false;
    this.isBoss = cfg.isBoss ?? false;

    if (isMobKind(cfg.assetKey)) {
      this.animator = new MobAnimator(cfg.assetKey);
    } else {
      const inst = assets.instantiate(cfg.assetKey);
      const animator = new ProceduralAnimator(inst.root, inst.animations, cfg.height, this.isAerial);
      animator.limbs = BossRig.attach(cfg.assetKey, inst.root);
      this.animator = animator;
    }
    this.animator.root.position.copy(this.position);
    scene.add(this.animator.root);

    // 3-Color Telegraph Ring
    const tGeo = new THREE.RingGeometry(this.radius * 0.85, this.radius * 1.32, 24);
    tGeo.rotateX(-Math.PI / 2);
    this.telegraphRing = new THREE.Mesh(
      tGeo,
      new THREE.MeshBasicMaterial({
        color: 0xffd24c,
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    this.telegraphRing.position.y = 0.14;
    this.animator.root.add(this.telegraphRing);

    // Skill Casting charge-up energy orb at hand/mouth anchor (shown only during SKILL_PREP)
    this.castOrbMesh = new THREE.Mesh(
      new THREE.SphereGeometry(0.28, 10, 8),
      new THREE.MeshBasicMaterial({
        color: 0xff7a24,
        transparent: true,
        opacity: 0.9,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    this.castOrbMesh.visible = false;
    this.animator.root.add(this.castOrbMesh);

    // Translucent Crystalline 3D Ice Prison (FROZEN)
    const iceGeo = new THREE.OctahedronGeometry(Math.max(this.radius, this.height * 0.55) * 1.15, 0);
    this.icePrisonMesh = new THREE.Mesh(
      iceGeo,
      new THREE.MeshPhysicalMaterial({
        color: 0x8be2ff,
        emissive: 0x1e6ea8,
        emissiveIntensity: 0.65,
        roughness: 0.12,
        transparent: true,
        opacity: 0.62,
      }),
    );
    this.icePrisonMesh.position.y = this.height * 0.5;
    this.icePrisonMesh.visible = false;
    this.animator.root.add(this.icePrisonMesh);

    // Floating 3D HP bar (fodder mobs only; bosses use bottom HUD bar)
    const bgGeo = new THREE.PlaneGeometry(1.4, 0.14);
    this.hpBarBg = new THREE.Mesh(bgGeo, new THREE.MeshBasicMaterial({ color: 0x151018, side: THREE.DoubleSide }));
    this.hpBarFill = new THREE.Mesh(
      new THREE.PlaneGeometry(1.34, 0.09),
      new THREE.MeshBasicMaterial({ color: 0xe63946, side: THREE.DoubleSide }),
    );
    this.hpBarFill.position.z = 0.01;
    this.hpBarBg.add(this.hpBarFill);
    this.hpBarBg.position.y = this.height + 0.55;
    this.hpBarBg.visible = !this.isBoss;
    this.animator.root.add(this.hpBarBg);
  }

  get isFrozen(): boolean {
    return this.frozenTimer > 0;
  }

  get isBurning(): boolean {
    return this.burnTimer > 0;
  }

  applyFreeze(duration: number): void {
    if (!this.alive) return;
    this.frozenTimer = Math.max(this.frozenTimer, this.isBoss ? duration * 0.55 : duration);
    this.state = 'FROZEN';
    this.icePrisonMesh.visible = true;
    this.animator.setFrozen(true);
    this.telegraphRing.visible = false;
    this.castOrbMesh.visible = false;
  }

  applyBurn(duration: number): void {
    if (!this.alive) return;
    this.burnTimer = Math.max(this.burnTimer, duration);
  }

  applyPostureDamage(amount: number): void {
    if (!this.alive) return;
    this.posture = Math.min(this.maxPosture, this.posture + amount);
    if (this.posture >= this.maxPosture && this.state !== 'STAGGERED') {
      this.posture = 0;
      this.state = 'STAGGERED';
      this.stateTimer = this.isBoss ? 3.8 : 2.6;
      this.telegraphRing.visible = false;
      this.castOrbMesh.visible = false;
      this.animator.setPose('stagger', this.stateTimer);
      this.vfx.spawnRing(this.position, 0xffd24c, 0.5, this.radius * 3.5, 0.45);
      bus.emit('audio:sfx', { name: 'parry_perfect', pitch: 0.8 });
    }
  }

  takeDamage(
    dmg: number,
    postureDmg: number,
    knockbackDir: THREE.Vector3,
    knockbackForce: number,
    source: 'melee' | 'ice' | 'cleave' | 'phoenix' | 'parry_reflect' | 'crush',
  ): void {
    if (!this.alive) return;
    const staggerMult = this.state === 'STAGGERED' ? 1.45 : 1.0;
    const finalDmg = Math.max(1, Math.round(dmg * staggerMult));
    this.hp = Math.max(0, this.hp - finalDmg);
    this.animator.triggerHitFlash(source === 'ice' ? 0x7fd4ff : source === 'cleave' ? 0x38e8ff : 0xffddaa, 0.16);
    this.vfx.spawnBurst(
      this.position.clone().add(new THREE.Vector3(0, this.height * 0.55, 0)),
      source === 'ice' ? 0x8be2ff : source === 'cleave' ? 0x38e8ff : source === 'phoenix' ? 0xff6b22 : 0xffcc77,
      10,
      7.5,
      0.42,
      0.4,
      -12,
    );
    {
      // Soft elemental hit bloom toward the attacker side
      _projOrigin.set(this.position.x - knockbackDir.x * this.radius * 0.6, this.position.y + this.height * 0.55, this.position.z - knockbackDir.z * this.radius * 0.6);
      const pal = source === 'ice' ? 'FROST' : source === 'cleave' ? 'ARC' : source === 'parry_reflect' ? 'SOLAR' : 'FIRE';
      const k = Math.min(2.2, 0.6 + finalDmg / 40);
      this.vfx.fx.burst(_projOrigin, pal, { count: Math.round(18 * k), speed: 5 + 2 * k, size: 0.45 * k, life: 0.35, smoke: source === 'melee' ? 2 : 0 });
    }

    if (!this.isBoss && this.state !== 'FROZEN') {
      this.velocity.x += knockbackDir.x * knockbackForce;
      this.velocity.z += knockbackDir.z * knockbackForce;
    }

    this.applyPostureDamage(postureDmg);

    if (this.hp <= 0) {
      this.die(source === 'cleave');
    }
  }

  protected die(wasCleaved = false): void {
    this.alive = false;
    this.state = 'DEAD';
    this.stateTimer = 2.4;
    this.icePrisonMesh.visible = false;
    this.telegraphRing.visible = false;
    this.castOrbMesh.visible = false;
    this.hpBarBg.visible = false;
    this.animator.setFrozen(false);
    this.animator.setPose('dead', 0.7);
    this.vfx.spawnBurst(this.position.clone().add(new THREE.Vector3(0, this.height * 0.5, 0)), 0xff8c42, 18, 8, 0.55, 0.7, -8);
    _projOrigin.set(this.position.x, this.position.y + this.height * 0.5, this.position.z);
    this.vfx.fx.burst(_projOrigin, 'FIRE', { count: 50, speed: 6, size: 0.8 + this.radius * 0.3, life: 0.8, smoke: 18, upward: 0.9 });
    if (wasCleaved) this.onDeathSliceable?.(this);
  }

  respawn(): void {
    this.alive = true;
    this.hp = this.maxHp;
    this.posture = 0;
    this.frozenTimer = 0;
    this.burnTimer = 0;
    this.state = 'IDLE';
    this.position.copy(this.homePos);
    this.velocity.set(0, 0, 0);
    this.animator.setFrozen(false);
    this.animator.root.visible = true;
    this.icePrisonMesh.visible = false;
    this.castOrbMesh.visible = false;
    this.hpBarBg.visible = !this.isBoss;
  }

  protected beginSkillCast(color: TelegraphColor, prepDuration: number): void {
    this.state = 'SKILL_PREP';
    this.stateTimer = prepDuration;
    this.castPrepMax = Math.max(0.1, prepDuration);
    this.castSparkAcc = 0;
    this.castReleased = false;
    this.activeTelegraph = color;
    this.pendingAttackType = 'RANGED';

    this.telegraphRing.visible = true;
    const ringMat = this.telegraphRing.material as THREE.MeshBasicMaterial;
    ringMat.color.setHex(color === 'GOLD' ? 0xffd24c : color === 'CRIMSON' ? 0xff2233 : 0x26f7ff);
    ringMat.opacity = 0.85;

    const kind = this.getSignatureProjectileKind();
    const orbHex =
      color === 'CYAN'
        ? 0x26f7ff
        : kind === 'FIREBALL'
          ? 0xff6b1c
          : kind === 'ICE'
            ? 0x7fe8ff
            : kind === 'DARK_MAGIC'
              ? 0xa64dff
              : 0x38e8ff;
    (this.castOrbMesh.material as THREE.MeshBasicMaterial).color.setHex(orbHex);
    this.castOrbMesh.position.set(0, this.height * 0.65, this.radius + 0.32);
    this.castOrbMesh.scale.setScalar(0.15);
    this.castOrbMesh.visible = false; // drawn by ParticleFX (converging core)

    this.animator.setPose('cast_prep', prepDuration);
    bus.emit('audio:sfx', {
      name: color === 'GOLD' ? 'telegraph_gold' : color === 'CRIMSON' ? 'telegraph_crimson' : 'telegraph_cyan',
      intensity: 0.65,
    });
  }

  private lerpYawSmooth(targetYaw: number, rate: number): number {
    let diff = targetYaw - this.yaw;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    const step = diff * Math.min(1, rate);
    this.yaw += step;
    return step;
  }

  protected beginTelegraph(color: TelegraphColor, windupSec: number, attackType: 'MELEE' | 'RANGED' | 'CHARGE' | 'PILLAR'): void {
    this.state = 'TELEGRAPH';
    this.stateTimer = windupSec;
    this.activeTelegraph = color;
    this.pendingAttackType = attackType;
    this.telegraphRing.visible = true;
    const mat = this.telegraphRing.material as THREE.MeshBasicMaterial;
    mat.color.setHex(color === 'GOLD' ? 0xffd24c : color === 'CRIMSON' ? 0xff2233 : 0x26f7ff);
    mat.opacity = 0.9;
    this.animator.setPose('windup', windupSec);
    bus.emit('audio:sfx', {
      name: color === 'GOLD' ? 'telegraph_gold' : color === 'CRIMSON' ? 'telegraph_crimson' : 'telegraph_cyan',
      intensity: 0.65,
    });
  }

  update(dt: number, player: PlayerLike, terrain: TerrainSystem, cameraPos: THREE.Vector3): void {
    if (!this.alive) {
      if (this.stateTimer > 0) {
        this.stateTimer -= dt;
        this.animator.update(dt, 0, 0);
        if (this.stateTimer <= 0 && !this.isBoss) {
          this.animator.root.visible = false;
        }
      }
      return;
    }

    // Burning DoT (14 dmg/s)
    if (this.burnTimer > 0) {
      this.burnTimer = Math.max(0, this.burnTimer - dt);
      this.burnTickAcc += dt;
      if (this.burnTickAcc >= 0.5) {
        this.burnTickAcc = 0;
        this.takeDamage(7, 2, new THREE.Vector3(0, 0, 0), 0, 'phoenix');
        if (!this.alive) return;
      }
    }

    // Frozen state
    if (this.frozenTimer > 0) {
      this.frozenTimer -= dt;
      if (this.frozenTimer <= 0) {
        this.icePrisonMesh.visible = false;
        this.animator.setFrozen(false);
        this.state = 'CHASE';
      }
      this.animator.update(dt, 0, 0);
      return;
    }

    this.attackCooldown = Math.max(0, this.attackCooldown - dt);
    const dist = this.position.distanceTo(player.position);

    // Update HP Bar billboard (only visible when close/engaged to keep draw calls < 140)
    if (!this.isBoss) {
      this.hpBarBg.visible = dist < 24 || this.hp < this.maxHp;
    }
    if (this.hpBarBg.visible) {
      this.hpBarBg.lookAt(cameraPos);
      const ratio = Math.max(0.001, this.hp / Math.max(1, this.maxHp));
      this.hpBarFill.scale.x = ratio;
      this.hpBarFill.position.x = -(1 - ratio) * 0.67;
    }

    const prevYaw = this.yaw;

    // State machine
    switch (this.state) {
      case 'IDLE': {
        this.velocity.multiplyScalar(Math.max(0, 1 - dt * 8));
        if (dist < this.aggroRange) {
          this.state = 'CHASE';
          break;
        }
        this.patrolTimer -= dt;
        if (this.patrolTimer <= 0) {
          const ang = Math.random() * Math.PI * 2;
          const r = 2.5 + Math.random() * 3.5;
          this.patrolTarget.set(this.homePos.x + Math.cos(ang) * r, this.homePos.y, this.homePos.z + Math.sin(ang) * r);
          this.state = 'PATROL';
          this.patrolTimer = 2.6 + Math.random() * 2.2;
        }
        this.animator.setPose(this.isAerial ? 'hover' : 'idle', 0.5);
        break;
      }

      case 'PATROL': {
        if (dist < this.aggroRange) {
          this.state = 'CHASE';
          break;
        }
        _dir.subVectors(this.patrolTarget, this.position);
        _dir.y = 0;
        const dPatrol = _dir.length();
        this.patrolTimer -= dt;
        if (dPatrol < 0.7 || this.patrolTimer <= 0) {
          this.state = 'IDLE';
          this.patrolTimer = 1.6 + Math.random() * 2.0;
          break;
        }
        _dir.divideScalar(dPatrol);
        this.lerpYawSmooth(Math.atan2(_dir.x, _dir.z), dt * 6);
        const patrolSpd = this.speed * 0.42 * this.slowMult;
        this.velocity.x += (_dir.x * patrolSpd - this.velocity.x) * Math.min(1, dt * 6);
        this.velocity.z += (_dir.z * patrolSpd - this.velocity.z) * Math.min(1, dt * 6);
        this.animator.setPose(this.isAerial ? 'hover' : 'walk', 0.5);
        break;
      }

      case 'CHASE': {
        if (dist > this.aggroRange * 1.7) {
          this.state = 'IDLE';
          this.patrolTimer = 1.2;
          break;
        }
        _dir.subVectors(player.position, this.position);
        _dir.y = 0;
        if (_dir.lengthSq() > 0.001) {
          _dir.normalize();
          this.lerpYawSmooth(Math.atan2(_dir.x, _dir.z), dt * 9);
        }
        const moveSpd = this.speed * this.slowMult;
        if (dist > this.attackRange) {
          this.velocity.x += (_dir.x * moveSpd - this.velocity.x) * Math.min(1, dt * 8);
          this.velocity.z += (_dir.z * moveSpd - this.velocity.z) * Math.min(1, dt * 8);
          this.animator.setPose(this.isAerial ? 'fly' : 'run', 0.4);
        } else if (this.attackCooldown <= 0) {
          this.chooseMobAttack(dist);
        } else {
          this.state = 'STRAFE';
          this.stateTimer = 0.7;
        }
        // Ranged skill casting if player kites at medium distance
        if (
          dist > 6.5 &&
          dist < 19 &&
          this.attackCooldown <= 0 &&
          (this.assetKey === 'mob_ice_crawler' ||
            this.assetKey === 'mob_rift_beetle' ||
            this.assetKey === 'mob_cinder_gargoyle' ||
            this.assetKey === 'mob_obsidian_knight')
        ) {
          const tel: TelegraphColor = this.assetKey === 'mob_obsidian_knight' || this.assetKey === 'mob_cinder_gargoyle' ? 'CYAN' : 'GOLD';
          this.beginSkillCast(tel, 0.65);
        }
        break;
      }

      case 'STRAFE': {
        this.stateTimer -= dt;
        _dir.subVectors(player.position, this.position);
        _dir.y = 0;
        if (_dir.lengthSq() > 0.001) {
          _dir.normalize();
          this.lerpYawSmooth(Math.atan2(_dir.x, _dir.z), dt * 8);
          this.velocity.x += (-_dir.z * this.speed * 0.55 - this.velocity.x) * Math.min(1, dt * 6);
          this.velocity.z += (_dir.x * this.speed * 0.55 - this.velocity.z) * Math.min(1, dt * 6);
        }
        this.animator.setPose(this.isAerial ? 'hover' : 'walk', 0.4);
        if (this.stateTimer <= 0 || this.attackCooldown <= 0) this.state = 'CHASE';
        break;
      }

      case 'SKILL_PREP': {
        // Stop moving, face player, gather elemental energy orb + swirling sparks before release!
        this.stateTimer -= dt;
        this.velocity.multiplyScalar(Math.max(0, 1 - dt * 10));
        this.lerpYawSmooth(Math.atan2(player.position.x - this.position.x, player.position.z - this.position.z), dt * 10);
        const prog = 1 - Math.max(0, this.stateTimer) / this.castPrepMax;
        this.telegraphRing.scale.setScalar(1.0 + prog * 0.9);
        this.castOrbMesh.scale.setScalar(0.2 + prog * 1.15 + Math.sin(prog * 22) * 0.08);
        {
          const k = this.getSignatureProjectileKind();
          const pal = this.activeTelegraph === 'CYAN' ? 'ARC' : k === 'FIREBALL' ? 'FIRE' : k === 'ICE' ? 'FROST' : k === 'DARK_MAGIC' ? 'DARK' : 'ARC';
          _projOrigin.set(
            this.position.x + Math.sin(this.yaw) * (this.radius + 0.32),
            this.position.y + this.height * 0.65,
            this.position.z + Math.cos(this.yaw) * (this.radius + 0.32),
          );
          this.vfx.fx.core(_projOrigin, pal, dt, 0.3 + prog * 0.9);
          this.vfx.fx.converge(_projOrigin, pal, dt, 1.2 + this.radius, 0.5);
        }
        this.castSparkAcc += dt;
        if (this.castSparkAcc >= 0.09) {
          this.castSparkAcc = 0;
          const fwdX = Math.sin(this.yaw);
          const fwdZ = Math.cos(this.yaw);
          _projOrigin.set(
            this.position.x + fwdX * (this.radius + 0.32),
            this.position.y + this.height * 0.65,
            this.position.z + fwdZ * (this.radius + 0.32),
          );
          const col = (this.castOrbMesh.material as THREE.MeshBasicMaterial).color.getHex();
          this.vfx.spawnSparks(_projOrigin, col, 4, 4.5, 0.65, 0.25, 1.5);
          if (prog > 0.55) this.vfx.flashSpellLight(_projOrigin, col, 8, 12, 0.12);
        }
        if (this.stateTimer <= 0) {
          this.telegraphRing.visible = false;
          this.state = 'SKILL_CAST';
          this.stateTimer = 0.32;
          this.castReleased = false;
          this.animator.setPose('cast_release', 0.32);
        }
        break;
      }

      case 'SKILL_CAST': {
        // Release projectile at exact animation launch frame (t = 0.08s into release swing)
        this.stateTimer -= dt;
        this.velocity.multiplyScalar(Math.max(0, 1 - dt * 10));
        if (!this.castReleased && this.stateTimer <= 0.24) {
          this.castReleased = true;
          this.castOrbMesh.visible = false;
          this.fireSignatureProjectile(player);
        }
        if (this.stateTimer <= 0) {
          this.castOrbMesh.visible = false;
          this.state = 'RECOVER';
          this.stateTimer = 0.65;
          this.animator.setPose('recover', 0.65);
        }
        break;
      }

      case 'TELEGRAPH': {
        this.stateTimer -= dt;
        this.velocity.multiplyScalar(Math.max(0, 1 - dt * 8));
        this.lerpYawSmooth(Math.atan2(player.position.x - this.position.x, player.position.z - this.position.z), dt * 10);
        this.telegraphRing.scale.setScalar(1.0 + Math.max(0, 0.55 - this.stateTimer) * 1.4);
        if (this.stateTimer <= 0) {
          this.telegraphRing.visible = false;
          this.executeMobAttack(player);
        }
        break;
      }

      case 'ATTACK': {
        this.stateTimer -= dt;
        if (this.stateTimer <= 0) {
          this.state = 'RECOVER';
          this.stateTimer = 0.65;
          this.animator.setPose('recover', 0.65);
        }
        break;
      }

      case 'RECOVER': {
        this.stateTimer -= dt;
        this.velocity.multiplyScalar(Math.max(0, 1 - dt * 8));
        if (this.stateTimer <= 0) {
          this.state = 'CHASE';
          this.attackCooldown = 1.15 + Math.random() * 0.5;
        }
        break;
      }

      case 'STAGGERED': {
        this.stateTimer -= dt;
        this.velocity.multiplyScalar(Math.max(0, 1 - dt * 8));
        if (this.stateTimer <= 0) {
          this.state = 'CHASE';
        }
        break;
      }

      default:
        break;
    }

    const turnRate = (this.yaw - prevYaw) / Math.max(dt, 0.001);

    // Integrate motion & snap to ground (or hover height for Gargoyles) with NaN guard
    if (!Number.isFinite(this.velocity.x) || !Number.isFinite(this.velocity.z)) {
      this.velocity.set(0, 0, 0);
    }
    this.position.addScaledVector(this.velocity, dt);
    if (!Number.isFinite(this.position.x) || !Number.isFinite(this.position.z)) {
      this.position.copy(this.homePos);
    }
    const groundY = terrain.getTerrainHeight(this.position.x, this.position.z, this.position.y + 2);
    if (this.isAerial) {
      const targetY = Math.max(groundY + 2.4, groundY + 3.2);
      this.position.y += (targetY - this.position.y) * Math.min(1, dt * 4);
      if (this.position.y < groundY + 1.2) this.position.y = groundY + 1.2;
    } else {
      this.position.y = groundY;
    }

    this.animator.root.position.copy(this.position);
    this.animator.root.rotation.y = this.yaw;
    this.animator.update(dt, Math.hypot(this.velocity.x, this.velocity.z), turnRate);
    this.slowMult = 1.0; // Reset each frame; frozen zones re-apply
  }

  private getSignatureProjectileKind(): ProjectileKind {
    switch (this.assetKey) {
      case 'mob_ice_crawler':
      case 'boss_frostfang':
        return 'ICE';
      case 'mob_cinder_gargoyle':
      case 'boss_phoenix':
        return 'FIREBALL';
      case 'mob_rift_beetle':
      case 'mob_obsidian_knight':
        return 'DARK_MAGIC';
      default:
        return 'ENERGY_BEAM';
    }
  }

  private chooseMobAttack(dist: number): void {
    if (this.assetKey === 'mob_rift_beetle' && dist > 2.2 && Math.random() < 0.45) {
      this.beginTelegraph('CRIMSON', 0.52, 'CHARGE');
    } else if (this.assetKey === 'mob_cinder_gargoyle' && Math.random() < 0.45) {
      this.beginSkillCast('CYAN', 0.62);
    } else if (this.assetKey === 'mob_obsidian_knight' && dist > 3.0 && Math.random() < 0.4) {
      this.beginSkillCast('GOLD', 0.62);
    } else {
      this.beginTelegraph('GOLD', 0.44, 'MELEE');
    }
  }

  private fireSignatureProjectile(player: PlayerLike): void {
    const fwdX = Math.sin(this.yaw);
    const fwdZ = Math.cos(this.yaw);
    _projOrigin.set(
      this.position.x + fwdX * (this.radius + 0.32),
      this.position.y + this.height * 0.65,
      this.position.z + fwdZ * (this.radius + 0.32),
    );
    _projTarget.set(player.position.x, player.position.y + 1.1, player.position.z);
    const kind = this.getSignatureProjectileKind();
    const isCyan = this.activeTelegraph === 'CYAN';
    this.onSpawnProjectile?.({
      kind,
      origin: _projOrigin,
      targetPos: _projTarget,
      speed: isCyan ? 16 : 14.5,
      damage: this.baseDamage,
      telegraph: this.activeTelegraph,
      owner: this,
      radius: isCyan ? 0.9 : 0.6,
      maxAge: 4.5,
      scale: isCyan ? 1.15 : 0.95,
    });
  }

  private executeMobAttack(player: PlayerLike): void {
    this.state = 'ATTACK';
    this.stateTimer = 0.28;
    if (this.animator instanceof MobAnimator) this.animator.variant = this.pendingAttackType === 'RANGED' ? 1 : 0;
    const isHeavy = this.pendingAttackType === 'CHARGE';
    this.animator.setPose(isHeavy ? 'heavy_attack' : 'lunge', 0.34);

    const fwdX = Math.sin(this.yaw);
    const fwdZ = Math.cos(this.yaw);

    if (this.pendingAttackType === 'RANGED') {
      this.fireSignatureProjectile(player);
      return;
    }

    // Melee or Charge lunge
    const lungeSpd = this.pendingAttackType === 'CHARGE' ? 18 : 10;
    this.velocity.x = fwdX * lungeSpd;
    this.velocity.z = fwdZ * lungeSpd;

    const dist = this.position.distanceTo(player.position);
    if (dist < this.attackRange + 1.5) {
      const res = player.receiveAttack(this.baseDamage, this.activeTelegraph, this.position);
      if (res === 'PERFECT_PARRY') {
        this.applyPostureDamage(45);
      }
    }
  }
}
