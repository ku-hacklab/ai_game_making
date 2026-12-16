import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { SPELL_CONFIG } from './CombatConstants';
import type { PlayerLike } from '../game/PlayerLike';
import type { Engine } from '../core/Engine';
import type { InputManager, SliceLineScreen } from '../core/InputManager';
import type { AudioEngine } from '../audio/AudioEngine';
import type { TerrainSystem } from '../world/TerrainSystem';
import type { RiverWater } from '../world/RiverWater';
import type { WorldInteractivity } from '../world/WorldInteractivity';
import type { VFXManager } from '../vfx/VFXManager';
import type { BakedTextures } from '../shaders/TextureBaker';
import type { MeshSlicer } from './MeshSlicer';
import type { EnemyBase } from '../entities/EnemyBase';
import type { EnemyManager } from '../entities/EnemyManager';
import {
  createIceFresnelMaterial,
  createPhoenixFlameMaterial,
  createSacredRuneMaterial,
} from '../shaders/SpellShaders';

const _fxP = new THREE.Vector3();
import { bus } from '../core/EventBus';

export interface FrozenZone {
  mesh: THREE.Mesh;
  mat: THREE.ShaderMaterial;
  center: THREE.Vector3;
  radius: number;
  remaining: number;
}

interface GlacialLance {
  mesh: THREE.Mesh;
  origin: THREE.Vector3;
  target: THREE.Vector3;
  dir: THREE.Vector3;
  age: number;
  flightTime: number;
  detonated: boolean;
  chargeMult: number;
  overcharged: boolean;
}

interface IceSpireItem {
  active: boolean;
  pos: THREE.Vector3;
  rotY: number;
  tiltX: number;
  tiltZ: number;
  targetH: number;
  radius: number;
  delay: number;
  age: number;
  maxAge: number;
}

interface ActivePhoenixWyrm {
  group: THREE.Group;
  segments: THREE.Mesh[];
  leftWing: THREE.Mesh;
  rightWing: THREE.Mesh;
  light: THREE.PointLight;
  origin: THREE.Vector3;
  dir: THREE.Vector3;
  age: number;
  maxAge: number;
  dealtImpact: boolean;
  chargeMult: number;
  overcharged: boolean;
}

interface RuneCircleItem {
  mesh: THREE.Mesh;
  mat: THREE.ShaderMaterial;
  age: number;
  maxAge: number;
  spin: number;
  targetScale: number;
}

const MAX_SPIRES = 36;
const _spireDummy = new THREE.Object3D();
const _spireZero = new THREE.Matrix4().makeScale(0, 0, 0);

/**
 * Aetherfall-Tier Colossal Combat Spell System (Strictly 60 FPS & Zero-GC Pools):
 * - [1] GLACIAL SOVEREIGN: 8m + 12m counter-rotating GLSL frost runes -> hyper-velocity Refractive Glacial Lance ->
 *       HEAVY Impact Frame + 22 jagged translucent GLSL ice spires (3.5-8.5m tall!) + sub-zero mist + 50-shard Shatter!
 * - [2] DIMENSION CLEAVE: 0.04x Chrono-Slash indigo focus + 3D razor laser plane preview ->
 *       ULTIMATE Impact Sequence (48ms blackout+silence -> stark B&W impact frame + Bloom 2.4 + 12-20px Reality Split) ->
 *       massive 3D Space-Time Void Rift Tears -> 0.35s freeze -> "KASHING!" 200-spark slide-off + 28m supersonic shockwave!
 * - [3] PHOENIX INFERNO: Colossal 16m molten-gold rune sky portal -> animated multi-segment 14m-wingspan Fire Phoenix/Dragon ->
 *       HEAVY Impact Frame + 6 towering 12-18m flame pillars + 150 embers + dark smoke + blazing ground trails!
 * - All 3 Elemental Overkill Combos: DIMENSIONAL SHATTER (2.5x), MELTDOWN STEAM BLAST (1.8x), BLAZING RIFT SLASH (5s fire wall).
 */
export class SpellSystem {
  private readonly scene: THREE.Scene;
  private readonly engine: Engine;
  private readonly input: InputManager;
  private readonly audio: AudioEngine;
  private readonly terrain: TerrainSystem;
  private readonly river: RiverWater;
  private readonly interactivity: WorldInteractivity;
  private readonly vfx: VFXManager;
  private readonly slicer: MeshSlicer;

  iceCd = 0;
  cleaveCd = 0;
  phoenixCd = 0;

  readonly frozenZones: FrozenZone[] = [];
  private readonly activeLances: GlacialLance[] = [];
  private readonly spireMesh: THREE.InstancedMesh;
  private readonly spires: IceSpireItem[] = [];
  private spireCursor = 0;

  private readonly activeWyrms: ActivePhoenixWyrm[] = [];
  private readonly wyrmLight = new THREE.PointLight(0xff5e18, 0, 56, 1.35);
  private readonly runeRings: RuneCircleItem[] = [];
  private readonly previewLasers: THREE.Mesh[] = [];

  private readonly iceMat: THREE.ShaderMaterial;
  private readonly flameMat: THREE.ShaderMaterial;
  private readonly lanceGeo: THREE.BufferGeometry;
  private readonly runeGeo: THREE.PlaneGeometry;

  private cleaveFocusActive = false;
  private cleaveFocusTimer = 0;
  private pendingSheatheTimer = 0;
  private pendingSheathePos = new THREE.Vector3();

  // Hold-to-Charge Elemental Ritual State & Pre-Allocated Non-Geometric Rune Arrays (ZERO runtime allocations!)
  private chargingSlot: 0 | 1 | 3 = 0;
  private chargeTime = 0;
  private overchargeChimed = false;
  private readonly ritualGroup = new THREE.Group();
  private readonly heroRuneOuter: THREE.Mesh;
  private readonly heroRuneInner: THREE.Mesh;
  private readonly heroRuneHalo: THREE.Mesh;
  private readonly coreRuneMain: THREE.Mesh;
  private readonly coreRuneTilt: THREE.Mesh;
  private readonly chargeSpears: THREE.Mesh[] = [];
  private readonly _chargeDir = new THREE.Vector3();
  private readonly _chargeTarget = new THREE.Vector3();
  private readonly _aimFwd = new THREE.Vector3();
  private readonly _aimPt = new THREE.Vector3();
  private readonly _chargeParticlePos = new THREE.Vector3();

  onSliceConstructs?: (center: THREE.Vector3, radius: number) => number;
  onIceCoreCheck?: (center: THREE.Vector3, radius: number) => void;

