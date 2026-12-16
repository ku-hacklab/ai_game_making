import * as THREE from 'three';
import { SPELL_CONFIG } from './CombatConstants';
import type { PlayerController } from './PlayerController';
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
import { createIceFresnelMaterial, createPhoenixFlameMaterial } from '../shaders/SpellShaders';
import { bus } from '../core/EventBus';

export interface FrozenZone {
  mesh: THREE.Mesh;
  center: THREE.Vector3;
  radius: number;
  remaining: number;
}

interface ActivePhoenixWyrm {
  group: THREE.Group;
  light: THREE.PointLight;
  origin: THREE.Vector3;
  dir: THREE.Vector3;
  age: number;
  maxAge: number;
  dealtImpact: boolean;
}

/**
 * Full Elemental Spell System + Anime Sakuga Dimension Cleave + All 3 Elemental Overkill Combos:
 * - [1] Glacial Sovereign (2 counter-rotating frost runes, glacial lance, spike trail, 7m Frozen Zone, Ice Prison)
 * - [2] Dimension Cleave (0.04x Chrono-Slash focus, 1-3 drag lines, 45ms blackout+silence -> B&W impact frame ->
 *       viewport screen-split -> 0.35s tension freeze -> "KASHING!" MeshSlicer slide-off, terrain gash, river parting)
 * - [3] Phoenix Inferno (sacred-rune sky portal + animated 3D Fire Phoenix swoop + BURNING DoT + scorch decals)
 * - Elemental Overkill Combos: DIMENSIONAL SHATTER (2.5x), MELTDOWN STEAM BLAST (1.8x), BLAZING RIFT SLASH (5s fire wall)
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
  private readonly textures: BakedTextures;

  iceCd = 0;
  cleaveCd = 0;
  phoenixCd = 0;

  readonly frozenZones: FrozenZone[] = [];
  private readonly activeSpikes: Array<{ mesh: THREE.Mesh; age: number; maxAge: number }> = [];
  private readonly activeWyrms: ActivePhoenixWyrm[] = [];
  private readonly runeRings: Array<{ mesh: THREE.Mesh; age: number; maxAge: number; spin: number }> = [];

  private readonly iceMat: THREE.ShaderMaterial;
  private readonly flameMat: THREE.ShaderMaterial;

  // Cleave focus state
  private cleaveFocusActive = false;
  private cleaveFocusTimer = 0;
  private pendingSheatheTimer = 0;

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
    textures: BakedTextures,
  ) {
    this.scene = scene;
    this.engine = engine;
    this.input = input;
    this.audio = audio;
    this.terrain = terrain;
    this.river = river;
    this.interactivity = interactivity;
    this.vfx = vfx;
    this.slicer = slicer;
    this.textures = textures;
    this.iceMat = createIceFresnelMaterial();
    this.flameMat = createPhoenixFlameMaterial();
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

  castSlot(slot: 1 | 2 | 3, player: PlayerController, enemies: readonly EnemyBase[], enemyMgr: EnemyManager): void {
    if (slot === 1) this.castGlacialSovereign(player, enemies);
    else if (slot === 2) this.beginDimensionCleaveFocus(player);
    else if (slot === 3) this.castPhoenixInferno(player, enemies);
    void enemyMgr;
  }

  // ===========================================================================
  // [1] GLACIAL SOVEREIGN
  // ===========================================================================
  private castGlacialSovereign(player: PlayerController, enemies: readonly EnemyBase[]): void {
    const cfg = SPELL_CONFIG.ice;
    if (this.iceCd > 0 || !player.spendAether(cfg.aether)) return;
    this.iceCd = cfg.cooldown;
    bus.emit('audio:sfx', { name: 'ice_cast' });
    bus.emit('camera:trauma', { amount: 0.25 });

    // 2 counter-rotating 3D frost-rune circles beneath hero
    this.spawnRuneCircle(player.position, 0x7fd4ff, 2.4, 1.4, 2.5);
    this.spawnRuneCircle(player.position, 0xc8f4ff, 3.2, 1.4, -2.0);

    const dir = new THREE.Vector3(Math.sin(player.yaw), 0, Math.cos(player.yaw));
    if (player.lockedTarget && player.lockedTarget.alive) {
      dir.subVectors(player.lockedTarget.position, player.position);
      dir.y = 0;
      if (dir.lengthSq() > 0.01) dir.normalize();
    }

    // Progressive jagged frost spikes erupting along 16m line
    const spikeGeo = new THREE.ConeGeometry(0.65, 3.4, 5);
    spikeGeo.translate(0, 1.5, 0);
    let impactPos = player.position.clone().addScaledVector(dir, 12);

    for (let i = 1; i <= 7; i++) {
      const p = player.position.clone().addScaledVector(dir, i * 2.2);
      p.y = this.terrain.getTerrainHeight(p.x, p.z, player.position.y + 4);
      const spike = new THREE.Mesh(spikeGeo, this.iceMat);
      spike.position.copy(p);
      spike.rotation.set((Math.random() - 0.5) * 0.3, Math.random() * Math.PI, (Math.random() - 0.5) * 0.3);
      spike.scale.setScalar(0.65 + i * 0.12);
      this.scene.add(spike);
      this.activeSpikes.push({ mesh: spike, age: 0, maxAge: 2.2 });
      if (i === 5) impactPos = p.clone();
    }

    // Spawn 7m Frozen Battlefield Zone (10s)
    const zoneGeo = new THREE.CircleGeometry(cfg.zoneRadius, 28);
    zoneGeo.rotateX(-Math.PI / 2);
    const zoneMat = new THREE.MeshBasicMaterial({
      color: 0x8be2ff,
      map: this.textures.runeCircle,
      transparent: true,
      opacity: 0.45,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const zoneMesh = new THREE.Mesh(zoneGeo, zoneMat);
    zoneMesh.position.set(impactPos.x, impactPos.y + 0.1, impactPos.z);
    this.scene.add(zoneMesh);
    this.frozenZones.push({ mesh: zoneMesh, center: impactPos.clone(), radius: cfg.zoneRadius, remaining: cfg.zoneDuration });

    // Freeze river surface if cast near river
    if (impactPos.y < 3.5 && impactPos.x > -165 && impactPos.x < 45 && impactPos.z > 50 && impactPos.z < 96) {
      this.river.freezeSurface(impactPos, cfg.zoneRadius + 2);
    }

    // Freeze & extinguish props in area
    this.interactivity.affectArea(impactPos, cfg.zoneRadius, 'FREEZE');
    this.vfx.spawnBurst(impactPos.clone().add(new THREE.Vector3(0, 1.4, 0)), 0x9ee8ff, 34, 11, 0.7, 0.75, -10);
    this.vfx.spawnRing(impactPos, 0x8be2ff, 0.6, cfg.zoneRadius, 0.45);

    // Damage & Freeze hit enemies (also check Ignis Rex exposed molten chest core!)
    this.onIceCoreCheck?.(impactPos, cfg.zoneRadius + 3);

    for (let i = 0; i < enemies.length; i++) {
      const e = enemies[i];
      if (!e.alive) continue;
      const d = e.position.distanceTo(impactPos);
      const dLine = e.position.distanceTo(player.position);
      if (d <= cfg.zoneRadius + e.radius || (dLine <= cfg.range && e.position.clone().sub(player.position).normalize().dot(dir) > 0.72)) {
        e.takeDamage(cfg.damage, cfg.posture, dir, 5, 'ice');
        if (!e.isBoss || e.state === 'STAGGERED' || e.assetKey === 'boss_mantis') {
          e.applyFreeze(e.isBoss ? cfg.bossFreezeDuration : cfg.freezeDuration);
        }
      }
    }
  }

  // ===========================================================================
  // [2] DIMENSION CLEAVE — ANIME SAKUGA REAL-TIME SLICING
  // ===========================================================================
  beginDimensionCleaveFocus(player: PlayerController): void {
    const cfg = SPELL_CONFIG.cleave;
    if (this.cleaveFocusActive) return;
    if (this.cleaveCd > 0 || !player.spendAether(cfg.aether)) return;

    this.cleaveFocusActive = true;
    this.cleaveFocusTimer = 3.2; // Auto-cancel safety if player doesn't draw within 3.2s
    this.engine.timeScale = cfg.focusTimeScale; // 0.04x dramatic time dilation!
    this.engine.setSlashFocus(1.0);
    this.audio.setLowPassDuck(true);
    this.input.setCleaveDragMode(true);
    bus.emit('audio:sfx', { name: 'cleave_focus_start' });
    bus.emit('story:prompt', { visible: true, key: 'DRAG LMB', text: 'DRAW 1–3 CUT LINES TO BISECT REALITY', highlight: true });
  }

  executeDimensionCleave(
    lines: SliceLineScreen[],
    player: PlayerController,
    enemies: readonly EnemyBase[],
    enemyMgr: EnemyManager,
  ): void {
    this.cleaveFocusActive = false;
    this.cleaveCd = SPELL_CONFIG.cleave.cooldown;
    this.engine.setSlashFocus(0.0);
    this.audio.setLowPassDuck(false);
    this.input.setCleaveDragMode(false);
    this.input.requestPointerLock();
    bus.emit('story:prompt', { visible: false });

    const activeLines: SliceLineScreen[] =
      lines.length > 0 ? lines.slice(0, 3) : [{ x1: 0.18, y1: 0.25, x2: 0.82, y2: 0.78 }];

    // Phase C — Sakuga Sequence:
    // 0-45ms: Instant blackout dip + total audio silence!
    // 45-110ms: High-contrast inverted B&W impact frame + viewport pixel screen-split!
    this.audio.triggerSakugaSilence(45);
    this.engine.triggerImpactFrame(45, 70, 1.55);
    this.engine.triggerCleaveSplit(
      activeLines.map((l) => [l.x1, l.y1, l.x2, l.y2]),
      1.0,
      0.52,
    );
    this.engine.timeScale = 1.0;

    setTimeout(() => {
      bus.emit('audio:sfx', { name: 'cleave_rip' });
      bus.emit('camera:trauma', { amount: 0.62 });
    }, 48);

    // 460ms (0.35s suspended tension) -> The Sheathe Snap ("KASHING!")
    this.pendingSheatheTimer = 0.42;

    const cfg = SPELL_CONFIG.cleave;
    const cam = this.engine.camera;
    const fwd = new THREE.Vector3(Math.sin(player.yaw), 0, Math.cos(player.yaw));
    const cleaveCenter = player.position.clone().addScaledVector(fwd, 10);

    // Check Cyan boss constructs & Cyan projectiles
    const slicedProjectiles = enemyMgr.sliceCyanProjectiles(cleaveCenter, 18, player);
    const slicedConstructs = this.onSliceConstructs?.(cleaveCenter, 22) ?? 0;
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

      // 1. Slice promoted interactive scenery along cut corridor!
      const props = this.interactivity.findPropsNearSegment(p1World, p2World, 5.5, 3);
      for (const prop of props) {
        const sliced = this.slicer.sliceObject(prop.root, plane, 0, cfg.tensionDuration);
        if (sliced) {
          prop.root.visible = false;
          prop.inst.intact = false;
          prop.state = 'SLICED';
        }
      }

      // 2. Carve scorched V-shaped ravine gash into terrain & part the Zone 1 River!
      const gStart = player.position.clone().addScaledVector(fwd, 3.0);
      const gEnd = player.position.clone().addScaledVector(fwd, 16.0);
      this.terrain.carveGash(gStart.x, gStart.z, gEnd.x, gEnd.z, 1.5, 2.5);
      if (gEnd.x > -165 && gEnd.x < 45 && gEnd.z > 48 && gEnd.z < 98) {
        this.river.partRiver(gStart.x, gStart.z, gEnd.x, gEnd.z);
      }

      // 3. Damage Enemies + Check Elemental Overkill Combos!
      let anyBurningHit = false;
      for (let ei = 0; ei < enemies.length; ei++) {
        const e = enemies[ei];
        if (!e.alive) continue;
        const dist = e.position.distanceTo(cleaveCenter);
        if (dist > 15 + e.radius) continue;

        let dmg: number = cfg.damage;
        let posture: number = cfg.posture;

        if (e.isFrozen) {
          // COMBO 1: DIMENSIONAL SHATTER (2.5x Crit + 40 shards + 40 bonus Posture + extra Sakuga frame!)
          dmg = Math.round(dmg * SPELL_CONFIG.combos.shatterMult);
          posture += SPELL_CONFIG.combos.shatterBonusPosture;
          e.frozenTimer = 0;
          triggeredShatter = true;
          this.vfx.spawnBurst(e.position.clone().add(new THREE.Vector3(0, e.height * 0.5, 0)), 0x8be2ff, 40, 14, 0.55, 0.7, -14);
        }

        if (e.isBurning) {
          // COMBO 3: BLAZING RIFT SLASH (Rift planes ignite into 5s roaring fire walls!)
          anyBurningHit = true;
          triggeredBlazingRift = true;
        }

        e.takeDamage(dmg, posture, fwd, 10, 'cleave');
        if (!e.alive && !e.isBoss) {
          // Real-time slice dying fodder mob into two glowing halves!
          const mobSliced = this.slicer.sliceObject(e.animator.root, plane, 0, cfg.tensionDuration);
          if (mobSliced) e.animator.root.visible = false;
        }
      }

      // 4. Spawn 3D Space-Time Rift Tear Plane (upgraded to Blazing Fire Wall if burning enemy hit!)
      const riftPos = rayMid.clone().lerp(cleaveCenter, 0.65);
      riftPos.y = Math.max(this.terrain.getTerrainHeight(riftPos.x, riftPos.z, player.position.y + 4) + 1.8, player.position.y + 1.5);
      this.vfx.spawnRiftPlane(riftPos, plane.normal, anyBurningHit);
    }

    if (triggeredShatter) {
      player.addStylePoints('combo_shatter', 45);
      bus.emit('audio:sfx', { name: 'ice_shatter' });
      bus.emit('vfx:impactFrame', { blackoutMs: 35, invertMs: 85, bloomBoost: 1.6 });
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
  // [3] PHOENIX INFERNO
  // ===========================================================================
  private castPhoenixInferno(player: PlayerController, enemies: readonly EnemyBase[]): void {
    const cfg = SPELL_CONFIG.phoenix;
    if (this.phoenixCd > 0 || !player.spendAether(cfg.aether)) return;
    this.phoenixCd = cfg.cooldown;
    bus.emit('audio:sfx', { name: 'phoenix_cast' });
    bus.emit('camera:trauma', { amount: 0.42 });

    const dir = new THREE.Vector3(Math.sin(player.yaw), 0, Math.cos(player.yaw));
    if (player.lockedTarget && player.lockedTarget.alive) {
      dir.subVectors(player.lockedTarget.position, player.position);
      dir.y = 0;
      if (dir.lengthSq() > 0.01) dir.normalize();
    }

    // Colossal burning sacred-rune sky portal behind/above hero
    const portalPos = player.position.clone().addScaledVector(dir, -3).add(new THREE.Vector3(0, 7.5, 0));
    this.spawnRuneCircle(portalPos, 0xff7b38, 6.2, 2.2, 1.8, true);

    // Build animated 3D Fire Phoenix / Wyrm with undulating spine & sweeping molten wings
    const wyrm = new THREE.Group();
    const bodyGeo = new THREE.ConeGeometry(1.1, 6.5, 8);
    bodyGeo.rotateX(Math.PI / 2);
    wyrm.add(new THREE.Mesh(bodyGeo, this.flameMat));

    const wingGeo = new THREE.PlaneGeometry(7.2, 2.8, 6, 2);
    const leftWing = new THREE.Mesh(wingGeo, this.flameMat);
    leftWing.position.set(-3.6, 0.2, 0);
    leftWing.rotation.x = -Math.PI / 2;
    const rightWing = new THREE.Mesh(wingGeo, this.flameMat);
    rightWing.position.set(3.6, 0.2, 0);
    rightWing.rotation.x = -Math.PI / 2;
    wyrm.add(leftWing, rightWing);
    wyrm.userData.leftWing = leftWing;
    wyrm.userData.rightWing = rightWing;

    // Non-shadow warm flickering arena light!
    const light = new THREE.PointLight(0xff6b22, 4.5, 36, 1.4);
    light.castShadow = false;
    wyrm.add(light);

    wyrm.position.copy(portalPos);
    wyrm.lookAt(portalPos.clone().add(dir));
    this.scene.add(wyrm);

    this.activeWyrms.push({
      group: wyrm,
      light,
      origin: portalPos,
      dir,
      age: 0,
      maxAge: 2.1,
      dealtImpact: false,
    });
    void enemies;
  }

  private spawnRuneCircle(pos: THREE.Vector3, colorHex: number, radius: number, duration: number, spin: number, vertical = false): void {
    const geo = new THREE.PlaneGeometry(radius * 2, radius * 2);
    if (!vertical) geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({
      map: this.textures.runeCircle,
      color: colorHex,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.copy(pos);
    if (!vertical) mesh.position.y += 0.12;
    this.scene.add(mesh);
    this.runeRings.push({ mesh, age: 0, maxAge: duration, spin });
  }

  update(dt: number, unscaledDt: number, elapsed: number, player: PlayerController, enemies: readonly EnemyBase[], enemyMgr: EnemyManager): void {
    this.iceMat.uniforms.uTime.value = elapsed;
    this.flameMat.uniforms.uTime.value = elapsed;

    this.iceCd = Math.max(0, this.iceCd - dt);
    this.cleaveCd = Math.max(0, this.cleaveCd - dt);
    this.phoenixCd = Math.max(0, this.phoenixCd - dt);

    // Cleave Focus timeout safety
    if (this.cleaveFocusActive) {
      this.cleaveFocusTimer -= unscaledDt;
      if (this.cleaveFocusTimer <= 0) {
        this.executeDimensionCleave(this.input.pendingSlices.splice(0), player, enemies, enemyMgr);
      }
    }

    // Delayed Sheathe Snap ("KASHING!") synced to 0.35s debris slide-off
    if (this.pendingSheatheTimer > 0) {
      this.pendingSheatheTimer -= unscaledDt;
      if (this.pendingSheatheTimer <= 0) {
        bus.emit('audio:sfx', { name: 'cleave_sheathe' });
      }
    }

    // Frozen Battlefield Zones slow enemies 45%
    for (let i = this.frozenZones.length - 1; i >= 0; i--) {
      const fz = this.frozenZones[i];
      fz.remaining -= dt;
      fz.mesh.rotation.y += dt * 0.35;
      for (let e = 0; e < enemies.length; e++) {
        const en = enemies[e];
        if (en.alive && en.position.distanceTo(fz.center) <= fz.radius + en.radius) {
          en.slowMult = Math.min(en.slowMult, 0.55);
        }
      }
      if (fz.remaining <= 0) {
        this.scene.remove(fz.mesh);
        fz.mesh.geometry.dispose();
        (fz.mesh.material as THREE.Material).dispose();
        this.frozenZones.splice(i, 1);
      }
    }

    // Frost spikes fade
    for (let i = this.activeSpikes.length - 1; i >= 0; i--) {
      const sp = this.activeSpikes[i];
      sp.age += dt;
      if (sp.age >= sp.maxAge) {
        this.scene.remove(sp.mesh);
        this.activeSpikes.splice(i, 1);
      }
    }

    // Sacred rune circles spin & fade
    for (let i = this.runeRings.length - 1; i >= 0; i--) {
      const r = this.runeRings[i];
      r.age += dt;
      r.mesh.rotation.z += r.spin * dt;
      (r.mesh.material as THREE.MeshBasicMaterial).opacity = Math.max(0, 1 - r.age / r.maxAge) * 0.9;
      if (r.age >= r.maxAge) {
        this.scene.remove(r.mesh);
        r.mesh.geometry.dispose();
        (r.mesh.material as THREE.Material).dispose();
        this.runeRings.splice(i, 1);
      }
    }

    // Active Phoenix Inferno swoop curve & COMBO 2: MELTDOWN STEAM BLAST!
    for (let i = this.activeWyrms.length - 1; i >= 0; i--) {
      const w = this.activeWyrms[i];
      w.age += dt;
      const t = Math.min(1, w.age / w.maxAge);
      const dist = t * 32;
      const arcY = -Math.sin(t * Math.PI) * 5.8 + 1.5;
      w.group.position.copy(w.origin).addScaledVector(w.dir, dist);
      w.group.position.y = Math.max(
        this.terrain.getTerrainHeight(w.group.position.x, w.group.position.z, player.position.y + 8) + 1.8,
        w.origin.y + arcY,
      );

      // Wing flapping
      const flap = Math.sin(elapsed * 16) * 0.45;
      (w.group.userData.leftWing as THREE.Mesh).rotation.y = flap;
      (w.group.userData.rightWing as THREE.Mesh).rotation.y = -flap;
      w.light.intensity = 3.8 + Math.sin(elapsed * 28) * 1.1;

      if (Math.random() < dt * 24) {
        this.vfx.spawnBurst(w.group.position, 0xff6b22, 3, 5, 0.85, 0.55, 2.8);
      }

      if (!w.dealtImpact && t >= 0.42) {
        w.dealtImpact = true;
        const impact = w.group.position.clone();
        impact.y = this.terrain.getTerrainHeight(impact.x, impact.z, impact.y + 4);
        const cfg = SPELL_CONFIG.phoenix;

        this.vfx.spawnScorchDecal(impact, 2.2, 14);
        this.vfx.spawnRing(impact, 0xff6b22, 1.0, cfg.radius, 0.55);
        this.vfx.spawnBurst(impact.clone().add(new THREE.Vector3(0, 1.5, 0)), 0xff7b38, 38, 12, 1.1, 0.85, 3.2);
        this.interactivity.affectArea(impact, cfg.radius, 'BURN');
        bus.emit('camera:trauma', { amount: 0.55 });

        let triggeredSteam = false;
        for (let ei = 0; ei < enemies.length; ei++) {
          const e = enemies[ei];
          if (!e.alive) continue;
          if (e.position.distanceTo(impact) <= cfg.radius + e.radius + 2) {
            if (e.isFrozen) {
              // COMBO 2: MELTDOWN STEAM BLAST (12m steam dome, 1.8x burst, launches mobs skyward, staggers bosses!)
              triggeredSteam = true;
              e.frozenTimer = 0;
              e.takeDamage(Math.round(cfg.impactDamage * SPELL_CONFIG.combos.steamMult), 100, w.dir, 14, 'phoenix');
              if (!e.isBoss) e.velocity.y = 14;
            } else {
              e.takeDamage(cfg.impactDamage, cfg.posture, w.dir, 8, 'phoenix');
              e.applyBurn(cfg.burnDuration);
            }
          }
        }

        if (triggeredSteam) {
          player.addStylePoints('combo_steam', 45);
          this.vfx.spawnRing(impact, 0xf2fbff, 1.2, SPELL_CONFIG.combos.steamRadius, 0.65);
          this.vfx.spawnBurst(impact.clone().add(new THREE.Vector3(0, 2, 0)), 0xffffff, 42, 13, 1.8, 1.0, 5.0);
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
        this.activeWyrms.splice(i, 1);
      }
    }
  }
}
