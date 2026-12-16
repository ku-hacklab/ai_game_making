import * as THREE from 'three';
import { EnemyBase } from './EnemyBase';
import type { AssetManager } from '../core/AssetManager';
import type { TerrainSystem } from '../world/TerrainSystem';
import type { VFXManager } from '../vfx/VFXManager';
import type { CombatTarget } from '../combat/PlayerController';
import type { PlayerLike } from '../game/PlayerLike';
import { ENEMY_STATS } from '../combat/CombatConstants';
import { ZONES } from '../world/WorldMapConfig';
import { bus } from '../core/EventBus';

interface SolarObeliskConstruct {
  root: THREE.Group;
  beam: THREE.Mesh;
  pos: THREE.Vector3;
  alive: boolean;
  hitsLeft: number;
  target: CombatTarget;
}

/**
 * Boss 3: ASHEN PHOENIX — Keeper of the Dying Sun
 * HP 1050 | Posture 200 | Unlocks [F]+[Space] Seraphic Flight, [3] Phoenix Inferno & wpn_3_solar_greatsword
 * - Phase 1 (100%-50%): Solar Dive-Bomb (Gold + ground fire), Radiant Feather Volley (6 homing Gold feathers — Baseball Parry!),
 *   Tri-Obelisk Prison (Cyan — spawns 3 env_solar_obelisks linked by lasers; bisect all 3 with [2] Cleave to crash Phoenix 5s!)
 * - Phase 2 (<50% — Solar Egg Rebirth Trial): Collapses into glowing boss_phoenix_egg (260 shield HP) channeling 12s Supernova!
 *   Shattering it staggers Phoenix; failing detonates & revives +40% HP!
 * - [E] Soul-Steal Finisher -> Triggers WING AWAKENING CUTSCENE!
 */
export class BossPhoenix extends EnemyBase {
  engaged = false;
  defeated = false;
  executable = false;
  phase = 1;

  // Solar Egg Rebirth Trial state
  eggActive = false;
  eggHp = 260;
  eggTimer = 0;
  private eggAttempted = false;
  private readonly eggMesh: THREE.Group;

  // Tri-Obelisk Prison (Cyan sliceable constructs)
  private readonly obelisks: SolarObeliskConstruct[] = [];
  private readonly executeRing: THREE.Mesh;
  private readonly assets: AssetManager;

  private moveKind: 'DIVE' | 'FEATHERS' | 'OBELISKS' = 'DIVE';
  private movePhase: 'IDLE' | 'WINDUP' | 'ACTIVE' | 'RECOVER' = 'IDLE';
  private moveTimer = 0;
  private orbitAng = 0;

