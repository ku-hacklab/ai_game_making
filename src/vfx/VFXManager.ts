import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { ObjectPool } from '../core/ObjectPool';
import type { BakedTextures } from '../shaders/TextureBaker';
import type { VFXTextures } from '../shaders/VFXTextureBaker';
import type { Engine } from '../core/Engine';
import type { AudioEngine } from '../audio/AudioEngine';
import {
  createFireTongueMaterial,
  createMachConeMaterial,
  createShockwaveErodeMaterial,
  createVoidRiftTearMaterial,
} from '../shaders/SpellShaders';
import { bus } from '../core/EventBus';
import { ParticleFX } from './ParticleFX';
export type { FxPalette } from './ParticleFX';

export type ImpactTier = 'LIGHT' | 'HEAVY' | 'ULTIMATE';

interface SparkItem {
  active: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  color: THREE.Color;
  age: number;
  maxAge: number;
  gravity: number;
  baseScale: number;
  /** When true, spark is razor-thin (0.015m) and cools white-hot -> orange -> dying ember! */
  coolToEmber: boolean;
}

interface SilhouetteAfterimage {
  group: THREE.Group;
  mat: THREE.MeshBasicMaterial;
  age: number;
  maxAge: number;
  active: boolean;
}

interface ShardItem {
  active: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  rot: THREE.Euler;
  rotVel: THREE.Vector3;
  color: THREE.Color;
  age: number;
  maxAge: number;
  scale: number;
}

interface CloudItem {
  active: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  color: THREE.Color;
  age: number;
  maxAge: number;
  gravity: number;
  startScale: number;
  endScale: number;
}

interface PooledRing {
  mesh: THREE.Mesh;
  mat: THREE.ShaderMaterial;
  age: number;
  maxAge: number;
  startScale: number;
  endScale: number;
}

interface PooledFlare {
  mesh: THREE.Mesh;
  age: number;
  maxAge: number;
  startScale: number;
  endScale: number;
}

interface PooledMachCone {
  mesh: THREE.Mesh;
  mat: THREE.ShaderMaterial;
  age: number;
  maxAge: number;
}

interface PooledRiftPlane {
  mesh: THREE.Mesh;
  mat: THREE.ShaderMaterial;
  age: number;
  maxAge: number;
  blazing: boolean;
}

interface PooledPillar {
  mesh: THREE.Mesh;
  mat: THREE.ShaderMaterial;
  age: number;
  maxAge: number;
  maxHeight: number;
}

interface PooledDecal {
  mesh: THREE.Mesh;
  age: number;
  maxAge: number;
}

interface SpellLightSlot {
  light: THREE.PointLight;
  age: number;
  maxAge: number;
  peakIntensity: number;
}

const MAX_SPARKS = 400;
const MAX_SHARDS = 120;
const MAX_CLOUDS = 180;
const _dummy = new THREE.Object3D();
const _zeroScale = new THREE.Matrix4().makeScale(0, 0, 0);
const _lookTarget = new THREE.Vector3();
const _tmpCol = new THREE.Color();
const _whiteHot = new THREE.Color(0xfff7df);
const _fieryOrange = new THREE.Color(0xff7b1c);
const _dyingEmber = new THREE.Color(0x4a1204);
const _parryRight = new THREE.Vector3();
const _parryUp = new THREE.Vector3(0, 1, 0);

/**
 * AAA 60 FPS Visceral Impact Director & Pooled Instanced VFX Engine:
 * - ImpactDirector.triggerImpact('LIGHT' | 'HEAVY' | 'ULTIMATE', worldPos):
 *   Beat 1 (0-40ms Hit-Stop + Blackout + Silence) ->
 *   Beat 2 (40-105ms Stark B&W Impact Frame + Bloom 2.4 surge + Radial Screen Shockwave) ->
 *   Beat 3 (FOV Inward/Outward Whip + 6-DOF Trauma Shake + 32Hz-48Hz Sub-Bass Drop)
 * - Pool of 4 Dynamic Non-Shadow Spell PointLights (castShadow = false ALWAYS, intensity 15-45, dist 35-60m)
 * - 3 InstancedMesh Particle Pools (400 velocity-stretched sparks, 120 tumbling 3D crystal shards, 180 ember/smoke clouds)
 * - Pooled Colossal Shockwave Rings (12-35m), 3D Mach-Cone Sonic Booms, 3D Void-Tear Rift Planes, Flame Pillars & Decals
 */
export class VFXManager {
  private readonly sparkMesh: THREE.InstancedMesh;
  private readonly sparks: SparkItem[] = [];
  private sparkCursor = 0;

  private readonly shardMesh: THREE.InstancedMesh;
  private readonly shards: ShardItem[] = [];
  private shardCursor = 0;

  private readonly cloudMesh: THREE.InstancedMesh;
  private readonly clouds: CloudItem[] = [];
  private cloudCursor = 0;

  private readonly rings: ObjectPool<PooledRing>;
  private readonly flares: ObjectPool<PooledFlare>;
  private readonly machCones: ObjectPool<PooledMachCone>;
  private readonly rifts: ObjectPool<PooledRiftPlane>;
  private readonly pillars: ObjectPool<PooledPillar>;
  private readonly decals: ObjectPool<PooledDecal>;
  readonly vfxTex: VFXTextures;
  /** Soft volumetric particles (fire/frost/energy) used for breath, projectiles, spells and impacts. */
  readonly fx: ParticleFX;

  // Pool of 4 bright dynamic non-shadow PointLights for spell illumination
  private readonly spellLights: SpellLightSlot[] = [];
  private lightCursor = 0;

