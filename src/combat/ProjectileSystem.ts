import * as THREE from 'three';
import type { AssetKey } from '../core/AssetManifest';
import type { AssetManager } from '../core/AssetManager';
import { ObjectPool } from '../core/ObjectPool';
import type { TerrainSystem } from '../world/TerrainSystem';
import type { VFXManager, FxPalette } from '../vfx/VFXManager';

const KIND_PALETTE: Record<ProjectileKind, FxPalette> = { FIREBALL: 'FIRE', ICE: 'FROST', DARK_MAGIC: 'DARK', ENERGY_BEAM: 'ARC' };
import type { PlayerLike } from '../game/PlayerLike';
import type { EnemyBase } from '../entities/EnemyBase';
import { bus, type TelegraphColor } from '../core/EventBus';

export type ProjectileKind = 'FIREBALL' | 'ICE' | 'DARK_MAGIC' | 'ENERGY_BEAM';

export interface ProjectileSpawnRequest {
  kind: ProjectileKind;
  origin: THREE.Vector3;
  targetPos: THREE.Vector3;
  speed: number;
  damage: number;
  telegraph: TelegraphColor;
  owner: EnemyBase;
  radius?: number;
  maxAge?: number;
  scale?: number;
  /** Optional horizontal spread angle in radians around Y axis. */
  yawOffset?: number;
  /** Optional gentle homing turn rate (rad/s). */
  homingRate?: number;
}

interface ProjectileVisualSpec {
  assetKey: AssetKey;
  trailColor: number;
  lightColor: number;
  emissiveColor: number;
  emissiveIntensity: number;
  defaultScale: number;
  defaultRadius: number;
  alignToVelocity: boolean;
  scaleStretchY: number;
  spinSpeed: number;
  poolInitial: number;
  poolMax: number;
}

const PROJECTILE_SPECS: Record<ProjectileKind, ProjectileVisualSpec> = {
  FIREBALL: {
    assetKey: 'vfx_fireball',
    trailColor: 0xff7a24,
    lightColor: 0xff6b1c,
    emissiveColor: 0xff5a14,
    emissiveIntensity: 1.35,
    defaultScale: 1.0,
    defaultRadius: 0.65,
    alignToVelocity: false,
    scaleStretchY: 1.0,
    spinSpeed: 6.5,
    poolInitial: 8,
    poolMax: 24,
  },
  ICE: {
    assetKey: 'vfx_ice_shard',
    trailColor: 0x7fe8ff,
    lightColor: 0x5cd8ff,
    emissiveColor: 0x3ebfff,
    emissiveIntensity: 1.15,
    defaultScale: 0.85,
    defaultRadius: 0.55,
    alignToVelocity: true,
    scaleStretchY: 1.35,
    spinSpeed: 10.0,
    poolInitial: 8,
    poolMax: 24,
  },
  DARK_MAGIC: {
    assetKey: 'vfx_dark_magic',
    trailColor: 0xa64dff,
    lightColor: 0x8f3dff,
    emissiveColor: 0x7a2eff,
    emissiveIntensity: 1.3,
    defaultScale: 0.95,
    defaultRadius: 0.65,
    alignToVelocity: false,
    scaleStretchY: 1.0,
    spinSpeed: 5.2,
    poolInitial: 6,
    poolMax: 18,
  },
  ENERGY_BEAM: {
    assetKey: 'vfx_energy_beam',
    trailColor: 0x38e8ff,
    lightColor: 0x38e8ff,
    emissiveColor: 0x26f7ff,
    emissiveIntensity: 1.65,
    defaultScale: 1.05,
    defaultRadius: 0.95,
    alignToVelocity: true,
    scaleStretchY: 1.5,
    spinSpeed: 13.5,
    poolInitial: 6,
    poolMax: 20,
  },
};

interface MatSnapshot {
  mat: THREE.MeshStandardMaterial;
  baseColor: number;
  baseEmissive: number;
  baseEmissiveIntensity: number;
}

