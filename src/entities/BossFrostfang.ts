import * as THREE from 'three';
import { EnemyBase } from './EnemyBase';
import type { AssetManager } from '../core/AssetManager';
import type { TerrainSystem } from '../world/TerrainSystem';
import type { VFXManager } from '../vfx/VFXManager';
import type { PlayerLike } from '../game/PlayerLike';
import type { WorldInteractivity } from '../world/WorldInteractivity';
import { ENEMY_STATS } from '../combat/CombatConstants';
import { ZONES } from '../world/WorldMapConfig';

const _breathO = new THREE.Vector3();
const _breathD = new THREE.Vector3();
import { bus } from '../core/EventBus';

/**
 * Boss 1: FROSTFANG DRAKE — Scourge of the Frozen Vale
 * HP 650 | Posture 160 | Unlocks [1] Glacial Sovereign & wpn_1_frost_club
 * - Phase 1 (100%-55%): Twin Frost Lunge (Gold), Delayed Tail Whip (Gold), Glacial Breath Sweep (Crimson 120 deg)
 * - Phase 2 (<55%): Translucent Frost Armor (50% DR) shattered by 2 Perfect Parries OR baiting Crimson Horn Charge
 *   into arena env_ice_pillars (4s instant stun!) + Permafrost Spike Slam (Crimson tracking waves)
 * - [E] Soul-Steal Execution at <10% HP
 */
export class BossFrostfang extends EnemyBase {
  engaged = false;
  defeated = false;
  executable = false;
  phase = 1;

  private frostArmorActive = false;
  private armorParryHits = 0;
  private readonly armorMesh: THREE.Mesh;
  private readonly breathCone: THREE.Mesh;
  private readonly executeRing: THREE.Mesh;

  private moveKind: 'LUNGE' | 'TAIL' | 'BREATH' | 'CHARGE' | 'SPIKE_SLAM' = 'LUNGE';
  private movePhase: 'IDLE' | 'WINDUP' | 'ACTIVE' | 'RECOVER' = 'IDLE';
  private moveTimer = 0;
  private lungeStep = 0;
  private breathTick = 0;