  // Pool of 2 dark silhouette afterimage ghosts for Perfect Dodge (DMC5 / Wukong style, zero runtime allocations!)
  private readonly afterimages: SilhouetteAfterimage[] = [];
  private afterimageCursor = 0;

  // ImpactDirector direct bindings
  private engine: Engine | null = null;
  private audio: AudioEngine | null = null;
  private pendingWhipTimer = 0;
  private pendingWhipFov = 0;
  private pendingWhipPos = new THREE.Vector3();
  private pendingWhipTier: ImpactTier = 'LIGHT';

  readonly activeFireWalls: Array<{ pos: THREE.Vector3; radius: number; remaining: number }> = [];

  constructor(scene: THREE.Scene, textures: BakedTextures, vfxTex: VFXTextures) {
    this.vfxTex = vfxTex;
    this.fx = new ParticleFX(scene);

    // 1. InstancedMesh Crossed Alpha-Textured Spark Streak Needles (ZERO cones! 1 draw call for 400 streaks!)
    const sPlane1 = new THREE.PlaneGeometry(1.15, 0.24);
    sPlane1.rotateY(Math.PI / 2); // Align U along +Z velocity direction
    const sPlane2 = sPlane1.clone();
    sPlane2.rotateZ(Math.PI / 2);
    const sparkGeo = mergeGeometries([sPlane1, sPlane2], false);
    sPlane1.dispose();
    sPlane2.dispose();
    const sparkMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      map: vfxTex.texSparkStreak,
      transparent: true,
      opacity: 0.98,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.sparkMesh = new THREE.InstancedMesh(sparkGeo, sparkMat, MAX_SPARKS);
    this.sparkMesh.frustumCulled = false;
    this.sparkMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < MAX_SPARKS; i++) {
      this.sparks.push({
        active: false,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        color: new THREE.Color(0xffffff),
        age: 0,
        maxAge: 0.5,
        gravity: -16,
        baseScale: 1,
        coolToEmber: false,
      });
      this.sparkMesh.setMatrixAt(i, _zeroScale);
      this.sparkMesh.setColorAt(i, _tmpCol.setHex(0xffffff));
    }
    this.sparkMesh.instanceMatrix.needsUpdate = true;
    scene.add(this.sparkMesh);

