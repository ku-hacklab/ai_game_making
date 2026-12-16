import * as THREE from 'three';
import { ObjectPool } from '../core/ObjectPool';
import type { BakedTextures } from '../shaders/TextureBaker';
import type { Engine } from '../core/Engine';
import type { AudioEngine } from '../audio/AudioEngine';
import { createMachConeMaterial, createVoidRiftTearMaterial } from '../shaders/SpellShaders';
import { bus } from '../core/EventBus';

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
  private readonly machCones: ObjectPool<PooledMachCone>;
  private readonly rifts: ObjectPool<PooledRiftPlane>;
  private readonly pillars: ObjectPool<PooledPillar>;
  private readonly decals: ObjectPool<PooledDecal>;

  // Pool of 4 bright dynamic non-shadow PointLights for spell illumination
  private readonly spellLights: SpellLightSlot[] = [];
  private lightCursor = 0;

  // ImpactDirector direct bindings
  private engine: Engine | null = null;
  private audio: AudioEngine | null = null;
  private pendingWhipTimer = 0;
  private pendingWhipFov = 0;
  private pendingWhipPos = new THREE.Vector3();
  private pendingWhipTier: ImpactTier = 'LIGHT';

  readonly activeFireWalls: Array<{ pos: THREE.Vector3; radius: number; remaining: number }> = [];

  constructor(scene: THREE.Scene, textures: BakedTextures) {
    // 1. InstancedMesh Velocity-Stretched Spark Streaks (1 draw call for 400 sparks!)
    const sparkGeo = new THREE.ConeGeometry(0.06, 0.85, 4);
    sparkGeo.rotateX(Math.PI / 2);
    const sparkMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.96,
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

    // 3. InstancedMesh Billowing Embers / Steam / Smoke Clouds (1 draw call for 180 clouds!)
    const cloudGeo = new THREE.IcosahedronGeometry(0.55, 1);
    const cloudMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.55,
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

    // 5. Colossal Shockwave Ring Pool (32 cap)
    const ringGeo = new THREE.RingGeometry(0.72, 1.0, 36);
    ringGeo.rotateX(-Math.PI / 2);
    this.rings = new ObjectPool<PooledRing>(
      16,
      32,
      () => {
        const mat = new THREE.MeshBasicMaterial({
          color: 0xffffff,
          transparent: true,
          opacity: 0,
          side: THREE.DoubleSide,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        });
        const mesh = new THREE.Mesh(ringGeo, mat);
        mesh.visible = false;
        scene.add(mesh);
        return { mesh, age: 0, maxAge: 0.5, startScale: 0.8, endScale: 16.0 };
      },
      (r) => {
        r.mesh.visible = false;
        r.mesh.rotation.set(0, 0, 0);
        r.age = 0;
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
        const mat = createVoidRiftTearMaterial();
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

    // 8. Towering Erupting Flame / Energy Pillars Pool (16 cap)
    const pillarGeo = new THREE.CylinderGeometry(1.1, 2.4, 1.0, 12, 1, true);
    pillarGeo.translate(0, 0.5, 0);
    this.pillars = new ObjectPool<PooledPillar>(
      8,
      16,
      () => {
        const mat = new THREE.MeshBasicMaterial({
          color: 0xff6b22,
          transparent: true,
          opacity: 0,
          side: THREE.DoubleSide,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        });
        const mesh = new THREE.Mesh(pillarGeo, mat);
        mesh.visible = false;
        scene.add(mesh);
        return { mesh, age: 0, maxAge: 1.2, maxHeight: 16 };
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

    // Baseball Perfect Parry star-flare spectacle!
    bus.on('combat:perfectParry', ({ position }) => {
      this.spawnSparks(position, 0xffe066, 60, 20, 1.35, 0.65, -16);
      this.spawnRing(position, 0xfff0a0, 0.8, 12.5, 0.38);
      this.spawnRing(position, 0xffb833, 0.4, 19.0, 0.52);
      this.flashSpellLight(position, 0xffd24c, 32, 42, 0.45);
      this.triggerImpact('LIGHT', position);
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
      this.sparkMesh.setColorAt(this.sparkCursor === 0 ? MAX_SPARKS - 1 : this.sparkCursor - 1, s.color);
    }
    if (this.sparkMesh.instanceColor) this.sparkMesh.instanceColor.needsUpdate = true;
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
    const mat = r.mesh.material as THREE.MeshBasicMaterial;
    mat.color.setHex(colorHex);
    mat.opacity = 0.96;
    r.mesh.scale.setScalar(startScale);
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
    const mat = p.mesh.material as THREE.MeshBasicMaterial;
    mat.color.setHex(colorHex);
    mat.opacity = 0.9;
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
    this.machCones.releaseAll();
    this.rifts.releaseAll();
    this.pillars.releaseAll();
    this.decals.releaseAll();
    this.activeFireWalls.length = 0;
  }

  update(dt: number, unscaledDt = dt, elapsed = 0): void {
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

    // Update Instanced Sparks (velocity-stretched streaks!)
    let sparksDirty = false;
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
      const life = 1 - s.age / s.maxAge;
      const spd = Math.min(3.5, Math.max(0.5, s.vel.length() * 0.14));
      _dummy.position.copy(s.pos);
      _lookTarget.copy(s.pos).add(s.vel);
      _dummy.lookAt(_lookTarget);
      _dummy.scale.set(s.baseScale * life, s.baseScale * life, s.baseScale * life * spd);
      _dummy.updateMatrix();
      this.sparkMesh.setMatrixAt(i, _dummy.matrix);
    }
    if (sparksDirty) this.sparkMesh.instanceMatrix.needsUpdate = true;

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

    // Update Instanced Ember / Smoke / Mist Clouds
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
      _dummy.rotation.set(t * 2, t * 3, 0);
      _dummy.scale.setScalar(Math.max(0.001, sc));
      _dummy.updateMatrix();
      this.cloudMesh.setMatrixAt(i, _dummy.matrix);
    }
    if (cloudsDirty) this.cloudMesh.instanceMatrix.needsUpdate = true;

    // Shockwave Rings
    this.rings.forEachActive((r) => {
      r.age += dt;
      if (r.age >= r.maxAge) return true;
      const t = r.age / r.maxAge;
      const ease = 1 - Math.pow(1 - t, 3);
      r.mesh.scale.setScalar(r.startScale + (r.endScale - r.startScale) * ease);
      (r.mesh.material as THREE.MeshBasicMaterial).opacity = (1 - t) * 0.94;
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

    // Towering Erupting Flame / Energy Pillars
    this.pillars.forEachActive((p) => {
      p.age += dt;
      if (p.age >= p.maxAge) return true;
      const t = p.age / p.maxAge;
      const grow = Math.min(1, t * 4.5);
      p.mesh.scale.y = Math.max(0.2, p.maxHeight * grow);
      p.mesh.rotation.y += dt * 4.5;
      (p.mesh.material as THREE.MeshBasicMaterial).opacity = Math.max(0, (1 - t) * 0.88);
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
