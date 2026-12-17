import * as THREE from 'three';
import { EnemyBase } from './EnemyBase';
import type { AssetManager } from '../core/AssetManager';
import type { TerrainSystem } from '../world/TerrainSystem';
import type { VFXManager } from '../vfx/VFXManager';
import type { PlayerLike } from '../game/PlayerLike';
import type { WorldInteractivity } from '../world/WorldInteractivity';
import type { WorldBuilder } from '../world/WorldBuilder';
import { ENEMY_STATS } from '../combat/CombatConstants';
import { ZONES } from '../world/WorldMapConfig';

const _breathO = new THREE.Vector3();
const _breathD = new THREE.Vector3();
const _diveTarget = new THREE.Vector3();
const _flameSpot = new THREE.Vector3();
import { bus } from '../core/EventBus';
import { BossRig } from './BossRig';

const _skyP = new THREE.Vector3();
const _skyT = new THREE.Vector3();

interface SkyLightningBolt {
  mesh: THREE.Mesh;
  pos: THREE.Vector3;
  warnTimer: number;
  struck: boolean;
  fadeTimer: number;
}

/**
 * Final Boss: IGNIS REX — Sovereign of the World's End (3 Phases)
 * HP 1600 | Posture 280 | Unlocks [T] / [4] Chrono Rebirth
 * - Zone 4 Approach Set-Piece: drops Cyan sliceable Volcanic Meteors during player aerial ascent!
 * - Phase 1 (100%-65% — Tyrant of Ashes, Ground): Cataclysmic Claw Combo (Gold), Tail Cleave (Gold),
 *   Volcanic Roar Shockwave (Crimson), 180° Sweeping Inferno Breath (Crimson igniting arena pillars!)
 * - Phase 2 (65%-20% — Sovereign of the Sky, 3D Aerial Dogfight): Shatters Colosseum floor into floating
 *   platforms, ascends skyward, unleashes Crimson Sky Lightning cylinders, 3 Colossal Cyan Volcanic Meteors
 *   (slice mid-air with [2] Cleave!), and Exposed Molten Chest Core (hit with [1] Ice for Meltdown Stagger!)
 * - Phase 3 (<20% — World-Ender Desperation): White-hot magma enrage chaining dive-slams -> triggers Climax Twist at 0 HP!
 */
export class BossIgnisRex extends EnemyBase {
  engaged = false;
  defeated = false;
  climaxTriggered = false;
  phase: 1 | 2 | 3 = 1;
  coreExposed = false;

  private readonly breathCone: THREE.Mesh;
  private readonly coreGlow: THREE.Mesh;
  private readonly magmaLight: THREE.PointLight; // Non-shadow flickering fire fill
  private readonly lightnings: SkyLightningBolt[] = [];
  private readonly rig: BossRig | null = null;

  private moveKind: 'CLAW' | 'TAIL' | 'ROAR' | 'BREATH' | 'LIGHTNING' | 'METEORS' | 'DIVE_SLAM' = 'CLAW';
  private movePhase: 'IDLE' | 'WINDUP' | 'ACTIVE' | 'RECOVER' = 'IDLE';
  private moveTimer = 0;
  private breathTick = 0;
  /** Closed Catmull-Rom sky circuit (arena-relative): low swoops, high climbs, wide banking turns. */
  private readonly skyPath = new THREE.CatmullRomCurve3([
    new THREE.Vector3(22, 13, 0), new THREE.Vector3(14, 7, 18), new THREE.Vector3(-6, 5.5, 24),
    new THREE.Vector3(-24, 12, 10), new THREE.Vector3(-20, 18, -14), new THREE.Vector3(0, 21, -24),
    new THREE.Vector3(18, 15, -18), new THREE.Vector3(8, 9, -4), new THREE.Vector3(-10, 11, 6),
    new THREE.Vector3(-4, 16, 22), new THREE.Vector3(16, 19, 12),
  ], true, 'centripetal');
  private skyU = 0;
  private bank = 0;
  private emberTick = 0;
  private ascentMeteorTimer = 2.5;