interface PooledProjectile {
  kind: ProjectileKind;
  root: THREE.Group;
  visualPivot: THREE.Group;
  mixer: THREE.AnimationMixer | null;
  materials: MatSnapshot[];
  pos: THREE.Vector3;
  prevPos: THREE.Vector3;
  vel: THREE.Vector3;
  damage: number;
  telegraph: TelegraphColor;
  owner: EnemyBase | null;
  reflected: boolean;
  age: number;
  maxAge: number;
  radius: number;
  baseScale: number;
  homingRate: number;
  trailAcc: number;
  spinAngle: number;
}

const MAX_DYNAMIC_LIGHTS = 4;

// Pre-allocated scratch math objects (ZERO allocations in frame loop!)
const _up = new THREE.Vector3(0, 1, 0);
const _dir = new THREE.Vector3();
const _desiredDir = new THREE.Vector3();
const _playerCenter = new THREE.Vector3();
const _ownerCenter = new THREE.Vector3();
const _alignQuat = new THREE.Quaternion();
const _spinQuat = new THREE.Quaternion();
const _yawQuat = new THREE.Quaternion();

/**
 * Pooled GLB Projectile VFX Combat System:
 * - 100% existing GLB models from public/models/ (Spherical_Fireball, env_ice_pillar, Shadow Creature, env_solar_obelisk)
 * - Zero runtime geometry/material creation or disposal during combat via ObjectPool<PooledProjectile>
 * - Per-kind flight orientation, rotation/animation, particle trails, and 4 shared non-shadow PointLights
 * - Full integration with Baseball Perfect Parry (2.2x reflection), Dimension Cleave Cyan slicing, and optional Rapier3D collider hook
 */
export class ProjectileSystem {
  private readonly scene: THREE.Scene;
  private readonly assets: AssetManager;
  private readonly vfx: VFXManager;
  private readonly pools: Record<ProjectileKind, ObjectPool<PooledProjectile>>;
  private readonly active: PooledProjectile[] = [];
  private readonly dynLights: THREE.PointLight[] = [];

  /** Optional hook for external physics engine (e.g. Rapier3D swept-sphere / raycast) world collision. */
  externalColliderCheck?: (pos: THREE.Vector3, prevPos: THREE.Vector3, radius: number) => boolean;

  constructor(scene: THREE.Scene, assets: AssetManager, vfx: VFXManager) {
    this.scene = scene;
    this.assets = assets;
    this.vfx = vfx;

    this.pools = {
      FIREBALL: this.createPool('FIREBALL'),
      ICE: this.createPool('ICE'),
      DARK_MAGIC: this.createPool('DARK_MAGIC'),
      ENERGY_BEAM: this.createPool('ENERGY_BEAM'),
    };

    // 4 pooled non-shadow dynamic PointLights (strictly castShadow = false!)
    for (let i = 0; i < MAX_DYNAMIC_LIGHTS; i++) {
      const pl = new THREE.PointLight(0xff8833, 0, 12, 1.8);
      pl.castShadow = false;
      // Always visible (intensity 0 when idle): toggling visibility changes the scene light
      // count, which forces every material to recompile its shader mid-fight.
      this.scene.add(pl);
      this.dynLights.push(pl);
    }
  }

  private createPool(kind: ProjectileKind): ObjectPool<PooledProjectile> {
    const spec = PROJECTILE_SPECS[kind];
    return new ObjectPool<PooledProjectile>(
      spec.poolInitial,
      spec.poolMax,
      () => this.instantiatePooled(kind, spec),
      (p) => this.resetPooled(p),
    );
  }