  constructor(scene: THREE.Scene, assets: AssetManager, terrain: TerrainSystem, vfx: VFXManager) {
    const center = ZONES[3].arenaCenter!;
    const y = terrain.getTerrainHeight(center.x, center.z);
    const st = ENEMY_STATS.boss_phoenix;
    super(scene, assets, vfx, {
      id: 'boss_phoenix',
      assetKey: 'boss_phoenix',
      zoneId: 3,
      pos: new THREE.Vector3(center.x, y + 6.5, center.z),
      maxHp: st.maxHp,
      maxPosture: st.maxPosture,
      speed: 11.0,
      damage: 28,
      radius: st.radius,
      height: 6.5,
      isAerial: true,
      isBoss: true,
    });
    this.assets = assets;

    // Colossal glowing boss_phoenix_egg for Phase 2 Rebirth Trial
    this.eggMesh = assets.instantiate('boss_phoenix_egg').root;
    this.eggMesh.position.set(center.x, y, center.z);
    this.eggMesh.visible = false;
    scene.add(this.eggMesh);

    const exGeo = new THREE.RingGeometry(3.0, 3.8, 32);
    exGeo.rotateX(-Math.PI / 2);
    this.executeRing = new THREE.Mesh(
      exGeo,
      new THREE.MeshBasicMaterial({
        color: 0xffb438,
        transparent: true,
        opacity: 0.92,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    this.executeRing.position.y = 0.2;
    this.executeRing.visible = false;
    this.animator.root.add(this.executeRing);
  }

  override takeDamage(
    dmg: number,
    postureDmg: number,
    knockbackDir: THREE.Vector3,
    knockbackForce: number,
    source: 'melee' | 'ice' | 'cleave' | 'phoenix' | 'parry_reflect' | 'crush',
  ): void {
    if (!this.alive || this.defeated) return;

    // During Solar Egg Rebirth Trial, damage chunks the Egg Shield!
    if (this.eggActive) {
      const bonus = source === 'ice' || source === 'cleave' ? 1.55 : 1.0;
      this.eggHp = Math.max(0, this.eggHp - Math.round(dmg * bonus));
      this.vfx.spawnBurst(this.eggMesh.position.clone().add(new THREE.Vector3(0, 2, 0)), 0xffae38, 16, 10, 0.7, 0.5, -10);
      if (this.eggHp <= 0) {
        this.shatterSolarEgg();
      }
      return;
    }

    super.takeDamage(dmg, postureDmg, knockbackDir, knockbackForce, source);

    if (this.hp <= this.maxHp * 0.1 && !this.defeated) {
      this.hp = Math.max(1, this.hp);
      this.alive = true;
      this.executable = true;
      this.state = 'STAGGERED';
      this.movePhase = 'IDLE';
      this.clearObelisks();
      const arena = ZONES[3].arenaCenter!;
      this.position.set(arena.x, arena.y, arena.z);
      this.animator.root.position.copy(this.position);
      this.executeRing.visible = true;
      this.animator.setPose('kneel', 10);
      bus.emit('boss:executePrompt', { visible: true, label: 'ABSORB ASHEN PHOENIX SOUL' });
    }
  }

  private shatterObelisk(ob: SolarObeliskConstruct): void {
    if (!ob.alive) return;
    ob.alive = false;
    ob.target.alive = false;
    ob.root.visible = false;
    ob.beam.visible = false;
    this.vfx.spawnBurst(ob.pos.clone().add(new THREE.Vector3(0, 4, 0)), 0x26f7ff, 26, 12, 0.75, 0.7, -14);
    if (this.obelisks.every((o) => !o.alive)) {
      this.clearObelisks();
      this.state = 'STAGGERED';
      this.stateTimer = 5.0;
      this.movePhase = 'IDLE';
      const arena = ZONES[3].arenaCenter!;
      this.position.y = arena.y;
      this.animator.setPose('stagger', 5.0);
      bus.emit('camera:trauma', { amount: 0.7 });
      bus.emit('vfx:comboBanner', {
        title: 'SOLAR PRISON COLLAPSED!',
        subtitle: 'ASHEN PHOENIX GROUNDED FOR 5 SECONDS',
        color: '#26f7ff',
      });
    }
  }

  getObeliskTargets(): CombatTarget[] {
    const out: CombatTarget[] = [];
    for (let i = 0; i < this.obelisks.length; i++) {
      if (this.obelisks[i].alive) out.push(this.obelisks[i].target);
    }
    return out;
  }

  /** Called by [2] Dimension Cleave to slice Tri-Obelisk Prison constructs cleanly in half! */
  sliceNearbyObelisks(center: THREE.Vector3, radius: number): number {
    let sliced = 0;
    for (const ob of this.obelisks) {
      if (!ob.alive) continue;
      if (ob.pos.distanceTo(center) < radius + 4.5) {
        this.shatterObelisk(ob);
        sliced++;
      }
    }
    return sliced;
  }

  private shatterSolarEgg(): void {
    this.eggActive = false;
    this.eggMesh.visible = false;
    this.animator.root.visible = true;
    const arena = ZONES[3].arenaCenter!;
    this.position.set(arena.x, arena.y, arena.z);
    this.state = 'STAGGERED';
    this.stateTimer = 5.5;
    this.animator.setPose('stagger', 5.5);
    this.vfx.spawnBurst(this.eggMesh.position.clone().add(new THREE.Vector3(0, 2, 0)), 0xffd24c, 48, 15, 1.0, 0.9, -12);
    this.vfx.spawnRing(arena, 0xffae38, 1.0, 18, 0.65);
    this.vfx.fx.groundRing(arena, 'FIRE', 8.1, { count: 78, size: 1.49 });
    bus.emit('audio:sfx', { name: 'ice_shatter' });
    bus.emit('camera:trauma', { amount: 0.75 });
    bus.emit('vfx:comboBanner', {
      title: 'SOLAR EGG SHATTERED!',
      subtitle: 'REBIRTH INTERRUPTED — MASSIVE VULNERABILITY',
      color: '#ffd24c',
    });
  }

  private spawnTriObelisks(arena: THREE.Vector3, terrain: TerrainSystem): void {
    this.clearObelisks();
    const beamMat = new THREE.MeshBasicMaterial({
      color: 0x26f7ff,
      transparent: true,
      opacity: 0.72,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2 + 0.4;
      const ox = arena.x + Math.cos(a) * 12.5;
      const oz = arena.z + Math.sin(a) * 12.5;
      const oy = terrain.getTerrainHeight(ox, oz);
      const ob = this.assets.instantiate('env_solar_obelisk').root;
      ob.position.set(ox, oy, oz);
      this.scene.add(ob);

      const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 22, 8), beamMat);
      beam.position.set(ox, oy + 4.5, oz);
      beam.rotation.z = Math.PI / 2;
      beam.rotation.y = a + Math.PI / 3;
      this.scene.add(beam);

      const pos = new THREE.Vector3(ox, oy, oz);
      const entry: SolarObeliskConstruct = {
        root: ob,
        beam,
        pos,
        alive: true,
        hitsLeft: 3,
        target: null as unknown as CombatTarget,
      };
      entry.target = {
        id: `phoenix_obelisk_${i}`,
        position: pos,
        height: 6.5,
        radius: 1.5,
        alive: true,
        takeDamage: (dmg, postureDmg) => {
          if (!entry.alive) return;
          // 3 normal hits OR 1 heavy combo finisher breaks an obelisk even without [2] Cleave!
          entry.hitsLeft -= postureDmg >= 20 || dmg >= 55 ? 3 : 1;
          this.vfx.spawnSparks(pos, 0x26f7ff, 18, 12, 0.9, 0.4, -10);
          bus.emit('audio:sfx', { name: 'hit_heavy', intensity: 0.7 });
          if (entry.hitsLeft <= 0) this.shatterObelisk(entry);
        },
      };
      this.obelisks.push(entry);
    }
    bus.emit('story:subtitle', {
      speaker: 'Dual-Wisp',
      text: 'Tri-Obelisk Prison! Break all 3 Solar Obelisks with melee strikes or [2] Dimension Cleave to crash the Phoenix!',
      duration: 5.0,
      color: '#26f7ff',
    });
  }

  private clearObelisks(): void {
    for (const ob of this.obelisks) {
      this.scene.remove(ob.root);
      this.scene.remove(ob.beam);
    }
    this.obelisks.length = 0;
  }

  completeSoulSteal(): void {
    this.defeated = true;
    this.alive = false;
    this.executable = false;
    this.eggActive = false;
    this.eggMesh.visible = false;
    this.executeRing.visible = false;
    this.clearObelisks();
    this.animator.root.visible = false;
    this.vfx.spawnBurst(this.position.clone().add(new THREE.Vector3(0, 3, 0)), 0xffae38, 60, 16, 1.0, 1.1, 3);
    bus.emit('boss:executePrompt', { visible: false });
    bus.emit('boss:defeated', { id: 'boss_phoenix' });
    bus.emit('audio:sfx', { name: 'soul_absorb' });
  }

  resetFight(): void {
    if (this.defeated) return;
    this.engaged = false;
    this.executable = false;
    this.phase = 1;
    this.eggActive = false;
    this.eggAttempted = false;
    this.eggMesh.visible = false;
    this.clearObelisks();
    this.executeRing.visible = false;
    this.movePhase = 'IDLE';
    this.respawn();
  }

  updateBoss(dt: number, player: PlayerLike, terrain: TerrainSystem): void {
    if (this.defeated) return;
    if (this.tickFreeze(dt)) {
      this.animator.update(dt, 0, 0);
      return;
    }
    const arena = ZONES[3].arenaCenter!;

    if (!this.engaged) {
      if (player.position.distanceTo(arena) < 26) {
        this.engaged = true;
        bus.emit('boss:intro', {
          id: 'boss_phoenix',
          name: ENEMY_STATS.boss_phoenix.name,
          epithet: ENEMY_STATS.boss_phoenix.epithet,
          maxHp: this.maxHp,
          maxPosture: this.maxPosture,
          phaseThresholds: [0.5],
        });
        bus.emit('audio:music', { state: 'BOSS_PHASE_1' });
        bus.emit('audio:sfx', { name: 'boss_intro_drum' });
        bus.emit('audio:sfx', { name: 'boss_roar', pitch: 1.25 });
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
      eggTimer: this.eggActive ? this.eggTimer : 0,
      eggHp: this.eggHp,
      eggMaxHp: ENEMY_STATS.boss_phoenix.eggHp,
    });

    if (this.executable) {
      this.executeRing.rotation.z += dt * 2.5;
      this.animator.update(dt, 0, 0);
      return;
    }

    // Phase 2 Trigger (< 50% HP — Solar Egg Rebirth Trial!)
    if (!this.eggAttempted && this.hp <= this.maxHp * 0.5) {
      this.phase = 2;
      this.eggAttempted = true;
      this.eggActive = true;
      this.eggHp = ENEMY_STATS.boss_phoenix.eggHp;
      this.eggTimer = ENEMY_STATS.boss_phoenix.eggTime;
      this.clearObelisks();
      this.animator.root.visible = false;
      this.eggMesh.visible = true;
      this.eggMesh.position.set(arena.x, arena.y, arena.z);
      this.position.copy(this.eggMesh.position);
      bus.emit('audio:music', { state: 'BOSS_PHASE_2_SSS' });
      bus.emit('story:subtitle', {
        speaker: 'Dual-Wisp',
        text: 'SOLAR EGG REBIRTH! Shatter the glowing egg with [1] Ice + [2] Cleave within 12 seconds!',
        duration: 5.5,
        color: '#ffae42',
      });
    }

    if (this.eggActive) {
      this.eggTimer -= dt;
      this.eggMesh.rotation.y += dt * 1.4;
      this.eggMesh.scale.setScalar(1.0 + Math.sin(performance.now() * 0.015) * 0.06);
      if (this.eggTimer <= 0) {
        // Supernova Detonation + Revives Phoenix +40% HP!
        this.eggActive = false;
        this.eggMesh.visible = false;
        this.animator.root.visible = true;
        this.hp = Math.min(this.maxHp, this.hp + Math.round(this.maxHp * 0.4));
        this.vfx.spawnRing(arena, 0xff5518, 1.5, 26, 0.8);
        this.vfx.fx.groundRing(arena, 'FIRE', 11.7, { count: 100, size: 1.70 });
        this.vfx.spawnBurst(arena.clone().add(new THREE.Vector3(0, 3, 0)), 0xff6b22, 55, 16, 1.4, 1.0, 2);
        bus.emit('camera:trauma', { amount: 0.85 });
        bus.emit('audio:sfx', { name: 'boss_roar' });
        if (player.position.distanceTo(arena) < 22) {
          player.receiveAttack(42, 'CRIMSON', arena);
        }
      }
      return;
    }

    if (this.state === 'STAGGERED') {
      this.stateTimer -= dt;
      if (this.stateTimer <= 0) this.state = 'CHASE';
      this.animator.update(dt, 0, 0);
      return;
    }

    this.orbitAng += dt * 0.8;
    this.attackCooldown = Math.max(0, this.attackCooldown - dt);

    if (this.movePhase === 'IDLE') {
      // Hover and circle at crisp dogfightable altitude (8.5m-13.5m above arena floor) with sweeping arcs
      const targetX = arena.x + Math.cos(this.orbitAng) * 14;
      const targetZ = arena.z + Math.sin(this.orbitAng) * 14;
      const hoverWave = Math.sin(this.orbitAng * 1.4) * 1.8;
      const targetY = arena.y + (this.obelisks.some((o) => o.alive) ? 13.0 : 9.8 + hoverWave);
      this.position.x += (targetX - this.position.x) * Math.min(1, dt * 2.5);
      this.position.y += (targetY - this.position.y) * Math.min(1, dt * 2.5);
      this.position.z += (targetZ - this.position.z) * Math.min(1, dt * 2.5);
      this.yaw = Math.atan2(player.position.x - this.position.x, player.position.z - this.position.z);
      this.animator.setPose('hover', 0.6);

      if (this.attackCooldown <= 0) {
        const r = Math.random();
        if (this.obelisks.length === 0 && r < 0.32) {
          this.moveKind = 'OBELISKS';
          this.spawnTriObelisks(arena, terrain);
          this.attackCooldown = 3.2;
        } else if (r < 0.66) {
          this.startMove('FEATHERS', 'GOLD', 0.5);
        } else {
          this.startMove('DIVE', 'GOLD', 0.55);
        }
      }
    } else if (this.movePhase === 'WINDUP') {
      this.moveTimer -= dt;
      this.yaw = Math.atan2(player.position.x - this.position.x, player.position.z - this.position.z);
      if (this.moveTimer <= 0) {
        this.telegraphRing.visible = false;
        this.executeMove(player);
      }
    } else if (this.movePhase === 'ACTIVE') {
      this.moveTimer -= dt;
      if (this.moveKind === 'DIVE') {
        this.position.lerp(new THREE.Vector3(player.position.x, arena.y + 1.2, player.position.z), Math.min(1, dt * 6));
      }
      if (this.moveTimer <= 0) {
        this.movePhase = 'RECOVER';
        this.moveTimer = 0.75;
      }
    } else if (this.movePhase === 'RECOVER') {
      this.moveTimer -= dt;
      if (this.moveTimer <= 0) {
        this.movePhase = 'IDLE';
        this.attackCooldown = 1.45;
      }
    }

    this.animator.root.position.copy(this.position);
    this.animator.root.rotation.y = this.yaw;
    this.animator.update(dt, 6, 0);
  }

  private startMove(kind: BossPhoenix['moveKind'], color: 'GOLD' | 'CRIMSON', windup: number): void {
    this.moveKind = kind;
    this.movePhase = 'WINDUP';
    this.moveTimer = windup;
    this.telegraphRing.visible = true;
    (this.telegraphRing.material as THREE.MeshBasicMaterial).color.setHex(0xffd24c);
    (this.telegraphRing.material as THREE.MeshBasicMaterial).opacity = 0.9;
    this.animator.setPose('windup', windup);
    bus.emit('audio:sfx', { name: color === 'GOLD' ? 'telegraph_gold' : 'telegraph_crimson' });
  }

  private executeMove(player: PlayerLike): void {
    this.movePhase = 'ACTIVE';
    this.moveTimer = 0.5;
    this.animator.setPose('lunge', 0.5);

    if (this.moveKind === 'FEATHERS') {
      // 6 Homing Fiery Gold Fireball GLB projectiles (Baseball Parry reflects them straight back to chunk Posture!)
      const target = new THREE.Vector3(player.position.x, player.position.y + 1.1, player.position.z);
      const origin = new THREE.Vector3();
      for (let i = 0; i < 6; i++) {
        origin.set(this.position.x + (i - 2.5) * 1.4, this.position.y + 1.5, this.position.z);
        this.onSpawnProjectile?.({
          kind: 'FIREBALL',
          origin,
          targetPos: target,
          speed: 17 + i * 0.8,
          damage: 14,
          telegraph: 'GOLD',
          owner: this,
          radius: 0.65,
          maxAge: 4.0,
          scale: 0.82,
          homingRate: 0.85,
        });
      }
      bus.emit('audio:sfx', { name: 'phoenix_cast', intensity: 0.7 });
    } else if (this.moveKind === 'DIVE') {
      this.vfx.spawnScorchDecal(player.position, 1.8, 10);
      this.vfx.spawnRing(player.position, 0xff7b38, 0.8, 7.5, 0.45);
      this.vfx.fx.groundRing(player.position, 'FIRE', 3.4, { count: 50, size: 1.20 });
      if (this.position.distanceTo(player.position) < 9.5) {
        const res = player.receiveAttack(32, 'GOLD', this.position);
        if (res === 'PERFECT_PARRY') {
          this.applyPostureDamage(55);
        }
      }
    }
  }
}