  onTriggerParentsClimax?: (ignisPos: THREE.Vector3) => void;

  constructor(scene: THREE.Scene, assets: AssetManager, vfx: VFXManager) {
    const arena = ZONES[4].arenaCenter!;
    const st = ENEMY_STATS.boss_ignis_rex;
    super(scene, assets, vfx, {
      id: 'boss_ignis_rex',
      assetKey: 'boss_ignis_rex',
      zoneId: 4,
      pos: new THREE.Vector3(arena.x, arena.y, arena.z - 12),
      maxHp: st.maxHp,
      maxPosture: st.maxPosture,
      speed: 9.5,
      damage: 34,
      radius: st.radius,
      height: 14.0,
      isAerial: false,
      isBoss: true,
    });

    const limbs = (this.animator as { limbs?: unknown }).limbs;
    if (limbs instanceof BossRig) {
      this.rig = limbs;
      limbs.onDownstroke = () => {
        if (!this.engaged || this.phase < 2) return;
        bus.emit('audio:sfx', { name: 'wing_thump' });
        // Downdraft pushes dust/sparks outward beneath the dragon
        _skyP.set(this.position.x, Math.max(this.position.y - 8, ZONES[4].arenaCenter!.y), this.position.z);
        this.vfx.fx.groundRing(_skyP, 'FIRE', 5.5, { count: 26, size: 0.9, life: 0.6 });
      };
    }

    // 180° Sweeping Inferno Breath Cone
    const coneGeo = new THREE.ConeGeometry(5.5, 24, 14, 1, true);
    coneGeo.rotateX(Math.PI / 2);
    coneGeo.translate(0, 5.2, 13);
    this.breathCone = new THREE.Mesh(
      coneGeo,
      new THREE.MeshBasicMaterial({
        color: 0xff4518,
        transparent: true,
        opacity: 0.06,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    this.breathCone.visible = false;
    this.animator.root.add(this.breathCone);

    // Exposed Molten Chest Core (vulnerable to [1] Glacial Sovereign for Meltdown Stagger!)
    this.coreGlow = new THREE.Mesh(
      new THREE.OctahedronGeometry(2.1, 2),
      new THREE.MeshBasicMaterial({
        color: 0xffcc44,
        transparent: true,
        opacity: 0.9,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    this.coreGlow.position.set(0, 6.2, 2.8);
    this.coreGlow.visible = false;
    this.animator.root.add(this.coreGlow);

    this.magmaLight = new THREE.PointLight(0xff4216, 2.0, 42, 1.5);
    this.magmaLight.castShadow = false;
    this.magmaLight.position.set(0, 7.5, 0);
    this.animator.root.add(this.magmaLight);
  }

  override takeDamage(
    dmg: number,
    postureDmg: number,
    knockbackDir: THREE.Vector3,
    knockbackForce: number,
    source: 'melee' | 'ice' | 'cleave' | 'phoenix' | 'parry_reflect' | 'crush',
  ): void {
    if (!this.alive || this.climaxTriggered) return;
    super.takeDamage(dmg, postureDmg, knockbackDir, knockbackForce, source);

    if (this.hp <= 0 && !this.climaxTriggered) {
      // Transition seamlessly into the Emotional Parents' Sacrifice Twist — DO NOT just despawn!
      this.climaxTriggered = true;
      this.alive = false;
      this.hp = 1;
      this.breathCone.visible = false;
      this.coreGlow.visible = false;
      this.telegraphRing.visible = false;
      this.clearLightnings();
      const arena = ZONES[4].arenaCenter!;
      this.position.set(arena.x, arena.y, arena.z - 14);
      this.yaw = 0;
      this.animator.root.position.copy(this.position);
      this.animator.root.rotation.y = this.yaw;
      this.animator.setPose('windup', 5.0);
      bus.emit('boss:defeated', { id: 'boss_ignis_rex' });
      this.onTriggerParentsClimax?.(this.position.clone());
    }
  }

  /** Called when player casts [1] Glacial Sovereign into Ignis Rex's Exposed Molten Chest Core! */
  checkIceCoreHit(center: THREE.Vector3, radius: number): void {
    if (!this.coreExposed || !this.alive) return;
    if (this.position.distanceTo(center) < radius + this.radius + 5) {
      this.coreExposed = false;
      this.coreGlow.visible = false;
      this.breathCone.visible = false;
      this.state = 'STAGGERED';
      this.stateTimer = 5.0;
      this.movePhase = 'IDLE';
      this.takeDamage(140, 140, new THREE.Vector3(0, 0, 0), 0, 'ice');
      this.vfx.spawnRing(this.position, 0xffffff, 1.5, 18, 0.7);
      this.vfx.fx.groundRing(this.position, 'FIRE', 8.1, { count: 78, size: 1.49 });
      this.vfx.spawnBurst(this.position.clone().add(new THREE.Vector3(0, 6, 0)), 0xeef8ff, 46, 15, 1.8, 1.0, 4);
      bus.emit('audio:sfx', { name: 'steam_blast' });
      bus.emit('vfx:comboBanner', {
        title: 'CORE MELTDOWN STAGGER!',
        subtitle: 'GLACIAL CORE BREACH — 140 DMG + 5s STUN',
        color: '#8be2ff',
      });
    }
  }

  positionForClimax(): void {
    const arena = ZONES[4].arenaCenter!;
    this.climaxTriggered = true;
    this.engaged = true;
    this.alive = false;
    this.bank = 0;
    this.rig?.reset();
    this.animator.root.visible = true;
    this.animator.root.scale.setScalar(1);
    this.position.set(arena.x, arena.y, arena.z - 14);
    this.yaw = 0;
    this.animator.root.position.copy(this.position);
    this.animator.root.rotation.set(0, 0, 0, 'YXZ');
    this.animator.setPose('windup', 5.0);
  }

  resetFight(worldBuilder: WorldBuilder): void {
    this.engaged = false;
    this.defeated = false;
    this.climaxTriggered = false;
    this.phase = 1;
    this.coreExposed = false;
    this.coreGlow.visible = false;
    this.breathCone.visible = false;
    this.telegraphRing.visible = false;
    this.movePhase = 'IDLE';
    this.moveTimer = 0;
    this.skyU = 0;
    this.bank = 0;
    this.yaw = 0;
    this.clearLightnings();
    worldBuilder.setCitadelShattered(false);
    this.rig?.reset();
    this.respawn();
    this.animator.root.visible = true;
    this.animator.root.scale.setScalar(1);
    this.animator.root.position.copy(this.position);
    this.animator.root.rotation.set(0, 0, 0, 'YXZ');
    this.animator.setPose('idle', 0.6);
  }

  private clearLightnings(): void {
    for (const l of this.lightnings) {
      this.scene.remove(l.mesh);
      l.mesh.geometry.dispose();
      (l.mesh.material as THREE.Material).dispose();
    }
    this.lightnings.length = 0;
  }

  updateBoss(
    dt: number,
    player: PlayerLike,
    terrain: TerrainSystem,
    interactivity: WorldInteractivity,
    worldBuilder: WorldBuilder,
  ): void {
    const arena = ZONES[4].arenaCenter!;

    // Zone 4 Aerial Ascent Set-Piece: drop sliceable Cyan meteors as hero flies up to Citadel!
    if (!this.engaged && player.position.y > 42 && player.position.y < 88 && player.position.distanceTo(arena) < 90) {
      this.ascentMeteorTimer -= dt;
      if (this.ascentMeteorTimer <= 0) {
        this.ascentMeteorTimer = 3.2;
        this.spawnMeteorAtPlayer(player, 1);
      }
    }

    if (this.climaxTriggered) {
      this.frozenTimer = 0;
      this.tickFreeze(dt); // clears any leftover ice before the Outro
      this.animator.update(dt, 0, 0);
      return;
    }
    if (this.tickFreeze(dt)) {
      this.animator.update(dt, 0, 0);
      return;
    }

    if (!this.engaged) {
      this.animator.root.position.copy(this.position);
      this.animator.root.rotation.set(0, this.yaw, 0, 'YXZ');
      if (player.position.y > 85 && player.position.distanceTo(arena) < 34) {
        this.engaged = true;
        bus.emit('boss:intro', {
          id: 'boss_ignis_rex',
          name: ENEMY_STATS.boss_ignis_rex.name,
          epithet: ENEMY_STATS.boss_ignis_rex.epithet,
          maxHp: this.maxHp,
          maxPosture: this.maxPosture,
          phaseThresholds: [0.65, 0.2],
        });
        bus.emit('audio:music', { state: 'BOSS_PHASE_1' });
        bus.emit('audio:sfx', { name: 'boss_intro_drum' });
        bus.emit('audio:sfx', { name: 'boss_roar' });
        bus.emit('camera:trauma', { amount: 0.72 });
      }
      this.animator.update(dt, 0, 0);
      return;
    }

    bus.emit('boss:update', {
      hp: this.hp,
      maxHp: this.maxHp,
      posture: this.posture,
      maxPosture: this.maxPosture,
      phase: this.phase,
    });

    // Update Crimson Sky Lightning cylinders
    this.updateSkyLightnings(dt, player);

    // Phase 2 Transition (65% HP — Sovereign of the Sky Aerial Dogfight!)
    if (this.phase === 1 && this.hp <= this.maxHp * 0.65) {
      this.phase = 2;
      worldBuilder.setCitadelShattered(true);
      this.vfx.spawnRing(arena, 0xff4518, 2, 34, 0.9);
      this.vfx.fx.groundRing(arena, 'FIRE', 15.3, { count: 121, size: 1.92 });
      bus.emit('audio:music', { state: 'BOSS_PHASE_2_SSS' });
      bus.emit('audio:sfx', { name: 'boss_roar' });
      bus.emit('camera:trauma', { amount: 0.85 });
      bus.emit('story:subtitle', {
        speaker: 'Dual-Wisp',
        text: 'Ignis Rex takes to the sky! Press [F] to Fly — slice his CYAN Meteors with [2] Cleave & hit his glowing Chest Core with [1] Ice!',
        duration: 6.0,
        color: '#ff9d5c',
      });
    }

    // Phase 3 Transition (< 20% HP — World-Ender Desperation)
    if (this.phase === 2 && this.hp <= this.maxHp * 0.2) {
      this.phase = 3;
      this.magmaLight.intensity = 3.6;
      this.vfx.spawnBurst(this.position.clone().add(new THREE.Vector3(0, 6, 0)), 0xfffae0, 50, 16, 1.2, 0.9, 2);
      bus.emit('audio:sfx', { name: 'boss_roar', pitch: 0.88 });
      bus.emit('story:subtitle', {
        speaker: 'Ignis Rex',
        text: 'ASHES TO ASHES! THE SKY ITSELF SHALL BURN!',
        duration: 4.5,
        color: '#ff4228',
      });
    }

    if (this.state === 'STAGGERED') {
      this.stateTimer -= dt;
      if (this.stateTimer <= 0) this.state = 'CHASE';
      this.animator.update(dt, 0, 0);
      return;
    }

    const prevYaw = this.yaw;
    const toHeroX = player.position.x - this.position.x;
    const toHeroZ = player.position.z - this.position.z;
    const distHero = this.position.distanceTo(player.position);
    const targetYaw = Math.atan2(toHeroX, toHeroZ);
    this.attackCooldown = Math.max(0, this.attackCooldown - dt);

    const turnToward = (desired: number, rate: number) => {
      let dy = desired - this.yaw;
      dy = Math.atan2(Math.sin(dy), Math.cos(dy));
      this.yaw += dy * Math.min(1, dt * rate);
    };

    if (this.movePhase === 'IDLE') {
      if (this.phase < 2) turnToward(targetYaw, 4.2);
      if (this.phase >= 2) {
        // Sweeping Catmull-Rom sky circuit: heads along the tangent, banks into turns, swoops low.
        const pathLen = 170;
        const spd = this.phase === 3 ? 24 : 17;
        this.skyU = (this.skyU + (dt * spd) / pathLen) % 1;
        this.skyPath.getPointAt(this.skyU, _skyP);
        this.skyPath.getTangentAt(this.skyU, _skyT);
        _skyP.add(arena);
        const k = Math.min(1, dt * 3.2);
        this.position.x += (_skyP.x - this.position.x) * k;
        this.position.y += (_skyP.y - this.position.y) * k;
        this.position.z += (_skyP.z - this.position.z) * k;
        const pathYaw = Math.atan2(_skyT.x, _skyT.z);
        let dy = pathYaw - this.yaw;
        dy = Math.atan2(Math.sin(dy), Math.cos(dy));
        this.yaw += dy * Math.min(1, dt * 4);
        this.bank += (THREE.MathUtils.clamp(-dy * 2.2, -0.6, 0.6) - this.bank) * Math.min(1, dt * 3);
        this.velocity.set(_skyT.x * spd, _skyT.y * spd, _skyT.z * spd);
        this.animator.setPose('fly', 0.6);
      } else {
        // Ground Phase 1 pursuit vs watchful breathing idle
        if (distHero > 9.5) {
          this.velocity.x += (Math.sin(this.yaw) * this.speed - this.velocity.x) * Math.min(1, dt * 6);
          this.velocity.z += (Math.cos(this.yaw) * this.speed - this.velocity.z) * Math.min(1, dt * 6);
          this.animator.setPose('run', 0.5);
        } else {
          const dampK = Math.max(0, 1 - dt * 8);
          this.velocity.x *= dampK;
          this.velocity.z *= dampK;
          this.animator.setPose('idle', 0.6);
        }
        this.position.addScaledVector(this.velocity, dt);
        this.position.y = arena.y;
      }

      if (this.attackCooldown <= 0) {
        this.chooseMove(distHero);
      }
    } else if (this.movePhase === 'WINDUP') {
      this.moveTimer -= dt;
      turnToward(targetYaw, 6.5);
      const dampK = Math.max(0, 1 - dt * 8);
      this.velocity.x *= dampK;
      this.velocity.z *= dampK;
      this.telegraphRing.scale.setScalar(1.0 + Math.max(0, 0.7 - this.moveTimer) * 1.5);
      if (this.moveTimer <= 0) {
        this.telegraphRing.visible = false;
        this.executeMove(player, interactivity);
      }
    } else if (this.movePhase === 'ACTIVE') {
      this.moveTimer -= dt;
      if (this.moveKind === 'BREATH') {
        this.yaw += dt * 1.3;
        this.breathTick += dt;
        // Emit fire torrent directly from the articulated dragon jaw bone when available!
        if (!this.rig || !this.rig.mouthWorld(_breathO)) {
          _breathO.set(this.position.x + Math.sin(this.yaw) * 2.4, this.position.y + 5.8, this.position.z + Math.cos(this.yaw) * 2.4);
        }
        _breathD.set(Math.sin(this.yaw), -0.09, Math.cos(this.yaw)).normalize();
        this.vfx.fx.stream(_breathO, _breathD, 'FIRE', dt, { rate: 420, speed: 30, spread: 0.2, size: 2.6, life: 0.75 });
        if (this.breathTick >= 0.22) {
          this.breathTick = 0;
          const fwdX = Math.sin(this.yaw);
          const fwdZ = Math.cos(this.yaw);
          _flameSpot.set(this.position.x + fwdX * 14, this.position.y, this.position.z + fwdZ * 14);
          interactivity.affectArea(_flameSpot, 6, 'BURN');
          const d = Math.max(distHero, 0.01);
          if (distHero < 22 && ((toHeroX / d) * fwdX + (toHeroZ / d) * fwdZ) > 0.75) {
            player.receiveAttack(14, 'CRIMSON', this.position);
          }
        }
      } else if (this.moveKind === 'DIVE_SLAM') {
        _diveTarget.set(player.position.x, arena.y + 1.5, player.position.z);
        this.position.lerp(_diveTarget, Math.min(1, dt * 5));
      } else if (this.moveKind === 'CLAW') {
        // Weighty forward lunge follow-through during claw swipe
        this.position.x += Math.sin(this.yaw) * 6.5 * dt;
        this.position.z += Math.cos(this.yaw) * 6.5 * dt;
      }
      if (this.moveTimer <= 0) {
        this.breathCone.visible = false;
        this.coreExposed = false;
        this.coreGlow.visible = false;
        this.movePhase = 'RECOVER';
        const recDur = this.phase === 3 ? 0.55 : 0.9;
        this.moveTimer = recDur;
        this.animator.setPose('recover', recDur);
      }
    } else if (this.movePhase === 'RECOVER') {
      this.moveTimer -= dt;
      const dampK = Math.max(0, 1 - dt * 8);
      this.velocity.x *= dampK;
      this.velocity.z *= dampK;
      if (this.moveTimer <= 0) {
        this.movePhase = 'IDLE';
        this.attackCooldown = this.phase === 3 ? 0.75 : 1.35;
      }
    }

    // Clamp to Colosseum bounds
    const offX = this.position.x - arena.x;
    const offZ = this.position.z - arena.z;
    const r = Math.hypot(offX, offZ);
    if (r > 32) {
      this.position.x = arena.x + (offX / r) * 32;
      this.position.z = arena.z + (offZ / r) * 32;
    }

    if (this.phase < 2 || this.movePhase !== 'IDLE') this.bank *= Math.max(0, 1 - dt * 4);
    this.animator.root.position.copy(this.position);
    this.animator.root.rotation.set(0, this.yaw, this.bank, 'YXZ');
    // Dragon aura: billowing heat-ash embers rising off the body
    this.emberTick += dt;
    if (this.emberTick > 0.05) {
      this.emberTick = 0;
      _skyP.set(this.position.x + (Math.random() - 0.5) * 7, this.position.y + 3 + Math.random() * 6, this.position.z + (Math.random() - 0.5) * 7);
      this.vfx.fx.trail(_skyP, 'FIRE', 0.05, { rate: 120, size: 0.35, life: 1.1, jitter: 1.2, smoke: true });
    }
    let dyaw = this.yaw - prevYaw;
    dyaw = Math.atan2(Math.sin(dyaw), Math.cos(dyaw));
    const turnRate = dt > 0.0001 ? dyaw / dt : 0;
    const hSpeed = Math.hypot(this.velocity.x, this.velocity.z);
    this.animator.update(dt, hSpeed, turnRate);
    void terrain;
  }

  private chooseMove(distHero: number): void {
    const r = Math.random();
    if (this.phase === 1) {
      if (r < 0.3) this.startMove('CLAW', 'GOLD', 0.52);
      else if (r < 0.55) this.startMove('TAIL', 'GOLD', 0.65);
      else if (r < 0.78) this.startMove('ROAR', 'CRIMSON', 0.62);
      else {
        this.coreExposed = true;
        this.coreGlow.visible = true;
        this.startMove('BREATH', 'CRIMSON', 0.85);
      }
    } else {
      // Phase 2 & 3 Aerial Dogfight + Desperation
      if (r < 0.34) this.startMove('METEORS', 'CYAN', 0.68);
      else if (r < 0.62) this.startMove('LIGHTNING', 'CRIMSON', 0.55);
      else if (r < 0.82) {
        this.coreExposed = true;
        this.coreGlow.visible = true;
        this.startMove('BREATH', 'CRIMSON', 0.82);
      } else {
        this.startMove('DIVE_SLAM', 'GOLD', 0.55);
      }
    }
    void distHero;
  }

  private startMove(kind: BossIgnisRex['moveKind'], color: 'GOLD' | 'CRIMSON' | 'CYAN', windup: number): void {
    this.moveKind = kind;
    this.movePhase = 'WINDUP';
    this.moveTimer = windup;
    this.telegraphRing.visible = true;
    const m = this.telegraphRing.material as THREE.MeshBasicMaterial;
    m.color.setHex(color === 'GOLD' ? 0xffd24c : color === 'CRIMSON' ? 0xff2233 : 0x26f7ff);
    m.opacity = 0.92;
    // Spell/breath/roar attacks crane the neck & flare wings in cast_prep; melee attacks coil in windup
    const isCast = kind === 'ROAR' || kind === 'BREATH' || kind === 'METEORS' || kind === 'LIGHTNING';
    this.animator.setPose(isCast ? 'cast_prep' : 'windup', windup);
    bus.emit('audio:sfx', { name: color === 'GOLD' ? 'telegraph_gold' : color === 'CRIMSON' ? 'telegraph_crimson' : 'telegraph_cyan' });
  }

  private executeMove(player: PlayerLike, interactivity: WorldInteractivity): void {
    this.movePhase = 'ACTIVE';
    // Distinct articulated dragon animation per attack!
    if (this.moveKind === 'CLAW') this.animator.setPose('attack1', 0.52);
    else if (this.moveKind === 'TAIL') this.animator.setPose('attack2', 0.55);
    else if (this.moveKind === 'DIVE_SLAM') this.animator.setPose('heavy_attack', 0.58);
    else if (this.moveKind === 'BREATH') this.animator.setPose('cast_release', 1.85);
    else if (this.moveKind === 'ROAR' || this.moveKind === 'METEORS' || this.moveKind === 'LIGHTNING') {
      this.animator.setPose('cast_release', 0.65);
    } else {
      this.animator.setPose('lunge', 0.5);
    }
    const dist = this.position.distanceTo(player.position);

    if (this.moveKind === 'CLAW' || this.moveKind === 'TAIL') {
      this.moveTimer = 0.35;
      this.vfx.spawnRing(this.position, 0xffd24c, 2, 12, 0.45);
      this.vfx.fx.groundRing(this.position, 'FIRE', 5.4, { count: 62, size: 1.32 });
      if (dist < 11.5) {
        const res = player.receiveAttack(this.moveKind === 'CLAW' ? 30 : 34, 'GOLD', this.position);
        if (res === 'PERFECT_PARRY') this.applyPostureDamage(55);
      }
    } else if (this.moveKind === 'ROAR') {
      this.moveTimer = 0.5;
      this.vfx.spawnRing(this.position, 0xff3b1f, 2, 19, 0.65);
      this.vfx.fx.groundRing(this.position, 'FIRE', 8.6, { count: 81, size: 1.51 });
      interactivity.affectArea(this.position, 18, 'TOPLE', this.position);
      bus.emit('audio:sfx', { name: 'boss_roar' });
      bus.emit('camera:trauma', { amount: 0.65 });
      if (dist < 17) player.receiveAttack(34, 'CRIMSON', this.position);
    } else if (this.moveKind === 'BREATH') {
      this.moveTimer = 1.85;
      this.yaw -= 1.1;
      this.breathCone.visible = false; // breath is drawn by the particle stream; the raw cone read as red geometry
      bus.emit('audio:sfx', { name: 'phoenix_cast', pitch: 0.7 });
    } else if (this.moveKind === 'METEORS') {
      this.moveTimer = 0.5;
      this.spawnMeteorAtPlayer(player, 3);
    } else if (this.moveKind === 'LIGHTNING') {
      this.moveTimer = 0.5;
      for (let i = 0; i < 3; i++) {
        const spot = player.position.clone().add(new THREE.Vector3((i - 1) * 7, 0, (Math.random() - 0.5) * 6));
        // Ground warning sigil (flat ring) instead of a tall raw cylinder.
        const ringGeo = new THREE.RingGeometry(2.7, 3.6, 40);
        ringGeo.rotateX(-Math.PI / 2);
        const mesh = new THREE.Mesh(
          ringGeo,
          new THREE.MeshBasicMaterial({
            color: 0xff3a1c,
            transparent: true,
            opacity: 0.25,
            blending: THREE.AdditiveBlending,
            side: THREE.DoubleSide,
            depthWrite: false,
          }),
        );
        mesh.position.set(spot.x, spot.y + 0.12, spot.z);
        this.vfx.fx.groundRing(spot, 'FIRE', 3.2, { count: 24, size: 0.7, life: 0.5 });
        this.scene.add(mesh);
        this.lightnings.push({ mesh, pos: spot, warnTimer: 0.85 + i * 0.22, struck: false, fadeTimer: 0.35 });
      }
    } else if (this.moveKind === 'DIVE_SLAM') {
      this.moveTimer = 0.55;
      this.vfx.spawnRing(player.position, 0xff5a18, 1.5, 13, 0.55);
      this.vfx.fx.groundRing(player.position, 'FIRE', 5.9, { count: 65, size: 1.35 });
      if (dist < 12) {
        const res = player.receiveAttack(36, 'GOLD', this.position);
        if (res === 'PERFECT_PARRY') this.applyPostureDamage(65);
      }
    }
  }

  private spawnMeteorAtPlayer(player: PlayerLike, count: number): void {
    const origin = new THREE.Vector3();
    for (let i = 0; i < count; i++) {
      origin.set(
        player.position.x + (i - (count - 1) * 0.5) * 8,
        player.position.y + 22 + i * 4,
        player.position.z + (Math.random() - 0.5) * 8,
      );
      this.onSpawnProjectile?.({
        kind: i % 2 === 0 ? 'FIREBALL' : 'ENERGY_BEAM',
        origin,
        targetPos: player.position,
        speed: 15,
        damage: 34,
        telegraph: 'CYAN',
        owner: this,
        radius: 1.9,
        maxAge: 5.0,
        scale: i % 2 === 0 ? 2.2 : 1.85,
      });
    }
  }

  private updateSkyLightnings(dt: number, player: PlayerLike): void {
    for (let i = this.lightnings.length - 1; i >= 0; i--) {
      const l = this.lightnings[i];
      const mat = l.mesh.material as THREE.MeshBasicMaterial;
      if (!l.struck) {
        l.warnTimer -= dt;
        mat.opacity = 0.25 + (1 - Math.max(0, l.warnTimer)) * 0.35;
        if (l.warnTimer <= 0) {
          l.struck = true;
          mat.color.setHex(0xffb070);
          mat.opacity = 0.9;
          // Strike: shader flame pillar + ember burst (no raw geometry beam).
          this.vfx.spawnFlamePillar(l.pos, 0xff6a2a, 1.9, 36, 0.55);
          this.vfx.fx.burst(l.pos, 'FIRE', { count: 40, size: 1.1, life: 0.6, speed: 9 });
          this.vfx.fx.groundRing(l.pos, 'FIRE', 3.8, { count: 30, size: 0.9, life: 0.45 });
          bus.emit('audio:sfx', { name: 'hit_heavy' });
          bus.emit('camera:trauma', { amount: 0.4 });
          if (Math.hypot(player.position.x - l.pos.x, player.position.z - l.pos.z) < 3.6) {
            player.receiveAttack(32, 'CRIMSON', l.pos);
          }
        }
      } else {
        l.fadeTimer -= dt;
        mat.opacity = Math.max(0, l.fadeTimer / 0.35);
        if (l.fadeTimer <= 0) {
          this.scene.remove(l.mesh);
          l.mesh.geometry.dispose();
          mat.dispose();
          this.lightnings.splice(i, 1);
        }
      }
    }
  }
}