  constructor(
    scene: THREE.Scene,
    engine: Engine,
    input: InputManager,
    audio: AudioEngine,
    terrain: TerrainSystem,
    river: RiverWater,
    interactivity: WorldInteractivity,
    vfx: VFXManager,
    slicer: MeshSlicer,
    _textures: BakedTextures,
  ) {
    this.scene = scene;
    this.wyrmLight.castShadow = false;
    scene.add(this.wyrmLight);
    this.engine = engine;
    this.input = input;
    this.audio = audio;
    this.terrain = terrain;
    this.river = river;
    this.interactivity = interactivity;
    this.vfx = vfx;
    this.slicer = slicer;
    this.iceMat = createIceFresnelMaterial();
    this.flameMat = createPhoenixFlameMaterial(vfx.vfxTex.texNoiseErode);
    this.lanceGeo = this.buildFacetedCrystalCluster(0.52, 5.2);
    this.lanceGeo.rotateX(Math.PI / 2);
    this.runeGeo = new THREE.PlaneGeometry(1, 1);

    // Pre-allocated InstancedMesh for 36 sculpted faceted irregular Fresnel ice crystal clusters (ZERO plain cones!)
    const spireGeo = this.buildFacetedCrystalCluster(0.88, 1.0);
    this.spireMesh = new THREE.InstancedMesh(spireGeo, this.iceMat, MAX_SPIRES);
    this.spireMesh.frustumCulled = false;
    this.spireMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < MAX_SPIRES; i++) {
      this.spires.push({
        active: false,
        pos: new THREE.Vector3(),
        rotY: 0,
        tiltX: 0,
        tiltZ: 0,
        targetH: 5,
        radius: 1,
        delay: 0,
        age: 0,
        maxAge: 3.2,
      });
      this.spireMesh.setMatrixAt(i, _spireZero);
    }
    this.spireMesh.instanceMatrix.needsUpdate = true;
    scene.add(this.spireMesh);