  private instantiatePooled(kind: ProjectileKind, spec: ProjectileVisualSpec): PooledProjectile {
    const root = new THREE.Group();
    root.visible = false;

    const visualPivot = new THREE.Group();
    const inst = this.assets.instantiate(spec.assetKey);

    // Center the GLB vertically around (0,0,0) so rotation & flight pivot cleanly around its center
    const box = new THREE.Box3().setFromObject(inst.root);
    const center = new THREE.Vector3();
    box.getCenter(center);
    inst.root.position.sub(center);

    // Clone materials once at pool creation so emissive tints / Baseball Parry flashes never mutate shared assets
    const materials: MatSnapshot[] = [];
    inst.root.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return;
      obj.castShadow = false;
      obj.receiveShadow = false;
      const list = Array.isArray(obj.material) ? obj.material : [obj.material];
      const cloned = list.map((m) => {
        const cm = m.clone();
        if (cm instanceof THREE.MeshStandardMaterial) {
          cm.emissive.setHex(spec.emissiveColor);
          cm.emissiveIntensity = spec.emissiveIntensity;
          materials.push({
            mat: cm,
            baseColor: cm.color.getHex(),
            baseEmissive: spec.emissiveColor,
            baseEmissiveIntensity: spec.emissiveIntensity,
          });
        }
        return cm;
      });
      obj.material = Array.isArray(obj.material) ? cloned : cloned[0];
    });

    visualPivot.add(inst.root);
    // Body is drawn by ParticleFX (soft core + trail); keep only the ice shard mesh as a solid crystal.
    visualPivot.visible = kind === 'ICE';
    root.add(visualPivot);
    this.scene.add(root);

    let mixer: THREE.AnimationMixer | null = null;
    if (inst.animations.length > 0) {
      mixer = new THREE.AnimationMixer(inst.root);
      mixer.clipAction(inst.animations[0]).play();
    }

    return {
      kind,
      root,
      visualPivot,
      mixer,
      materials,
      pos: new THREE.Vector3(),
      prevPos: new THREE.Vector3(),
      vel: new THREE.Vector3(),
      damage: 12,
      telegraph: 'GOLD',
      owner: null,
      reflected: false,
      age: 0,
      maxAge: 4.5,
      radius: spec.defaultRadius,
      baseScale: spec.defaultScale,
      homingRate: 0,
      trailAcc: 0,
      spinAngle: 0,
    };
  }

  private resetPooled(p: PooledProjectile): void {
    p.root.visible = false;
    p.owner = null;
    p.reflected = false;
    p.age = 0;
    p.trailAcc = 0;
    p.spinAngle = 0;
    p.homingRate = 0;
    p.visualPivot.rotation.set(0, 0, 0);
    p.root.quaternion.identity();
    for (let i = 0; i < p.materials.length; i++) {
      const snap = p.materials[i];
      snap.mat.color.setHex(snap.baseColor);
      snap.mat.emissive.setHex(snap.baseEmissive);
      snap.mat.emissiveIntensity = snap.baseEmissiveIntensity;
    }
  }

  spawn(req: ProjectileSpawnRequest): void {
    const spec = PROJECTILE_SPECS[req.kind];
    const p = this.pools[req.kind].acquire();

    // Ensure it is tracked in active list without duplicates
    if (this.active.indexOf(p) === -1) {
      this.active.push(p);
    }

    p.pos.copy(req.origin);
    p.prevPos.copy(req.origin);
    _dir.subVectors(req.targetPos, req.origin);
    if (_dir.lengthSq() < 0.0001) _dir.set(0, 0, 1);
    else _dir.normalize();

    if (req.yawOffset) {
      _yawQuat.setFromAxisAngle(_up, req.yawOffset);
      _dir.applyQuaternion(_yawQuat);
    }

    p.vel.copy(_dir).multiplyScalar(req.speed);
    p.damage = req.damage;
    p.telegraph = req.telegraph;
    p.owner = req.owner;
    p.reflected = false;
    p.age = 0;
    p.maxAge = req.maxAge ?? 4.5;
    p.radius = req.radius ?? spec.defaultRadius;
    p.baseScale = req.scale ?? spec.defaultScale;
    p.homingRate = req.homingRate ?? 0;
    p.trailAcc = 0;
    p.spinAngle = 0;

    // Tint Cyan-sliceable projectiles with crisp electric cyan emissive so player instantly reads telegraph!
    if (req.telegraph === 'CYAN') {
      this.setEmissiveTint(p, 0x26f7ff, 1.9);
    }

    p.root.position.copy(p.pos);
    p.root.scale.set(p.baseScale, p.baseScale * spec.scaleStretchY, p.baseScale);
    if (spec.alignToVelocity) {
      p.root.quaternion.setFromUnitVectors(_up, _dir);
    } else {
      p.root.quaternion.identity();
    }
    p.root.visible = true;

    // Launch muzzle flash & burst
    this.vfx.spawnSparks(p.pos, spec.trailColor, 8, 6.5, 0.75, 0.25, 0);
    this.vfx.flashSpellLight(p.pos, spec.lightColor, 10, 14, 0.16);
  }

  /** Bisects all Cyan-telegraphed projectiles within a Dimension Cleave corridor and blasts them back at caster! */
  sliceCyanProjectiles(center: THREE.Vector3, radius: number, player: PlayerLike): number {
    let count = 0;
    for (let i = this.active.length - 1; i >= 0; i--) {
      const p = this.active[i];
      if (p.telegraph !== 'CYAN' || p.reflected || !p.owner) continue;
      if (p.pos.distanceTo(center) < radius + p.radius) {
        p.reflected = true;
        p.age = 0;
        _ownerCenter.set(p.owner.position.x, p.owner.position.y + p.owner.height * 0.5, p.owner.position.z);
        p.vel.subVectors(_ownerCenter, p.pos).normalize().multiplyScalar(36);
        p.damage = Math.round(p.damage * 3.0);
        this.setEmissiveTint(p, 0xffe08a, 2.2);
        this.vfx.spawnBurst(p.pos, 0x38e8ff, 16, 10, 0.55, 0.45, -10);
        player.addStylePoints('construct_slice', 40);
        count++;
      }
    }
    return count;
  }

  clearAll(): void {
    for (let i = this.active.length - 1; i >= 0; i--) {
      const p = this.active[i];
      this.pools[p.kind].release(p);
    }
    this.active.length = 0;
    for (let i = 0; i < this.dynLights.length; i++) {
      this.dynLights[i].intensity = 0;
    }
  }

  update(dt: number, player: PlayerLike, terrain: TerrainSystem): void {
    _playerCenter.set(player.position.x, player.position.y + 1.1, player.position.z);

    for (let i = this.active.length - 1; i >= 0; i--) {
      const p = this.active[i];
      const spec = PROJECTILE_SPECS[p.kind];

      p.age += dt;
      p.prevPos.copy(p.pos);

      // Optional gentle homing toward player when not reflected
      if (!p.reflected && p.homingRate > 0) {
        const spd = p.vel.length();
        if (spd > 0.1) {
          _dir.copy(p.vel).divideScalar(spd);
          _desiredDir.subVectors(_playerCenter, p.pos).normalize();
          _dir.lerp(_desiredDir, Math.min(1, dt * p.homingRate)).normalize();
          p.vel.copy(_dir).multiplyScalar(spd);
        }
      }

      p.pos.addScaledVector(p.vel, dt);
      p.root.position.copy(p.pos);

      // Per-kind motion & animation (zero allocations!)
      p.spinAngle += dt * spec.spinSpeed;
      if (p.mixer) p.mixer.update(dt);

      const spd = p.vel.length();
      if (spec.alignToVelocity && spd > 0.01) {
        _dir.copy(p.vel).divideScalar(spd);
        _alignQuat.setFromUnitVectors(_up, _dir);
        _spinQuat.setFromAxisAngle(_up, p.spinAngle);
        p.root.quaternion.copy(_alignQuat).multiply(_spinQuat);
      } else {
        // Fireball / Dark Magic tumble & pulse
        p.visualPivot.rotation.x += dt * spec.spinSpeed * 0.72;
        p.visualPivot.rotation.y += dt * spec.spinSpeed;
        const pulse = 1 + Math.sin(p.age * 16) * 0.08;
        p.root.scale.setScalar(p.baseScale * pulse);
      }

      // Volumetric particle body + trail
      const pal: FxPalette = p.reflected ? 'SOLAR' : p.telegraph === 'CYAN' ? 'ARC' : KIND_PALETTE[p.kind];
      const sz = p.baseScale * (p.kind === 'ICE' ? 0.6 : 1.0);
      this.vfx.fx.core(p.pos, pal, dt, sz * 1.1);
      this.vfx.fx.trail(p.pos, pal, dt, { rate: p.reflected ? 160 : 110, size: sz * 0.85, life: 0.4, jitter: 0.18 * sz });
      p.trailAcc += dt;
      if (p.trailAcc >= 0.07) {
        p.trailAcc = 0;
        this.vfx.spawnSparks(p.pos, p.reflected ? 0xffd24c : spec.trailColor, 1, 3.5, 0.6, 0.28, 0);
      }

      let remove = p.age >= p.maxAge;

      // 1. Check world / terrain / optional Rapier3D collision
      if (!remove) {
        const groundY = terrain.getTerrainHeight(p.pos.x, p.pos.z, p.pos.y + 1.0);
        if (p.pos.y <= groundY + p.radius * 0.45) {
          this.spawnImpactVfx(p, false);
          remove = true;
        } else if (this.externalColliderCheck && this.externalColliderCheck(p.pos, p.prevPos, p.radius)) {
          this.spawnImpactVfx(p, false);
          remove = true;
        }
      }

      // 2. Check Player collision (or Reflected Owner collision)
      if (!remove && !p.reflected) {
        const distPlayer = p.pos.distanceTo(_playerCenter);
        if (distPlayer < p.radius + 0.95) {
          const res = player.receiveAttack(p.damage, p.telegraph, p.pos, true);
          if (res === 'PERFECT_PARRY' && p.owner) {
            // Baseball Perfect Parry: bat projectile straight back at 2.2x velocity!
            p.reflected = true;
            p.age = 0;
            const reflSpd = Math.max(24, p.vel.length() * 2.2);
            _ownerCenter.set(p.owner.position.x, p.owner.position.y + p.owner.height * 0.5, p.owner.position.z);
            p.vel.subVectors(_ownerCenter, p.pos).normalize().multiplyScalar(reflSpd);
            this.setEmissiveTint(p, 0xffd24c, 2.4);
            this.vfx.spawnRing(p.pos, 0xffd24c, 0.6, 5.5, 0.28);
            this.vfx.flashSpellLight(p.pos, 0xffd24c, 22, 24, 0.25);
            bus.emit('vfx:comboBanner', {
              title: 'BASEBALL PARRY!',
              subtitle: 'PROJECTILE RETURNED AT 2.2x VELOCITY',
              color: '#ffd24c',
            });
          } else {
            this.spawnImpactVfx(p, true);
            remove = true;
          }
        }
      } else if (!remove && p.reflected && p.owner) {
        _ownerCenter.set(p.owner.position.x, p.owner.position.y + p.owner.height * 0.5, p.owner.position.z);
        const distOwner = p.pos.distanceTo(_ownerCenter);
        if (p.owner.alive && distOwner < p.owner.radius + p.radius + 1.5) {
          _dir.copy(p.vel).normalize();
          p.owner.takeDamage(Math.max(54, p.damage * 2.2), 100, _dir, 10, 'parry_reflect');
          this.vfx.spawnSparks(p.pos, 0xffe066, 55, 19, 1.4, 0.6, -14);
          this.vfx.spawnRing(p.pos, 0xffd24c, 1.0, 14.0, 0.45);
          this.vfx.flashSpellLight(p.pos, 0xffd24c, 34, 48, 0.5);
          this.vfx.triggerImpact('HEAVY', p.pos);
          remove = true;
        }
      }

      if (remove) {
        this.pools[p.kind].release(p);
        const last = this.active.length - 1;
        if (i !== last) this.active[i] = this.active[last];
        this.active.pop();
      }
    }

    // Assign pooled non-shadow dynamic PointLights to up to 4 active projectiles
    for (let li = 0; li < MAX_DYNAMIC_LIGHTS; li++) {
      const pl = this.dynLights[li];
      if (li < this.active.length) {
        const p = this.active[li];
        const spec = PROJECTILE_SPECS[p.kind];
        pl.position.copy(p.pos);
        pl.color.setHex(p.reflected ? 0xffd24c : p.telegraph === 'CYAN' ? 0x26f7ff : spec.lightColor);
        pl.intensity = p.reflected ? 4.2 : 2.6;
      } else {
        pl.intensity = 0;
      }
    }
  }

  private setEmissiveTint(p: PooledProjectile, hex: number, intensity: number): void {
    for (let i = 0; i < p.materials.length; i++) {
      p.materials[i].mat.emissive.setHex(hex);
      p.materials[i].mat.emissiveIntensity = intensity;
    }
  }

  private spawnImpactVfx(p: PooledProjectile, hitPlayer: boolean): void {
    const pal: FxPalette = p.reflected ? 'SOLAR' : p.telegraph === 'CYAN' ? 'ARC' : KIND_PALETTE[p.kind];
    this.vfx.fx.burst(p.pos, pal, { count: 46, speed: 7, size: 0.9 * p.baseScale, life: 0.5 });
    if (p.kind === 'ICE') {
      this.vfx.spawnCrystalShards(p.pos, 26, 14, 0x9eeeff);
      this.vfx.spawnRing(p.pos, 0x7fe8ff, 0.5, 5.2, 0.32);
      this.vfx.flashSpellLight(p.pos, 0x5cd8ff, 22, 26, 0.3);
      bus.emit('audio:sfx', { name: 'ice_shatter', intensity: hitPlayer ? 0.9 : 0.55 });
    } else if (p.kind === 'FIREBALL') {
      this.vfx.spawnSparks(p.pos, 0xff7a24, 34, 15, 1.15, 0.45, -12);
      this.vfx.spawnRing(p.pos, 0xff6b1c, 0.6, 6.2, 0.36);
      this.vfx.spawnClouds(p.pos, 0x55382e, 6, 4.5, 0.7, 2.0, 0.55, 2.2);
      this.vfx.flashSpellLight(p.pos, 0xff6b1c, 26, 30, 0.34);
      bus.emit('audio:sfx', { name: 'hit_heavy', intensity: hitPlayer ? 0.85 : 0.5 });
    } else if (p.kind === 'DARK_MAGIC') {
      this.vfx.spawnSparks(p.pos, 0xa64dff, 28, 13, 1.0, 0.42, -8);
      this.vfx.spawnRing(p.pos, 0x8f3dff, 0.5, 5.5, 0.34);
      this.vfx.flashSpellLight(p.pos, 0x8f3dff, 22, 26, 0.3);
      bus.emit('audio:sfx', { name: 'impact_light', intensity: hitPlayer ? 0.85 : 0.5 });
    } else {
      // ENERGY_BEAM
      this.vfx.spawnSparks(p.pos, 0x38e8ff, 32, 16, 1.1, 0.4, -6);
      this.vfx.spawnRing(p.pos, 0x38e8ff, 0.7, 6.8, 0.34);
      this.vfx.flashSpellLight(p.pos, 0x38e8ff, 26, 32, 0.32);
      bus.emit('audio:sfx', { name: 'impact_light', intensity: hitPlayer ? 0.9 : 0.55 });
    }
  }
}