    // 2. InstancedMesh 3D Tumbling Refractive Crystal Shards (1 draw call for 120 shards!)
    const shardGeo = new THREE.OctahedronGeometry(0.28, 0);
    shardGeo.scale(0.65, 1.85, 0.65);
    const shardMat = new THREE.MeshStandardMaterial({
      color: 0xaef0ff,
      emissive: 0x38c8ff,
      emissiveIntensity: 1.4,
      roughness: 0.12,
      metalness: 0.15,
      transparent: true,
      opacity: 0.88,
    });
    this.shardMesh = new THREE.InstancedMesh(shardGeo, shardMat, MAX_SHARDS);
    this.shardMesh.frustumCulled = false;
    this.shardMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < MAX_SHARDS; i++) {
      this.shards.push({
        active: false,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        rot: new THREE.Euler(),
        rotVel: new THREE.Vector3(),
        color: new THREE.Color(0x8be2ff),
        age: 0,
        maxAge: 0.9,
        scale: 1,
      });
      this.shardMesh.setMatrixAt(i, _zeroScale);
      this.shardMesh.setColorAt(i, _tmpCol.setHex(0x8be2ff));
    }
    this.shardMesh.instanceMatrix.needsUpdate = true;
    scene.add(this.shardMesh);

    // 3. InstancedMesh Camera-Facing Billboarded Wispy Smoke / Frost Mist / Dust Quads (ZERO spheres/icosahedrons!)
    const cloudGeo = new THREE.PlaneGeometry(1.6, 1.6);
    const cloudMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      map: vfxTex.texWispySmoke,
      transparent: true,
      opacity: 0.62,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.cloudMesh = new THREE.InstancedMesh(cloudGeo, cloudMat, MAX_CLOUDS);
    this.cloudMesh.frustumCulled = false;
    this.cloudMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < MAX_CLOUDS; i++) {
      this.clouds.push({
        active: false,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        color: new THREE.Color(0xff9944),
        age: 0,
        maxAge: 0.8,
        gravity: 2,
        startScale: 0.6,
        endScale: 2.2,
      });
      this.cloudMesh.setMatrixAt(i, _zeroScale);
      this.cloudMesh.setColorAt(i, _tmpCol.setHex(0xffffff));
    }
    this.cloudMesh.instanceMatrix.needsUpdate = true;
    scene.add(this.cloudMesh);

    // 4. Pool of 4 Bright Non-Shadow Dynamic Spell PointLights (castShadow = false ALWAYS!)
    for (let i = 0; i < 4; i++) {
      const light = new THREE.PointLight(0xffffff, 0, 45, 1.45);
      light.castShadow = false;
      scene.add(light);
      this.spellLights.push({ light, age: 1, maxAge: 1, peakIntensity: 0 });
    }

    // 5. UV-Eroded Shader Shockwave Ring Pool (ZERO plain solid rings!)
    const ringGeo = new THREE.PlaneGeometry(2.0, 2.0);
    ringGeo.rotateX(-Math.PI / 2);
    this.rings = new ObjectPool<PooledRing>(
      16,
      32,
      () => {
        const mat = createShockwaveErodeMaterial(0xffffff, vfxTex.texNoiseErode);
        const mesh = new THREE.Mesh(ringGeo, mat);
        mesh.visible = false;
        scene.add(mesh);
        return { mesh, mat, age: 0, maxAge: 0.5, startScale: 0.8, endScale: 16.0 };
      },
      (r) => {
        r.mesh.visible = false;
        r.mesh.rotation.set(0, 0, 0);
        r.age = 0;
      },
    );

    // 5b. Camera-Facing texSoftGlow Star-Flare Pool (Perfect Parry, Impact Bursts)
    const flareGeo = new THREE.PlaneGeometry(2.0, 2.0);
    this.flares = new ObjectPool<PooledFlare>(
      8,
      16,
      () => {
        const mat = new THREE.MeshBasicMaterial({
          color: 0xffffff,
          map: vfxTex.texSoftGlow,
          transparent: true,
          opacity: 0,
          side: THREE.DoubleSide,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        });
        const mesh = new THREE.Mesh(flareGeo, mat);
        mesh.visible = false;
        scene.add(mesh);
        return { mesh, age: 0, maxAge: 0.35, startScale: 1.0, endScale: 8.0 };
      },
      (f) => {
        f.mesh.visible = false;
        f.age = 0;
      },
    );

    // 6. Expanding 3D Mach-Cone Sonic Boom Pool (6 cap)
    const coneGeo = new THREE.ConeGeometry(2.6, 5.2, 24, 1, true);
    coneGeo.rotateX(-Math.PI / 2);
    this.machCones = new ObjectPool<PooledMachCone>(
      3,
      6,
      () => {
        const mat = createMachConeMaterial();
        const mesh = new THREE.Mesh(coneGeo, mat);
        mesh.visible = false;
        scene.add(mesh);
        return { mesh, mat, age: 0, maxAge: 0.42 };
      },
      (c) => {
        c.mesh.visible = false;
        c.age = 0;
      },
    );

    // 7. Massive 3D Space-Time Void Rift Tear Planes Pool (12 cap)
    const riftGeo = new THREE.PlaneGeometry(24, 3.2);
    this.rifts = new ObjectPool<PooledRiftPlane>(
      6,
      12,
      () => {
        const mat = createVoidRiftTearMaterial(vfxTex.texNoiseErode);
        const mesh = new THREE.Mesh(riftGeo, mat);
        mesh.visible = false;
        scene.add(mesh);
        return { mesh, mat, age: 0, maxAge: 0.9, blazing: false };
      },
      (r) => {
        r.mesh.visible = false;
        r.age = 0;
        r.blazing = false;
      },
    );

    // 8. Crossed Scrolling Fire-Tongue / Energy Pillar Sheets (ZERO plain cylinders!)
    const f1 = new THREE.PlaneGeometry(3.4, 1.0);
    f1.translate(0, 0.5, 0);
    const f2 = f1.clone();
    f2.rotateY(Math.PI / 3);
    const f3 = f1.clone();
    f3.rotateY((2 * Math.PI) / 3);
    const pillarGeo = mergeGeometries([f1, f2, f3], false);
    f1.dispose();
    f2.dispose();
    f3.dispose();
    this.pillars = new ObjectPool<PooledPillar>(
      8,
      16,
      () => {
        const mat = createFireTongueMaterial(0xff6b22, vfxTex.texNoiseErode);
        const mesh = new THREE.Mesh(pillarGeo, mat);
        mesh.visible = false;
        scene.add(mesh);
        return { mesh, mat, age: 0, maxAge: 1.2, maxHeight: 16 };
      },
      (p) => {
        p.mesh.visible = false;
        p.age = 0;
      },
    );

    // 9. Scorch / Crater Ground Decal Pool (20 cap)
    const decalGeo = new THREE.PlaneGeometry(7.5, 7.5);
    decalGeo.rotateX(-Math.PI / 2);
    this.decals = new ObjectPool<PooledDecal>(
      10,
      20,
      () => {
        const mat = new THREE.MeshBasicMaterial({
          map: textures.scorchDecal,
          transparent: true,
          opacity: 0,
          depthWrite: false,
        });
        const mesh = new THREE.Mesh(decalGeo, mat);
        mesh.visible = false;
        scene.add(mesh);
        return { mesh, age: 0, maxAge: 12 };
      },
      (d) => {
        d.mesh.visible = false;
        d.age = 0;
      },
    );

    // 10. Pool of 2 Dark Silhouette Afterimage Ghosts for Perfect Dodge (zero GC allocations!)
    const silBodyGeo = new THREE.CapsuleGeometry(0.24, 0.72, 4, 8);
    silBodyGeo.translate(0, 0.88, 0);
    const silHeadGeo = new THREE.SphereGeometry(0.17, 8, 6);
    silHeadGeo.translate(0, 1.44, 0.06);
    const silGeo = mergeGeometries([silBodyGeo, silHeadGeo], false);
    silBodyGeo.dispose();
    silHeadGeo.dispose();
    for (let i = 0; i < 2; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0x0b0d14,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(silGeo, mat);
      const group = new THREE.Group();
      group.add(mesh);
      group.visible = false;
      scene.add(group);
      this.afterimages.push({ group, mat, age: 0, maxAge: 0.28, active: false });
    }

    // Sekiro-Style Grounded Perfect Parry: ZERO giant rings/explosions/B&W blackout!
    // Directional tangential razor-thin spark shower + pinpoint 0.35m 65ms contact glint + subtle +0.35 bloom accent
    bus.on('combat:perfectParry', ({ position, tangent }) => {
      this.spawnParrySparkShower(position, tangent, 30, 13.5, 0.22, 0.45);
      this.spawnStarFlare(position, 0xfff7df, 0.14, 0.35, 0.065);
      this.flashSpellLight(position, 0xffd288, 10, 14, 0.14);
      this.engine?.pulseBloom(0.35);
    });

    // Normal Weapon Block: 6-8 tiny dull sparks spraying off weapon blade
    bus.on('combat:normalBlock', ({ position }) => {
      this.spawnParrySparkShower(position, undefined, 7, 7.5, 0.14, 0.28);
    });

    // Perfect Dodge (Near-Miss): 1-2 dark silhouette afterimages + brief dark edge vignette pulse (ZERO explosions!)
    bus.on('combat:perfectDodge', ({ position, yaw, dirX, dirZ }) => {
      this.spawnDodgeAfterimage(position, yaw, dirX, dirZ, 0.0);
      this.spawnDodgeAfterimage(position, yaw, dirX, dirZ, 0.45);
      this.engine?.pulseDodgeVignette(0.24);
    });
  }

  /** Connects ImpactDirector directly to Engine & AudioEngine for zero-latency 3-beat sakuga impacts. */
  bindDirector(engine: Engine, audio: AudioEngine): void {
    this.engine = engine;
    this.audio = audio;
  }

  /**
   * THE SIGNATURE 3-BEAT VISCERAL IMPACT DIRECTOR:
   * - LIGHT: Heavy Slam / Perfect Parry
   * - HEAVY: Glacial Nova / Crystal Shatter / Phoenix Inferno Impact
   * - ULTIMATE: Dimension Cleave Sakuga / Chrono Rebirth Supernova
   */
  triggerImpact(tier: ImpactTier, worldPos: THREE.Vector3): void {
    const blackoutMs = tier === 'ULTIMATE' ? 48 : tier === 'HEAVY' ? 38 : 22;
    const invertMs = tier === 'ULTIMATE' ? 72 : tier === 'HEAVY' ? 58 : 34;
    const bloomBoost = tier === 'ULTIMATE' ? 1.9 : tier === 'HEAVY' ? 1.4 : 0.85;
    const blackoutStr = tier === 'ULTIMATE' ? 0.98 : tier === 'HEAVY' ? 0.9 : 0.82;
    const invertStr = tier === 'ULTIMATE' ? 1.0 : tier === 'HEAVY' ? 0.92 : 0.72;
    const hitStop = tier === 'ULTIMATE' ? 0.055 : tier === 'HEAVY' ? 0.042 : 0.032;

    // Beat 1: Instant Hit-Stop + Millisecond Blackout + Silence Dip + Inward FOV Snap (-7°)
    bus.emit('combat:hitstop', { duration: hitStop, timeScale: 0.02 });
    this.engine?.triggerImpactFrame(blackoutMs, invertMs, bloomBoost, blackoutStr, invertStr);
    if (tier !== 'LIGHT') {
      this.audio?.triggerSakugaSilence(blackoutMs);
    }
    bus.emit('camera:fovSurge', { delta: tier === 'LIGHT' ? -4 : -7, duration: 0.06 });

    // Schedule Beat 2 & Beat 3 right as blackout transitions into high-contrast impact frame!
    this.pendingWhipTimer = blackoutMs * 0.001;
    this.pendingWhipFov = tier === 'ULTIMATE' ? 18 : tier === 'HEAVY' ? 13 : 8;
    this.pendingWhipPos.copy(worldPos);
    this.pendingWhipTier = tier;
  }

  /** Flashes one of 4 pooled dynamic non-shadow PointLights (castShadow = false ALWAYS, intensity 15-45, dist 35-60m). */
  flashSpellLight(pos: THREE.Vector3, colorHex: number, intensity = 28, distance = 45, duration = 0.65): void {
    const slot = this.spellLights[this.lightCursor];
    this.lightCursor = (this.lightCursor + 1) % this.spellLights.length;
    slot.light.position.copy(pos);
    slot.light.color.setHex(colorHex);
    slot.light.distance = distance;
    slot.light.intensity = intensity;
    slot.peakIntensity = intensity;
    slot.age = 0;
    slot.maxAge = Math.max(0.08, duration);
  }

  /** High-velocity instanced spark streaks (1 draw call for up to 400 sparks!). */
  spawnSparks(
    origin: THREE.Vector3,
    colorHex: number,
    count: number,
    speed: number,
    scale = 1.0,
    lifetime = 0.6,
    gravity = -16,
  ): void {
    for (let i = 0; i < count; i++) {
      const s = this.sparks[this.sparkCursor];
      this.sparkCursor = (this.sparkCursor + 1) % MAX_SPARKS;
      s.active = true;
      s.pos.copy(origin);
      const theta = Math.random() * Math.PI * 2;
      const phi = (Math.random() - 0.22) * Math.PI;
      const spd = speed * (0.45 + Math.random() * 0.85);
      s.vel.set(Math.cos(theta) * Math.cos(phi) * spd, Math.sin(phi) * spd + 2.5, Math.sin(theta) * Math.cos(phi) * spd);
      s.color.setHex(colorHex);
      s.age = 0;
      s.maxAge = lifetime * (0.65 + Math.random() * 0.6);
      s.gravity = gravity;
      s.baseScale = scale * (0.7 + Math.random() * 0.7);
      s.coolToEmber = false;
      this.sparkMesh.setColorAt(this.sparkCursor === 0 ? MAX_SPARKS - 1 : this.sparkCursor - 1, s.color);
    }
    if (this.sparkMesh.instanceColor) this.sparkMesh.instanceColor.needsUpdate = true;
  }

  /**
   * Sekiro-style directional tangential spark shower from weapon clash point:
   * 24-36 razor-thin high-velocity spark needles arcing under -18 m/s² gravity,
   * cooling white-hot (#fff7df) -> fiery orange (#ff7b1c) -> dying ember over 0.22-0.45s.
   */
  spawnParrySparkShower(
    origin: THREE.Vector3,
    tangent: THREE.Vector3 | undefined,
    count = 30,
    speed = 13.5,
    minLife = 0.22,
    maxLife = 0.45,
  ): void {
    if (tangent && tangent.lengthSq() > 0.001) {
      _parryRight.copy(tangent).normalize();
    } else {
      _parryRight.set(1, 0.35, 0).normalize();
    }
    for (let i = 0; i < count; i++) {
      const idx = this.sparkCursor;
      const s = this.sparks[idx];
      this.sparkCursor = (this.sparkCursor + 1) % MAX_SPARKS;
      s.active = true;
      s.pos.copy(origin);
      // Fan tangentially along the clash plane (both sides of blade deflection) with tight vertical arc
      const side = Math.random() < 0.72 ? 1 : -1;
      const fanSpread = (Math.random() - 0.5) * 1.15;
      const upKick = (Math.random() - 0.22) * 0.85;
      const spd = speed * (0.45 + Math.random() * 0.9);
      s.vel
        .set(
          _parryRight.x * side + (Math.random() - 0.5) * 0.55 + fanSpread * -_parryRight.z,
          _parryRight.y * 0.65 + upKick + _parryUp.y * 0.18,
          _parryRight.z * side + (Math.random() - 0.5) * 0.55 + fanSpread * _parryRight.x,
        )
        .normalize()
        .multiplyScalar(spd);
      s.color.copy(_whiteHot);
      s.age = 0;
      s.maxAge = minLife + Math.random() * (maxLife - minLife);
      s.gravity = -18.0;
      s.baseScale = 0.24 + Math.random() * 0.14; // 0.22m-0.38m stretched razor needles
      s.coolToEmber = true;
      this.sparkMesh.setColorAt(idx, _whiteHot);
    }
    if (this.sparkMesh.instanceColor) this.sparkMesh.instanceColor.needsUpdate = true;
  }

  /** Spawns a dark semi-transparent silhouette afterimage ghost for Perfect Dodge (dissolves over 0.28s). */
  private spawnDodgeAfterimage(pos: THREE.Vector3, yaw: number, dirX: number, dirZ: number, backOffset: number): void {
    const slot = this.afterimages[this.afterimageCursor];
    this.afterimageCursor = (this.afterimageCursor + 1) % this.afterimages.length;
    slot.active = true;
    slot.age = 0;
    slot.maxAge = 0.28;
    slot.group.visible = true;
    slot.group.position.set(pos.x - dirX * backOffset, pos.y - 0.22, pos.z - dirZ * backOffset);
    // Slight evasive crouch-lean silhouette matching Quickstep stance
    slot.group.rotation.set(0.28, yaw, -dirX * 0.22, 'YXZ');
    slot.mat.opacity = backOffset > 0 ? 0.3 : 0.48;
  }

  /** Tumbling 3D refractive crystal ice shards (1 draw call for up to 120 shards!). */
  spawnCrystalShards(origin: THREE.Vector3, count = 45, speed = 17, colorHex = 0x9eeeff): void {
    for (let i = 0; i < count; i++) {
      const idx = this.shardCursor;
      const sh = this.shards[idx];
      this.shardCursor = (this.shardCursor + 1) % MAX_SHARDS;
      sh.active = true;
      sh.pos.copy(origin).add(new THREE.Vector3((Math.random() - 0.5) * 1.4, Math.random() * 1.6, (Math.random() - 0.5) * 1.4));
      const a = Math.random() * Math.PI * 2;
      const spd = speed * (0.4 + Math.random() * 0.85);
      sh.vel.set(Math.cos(a) * spd, 4 + Math.random() * 10, Math.sin(a) * spd);
      sh.rot.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
      sh.rotVel.set((Math.random() - 0.5) * 14, (Math.random() - 0.5) * 14, (Math.random() - 0.5) * 14);
      sh.color.setHex(colorHex);
      sh.age = 0;
      sh.maxAge = 0.75 + Math.random() * 0.55;
      sh.scale = 0.65 + Math.random() * 1.1;
      this.shardMesh.setColorAt(idx, sh.color);
    }
    if (this.shardMesh.instanceColor) this.shardMesh.instanceColor.needsUpdate = true;
  }

  /** Billowing embers, sub-zero mist clouds, dust plumes & smoke (1 draw call for up to 180 clouds!). */
  spawnClouds(
    origin: THREE.Vector3,
    colorHex: number,
    count: number,
    speed: number,
    startScale = 0.7,
    endScale = 2.8,
    lifetime = 0.9,
    gravity = 2.5,
  ): void {
    for (let i = 0; i < count; i++) {
      const idx = this.cloudCursor;
      const c = this.clouds[idx];
      this.cloudCursor = (this.cloudCursor + 1) % MAX_CLOUDS;
      c.active = true;
      c.pos.copy(origin).add(new THREE.Vector3((Math.random() - 0.5) * 2.2, Math.random() * 1.2, (Math.random() - 0.5) * 2.2));
      const a = Math.random() * Math.PI * 2;
      const spd = speed * (0.3 + Math.random() * 0.8);
      c.vel.set(Math.cos(a) * spd, (Math.random() * 0.6 + 0.2) * speed, Math.sin(a) * spd);
      c.color.setHex(colorHex);
      c.age = 0;
      c.maxAge = lifetime * (0.7 + Math.random() * 0.55);
      c.gravity = gravity;
      c.startScale = startScale * (0.75 + Math.random() * 0.5);
      c.endScale = endScale * (0.75 + Math.random() * 0.5);
      this.cloudMesh.setColorAt(idx, c.color);
    }
    if (this.cloudMesh.instanceColor) this.cloudMesh.instanceColor.needsUpdate = true;
  }

  /** Backwards-compatible unified burst helper routing cleanly into instanced sparks + clouds! */
  spawnBurst(
    origin: THREE.Vector3,
    colorHex: number,
    count: number,
    speed: number,
    scale = 0.6,
    lifetime = 0.6,
    gravity = -12,
  ): void {
    const sparkN = Math.max(2, Math.round(count * 0.72));
    const cloudN = Math.max(1, Math.round(count * 0.28));
    this.spawnSparks(origin, colorHex, sparkN, speed * 1.15, scale * 1.35, lifetime, gravity);
    this.spawnClouds(origin, colorHex, cloudN, speed * 0.45, scale * 0.9, scale * 2.6, lifetime * 1.15, gravity * 0.15);
  }

  spawnRing(
    origin: THREE.Vector3,
    colorHex: number,
    startScale: number,
    endScale: number,
    duration = 0.45,
    verticalLookAt?: THREE.Vector3,
  ): void {
    const r = this.rings.acquire();
    r.mesh.visible = true;
    r.mesh.position.copy(origin);
    if (verticalLookAt) {
      r.mesh.lookAt(verticalLookAt);
      r.mesh.rotateX(Math.PI / 2);
    } else {
      r.mesh.rotation.set(0, 0, 0);
      r.mesh.position.y += 0.14;
    }
    r.age = 0;
    r.maxAge = duration;
    r.startScale = startScale;
    r.endScale = endScale;
    (r.mat.uniforms.uColor.value as THREE.Color).setHex(colorHex);
    r.mat.uniforms.uProgress.value = 0;
    r.mat.uniforms.uOpacity.value = 0.98;
    r.mesh.scale.setScalar(startScale);
  }

  /** Blinding camera-facing texSoftGlow star-flare flash for Perfect Parries & spell detonations! */
  spawnStarFlare(origin: THREE.Vector3, colorHex: number, startScale = 1.5, endScale = 9.0, duration = 0.32): void {
    const f = this.flares.acquire();
    f.mesh.visible = true;
    f.mesh.position.copy(origin);
    f.age = 0;
    f.maxAge = duration;
    f.startScale = startScale;
    f.endScale = endScale;
    const mat = f.mesh.material as THREE.MeshBasicMaterial;
    mat.color.setHex(colorHex);
    mat.opacity = 1.0;
    f.mesh.scale.setScalar(startScale);
  }

  /** Expanding 3D Mach-Cone sonic boom ring for Spacebar Aerial Dash Surge! */
  spawnMachCone(origin: THREE.Vector3, dir: THREE.Vector3, colorHex = 0x7ceeff): void {
    const c = this.machCones.acquire();
    c.mesh.visible = true;
    c.mesh.position.copy(origin);
    _lookTarget.copy(origin).add(dir);
    c.mesh.lookAt(_lookTarget);
    c.mat.uniforms.uColor.value.setHex(colorHex);
    c.mat.uniforms.uOpacity.value = 0.95;
    c.age = 0;
    c.maxAge = 0.44;
    c.mesh.scale.set(0.5, 0.5, 0.5);
  }

  /** Massive 3D Space-Time Void Rift Tear Plane (pitch-black singularity center + violet-cyan or blazing flame edge!). */
  spawnRiftPlane(center: THREE.Vector3, normal: THREE.Vector3, blazing = false): void {
    const r = this.rifts.acquire();
    r.mesh.visible = true;
    r.mesh.position.copy(center);
    r.mesh.lookAt(center.x + normal.x, center.y + normal.y, center.z + normal.z);
    r.mesh.rotateY(Math.PI / 2);
    r.age = 0;
    r.maxAge = blazing ? 5.0 : 1.05;
    r.blazing = blazing;
    r.mat.uniforms.uBlazing.value = blazing ? 1.0 : 0.0;
    r.mat.uniforms.uOpacity.value = 1.0;
    r.mesh.scale.set(1.25, blazing ? 2.4 : 1.1, 1);

    if (blazing) {
      this.activeFireWalls.push({ pos: center.clone(), radius: 6.5, remaining: 5.0 });
    }
  }

  /** Towering erupting Pillar of Flame / Solar Energy (12m-45m tall!). */
  spawnFlamePillar(pos: THREE.Vector3, colorHex = 0xff6218, radius = 1.6, height = 16, duration = 1.15): void {
    const p = this.pillars.acquire();
    p.mesh.visible = true;
    p.mesh.position.copy(pos);
    p.age = 0;
    p.maxAge = duration;
    p.maxHeight = height;
    (p.mat.uniforms.uColor.value as THREE.Color).setHex(colorHex);
    p.mat.uniforms.uOpacity.value = 0.95;
    p.mesh.scale.set(radius, 0.5, radius);
  }

  spawnScorchDecal(pos: THREE.Vector3, scale = 1.4, duration = 12.0): void {
    const d = this.decals.acquire();
    d.mesh.visible = true;
    d.mesh.position.set(pos.x, pos.y + 0.08, pos.z);
    d.mesh.rotation.y = Math.random() * Math.PI * 2;
    d.mesh.scale.setScalar(scale);
    d.age = 0;
    d.maxAge = duration;
    (d.mesh.material as THREE.MeshBasicMaterial).opacity = 0.88;
  }

  clearAll(): void {
    for (let i = 0; i < MAX_SPARKS; i++) {
      this.sparks[i].active = false;
      this.sparkMesh.setMatrixAt(i, _zeroScale);
    }
    this.sparkMesh.instanceMatrix.needsUpdate = true;
    for (let i = 0; i < MAX_SHARDS; i++) {
      this.shards[i].active = false;
      this.shardMesh.setMatrixAt(i, _zeroScale);
    }
    this.shardMesh.instanceMatrix.needsUpdate = true;
    for (let i = 0; i < MAX_CLOUDS; i++) {
      this.clouds[i].active = false;
      this.cloudMesh.setMatrixAt(i, _zeroScale);
    }
    this.cloudMesh.instanceMatrix.needsUpdate = true;

    this.rings.releaseAll();
    this.flares.releaseAll();
    this.machCones.releaseAll();
    this.rifts.releaseAll();
    this.pillars.releaseAll();
    this.decals.releaseAll();
    this.activeFireWalls.length = 0;
    this.fx.clear();
  }

  update(dt: number, unscaledDt = dt, elapsed = 0): void {
    this.fx.update(dt, this.engine ? this.engine.renderer.domElement.height : window.innerHeight);
    // Beat 2 & Beat 3 delayed detonation whip right after millisecond blackout!
    if (this.pendingWhipTimer > 0) {
      this.pendingWhipTimer -= unscaledDt;
      if (this.pendingWhipTimer <= 0) {
        const tier = this.pendingWhipTier;
        this.engine?.triggerRadialShockwave(
          this.pendingWhipPos,
          tier === 'ULTIMATE' ? 1.15 : tier === 'HEAVY' ? 0.85 : 0.45,
          tier === 'ULTIMATE' ? 0.52 : 0.38,
        );
        if (tier !== 'LIGHT') {
          this.engine?.triggerSpeedLines(tier === 'ULTIMATE' ? 0.95 : 0.65, 0.36);
        }
        bus.emit('camera:fovSurge', { delta: this.pendingWhipFov, duration: 0.32 });
        bus.emit('camera:trauma', { amount: tier === 'ULTIMATE' ? 0.95 : tier === 'HEAVY' ? 0.68 : 0.38 });
        bus.emit('audio:sfx', {
          name: tier === 'ULTIMATE' ? 'impact_ultimate' : tier === 'HEAVY' ? 'impact_heavy' : 'impact_light',
        });
      }
    }

    // Update 4 pooled dynamic non-shadow spell lights
    for (let i = 0; i < this.spellLights.length; i++) {
      const slot = this.spellLights[i];
      if (slot.age < slot.maxAge) {
        slot.age += unscaledDt;
        const t = Math.min(1, slot.age / slot.maxAge);
        slot.light.intensity = slot.peakIntensity * Math.pow(1 - t, 1.8);
        if (t >= 1) slot.light.intensity = 0;
      }
    }

    // Update Instanced Sparks (velocity-stretched streaks + white-hot -> orange -> ember cooling!)
    let sparksDirty = false;
    let sparkColorsDirty = false;
    for (let i = 0; i < MAX_SPARKS; i++) {
      const s = this.sparks[i];
      if (!s.active) continue;
      sparksDirty = true;
      s.age += dt;
      if (s.age >= s.maxAge) {
        s.active = false;
        this.sparkMesh.setMatrixAt(i, _zeroScale);
        continue;
      }
      s.vel.y += s.gravity * dt;
      s.pos.addScaledVector(s.vel, dt);
      const t = s.age / s.maxAge;
      const life = 1 - t;
      _dummy.position.copy(s.pos);
      _lookTarget.copy(s.pos).add(s.vel);
      _dummy.lookAt(_lookTarget);
      if (s.coolToEmber) {
        // Razor-thin 0.015m spark needle cooling white-hot -> fiery orange -> dying ember
        const thin = 0.08 * (0.35 + life * 0.65);
        const len = s.baseScale * Math.min(2.2, Math.max(0.55, s.vel.length() * 0.14));
        _dummy.scale.set(thin, thin, len);
        if (t < 0.45) {
          _tmpCol.copy(_whiteHot).lerp(_fieryOrange, t / 0.45);
        } else {
          _tmpCol.copy(_fieryOrange).lerp(_dyingEmber, (t - 0.45) / 0.55);
        }
        this.sparkMesh.setColorAt(i, _tmpCol);
        sparkColorsDirty = true;
      } else {
        const spd = Math.min(3.5, Math.max(0.5, s.vel.length() * 0.14));
        _dummy.scale.set(s.baseScale * life, s.baseScale * life, s.baseScale * life * spd);
      }
      _dummy.updateMatrix();
      this.sparkMesh.setMatrixAt(i, _dummy.matrix);
    }
    if (sparksDirty) this.sparkMesh.instanceMatrix.needsUpdate = true;
    if (sparkColorsDirty && this.sparkMesh.instanceColor) this.sparkMesh.instanceColor.needsUpdate = true;

    // Update Perfect Dodge Silhouette Afterimages (dissolve smoothly over 0.28s)
    for (let i = 0; i < this.afterimages.length; i++) {
      const a = this.afterimages[i];
      if (!a.active) continue;
      a.age += unscaledDt;
      if (a.age >= a.maxAge) {
        a.active = false;
        a.group.visible = false;
        continue;
      }
      const remain = 1 - a.age / a.maxAge;
      a.mat.opacity = 0.46 * remain * remain;
    }

    // Update Instanced 3D Crystal Shards
    let shardsDirty = false;
    for (let i = 0; i < MAX_SHARDS; i++) {
      const sh = this.shards[i];
      if (!sh.active) continue;
      shardsDirty = true;
      sh.age += dt;
      if (sh.age >= sh.maxAge) {
        sh.active = false;
        this.shardMesh.setMatrixAt(i, _zeroScale);
        continue;
      }
      sh.vel.y -= 24 * dt;
      sh.pos.addScaledVector(sh.vel, dt);
      sh.rot.x += sh.rotVel.x * dt;
      sh.rot.y += sh.rotVel.y * dt;
      sh.rot.z += sh.rotVel.z * dt;
      const life = 1 - sh.age / sh.maxAge;
      _dummy.position.copy(sh.pos);
      _dummy.rotation.copy(sh.rot);
      _dummy.scale.setScalar(sh.scale * (0.2 + life * 0.8));
      _dummy.updateMatrix();
      this.shardMesh.setMatrixAt(i, _dummy.matrix);
    }
    if (shardsDirty) this.shardMesh.instanceMatrix.needsUpdate = true;

    // Update Instanced Camera-Facing Billboarded Wispy Smoke / Mist / Dust Quads
    const camQuat = this.engine?.camera.quaternion;
    let cloudsDirty = false;
    for (let i = 0; i < MAX_CLOUDS; i++) {
      const c = this.clouds[i];
      if (!c.active) continue;
      cloudsDirty = true;
      c.age += dt;
      if (c.age >= c.maxAge) {
        c.active = false;
        this.cloudMesh.setMatrixAt(i, _zeroScale);
        continue;
      }
      c.vel.y += c.gravity * dt;
      c.pos.addScaledVector(c.vel, dt);
      const t = c.age / c.maxAge;
      const sc = (c.startScale + (c.endScale - c.startScale) * t) * Math.sin((1 - t) * Math.PI * 0.5);
      _dummy.position.copy(c.pos);
      if (camQuat) {
        _dummy.quaternion.copy(camQuat);
        _dummy.rotateZ(t * 1.4 + i * 0.7);
      } else {
        _dummy.rotation.set(0, t * 2, 0);
      }
      _dummy.scale.setScalar(Math.max(0.001, sc));
      _dummy.updateMatrix();
      this.cloudMesh.setMatrixAt(i, _dummy.matrix);
    }
    if (cloudsDirty) this.cloudMesh.instanceMatrix.needsUpdate = true;

    // UV-Eroded Shockwave Rings
    this.rings.forEachActive((r) => {
      r.age += dt;
      if (r.age >= r.maxAge) return true;
      const t = r.age / r.maxAge;
      const ease = 1 - Math.pow(1 - t, 3);
      r.mesh.scale.setScalar(r.startScale + (r.endScale - r.startScale) * ease);
      r.mat.uniforms.uProgress.value = t;
      r.mat.uniforms.uOpacity.value = (1 - t) * 0.96;
      return false;
    });

    // Camera-Facing Star-Flare Bursts
    this.flares.forEachActive((f) => {
      f.age += unscaledDt;
      if (f.age >= f.maxAge) return true;
      const t = f.age / f.maxAge;
      const ease = 1 - Math.pow(1 - t, 3);
      f.mesh.scale.setScalar(f.startScale + (f.endScale - f.startScale) * ease);
      if (camQuat) f.mesh.quaternion.copy(camQuat);
      (f.mesh.material as THREE.MeshBasicMaterial).opacity = Math.pow(1 - t, 1.6);
      return false;
    });

    // Mach-Cone Sonic Booms
    this.machCones.forEachActive((c) => {
      c.age += dt;
      if (c.age >= c.maxAge) return true;
      const t = c.age / c.maxAge;
      const ease = 1 - Math.pow(1 - t, 3);
      c.mesh.scale.set(0.7 + ease * 3.8, 0.7 + ease * 3.8, 0.6 + ease * 2.2);
      c.mat.uniforms.uOpacity.value = (1 - t) * 0.95;
      return false;
    });

    // 3D Void Rift Tear Planes
    this.rifts.forEachActive((r) => {
      r.age += dt;
      if (r.age >= r.maxAge) return true;
      const t = r.age / r.maxAge;
      r.mat.uniforms.uTime.value = elapsed;
      r.mat.uniforms.uOpacity.value = r.blazing ? 1 - t * 0.55 : 1 - t * t;
      if (r.blazing && Math.random() < dt * 16) {
        this.spawnSparks(r.mesh.position, 0xff6b22, 3, 7, 1.1, 0.5, 4);
      }
      return false;
    });

    // Crossed Scrolling Fire-Tongue / Energy Pillars
    this.pillars.forEachActive((p) => {
      p.age += dt;
      if (p.age >= p.maxAge) return true;
      const t = p.age / p.maxAge;
      const grow = Math.min(1, t * 4.5);
      p.mesh.scale.y = Math.max(0.2, p.maxHeight * grow);
      p.mesh.rotation.y += dt * 1.4;
      p.mat.uniforms.uTime.value = elapsed;
      p.mat.uniforms.uOpacity.value = Math.max(0, (1 - t) * 0.96);
      return false;
    });

    // Ground Decals
    this.decals.forEachActive((d) => {
      d.age += dt;
      if (d.age >= d.maxAge) return true;
      const fade = d.age > d.maxAge - 2 ? (d.maxAge - d.age) * 0.5 : 1;
      (d.mesh.material as THREE.MeshBasicMaterial).opacity = fade * 0.88;
      return false;
    });

    for (let i = this.activeFireWalls.length - 1; i >= 0; i--) {
      this.activeFireWalls[i].remaining -= dt;
      if (this.activeFireWalls[i].remaining <= 0) {
        this.activeFireWalls.splice(i, 1);
      }
    }
  }
}