    // Pre-allocated 3D UV-Eroded Plasma Razor Preview Planes for Dimension Cleave drag lines (up to 3 lines)
    const laserGeo = new THREE.PlaneGeometry(36, 0.42);
    for (let i = 0; i < 3; i++) {
      const m = new THREE.Mesh(
        laserGeo,
        new THREE.MeshBasicMaterial({
          color: 0x38e8ff,
          map: vfx.vfxTex.texSparkStreak,
          transparent: true,
          opacity: 0.92,
          side: THREE.DoubleSide,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      );
      m.visible = false;
      scene.add(m);
      this.previewLasers.push(m);
    }

    // Pre-allocate Hold-to-Charge Ritual Rune Circles & Floating Ice Spears (ZERO runtime allocations!)
    const mkRitualRune = (col: number, horizontal: boolean) => {
      const mat = createSacredRuneMaterial(col, vfx.vfxTex.texMagicRuneCircle);
      const mesh = new THREE.Mesh(this.runeGeo, mat);
      if (horizontal) mesh.rotation.x = -Math.PI / 2;
      this.ritualGroup.add(mesh);
      return mesh;
    };
    this.heroRuneOuter = mkRitualRune(0x4be0ff, true);
    this.heroRuneInner = mkRitualRune(0xd4f8ff, true);
    this.heroRuneHalo = mkRitualRune(0x52e0ff, false);
    this.coreRuneMain = mkRitualRune(0x52e0ff, true);
    this.coreRuneTilt = mkRitualRune(0xffa438, false);
    for (let i = 0; i < 6; i++) {
      const spear = new THREE.Mesh(this.lanceGeo, this.iceMat);
      spear.scale.setScalar(0.32);
      spear.visible = false;
      this.ritualGroup.add(spear);
      this.chargeSpears.push(spear);
    }
    this.ritualGroup.visible = false;
    scene.add(this.ritualGroup);
  }

  /** Builds a sculpted asymmetric 3-shard faceted crystal cluster (ZERO plain untextured cones!). */
  private buildFacetedCrystalCluster(radius: number, height: number): THREE.BufferGeometry {
    const makeCrystalPrism = (r: number, h: number, tiltX: number, tiltZ: number, ox: number, oz: number) => {
      const g = new THREE.OctahedronGeometry(r, 0);
      g.scale(0.68, h * 0.55 / Math.max(0.01, r), 0.58);
      g.translate(0, h * 0.5, 0);
      g.rotateX(tiltX);
      g.rotateZ(tiltZ);
      g.translate(ox, 0, oz);
      return g.index ? g.toNonIndexed() : g;
    };
    const cMain = makeCrystalPrism(radius, height, 0.05, -0.04, 0, 0);
    const cSideA = makeCrystalPrism(radius * 0.62, height * 0.68, 0.28, 0.24, radius * 0.45, radius * 0.22);
    const cSideB = makeCrystalPrism(radius * 0.55, height * 0.56, -0.24, -0.26, -radius * 0.42, -radius * 0.24);
    const merged = mergeGeometries([cMain, cSideA, cSideB], false);
    cMain.dispose();
    cSideA.dispose();
    cSideB.dispose();
    merged.computeVertexNormals();
    return merged;
  }

  getHudState() {
    return {
      iceCd: this.iceCd,
      iceMax: SPELL_CONFIG.ice.cooldown,
      cleaveCd: this.cleaveCd,
      cleaveMax: SPELL_CONFIG.cleave.cooldown,
      phoenixCd: this.phoenixCd,
      phoenixMax: SPELL_CONFIG.phoenix.cooldown,
    };
  }

  /** Renders blazing 3D laser-plane previews cutting through the world while dragging [2] Dimension Cleave! */
  updatePreviewLasers(lines: SliceLineScreen[], active: SliceLineScreen | null): void {
    const all = active ? [...lines, active] : lines;
    for (let i = 0; i < this.previewLasers.length; i++) {
      const mesh = this.previewLasers[i];
      if (i >= all.length || !this.cleaveFocusActive) {
        mesh.visible = false;
        continue;
      }
      const l = all[i];
      const { plane, rayMid } = this.slicer.screenSegmentToWorldPlane(l.x1, l.y1, l.x2, l.y2, this.engine.camera);
      mesh.visible = true;
      mesh.position.copy(rayMid);
      mesh.lookAt(rayMid.x + plane.normal.x, rayMid.y + plane.normal.y, rayMid.z + plane.normal.z);
      mesh.rotateY(Math.PI / 2);
    }
  }

  castSlot(slot: 1 | 2 | 3, player: PlayerLike, enemies: readonly EnemyBase[], enemyMgr: EnemyManager): void {
    if (slot === 2) {
      this.cancelCharge(player);
      this.beginDimensionCleaveFocus(player);
      return;
    }
    if (slot === 1) {
      if (this.iceCd > 0 || player.aether < SPELL_CONFIG.ice.aether || this.chargingSlot === 1) return;
      this.beginRitualCharge(1, player);
    } else if (slot === 3) {
      if (this.phoenixCd > 0 || player.aether < SPELL_CONFIG.phoenix.aether || this.chargingSlot === 3) return;
      this.beginRitualCharge(3, player);
    }
    void enemies;
    void enemyMgr;
  }

  private beginRitualCharge(slot: 1 | 3, player: PlayerLike): void {
    this.chargingSlot = slot;
    this.chargeTime = 0;
    this.overchargeChimed = false;
    player.channelingSpell = slot;
    player.channelProgress = 0;
    this.ritualGroup.visible = true;

    const isIce = slot === 1;
    const primary = isIce ? 0x4be0ff : 0xff6b1c;
    const secondary = isIce ? 0xd8f8ff : 0xffd24c;
    (this.heroRuneOuter.material as THREE.ShaderMaterial).uniforms.uColor.value.setHex(primary);
    (this.heroRuneInner.material as THREE.ShaderMaterial).uniforms.uColor.value.setHex(secondary);
    (this.heroRuneHalo.material as THREE.ShaderMaterial).uniforms.uColor.value.setHex(primary);
    (this.coreRuneMain.material as THREE.ShaderMaterial).uniforms.uColor.value.setHex(primary);
    (this.coreRuneTilt.material as THREE.ShaderMaterial).uniforms.uColor.value.setHex(secondary);

    this.coreRuneMain.rotation.set(isIce ? -Math.PI / 2 : 0, 0, 0);
    this.coreRuneTilt.visible = !isIce;
    for (let i = 0; i < this.chargeSpears.length; i++) {
      this.chargeSpears[i].visible = isIce;
    }
    bus.emit('audio:sfx', { name: isIce ? 'ice_cast' : 'cleave_focus_start', intensity: 0.6, pitch: 0.8 });
  }

  private cancelCharge(player: PlayerLike): void {
    this.chargingSlot = 0;
    this.chargeTime = 0;
    this.overchargeChimed = false;
    this.ritualGroup.visible = false;
    player.channelingSpell = 0;
    player.channelProgress = 0;
  }

  /** Ice aim: where the camera crosshair ray hits the ground (mouse-aimed), clamped to 4..22m from the hero. */
  private computeIceAim(player: PlayerLike, out: THREE.Vector3): THREE.Vector3 {
    const cam = this.engine.camera;
    cam.getWorldDirection(this._aimFwd);
    const o = cam.position;
    let hit = false;
    for (let d = 1.5; d <= 48; d += 0.75) {
      const x = o.x + this._aimFwd.x * d, y = o.y + this._aimFwd.y * d, z = o.z + this._aimFwd.z * d;
      const gy = this.terrain.getTerrainHeight(x, z, y + 2);
      if (y <= gy) { out.set(x, gy, z); hit = true; break; }
    }
    if (!hit) {
      const h = Math.hypot(this._aimFwd.x, this._aimFwd.z) || 1;
      out.set(player.position.x + (this._aimFwd.x / h) * 22, 0, player.position.z + (this._aimFwd.z / h) * 22);
    }
    let dx = out.x - player.position.x, dz = out.z - player.position.z;
    let dist = Math.hypot(dx, dz);
    if (dist < 0.01) { dx = Math.sin(player.yaw); dz = Math.cos(player.yaw); dist = 1; out.set(player.position.x + dx, 0, player.position.z + dz); }
    const cl = Math.min(22, Math.max(4, dist));
    out.set(player.position.x + (dx / dist) * cl, 0, player.position.z + (dz / dist) * cl);
    out.y = this.terrain.getTerrainHeight(out.x, out.z, player.position.y + 6);
    return out;
  }

  // ===========================================================================
  // [1] GLACIAL SOVEREIGN — Hold-to-Charge Ritual + 16-28 Towering Ice Spires!
  // ===========================================================================
  private castGlacialSovereign(player: PlayerLike, chargeMult = 1.0, overcharged = false): void {
    const cfg = SPELL_CONFIG.ice;
    if (this.iceCd > 0 || !player.spendAether(cfg.aether)) return;
    this.iceCd = cfg.cooldown;
    bus.emit('audio:sfx', { name: 'ice_cast', pitch: overcharged ? 1.15 : 1.0 });

    const dir = new THREE.Vector3(Math.sin(player.yaw), 0, Math.cos(player.yaw));
    let targetPos: THREE.Vector3;
    if (player.lockedTarget && player.lockedTarget.alive) {
      dir.subVectors(player.lockedTarget.position, player.position);
      dir.y = 0;
      if (dir.lengthSq() > 0.01) dir.normalize();
      targetPos = player.position.clone().addScaledVector(dir, 14.5 * Math.min(1.25, chargeMult));
      targetPos.y = this.terrain.getTerrainHeight(targetPos.x, targetPos.z, player.position.y + 6);
    } else {
      // Mouse-aimed: land exactly where the crosshair points (same spot the targeting sigil showed).
      targetPos = this.computeIceAim(player, new THREE.Vector3());
      dir.set(targetPos.x - player.position.x, 0, targetPos.z - player.position.z);
      if (dir.lengthSq() > 0.01) dir.normalize();
    }

    // Expanding counter-rotating sacred frost-rune circles scaled by charge tier!
    this.spawnRuneCircle(player.position, 0x4be0ff, 8.0 * chargeMult, 2.2, 2.4, false);
    this.spawnRuneCircle(player.position, 0xc8f6ff, 6.2 * chargeMult, 2.2, -3.1, false);
    this.spawnRuneCircle(targetPos, 0x52dcff, 12.0 * chargeMult, 3.0, -2.0, false);

    this.vfx.flashSpellLight(player.position.clone().add(new THREE.Vector3(0, 2.5, 0)), 0x52e0ff, 26 * chargeMult, 38 * chargeMult, 0.55);

    // Launch blinding hyper-velocity Refractive Glacial Lance
    const origin = player.position.clone().add(new THREE.Vector3(0, 2.2, 0)).addScaledVector(dir, 1.5);
    const lanceMesh = new THREE.Mesh(this.lanceGeo, this.iceMat);
    lanceMesh.scale.setScalar(chargeMult);
    lanceMesh.position.copy(origin);
    lanceMesh.lookAt(targetPos);
    this.scene.add(lanceMesh);

    this.activeLances.push({
      mesh: lanceMesh,
      origin,
      target: targetPos,
      dir,
      age: 0,
      flightTime: 0.22,
      detonated: false,
      chargeMult,
      overcharged,
    });
  }

  private detonateGlacialLance(lance: GlacialLance, player: PlayerLike, enemies: readonly EnemyBase[]): void {
    const cfg = SPELL_CONFIG.ice;
    const impactPos = lance.target;
    const m = lance.chargeMult;

    // HEAVY or ULTIMATE (Max Overcharge) Visceral Impact Sequence + Bright Cyan Spell PointLight!
    this.vfx.triggerImpact(lance.overcharged ? 'ULTIMATE' : 'HEAVY', impactPos);
    this.vfx.flashSpellLight(impactPos.clone().add(new THREE.Vector3(0, 3.5, 0)), 0x4ce6ff, 38 * m, 54 * m, 1.15);
    this.vfx.spawnRing(impactPos, 0x8be8ff, 1.2, 16.0 * m, 0.52);
    this.vfx.spawnRing(impactPos, 0xd8f8ff, 0.8, 24.0 * m, 0.72);
    this.vfx.spawnSparks(impactPos.clone().add(new THREE.Vector3(0, 1.8, 0)), 0x9ef0ff, Math.round(75 * m), 22, 1.35, 0.75, -14);
    this.vfx.spawnCrystalShards(impactPos.clone().add(new THREE.Vector3(0, 1.5, 0)), Math.min(60, Math.round(36 * m)), 16, 0x9eeeff);
    this.vfx.spawnClouds(impactPos.clone().add(new THREE.Vector3(0, 1.2, 0)), 0xc8f4ff, Math.round(24 * m), 8, 1.5, 4.8 * m, 1.4, 1.2);
    bus.emit('audio:sfx', { name: 'ice_shatter', intensity: lance.overcharged ? 1.2 : 1.0 });

    // Erupt 16-28 towering jagged translucent GLSL Ice Spires progressively outward!
    const spireCount = lance.overcharged ? 28 : m > 1.1 ? 22 : 16;
    for (let i = 0; i < spireCount; i++) {
      const idx = this.spireCursor;
      this.spireCursor = (this.spireCursor + 1) % MAX_SPIRES;
      const sp = this.spires[idx];
      const ringT = i / spireCount;
      const ang = i * 2.39996;
      const rad = 1.4 + ringT * (10.5 * m);
      const sx = impactPos.x + Math.cos(ang) * rad;
      const sz = impactPos.z + Math.sin(ang) * rad;
      const sy = this.terrain.getTerrainHeight(sx, sz, impactPos.y + 6);
      sp.active = true;
      sp.pos.set(sx, sy - 0.3, sz);
      sp.rotY = ang;
      sp.tiltX = Math.cos(ang) * (0.14 + ringT * 0.28);
      sp.tiltZ = Math.sin(ang) * (0.14 + ringT * 0.28);
      sp.targetH = (3.5 + (1 - ringT * 0.45) * 5.0 + Math.random() * 1.4) * Math.min(1.4, m);
      sp.radius = (0.75 + (1 - ringT * 0.4) * 0.85) * Math.min(1.3, m);
      sp.delay = ringT * 0.22;
      sp.age = 0;
      sp.maxAge = 3.4;
    }

    // Spawn reflective Frozen Battlefield Sacred Rune Zone (10s) using texMagicRuneCircle
    const zoneMat = createSacredRuneMaterial(0x6be8ff, this.vfx.vfxTex.texMagicRuneCircle);
    zoneMat.uniforms.uOpacity.value = 0.62;
    const zoneMesh = new THREE.Mesh(this.runeGeo, zoneMat);
    zoneMesh.rotation.x = -Math.PI / 2;
    zoneMesh.scale.setScalar(cfg.zoneRadius * 2.1 * m);
    zoneMesh.position.set(impactPos.x, impactPos.y + 0.14, impactPos.z);
    this.scene.add(zoneMesh);
    this.frozenZones.push({ mesh: zoneMesh, mat: zoneMat, center: impactPos.clone(), radius: (cfg.zoneRadius + 1.5) * m, remaining: cfg.zoneDuration });

    if (impactPos.y < 3.5 && impactPos.x > -165 && impactPos.x < 45 && impactPos.z > 50 && impactPos.z < 96) {
      this.river.freezeSurface(impactPos, (cfg.zoneRadius + 3) * m);
    }

    this.interactivity.affectArea(impactPos, (cfg.zoneRadius + 2) * m, 'FREEZE');
    this.onIceCoreCheck?.(impactPos, (cfg.zoneRadius + 4) * m);

    for (let i = 0; i < enemies.length; i++) {
      const e = enemies[i];
      if (!e.alive) continue;
      const d = e.position.distanceTo(impactPos);
      const dLine = e.position.distanceTo(player.position);
      if (d <= (cfg.zoneRadius + 2.5) * m + e.radius || (dLine <= cfg.range * m && e.position.clone().sub(player.position).normalize().dot(lance.dir) > 0.7)) {
        e.takeDamage(Math.round(cfg.damage * m), Math.round(cfg.posture * m), lance.dir, 6 * m, 'ice');
        if (!e.isBoss || e.state === 'STAGGERED' || e.assetKey === 'boss_mantis') {
          e.applyFreeze(e.isBoss ? cfg.bossFreezeDuration : cfg.freezeDuration);
        }
      }
    }
  }

  // ===========================================================================
  // [2] DIMENSION CLEAVE — FULL ANIME "SAKUGA" REALITY SLICING
  // ===========================================================================
  beginDimensionCleaveFocus(player: PlayerLike): void {
    const cfg = SPELL_CONFIG.cleave;
    if (this.cleaveFocusActive) return;
    if (this.cleaveCd > 0 || !player.spendAether(cfg.aether)) return;

    this.cleaveFocusActive = true;
    this.cleaveFocusTimer = 3.2;
    this.engine.timeScale = cfg.focusTimeScale;
    this.engine.setSlashFocus(1.0);
    this.audio.setLowPassDuck(true);
    this.input.setCleaveDragMode(true);
    this.vfx.flashSpellLight(player.position.clone().add(new THREE.Vector3(0, 2.2, 0)), 0x38e8ff, 22, 36, 0.9);
    bus.emit('audio:sfx', { name: 'cleave_focus_start' });
    bus.emit('story:prompt', { visible: true, key: 'DRAG LMB', text: 'DRAW 1–3 CUT LINES TO BISECT REALITY', highlight: true });
  }

  executeDimensionCleave(
    lines: SliceLineScreen[],
    player: PlayerLike,
    enemies: readonly EnemyBase[],
    enemyMgr: EnemyManager,
  ): void {
    this.cleaveFocusActive = false;
    this.cleaveCd = SPELL_CONFIG.cleave.cooldown;
    this.engine.setSlashFocus(0.0);
    this.audio.setLowPassDuck(false);
    this.input.setCleaveDragMode(false);
    this.input.requestPointerLock();
    this.updatePreviewLasers([], null);
    bus.emit('story:prompt', { visible: false });

    const activeLines: SliceLineScreen[] =
      lines.length > 0 ? lines.slice(0, 3) : [{ x1: 0.14, y1: 0.22, x2: 0.86, y2: 0.8 }];

    const cfg = SPELL_CONFIG.cleave;
    const cam = this.engine.camera;
    const fwd = new THREE.Vector3(Math.sin(player.yaw), 0, Math.cos(player.yaw));
    const cleaveCenter = player.position.clone().addScaledVector(fwd, 11);

    // ULTIMATE Visceral Impact Sequence (48ms blackout + silence -> B&W impact frame + Bloom 2.4 + Radial Shockwave + 12-20px Reality Split!)
    this.vfx.triggerImpact('ULTIMATE', cleaveCenter);
    this.engine.triggerCleaveSplit(
      activeLines.map((l) => [l.x1, l.y1, l.x2, l.y2]),
      1.18,
      0.56,
    );
    this.engine.timeScale = 1.0;
    this.vfx.flashSpellLight(cleaveCenter.clone().add(new THREE.Vector3(0, 3, 0)), 0x38e8ff, 44, 58, 0.95);

    setTimeout(() => {
      bus.emit('audio:sfx', { name: 'cleave_rip' });
    }, 48);

    // Schedule 0.35s suspended tension -> "KASHING!" Sheathe Snap explosion!
    this.pendingSheatheTimer = 0.4;
    this.pendingSheathePos.copy(cleaveCenter);

    const slicedProjectiles = enemyMgr.sliceCyanProjectiles(cleaveCenter, 22, player);
    const slicedConstructs = this.onSliceConstructs?.(cleaveCenter, 26) ?? 0;
    if (slicedProjectiles + slicedConstructs > 0) {
      bus.emit('vfx:comboBanner', {
        title: 'CONSTRUCT BISECTED!',
        subtitle: 'POSTURE SHATTERED +40 STYLE',
        color: '#26f7ff',
      });
    }

    let triggeredShatter = false;
    let triggeredBlazingRift = false;

    for (let li = 0; li < activeLines.length; li++) {
      const l = activeLines[li];
      const { plane, rayMid, p1World, p2World } = this.slicer.screenSegmentToWorldPlane(l.x1, l.y1, l.x2, l.y2, cam);

      const props = this.interactivity.findPropsNearSegment(p1World, p2World, 6.5, 4);
      for (const prop of props) {
        const sliced = this.slicer.sliceObject(prop.root, plane, 0, cfg.tensionDuration);
        if (sliced) {
          prop.root.visible = false;
          prop.inst.intact = false;
          prop.state = 'SLICED';
        }
      }

      const gStart = player.position.clone().addScaledVector(fwd, 3.0);
      const gEnd = player.position.clone().addScaledVector(fwd, 19.0);
      this.terrain.carveGash(gStart.x, gStart.z, gEnd.x, gEnd.z, 1.65, 2.8);
      if (gEnd.x > -165 && gEnd.x < 45 && gEnd.z > 48 && gEnd.z < 98) {
        this.river.partRiver(gStart.x, gStart.z, gEnd.x, gEnd.z);
      }

      let anyBurningHit = false;
      for (let ei = 0; ei < enemies.length; ei++) {
        const e = enemies[ei];
        if (!e.alive) continue;
        const dist = e.position.distanceTo(cleaveCenter);
        if (dist > 17 + e.radius) continue;

        let dmg: number = cfg.damage;
        let posture: number = cfg.posture;

        if (e.isFrozen) {
          dmg = Math.round(dmg * SPELL_CONFIG.combos.shatterMult);
          posture += SPELL_CONFIG.combos.shatterBonusPosture;
          e.frozenTimer = 0;
          triggeredShatter = true;
          this.vfx.spawnCrystalShards(e.position.clone().add(new THREE.Vector3(0, e.height * 0.5, 0)), 50, 22, 0x8be8ff);
        }

        if (e.isBurning) {
          anyBurningHit = true;
          triggeredBlazingRift = true;
        }

        e.takeDamage(dmg, posture, fwd, 12, 'cleave');
        if (!e.alive && !e.isBoss) {
          const mobSliced = this.slicer.sliceObject(e.animator.root, plane, 0, cfg.tensionDuration);
          if (mobSliced) e.animator.root.visible = false;
        }
      }

      // Massive 24m 3D Space-Time Void Rift Tear Plane hanging in mid-air!
      const riftPos = rayMid.clone().lerp(cleaveCenter, 0.65);
      riftPos.y = Math.max(this.terrain.getTerrainHeight(riftPos.x, riftPos.z, player.position.y + 4) + 2.4, player.position.y + 2.0);
      this.vfx.spawnRiftPlane(riftPos, plane.normal, anyBurningHit);
    }

    if (triggeredShatter) {
      player.addStylePoints('combo_shatter', 45);
      bus.emit('audio:sfx', { name: 'ice_shatter' });
      bus.emit('vfx:comboBanner', {
        title: 'DIMENSIONAL SHATTER!',
        subtitle: 'FROZEN + CLEAVE · 2.5x CRITICAL OVERKILL',
        color: '#38e8ff',
      });
    } else if (triggeredBlazingRift) {
      player.addStylePoints('combo_blazing_rift', 45);
      bus.emit('vfx:comboBanner', {
        title: 'BLAZING RIFT SLASH!',
        subtitle: 'BURNING + CLEAVE · 5s SCORCHING FIRE WALLS',
        color: '#ff5a26',
      });
    }
  }

  // ===========================================================================
  // [3] PHOENIX INFERNO — Hold-to-Charge Ritual + Colossal Molten Fire Phoenix!
  // ===========================================================================
  private castPhoenixInferno(player: PlayerLike, chargeMult = 1.0, overcharged = false): void {
    const cfg = SPELL_CONFIG.phoenix;
    if (this.phoenixCd > 0 || !player.spendAether(cfg.aether)) return;
    this.phoenixCd = cfg.cooldown;
    bus.emit('audio:sfx', { name: 'phoenix_cast', intensity: overcharged ? 1.2 : 1.0 });
    bus.emit('audio:sfx', { name: 'boss_roar', pitch: overcharged ? 1.0 : 1.2, intensity: overcharged ? 1.15 : 0.85 });
    bus.emit('camera:trauma', { amount: overcharged ? 0.75 : 0.48 });

    const dir = new THREE.Vector3(Math.sin(player.yaw), 0, Math.cos(player.yaw));
    if (player.lockedTarget && player.lockedTarget.alive) {
      dir.subVectors(player.lockedTarget.position, player.position);
      dir.y = 0;
      if (dir.lengthSq() > 0.01) dir.normalize();
    }

    // Colossal rotating molten-gold sacred rune sky portal scaled by charge tier!
    const portalPos = player.position.clone().addScaledVector(dir, -4.5).add(new THREE.Vector3(0, 11.5, 0));
    this.spawnRuneCircle(portalPos, 0xff7828, 16.0 * chargeMult, 2.8, 1.8, true);
    this.spawnRuneCircle(portalPos, 0xffd24c, 11.5 * chargeMult, 2.8, -2.4, true);
    this.vfx.flashSpellLight(portalPos, 0xff6218, 42 * chargeMult, 60 * chargeMult, 1.4);

    // Multi-segment animated 3D Fire Phoenix / Wyrm (14m wingspan!)
    const wyrm = new THREE.Group();
    const segments: THREE.Mesh[] = [];
    for (let s = 0; s < 6; s++) {
      const rad = s === 0 ? 1.55 : Math.max(0.42, 1.45 - s * 0.22);
      const segGeo = new THREE.OctahedronGeometry(rad, 1);
      segGeo.scale(1.0, 0.82, 1.65);
      const seg = new THREE.Mesh(segGeo, this.flameMat);
      seg.position.set(0, 0, -s * 1.9);
      wyrm.add(seg);
      segments.push(seg);
    }

    // Sweeping 14m flaming wings (7m per wing)
    const wingGeo = new THREE.PlaneGeometry(7.6, 4.4, 8, 2);
    wingGeo.translate(-3.8, 0, 0);
    const leftWing = new THREE.Mesh(wingGeo, this.flameMat);
    leftWing.position.set(-0.6, 0.3, -1.2);
    leftWing.rotation.x = -Math.PI / 2;

    const rWingGeo = new THREE.PlaneGeometry(7.6, 4.4, 8, 2);
    rWingGeo.translate(3.8, 0, 0);
    const rightWing = new THREE.Mesh(rWingGeo, this.flameMat);
    rightWing.position.set(0.6, 0.3, -1.2);
    rightWing.rotation.x = -Math.PI / 2;
    wyrm.add(leftWing, rightWing);

    // Bright flickering non-shadow arena light illuminating terrain, trees & enemies!
    // Shared persistent light at scene root (a per-cast light would change the light count
    // and recompile every shader in the scene).
    const light = this.wyrmLight;

    wyrm.position.copy(portalPos);
    wyrm.lookAt(portalPos.clone().add(dir));
    this.scene.add(wyrm);

    this.activeWyrms.push({
      group: wyrm,
      segments,
      leftWing,
      rightWing,
      light,
      origin: portalPos,
      dir,
      age: 0,
      maxAge: 2.35,
      dealtImpact: false,
      chargeMult,
      overcharged,
    });
  }

  private spawnRuneCircle(
    pos: THREE.Vector3,
    colorHex: number,
    diameter: number,
    duration: number,
    spin: number,
    vertical = false,
  ): void {
    const mat = createSacredRuneMaterial(colorHex, this.vfx.vfxTex.texMagicRuneCircle);
    const mesh = new THREE.Mesh(this.runeGeo, mat);
    if (!vertical) {
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.set(pos.x, pos.y + 0.16, pos.z);
    } else {
      mesh.position.copy(pos);
    }
    mesh.scale.setScalar(0.1);
    this.scene.add(mesh);
    this.runeRings.push({ mesh, mat, age: 0, maxAge: duration, spin, targetScale: diameter });
  }

  update(dt: number, unscaledDt: number, elapsed: number, player: PlayerLike, enemies: readonly EnemyBase[], enemyMgr: EnemyManager): void {
    this.iceMat.uniforms.uTime.value = elapsed;
    this.flameMat.uniforms.uTime.value = elapsed;

    this.iceCd = Math.max(0, this.iceCd - dt);
    this.cleaveCd = Math.max(0, this.cleaveCd - dt);
    this.phoenixCd = Math.max(0, this.phoenixCd - dt);

    // Update Hold-to-Charge Elemental Rituals ([1] Glacial Sovereign & [3] Phoenix Inferno)
    if (this.chargingSlot !== 0) {
      const slot = this.chargingSlot;
      const held =
        (slot === 1 && (this.input.keys.has('Digit1') || this.input.leftMouseDown)) ||
        (slot === 3 && (this.input.keys.has('Digit3') || this.input.leftMouseDown));
      if (held && !player.controlsLocked && player.hp > 0) {
        this.chargeTime = Math.min(2.2, this.chargeTime + unscaledDt);
        const prog = Math.min(1, this.chargeTime / 1.45);
        player.channelingSpell = slot;
        player.channelProgress = prog;
        const isIce = slot === 1;

        // MAX OVERCHARGE lock-in chime + flash at >= 1.25s!
        if (this.chargeTime >= 1.25 && !this.overchargeChimed) {
          this.overchargeChimed = true;
          bus.emit('audio:sfx', { name: 'ui_rank_up', pitch: isIce ? 1.35 : 0.95, intensity: 1.0 });
          bus.emit('camera:fovSurge', { delta: -5.0, duration: 0.16 });
          this.vfx.spawnRing(player.position, isIce ? 0x8be8ff : 0xffaa38, 1.2, isIce ? 12 : 14, 0.35);
          this.engine.pulseBloom(0.65);
        }

        // Compute aim direction & target / conjuration core position
        this._chargeDir.set(Math.sin(player.yaw), 0, Math.cos(player.yaw));
        if (player.lockedTarget && player.lockedTarget.alive) {
          this._chargeDir.subVectors(player.lockedTarget.position, player.position);
          this._chargeDir.y = 0;
          if (this._chargeDir.lengthSq() > 0.01) this._chargeDir.normalize();
        }
        const expand = 1.0 + prog * 1.8; // lerp(1.0, 2.8, prog)
        const spinSpd = 1.6 + prog * 4.5;

        // Around Hero: twin counter-rotating ground rune circles + tilted shoulder halo
        const heroBase = isIce ? 3.5 : 4.0;
        const heroOuterSz = heroBase * expand;
        this.heroRuneOuter.position.set(player.position.x, player.position.y + 0.16, player.position.z);
        this.heroRuneOuter.scale.setScalar(heroOuterSz);
        this.heroRuneOuter.rotation.z += unscaledDt * spinSpd;

        this.heroRuneInner.position.set(player.position.x, player.position.y + 0.2, player.position.z);
        this.heroRuneInner.scale.setScalar(heroOuterSz * 0.72);
        this.heroRuneInner.rotation.z -= unscaledDt * spinSpd * 1.45;

        this.heroRuneHalo.position.set(
          player.position.x - this._chargeDir.x * 0.85,
          player.position.y + 1.45,
          player.position.z - this._chargeDir.z * 0.85,
        );
        this.heroRuneHalo.lookAt(
          player.position.x + this._chargeDir.x * 6,
          player.position.y + 1.45,
          player.position.z + this._chargeDir.z * 6,
        );
        this.heroRuneHalo.rotation.z += unscaledDt * spinSpd * 1.2;
        this.heroRuneHalo.scale.setScalar(1.8 + prog * 2.4);

        // Update rune shader pulse
        for (const rm of [this.heroRuneOuter, this.heroRuneInner, this.heroRuneHalo, this.coreRuneMain, this.coreRuneTilt]) {
          const u = (rm.material as THREE.ShaderMaterial).uniforms;
          u.uTime.value = elapsed;
          u.uOpacity.value = 0.65 + prog * 0.35;
        }

        if (isIce) {
          // Projected Frost Targeting Sigil (4m -> 14m) + 6 floating refractive ice spears pointing at target!
          if (player.lockedTarget && player.lockedTarget.alive) {
            this._chargeTarget.copy(player.position).addScaledVector(this._chargeDir, 14.5);
            this._chargeTarget.y = this.terrain.getTerrainHeight(this._chargeTarget.x, this._chargeTarget.z, player.position.y + 6);
          } else {
            this._chargeTarget.copy(this.computeIceAim(player, this._aimPt));
            this._chargeDir.set(this._chargeTarget.x - player.position.x, 0, this._chargeTarget.z - player.position.z);
            if (this._chargeDir.lengthSq() > 0.01) this._chargeDir.normalize();
          }
          this.coreRuneMain.position.set(this._chargeTarget.x, this._chargeTarget.y + 0.2, this._chargeTarget.z);
          this.coreRuneMain.scale.setScalar(4.0 + prog * 10.0);
          this.coreRuneMain.rotation.z -= unscaledDt * spinSpd * 0.9;

          const spearCount = Math.min(6, 2 + Math.floor(prog * 5));
          for (let i = 0; i < this.chargeSpears.length; i++) {
            const sp = this.chargeSpears[i];
            sp.visible = i < spearCount;
            if (!sp.visible) continue;
            const a = (i / spearCount) * Math.PI * 2 + elapsed * 1.8;
            sp.position.set(
              player.position.x + Math.cos(a) * (1.8 + prog * 1.2),
              player.position.y + 2.6 + Math.sin(a * 2 + elapsed * 3) * 0.3,
              player.position.z + Math.sin(a) * (1.8 + prog * 1.2),
            );
            sp.lookAt(this._chargeTarget);
            sp.scale.setScalar(0.28 + prog * 0.22);
          }
          // Inward-swirling frost mist & diamond sparks
          if (Math.random() < unscaledDt * 24) {
            this._chargeParticlePos.set(
              this._chargeTarget.x + (Math.random() - 0.5) * 6,
              this._chargeTarget.y + 0.6,
              this._chargeTarget.z + (Math.random() - 0.5) * 6,
            );
            this.vfx.spawnSparks(this._chargeParticlePos, 0x8be8ff, 2, 7, 0.75, 0.35, 3);
            this.vfx.spawnClouds(this._chargeTarget, 0xc8f4ff, 1, 3, 0.8, 2.4, 0.6, 1.0);
          }
        } else {
          // Phoenix Inferno: concentric fiery rune circles RIGHT AROUND the conjuring sky/flame vortex (5m -> 18m)!
          this._chargeTarget.copy(player.position).addScaledVector(this._chargeDir, -3.8);
          this._chargeTarget.y += 8.5 + prog * 3.0;
          this.coreRuneMain.position.copy(this._chargeTarget);
          this.coreRuneMain.lookAt(player.position.x + this._chargeDir.x * 20, player.position.y + 2, player.position.z + this._chargeDir.z * 20);
          this.coreRuneMain.scale.setScalar(5.0 + prog * 13.0);
          this.coreRuneMain.rotation.z += unscaledDt * spinSpd * 0.85;

          this.coreRuneTilt.position.copy(this._chargeTarget);
          this.coreRuneTilt.rotation.set(elapsed * 1.6, elapsed * 2.1, -elapsed * 1.4);
          this.coreRuneTilt.scale.setScalar(3.6 + prog * 9.5);

          this.wyrmLight.position.copy(this._chargeTarget);
          this.wyrmLight.intensity = 14 + prog * 30 + Math.sin(elapsed * 24) * 4;
          if (Math.random() < unscaledDt * 34) {
            this.vfx.spawnSparks(this._chargeTarget, 0xff9233, 3, 11, 0.9, 0.42, 2);
            this.vfx.fx.core(this._chargeTarget, 'FIRE', unscaledDt, 1.8 + prog * 2.4);
          }
        }
      } else {
        // RELEASE -> unleash scaled spell!
        const t = this.chargeTime;
        const mult = t >= 1.25 ? 1.75 : t >= 0.45 ? 1.35 : 1.0;
        const overcharged = t >= 1.25;
        this.cancelCharge(player);
        if (slot === 1) {
          this.castGlacialSovereign(player, mult, overcharged);
        } else {
          this.castPhoenixInferno(player, mult, overcharged);
        }
      }
    }

    if (this.cleaveFocusActive) {
      this.cleaveFocusTimer -= unscaledDt;
      if (this.cleaveFocusTimer <= 0) {
        this.executeDimensionCleave(this.input.pendingSlices.splice(0), player, enemies, enemyMgr);
      }
    }

    // Delayed "KASHING!" Sheathe Snap synced to 0.35s debris slide-off -> 200 sparks + 28m supersonic shockwave!
    if (this.pendingSheatheTimer > 0) {
      this.pendingSheatheTimer -= unscaledDt;
      if (this.pendingSheatheTimer <= 0) {
        bus.emit('audio:sfx', { name: 'cleave_sheathe' });
        this.vfx.spawnStarFlare(this.pendingSheathePos.clone().add(new THREE.Vector3(0, 2.2, 0)), 0x6ef6ff, 2.4, 16.0, 0.36);
        this.vfx.spawnSparks(this.pendingSheathePos.clone().add(new THREE.Vector3(0, 2.2, 0)), 0x52f2ff, 140, 26, 1.4, 0.85, -14);
        this.vfx.spawnSparks(this.pendingSheathePos.clone().add(new THREE.Vector3(0, 2.2, 0)), 0xff5a26, 60, 22, 1.25, 0.8, -16);
        this.vfx.spawnClouds(this.pendingSheathePos, 0xd8c8b4, 24, 12, 1.6, 5.5, 1.2, 1.8);
        this.vfx.spawnRing(this.pendingSheathePos, 0x38e8ff, 1.5, 28.0, 0.52);
        this.vfx.flashSpellLight(this.pendingSheathePos.clone().add(new THREE.Vector3(0, 3, 0)), 0x38e8ff, 36, 55, 0.65);
        bus.emit('camera:trauma', { amount: 0.72 });
      }
    }

    // Update Hyper-Velocity Glacial Lances
    for (let i = this.activeLances.length - 1; i >= 0; i--) {
      const l = this.activeLances[i];
      l.age += dt;
      const t = Math.min(1, l.age / l.flightTime);
      l.mesh.position.lerpVectors(l.origin, l.target, t);
      this.vfx.spawnSparks(l.mesh.position, 0x9ef0ff, 2, 9, 1.0, 0.35, -4);
      this.vfx.fx.trail(l.mesh.position, 'FROST', dt, { rate: 220, size: 1.1, life: 0.5, jitter: 0.35 });
      if (t >= 1 && !l.detonated) {
        l.detonated = true;
        this.vfx.fx.burst(l.mesh.position, 'FROST', { count: 90, speed: 11, size: 1.5, life: 0.7, smoke: 30 });
        this.vfx.fx.groundRing(l.mesh.position, 'FROST', 7, { count: 80, size: 1.4 });
        this.detonateGlacialLance(l, player, enemies);
        this.scene.remove(l.mesh);
        this.activeLances.splice(i, 1);
      }
    }

    // Update Instanced Colossal Ice Spires (erupt rapidly, hold, then melt down!)
    let spiresDirty = false;
    for (let i = 0; i < MAX_SPIRES; i++) {
      const sp = this.spires[i];
      if (!sp.active) continue;
      spiresDirty = true;
      sp.age += dt;
      if (sp.age < sp.delay) {
        this.spireMesh.setMatrixAt(i, _spireZero);
        continue;
      }
      const localAge = sp.age - sp.delay;
      if (localAge >= sp.maxAge) {
        sp.active = false;
        this.spireMesh.setMatrixAt(i, _spireZero);
        continue;
      }
      const erupt = Math.min(1, localAge / 0.14);
      const easeOut = 1 - Math.pow(1 - erupt, 3);
      const shrink = localAge > sp.maxAge - 0.55 ? (sp.maxAge - localAge) / 0.55 : 1;
      _spireDummy.position.copy(sp.pos);
      _spireDummy.rotation.set(sp.tiltX, sp.rotY, sp.tiltZ);
      _spireDummy.scale.set(sp.radius * shrink, Math.max(0.05, sp.targetH * easeOut * shrink), sp.radius * shrink);
      _spireDummy.updateMatrix();
      this.spireMesh.setMatrixAt(i, _spireDummy.matrix);
    }
    if (spiresDirty) this.spireMesh.instanceMatrix.needsUpdate = true;

    // Frozen Battlefield Sacred Rune Zones
    for (let i = this.frozenZones.length - 1; i >= 0; i--) {
      const fz = this.frozenZones[i];
      fz.remaining -= dt;
      fz.mesh.rotation.z += dt * 0.45;
      fz.mat.uniforms.uTime.value = elapsed;
      fz.mat.uniforms.uOpacity.value = Math.min(0.62, fz.remaining * 0.25);
      for (let e = 0; e < enemies.length; e++) {
        const en = enemies[e];
        if (en.alive && en.position.distanceTo(fz.center) <= fz.radius + en.radius) {
          en.slowMult = Math.min(en.slowMult, 0.55);
        }
      }
      if (fz.remaining <= 0) {
        this.scene.remove(fz.mesh);
        fz.mat.dispose();
        this.frozenZones.splice(i, 1);
      }
    }

    // Sacred Rune Circles (unfurl dramatically with spring ease!)
    for (let i = this.runeRings.length - 1; i >= 0; i--) {
      const r = this.runeRings[i];
      r.age += dt;
      const unfold = Math.min(1, r.age / 0.24);
      const ease = 1 - Math.pow(1 - unfold, 3);
      r.mesh.scale.setScalar(r.targetScale * ease);
      r.mesh.rotation.z += r.spin * dt;
      r.mat.uniforms.uTime.value = elapsed;
      r.mat.uniforms.uOpacity.value = Math.max(0, 1 - r.age / r.maxAge) * 0.96;
      if (r.age >= r.maxAge) {
        this.scene.remove(r.mesh);
        r.mat.dispose();
        this.runeRings.splice(i, 1);
      }
    }

    // Multi-Segment Animated 14m Fire Phoenix / Wyrm Swoop & Blazing Storm Impact!
    for (let i = this.activeWyrms.length - 1; i >= 0; i--) {
      const w = this.activeWyrms[i];
      w.age += dt;
      const t = Math.min(1, w.age / w.maxAge);
      const dist = t * 42;
      const diveArc = -Math.sin(t * Math.PI) * 9.5 + 1.8;
      w.group.position.copy(w.origin).addScaledVector(w.dir, dist);
      w.group.position.y = Math.max(
        this.terrain.getTerrainHeight(w.group.position.x, w.group.position.z, player.position.y + 12) + 2.2,
        w.origin.y + diveArc,
      );

      // Undulate multi-segment spine & sweep 14m molten wings!
      for (let s = 0; s < w.segments.length; s++) {
        w.segments[s].position.y = Math.sin(elapsed * 14 - s * 0.85) * 0.55;
        w.segments[s].position.x = Math.cos(elapsed * 10 - s * 0.7) * 0.35;
      }
      const flap = Math.sin(elapsed * 15) * 0.55;
      w.leftWing.rotation.y = flap;
      w.rightWing.rotation.y = -flap;
      // Particle-built firebird: spine, wing edges and a white-hot head (meshes hidden)
      w.group.updateMatrixWorld();
      for (let s = 0; s < w.segments.length; s++) {
        w.segments[s].visible = false;
        w.segments[s].getWorldPosition(_fxP);
        this.vfx.fx.trail(_fxP, 'FIRE', dt, { rate: 140 - s * 14, size: 2.2 - s * 0.25, life: 0.55, jitter: 0.5 });
      }
      w.segments[0].getWorldPosition(_fxP);
      this.vfx.fx.core(_fxP, 'SOLAR', dt, 2.4);
      for (const wing of [w.leftWing, w.rightWing]) {
        wing.visible = false;
        const side = wing === w.leftWing ? -1 : 1;
        for (let k = 1; k <= 6; k++) {
          wing.localToWorld(_fxP.set(side * k * 1.25, -k * 0.25, 0));
          this.vfx.fx.trail(_fxP, k > 4 ? 'SOLAR' : 'FIRE', dt, { rate: 50, size: 1.5 - k * 0.12, life: 0.4, jitter: 0.4, smoke: false });
        }
      }
      w.light.intensity = 32 + Math.sin(elapsed * 28) * 10;
      w.light.position.copy(w.group.position);

      // Volumetric fire ribbon trail + blazing embers along flight path
      this.vfx.spawnSparks(w.group.position, 0xff8828, 7, 11, 1.35, 0.65, 3.5);
      if (Math.random() < dt * 28) {
        this.vfx.spawnClouds(w.group.position, 0xff5218, 2, 5, 1.2, 3.6, 0.85, 3.8);
      }

      if (!w.dealtImpact && t >= 0.4) {
        w.dealtImpact = true;
        const impact = w.group.position.clone();
        impact.y = this.terrain.getTerrainHeight(impact.x, impact.z, impact.y + 6);
        const cfg = SPELL_CONFIG.phoenix;
        const wm = w.chargeMult;

        // HEAVY or ULTIMATE (Max Overcharge) Impact Frame + Towering Flame Pillars + Embers + Shockwave!
        this.vfx.triggerImpact(w.overcharged ? 'ULTIMATE' : 'HEAVY', impact);
        this.vfx.fx.burst(_fxP.copy(impact).setY(impact.y + 2), 'FIRE', { count: Math.round(180 * wm), speed: 16 * wm, size: 2.6 * wm, life: 0.9, smoke: 60, upward: 0.7 });
        this.vfx.fx.groundRing(impact, 'FIRE', 14 * wm, { count: Math.round(100 * wm), size: 2.2, life: 0.6 });
        this.vfx.flashSpellLight(impact.clone().add(new THREE.Vector3(0, 5, 0)), 0xff5514, 45 * wm, 60 * wm, 1.35);
        this.vfx.spawnScorchDecal(impact, 3.2 * wm, 14);
        this.vfx.spawnRing(impact, 0xff6218, 1.5, 26.0 * wm, 0.65);
        this.vfx.spawnRing(impact, 0xffd24c, 1.0, 18.0 * wm, 0.48);
        this.vfx.spawnSparks(impact.clone().add(new THREE.Vector3(0, 2, 0)), 0xff8c28, Math.min(200, Math.round(120 * wm)), 25, 1.5, 1.05, 4.2);
        this.vfx.spawnClouds(impact.clone().add(new THREE.Vector3(0, 2.5, 0)), 0xff4410, Math.round(28 * wm), 10, 2.0, 6.2 * wm, 1.35, 5.5);

        const pillarCount = w.overcharged ? 8 : 6;
        for (let p = 0; p < pillarCount; p++) {
          const ang = (p / pillarCount) * Math.PI * 2 + 0.3;
          const pr = p === 0 ? 0.5 : (5.5 + (p % 2) * 3.5) * wm;
          const px = impact.x + Math.cos(ang) * pr;
          const pz = impact.z + Math.sin(ang) * pr;
          const py = this.terrain.getTerrainHeight(px, pz, impact.y + 6);
          this.vfx.spawnFlamePillar(
            new THREE.Vector3(px, py, pz),
            p % 2 === 0 ? 0xff5a18 : 0xffb838,
            (p === 0 ? 2.4 : 1.55) * Math.min(1.35, wm),
            (p === 0 ? 22 : 13 + (p % 3) * 3) * Math.min(1.4, wm),
            1.25,
          );
        }

        this.interactivity.affectArea(impact, (cfg.radius + 3) * wm, 'BURN');

        let triggeredSteam = false;
        for (let ei = 0; ei < enemies.length; ei++) {
          const e = enemies[ei];
          if (!e.alive) continue;
          if (e.position.distanceTo(impact) <= cfg.radius + e.radius + 3.5) {
            if (e.isFrozen) {
              triggeredSteam = true;
              e.frozenTimer = 0;
              e.takeDamage(Math.round(cfg.impactDamage * SPELL_CONFIG.combos.steamMult), 110, w.dir, 16, 'phoenix');
              if (!e.isBoss) e.velocity.y = 16;
            } else {
              e.takeDamage(cfg.impactDamage, cfg.posture, w.dir, 10, 'phoenix');
              e.applyBurn(cfg.burnDuration);
            }
          }
        }

        if (triggeredSteam) {
          player.addStylePoints('combo_steam', 45);
          this.vfx.spawnRing(impact, 0xf2fbff, 1.5, 28.0, 0.72);
          this.vfx.spawnClouds(impact.clone().add(new THREE.Vector3(0, 2.5, 0)), 0xffffff, 48, 16, 2.5, 8.0, 1.4, 6.0);
          bus.emit('audio:sfx', { name: 'steam_blast' });
          bus.emit('vfx:comboBanner', {
            title: 'MELTDOWN STEAM BLAST!',
            subtitle: 'FROZEN + PHOENIX · 1.8x HIGH-PRESSURE DETONATION',
            color: '#fff4d6',
          });
        }
      }

      if (w.age >= w.maxAge) {
        this.scene.remove(w.group);
        if (this.activeWyrms.length <= 1) this.wyrmLight.intensity = 0;
        this.activeWyrms.splice(i, 1);
      }
    }
  }
}