  constructor(scene: THREE.Scene, assets: AssetManager, terrain: TerrainSystem, vfx: VFXManager) {
    const center = ZONES[1].arenaCenter!;
    const y = terrain.getTerrainHeight(center.x, center.z);
    const st = ENEMY_STATS.boss_frostfang;
    super(scene, assets, vfx, {
      id: 'boss_frostfang',
      assetKey: 'boss_frostfang',
      zoneId: 1,
      pos: new THREE.Vector3(center.x, y, center.z),
      maxHp: st.maxHp,
      maxPosture: st.maxPosture,
      speed: 7.4,
      damage: 24,
      radius: st.radius,
      height: 4.2,
      isBoss: true,
    });

    // Phase 2 Translucent Frost Armor visual shell
    this.armorMesh = new THREE.Mesh(
      new THREE.IcosahedronGeometry(2.8, 1),
      new THREE.MeshPhysicalMaterial({
        color: 0x8be2ff,
        emissive: 0x2277bb,
        emissiveIntensity: 0.7,
        roughness: 0.12,
        transparent: true,
        opacity: 0.48,
        wireframe: false,
      }),
    );
    this.armorMesh.position.y = 2.2;
    this.armorMesh.visible = false;
    this.animator.root.add(this.armorMesh);

    // Glacial Breath Sweep beam cone
    const coneGeo = new THREE.ConeGeometry(3.2, 13, 14, 1, true);
    coneGeo.rotateX(Math.PI / 2);
    coneGeo.translate(0, 1.8, 7.5);
    this.breathCone = new THREE.Mesh(
      coneGeo,
      new THREE.MeshBasicMaterial({
        color: 0x7fd4ff,
        transparent: true,
        opacity: 0.06,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    this.breathCone.visible = false;
    this.animator.root.add(this.breathCone);

    // Golden Execute Ring at < 10% HP
    const exGeo = new THREE.RingGeometry(2.6, 3.3, 32);
    exGeo.rotateX(-Math.PI / 2);
    this.executeRing = new THREE.Mesh(
      exGeo,
      new THREE.MeshBasicMaterial({
        color: 0xffd24c,
        transparent: true,
        opacity: 0.9,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    this.executeRing.position.y = 0.16;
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
    const mult = this.frostArmorActive && source === 'melee' ? 0.5 : 1.0;
    const finalDmg = Math.max(1, Math.round(dmg * mult));
    super.takeDamage(finalDmg, postureDmg, knockbackDir, knockbackForce, source);

    // Clamp at 1 HP for [E] Soul-Steal Finisher once below 10% HP!
    if (this.hp <= this.maxHp * 0.1 && !this.defeated) {
      this.hp = Math.max(1, this.hp);
      this.alive = true;
      this.executable = true;
      this.state = 'STAGGERED';
      this.movePhase = 'IDLE';
      this.breathCone.visible = false;
      this.telegraphRing.visible = false;
      this.executeRing.visible = true;
      this.animator.setPose('kneel', 10);
      bus.emit('boss:executePrompt', { visible: true, label: 'ABSORB FROSTFANG SOUL' });
    }
  }

  shatterFrostArmor(): void {
    if (!this.frostArmorActive) return;
    this.frostArmorActive = false;
    this.armorMesh.visible = false;
    this.state = 'STAGGERED';
    this.stateTimer = 4.0;
    this.movePhase = 'IDLE';
    this.telegraphRing.visible = false;
    this.animator.setPose('stagger', 4.0);
    this.vfx.spawnBurst(this.position.clone().add(new THREE.Vector3(0, 2.2, 0)), 0x8be2ff, 44, 14, 0.85, 0.85, -14);
    bus.emit('audio:sfx', { name: 'ice_shatter' });
    bus.emit('camera:trauma', { amount: 0.65 });
    bus.emit('vfx:comboBanner', {
      title: 'FROST ARMOR SHATTERED!',
      subtitle: 'FROSTFANG STUNNED FOR 4 SECONDS',
      color: '#8be2ff',
    });
  }

  completeSoulSteal(): void {
    this.defeated = true;
    this.alive = false;
    this.executable = false;
    this.executeRing.visible = false;
    this.armorMesh.visible = false;
    this.breathCone.visible = false;
    this.animator.root.visible = false;
    this.vfx.spawnBurst(this.position.clone().add(new THREE.Vector3(0, 2.5, 0)), 0x8be2ff, 50, 14, 0.9, 1.0, 2);
    bus.emit('boss:executePrompt', { visible: false });
    bus.emit('boss:defeated', { id: 'boss_frostfang' });
    bus.emit('audio:sfx', { name: 'soul_absorb' });
  }

  resetFight(): void {
    if (this.defeated) return;
    this.engaged = false;
    this.executable = false;
    this.phase = 1;
    this.frostArmorActive = false;
    this.armorParryHits = 0;
    this.armorMesh.visible = false;
    this.breathCone.visible = false;
    this.executeRing.visible = false;
    this.movePhase = 'IDLE';
    this.respawn();
  }

  updateBoss(
    dt: number,
    player: PlayerLike,
    terrain: TerrainSystem,
    interactivity: WorldInteractivity,
  ): void {
    if (this.defeated) return;
    const arena = ZONES[1].arenaCenter!;
    const distHero = player.position.distanceTo(this.position);

    if (!this.engaged) {
      if (player.position.distanceTo(arena) < 23) {
        this.engaged = true;
        bus.emit('boss:intro', {
          id: 'boss_frostfang',
          name: ENEMY_STATS.boss_frostfang.name,
          epithet: ENEMY_STATS.boss_frostfang.epithet,
          maxHp: this.maxHp,
          maxPosture: this.maxPosture,
          phaseThresholds: [0.55],
        });
        bus.emit('audio:music', { state: 'BOSS_PHASE_1' });
        bus.emit('audio:sfx', { name: 'boss_intro_drum' });
        bus.emit('audio:sfx', { name: 'boss_roar' });
        bus.emit('camera:trauma', { amount: 0.55 });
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

    if (this.executable) {
      this.executeRing.rotation.z += dt * 2.5;
      this.animator.update(dt, 0, 0);
      return;
    }

    // Phase 2 Transition (< 55% HP — Permafrost Enrage + Frost Armor)
    if (this.phase === 1 && this.hp <= this.maxHp * 0.55) {
      this.phase = 2;
      this.frostArmorActive = true;
      this.armorParryHits = 0;
      this.armorMesh.visible = true;
      this.vfx.spawnRing(this.position, 0x8be2ff, 1.0, 14, 0.7);
      this.vfx.fx.groundRing(this.position, 'FROST', 6.3, { count: 67, size: 1.38 });
      bus.emit('audio:music', { state: 'BOSS_PHASE_2_SSS' });
      bus.emit('audio:sfx', { name: 'boss_roar' });
      bus.emit('story:subtitle', {
        speaker: 'Dual-Wisp',
        text: 'Frost Armor! Land 2 Perfect Parries OR bait its Crimson Charge into an Ice Pillar to shatter it!',
        duration: 5.5,
        color: '#8be2ff',
      });
    }

    if (this.state === 'STAGGERED' || this.frozenTimer > 0) {
      if (this.frozenTimer > 0) this.frozenTimer = Math.max(0, this.frozenTimer - dt);
      else {
        this.stateTimer -= dt;
        if (this.stateTimer <= 0) this.state = 'CHASE';
      }
      this.animator.update(dt, 0, 0);
      return;
    }

    const toHeroX = player.position.x - this.position.x;
    const toHeroZ = player.position.z - this.position.z;
    const targetYaw = Math.atan2(toHeroX, toHeroZ);

    this.attackCooldown = Math.max(0, this.attackCooldown - dt);

    if (this.movePhase === 'IDLE') {
      this.yaw = targetYaw;
      if (distHero > 6.5) {
        const spd = this.speed * this.slowMult;
        this.velocity.x = Math.sin(this.yaw) * spd;
        this.velocity.z = Math.cos(this.yaw) * spd;
        this.animator.setPose('run', 0.45);
      } else {
        this.velocity.multiplyScalar(0.8);
      }

      if (this.attackCooldown <= 0) {
        this.chooseBossMove(distHero);
      }
    } else if (this.movePhase === 'WINDUP') {
      this.moveTimer -= dt;
      this.velocity.multiplyScalar(0.85);
      if (this.moveKind !== 'CHARGE') this.yaw = targetYaw;
      this.telegraphRing.scale.setScalar(1.0 + Math.max(0, 0.65 - this.moveTimer) * 1.4);
      if (this.moveTimer <= 0) {
        this.telegraphRing.visible = false;
        this.beginActiveMove(player);
      }
    } else if (this.movePhase === 'ACTIVE') {
      this.moveTimer -= dt;
      if (this.moveKind === 'CHARGE') {
        this.velocity.x = Math.sin(this.yaw) * 24;
        this.velocity.z = Math.cos(this.yaw) * 24;
        if (interactivity.checkIcePillarCollision(this.position, this.radius)) {
          this.shatterFrostArmor();
          return;
        }
        if (distHero < this.radius + 1.4) {
          player.receiveAttack(30, 'CRIMSON', this.position);
          this.movePhase = 'RECOVER';
          this.moveTimer = 0.85;
        }
      } else if (this.moveKind === 'BREATH') {
        this.yaw += dt * 1.35; // 120° sweeping glacial beam
        this.breathTick += dt;
        _breathO.set(this.position.x + Math.sin(this.yaw) * 1.6, this.position.y + 1.8, this.position.z + Math.cos(this.yaw) * 1.6);
        _breathD.set(Math.sin(this.yaw), -0.07, Math.cos(this.yaw)).normalize();
        this.vfx.fx.stream(_breathO, _breathD, 'FROST', dt, { rate: 320, speed: 20, spread: 0.2, size: 1.3, life: 0.62 });
        if (this.breathTick >= 0.25) {
          this.breathTick = 0;
          const fwdX = Math.sin(this.yaw);
          const fwdZ = Math.cos(this.yaw);
          const normDist = Math.max(distHero, 0.01);
          const dot = (toHeroX / normDist) * fwdX + (toHeroZ / normDist) * fwdZ;
          if (distHero < 13.5 && dot > 0.8) {
            player.receiveAttack(10, 'CRIMSON', this.position);
          }
        }
      }
      if (this.moveTimer <= 0) {
        this.breathCone.visible = false;
        if (this.moveKind === 'LUNGE' && this.lungeStep === 0) {
          this.lungeStep = 1;
          this.startMove('LUNGE', 'GOLD', 0.34);
        } else {
          this.movePhase = 'RECOVER';
          this.moveTimer = 0.7;
        }
      }
    } else if (this.movePhase === 'RECOVER') {
      this.moveTimer -= dt;
      this.velocity.multiplyScalar(0.85);
      if (this.moveTimer <= 0) {
        this.movePhase = 'IDLE';
        this.attackCooldown = this.phase === 2 ? 0.85 : 1.25;
      }
    }

    this.position.addScaledVector(this.velocity, dt);
    // Keep within arena radius
    const offX = this.position.x - arena.x;
    const offZ = this.position.z - arena.z;
    const r = Math.hypot(offX, offZ);
    if (r > 23) {
      this.position.x = arena.x + (offX / r) * 23;
      this.position.z = arena.z + (offZ / r) * 23;
    }
    this.position.y = terrain.getTerrainHeight(this.position.x, this.position.z);
    this.animator.root.position.copy(this.position);
    this.animator.root.rotation.y = this.yaw;
    this.animator.update(dt, Math.hypot(this.velocity.x, this.velocity.z), 0);
    this.slowMult = 1.0;
  }

  private chooseBossMove(distHero: number): void {
    const roll = Math.random();
    if (this.phase === 2 && this.frostArmorActive && roll < 0.36) {
      this.startMove('CHARGE', 'CRIMSON', 0.65);
    } else if (this.phase === 2 && roll < 0.62) {
      this.startMove('SPIKE_SLAM', 'CRIMSON', 0.6);
    } else if (distHero > 10 && roll < 0.72) {
      this.startMove('BREATH', 'CRIMSON', 0.58);
    } else if (roll < 0.55) {
      this.lungeStep = 0;
      this.startMove('LUNGE', 'GOLD', 0.42);
    } else {
      this.startMove('TAIL', 'GOLD', 0.65);
    }
  }

  private startMove(kind: BossFrostfang['moveKind'], color: 'GOLD' | 'CRIMSON', windup: number): void {
    this.moveKind = kind;
    this.movePhase = 'WINDUP';
    this.moveTimer = windup;
    this.activeTelegraph = color;
    this.telegraphRing.visible = true;
    const m = this.telegraphRing.material as THREE.MeshBasicMaterial;
    m.color.setHex(color === 'GOLD' ? 0xffd24c : 0xff2233);
    m.opacity = 0.92;
    this.animator.setPose('windup', windup);
    bus.emit('audio:sfx', { name: color === 'GOLD' ? 'telegraph_gold' : 'telegraph_crimson' });
  }

  private beginActiveMove(player: PlayerLike): void {
    this.movePhase = 'ACTIVE';
    this.animator.setPose('lunge', 0.45);
    const dist = this.position.distanceTo(player.position);

    if (this.moveKind === 'LUNGE') {
      this.moveTimer = 0.28;
      this.velocity.x = Math.sin(this.yaw) * 16;
      this.velocity.z = Math.cos(this.yaw) * 16;
      if (dist < 6.4) {
        const res = player.receiveAttack(22, 'GOLD', this.position);
        if (res === 'PERFECT_PARRY') this.onParried();
      }
    } else if (this.moveKind === 'TAIL') {
      this.moveTimer = 0.34;
      this.vfx.spawnRing(this.position, 0xffd24c, 1.0, 7.2, 0.35);
      this.vfx.fx.groundRing(this.position, 'FROST', 3.2, { count: 49, size: 1.19 });
      if (dist < 7.2) {
        const res = player.receiveAttack(28, 'GOLD', this.position);
        if (res === 'PERFECT_PARRY') this.onParried();
      }
    } else if (this.moveKind === 'BREATH') {
      this.moveTimer = 1.45;
      this.yaw -= 0.9;
      this.breathCone.visible = true;
      bus.emit('audio:sfx', { name: 'ice_cast' });
    } else if (this.moveKind === 'CHARGE') {
      this.moveTimer = 1.05;
      bus.emit('audio:sfx', { name: 'boss_roar', intensity: 0.75 });
    } else if (this.moveKind === 'SPIKE_SLAM') {
      this.moveTimer = 0.4;
      this.vfx.spawnRing(this.position, 0x8be2ff, 1.0, 12.0, 0.55);
      this.vfx.fx.groundRing(this.position, 'FROST', 5.4, { count: 62, size: 1.32 });
      this.vfx.spawnBurst(this.position, 0x8be2ff, 28, 12, 0.8, 0.7, -14);
      bus.emit('camera:trauma', { amount: 0.5 });
      if (dist < 11.5) player.receiveAttack(26, 'CRIMSON', this.position);
      // Launch 3 Ice Shard GLB projectiles fanning toward player
      const origin = new THREE.Vector3(this.position.x, this.position.y + 2.2, this.position.z);
      const target = new THREE.Vector3(player.position.x, player.position.y + 1.1, player.position.z);
      for (const yawOffset of [-0.26, 0, 0.26]) {
        this.onSpawnProjectile?.({
          kind: 'ICE',
          origin,
          targetPos: target,
          speed: 18,
          damage: 18,
          telegraph: 'GOLD',
          owner: this,
          radius: 0.7,
          maxAge: 4.0,
          scale: 1.1,
          yawOffset,
        });
      }
    }
  }

  private onParried(): void {
    this.applyPostureDamage(45);
    if (this.frostArmorActive) {
      this.armorParryHits++;
      if (this.armorParryHits >= 2) this.shatterFrostArmor();
    }
  }
}
