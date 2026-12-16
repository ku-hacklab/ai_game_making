import * as THREE from 'three';
import { EnemyBase } from './EnemyBase';
import type { AssetManager } from '../core/AssetManager';
import type { TerrainSystem } from '../world/TerrainSystem';
import type { VFXManager } from '../vfx/VFXManager';
import type { PlayerController } from '../combat/PlayerController';
import { ENEMY_STATS } from '../combat/CombatConstants';
import { ZONES } from '../world/WorldMapConfig';
import { bus } from '../core/EventBus';

/**
 * Boss 2: ASTRAL MANTIS — Severer of Horizons
 * HP 850 | Posture 180 | Unlocks [2] Dimension Cleave & wpn_2_rift_blade
 * - Phase 1 (100%-50%): Quad Scythe Flurry (Gold 4-hit rhythmic Sekiro parry chain!),
 *   Phase-Blink Flank (Gold), Crossing Rift Crescents (Cyan/Gold)
 * - Phase 2 (<50% — Mirror Rift): Summons 2 translucent void-clone illusions flanking sequentially!
 *   Counterplay: Cast [1] Glacial Sovereign on the floor to slow blinks 50% and freeze the real Mantis solid!
 * - [E] Soul-Steal Execution at <10% HP
 */
export class BossMantis extends EnemyBase {
  engaged = false;
  defeated = false;
  executable = false;
  phase = 1;

  private readonly clones: THREE.Group[] = [];
  private readonly executeRing: THREE.Mesh;

  private moveKind: 'QUAD_FLURRY' | 'BLINK_FLANK' | 'RIFT_CRESCENTS' | 'MIRROR_ASSAULT' = 'QUAD_FLURRY';
  private movePhase: 'IDLE' | 'WINDUP' | 'ACTIVE' | 'RECOVER' = 'IDLE';
  private moveTimer = 0;
  private flurryStep = 0;

  constructor(scene: THREE.Scene, assets: AssetManager, terrain: TerrainSystem, vfx: VFXManager) {
    const center = ZONES[2].arenaCenter!;
    const y = terrain.getTerrainHeight(center.x, center.z);
    const st = ENEMY_STATS.boss_mantis;
    super(scene, assets, vfx, {
      id: 'boss_mantis',
      assetKey: 'boss_mantis',
      zoneId: 2,
      pos: new THREE.Vector3(center.x, y, center.z),
      maxHp: st.maxHp,
      maxPosture: st.maxPosture,
      speed: 9.2,
      damage: 22,
      radius: st.radius,
      height: 3.8,
      isBoss: true,
    });

    // 2 Translucent Void-Clone illusions for Phase 2 Mirror Rift
    for (let i = 0; i < 2; i++) {
      const cInst = assets.instantiate('boss_mantis').root;
      cInst.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.material = new THREE.MeshBasicMaterial({
            color: 0xa366ff,
            transparent: true,
            opacity: 0.42,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
          });
        }
      });
      cInst.visible = false;
      scene.add(cInst);
      this.clones.push(cInst);
    }

    const exGeo = new THREE.RingGeometry(2.2, 2.9, 32);
    exGeo.rotateX(-Math.PI / 2);
    this.executeRing = new THREE.Mesh(
      exGeo,
      new THREE.MeshBasicMaterial({
        color: 0x38e8ff,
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
    super.takeDamage(dmg, postureDmg, knockbackDir, knockbackForce, source);
    if (this.hp <= this.maxHp * 0.1 && !this.defeated) {
      this.hp = Math.max(1, this.hp);
      this.alive = true;
      this.executable = true;
      this.state = 'STAGGERED';
      this.movePhase = 'IDLE';
      this.telegraphRing.visible = false;
      this.executeRing.visible = true;
      this.clones.forEach((c) => (c.visible = false));
      this.animator.setPose('kneel', 10);
      bus.emit('boss:executePrompt', { visible: true, label: 'ABSORB ASTRAL MANTIS SOUL' });
    }
  }

  completeSoulSteal(): void {
    this.defeated = true;
    this.alive = false;
    this.executable = false;
    this.executeRing.visible = false;
    this.clones.forEach((c) => (c.visible = false));
    this.animator.root.visible = false;
    this.vfx.spawnBurst(this.position.clone().add(new THREE.Vector3(0, 2.2, 0)), 0x38e8ff, 50, 15, 0.9, 1.0, 2);
    bus.emit('boss:executePrompt', { visible: false });
    bus.emit('boss:defeated', { id: 'boss_mantis' });
    bus.emit('audio:sfx', { name: 'soul_absorb' });
  }

  resetFight(): void {
    if (this.defeated) return;
    this.engaged = false;
    this.executable = false;
    this.phase = 1;
    this.movePhase = 'IDLE';
    this.clones.forEach((c) => (c.visible = false));
    this.executeRing.visible = false;
    this.respawn();
  }

  updateBoss(dt: number, player: PlayerController, terrain: TerrainSystem): void {
    if (this.defeated) return;
    const arena = ZONES[2].arenaCenter!;
    const distHero = player.position.distanceTo(this.position);

    if (!this.engaged) {
      if (player.position.distanceTo(arena) < 24) {
        this.engaged = true;
        bus.emit('boss:intro', {
          id: 'boss_mantis',
          name: ENEMY_STATS.boss_mantis.name,
          epithet: ENEMY_STATS.boss_mantis.epithet,
          maxHp: this.maxHp,
          maxPosture: this.maxPosture,
          phaseThresholds: [0.5],
        });
        bus.emit('audio:music', { state: 'BOSS_PHASE_1' });
        bus.emit('audio:sfx', { name: 'boss_intro_drum' });
        bus.emit('camera:trauma', { amount: 0.45 });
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

    if (this.phase === 1 && this.hp <= this.maxHp * 0.5) {
      this.phase = 2;
      this.vfx.spawnRing(this.position, 0xa366ff, 1.0, 15, 0.7);
      bus.emit('audio:music', { state: 'BOSS_PHASE_2_SSS' });
      bus.emit('audio:sfx', { name: 'boss_roar', pitch: 1.4 });
      bus.emit('story:subtitle', {
        speaker: 'Dual-Wisp',
        text: 'Mirror Rift illusions! Cast [1] Glacial Sovereign on the ground to slow its blinks and freeze the real Mantis!',
        duration: 5.5,
        color: '#c9a6ff',
      });
    }

    if (this.frozenTimer > 0) {
      this.frozenTimer = Math.max(0, this.frozenTimer - dt);
      if (this.frozenTimer <= 0) {
        this.icePrisonMesh.visible = false;
        this.animator.setFrozen(false);
      }
      this.animator.update(dt, 0, 0);
      return;
    }

    if (this.state === 'STAGGERED') {
      this.stateTimer -= dt;
      if (this.stateTimer <= 0) this.state = 'CHASE';
      this.animator.update(dt, 0, 0);
      return;
    }

    const toHeroX = player.position.x - this.position.x;
    const toHeroZ = player.position.z - this.position.z;
    const targetYaw = Math.atan2(toHeroX, toHeroZ);
    const speedFactor = this.slowMult;
    this.attackCooldown = Math.max(0, this.attackCooldown - dt * speedFactor);

    if (this.movePhase === 'IDLE') {
      this.yaw = targetYaw;
      if (distHero > 5.0) {
        const spd = this.speed * speedFactor;
        this.velocity.x = Math.sin(this.yaw) * spd;
        this.velocity.z = Math.cos(this.yaw) * spd;
        this.animator.setPose('run', 0.35);
      } else {
        this.velocity.multiplyScalar(0.8);
      }
      if (this.attackCooldown <= 0) {
        this.chooseMove(distHero, player, terrain);
      }
    } else if (this.movePhase === 'WINDUP') {
      this.moveTimer -= dt * speedFactor;
      this.yaw = targetYaw;
      this.velocity.multiplyScalar(0.85);
      this.telegraphRing.scale.setScalar(1.0 + Math.max(0, 0.5 - this.moveTimer) * 1.6);
      if (this.moveTimer <= 0) {
        this.telegraphRing.visible = false;
        this.executeMove(player);
      }
    } else if (this.movePhase === 'ACTIVE') {
      this.moveTimer -= dt;
      if (this.moveTimer <= 0) {
        if (this.moveKind === 'QUAD_FLURRY' && this.flurryStep < 3) {
          this.flurryStep++;
          const windups = [0.38, 0.25, 0.25, 0.45];
          this.startMove('QUAD_FLURRY', 'GOLD', windups[this.flurryStep]);
        } else {
          this.clones.forEach((c) => (c.visible = false));
          this.movePhase = 'RECOVER';
          this.moveTimer = 0.62;
        }
      }
    } else if (this.movePhase === 'RECOVER') {
      this.moveTimer -= dt;
      this.velocity.multiplyScalar(0.82);
      if (this.moveTimer <= 0) {
        this.movePhase = 'IDLE';
        this.attackCooldown = this.phase === 2 ? 0.75 : 1.1;
      }
    }

    this.position.addScaledVector(this.velocity, dt);
    const offX = this.position.x - arena.x;
    const offZ = this.position.z - arena.z;
    const r = Math.hypot(offX, offZ);
    if (r > 24) {
      this.position.x = arena.x + (offX / r) * 24;
      this.position.z = arena.z + (offZ / r) * 24;
    }
    this.position.y = terrain.getTerrainHeight(this.position.x, this.position.z);
    this.animator.root.position.copy(this.position);
    this.animator.root.rotation.y = this.yaw;
    this.animator.update(dt, Math.hypot(this.velocity.x, this.velocity.z), 0);
    this.slowMult = 1.0;
  }

  private chooseMove(distHero: number, player: PlayerController, terrain: TerrainSystem): void {
    const r = Math.random();
    if (this.phase === 2 && r < 0.35) {
      // Mirror Rift: flank player from opposite sides with 2 clones!
      for (let i = 0; i < 2; i++) {
        const ang = player.yaw + (i === 0 ? Math.PI * 0.5 : -Math.PI * 0.5);
        const cx = player.position.x + Math.sin(ang) * 4.2;
        const cz = player.position.z + Math.cos(ang) * 4.2;
        this.clones[i].visible = true;
        this.clones[i].position.set(cx, terrain.getTerrainHeight(cx, cz), cz);
        this.clones[i].lookAt(player.position.x, this.clones[i].position.y, player.position.z);
      }
      this.startMove('MIRROR_ASSAULT', 'GOLD', 0.48);
    } else if (distHero > 9.5 && r < 0.72) {
      this.startMove('RIFT_CRESCENTS', 'GOLD', 0.45);
    } else if (r < 0.52) {
      this.flurryStep = 0;
      this.startMove('QUAD_FLURRY', 'GOLD', 0.38);
    } else {
      // Phase-Blink behind player with violet spark burst!
      this.vfx.spawnBurst(this.position.clone().add(new THREE.Vector3(0, 1.8, 0)), 0xa366ff, 20, 9, 0.5, 0.4, 0);
      const bx = player.position.x - Math.sin(player.yaw) * 3.8;
      const bz = player.position.z - Math.cos(player.yaw) * 3.8;
      this.position.set(bx, terrain.getTerrainHeight(bx, bz), bz);
      this.vfx.spawnBurst(this.position.clone().add(new THREE.Vector3(0, 1.8, 0)), 0xa366ff, 20, 9, 0.5, 0.4, 0);
      this.startMove('BLINK_FLANK', 'GOLD', 0.42);
    }
  }

  private startMove(kind: BossMantis['moveKind'], color: 'GOLD' | 'CRIMSON' | 'CYAN', windup: number): void {
    this.moveKind = kind;
    this.movePhase = 'WINDUP';
    this.moveTimer = windup;
    this.activeTelegraph = color;
    this.telegraphRing.visible = true;
    const m = this.telegraphRing.material as THREE.MeshBasicMaterial;
    m.color.setHex(color === 'GOLD' ? 0xffd24c : 0x26f7ff);
    m.opacity = 0.92;
    this.animator.setPose('windup', windup);
    bus.emit('audio:sfx', { name: 'telegraph_gold', pitch: 1.15 + this.flurryStep * 0.12 });
  }

  private executeMove(player: PlayerController): void {
    this.movePhase = 'ACTIVE';
    this.moveTimer = 0.22;
    this.animator.setPose('lunge', 0.24);
    const dist = this.position.distanceTo(player.position);

    if (this.moveKind === 'RIFT_CRESCENTS') {
      for (const offset of [-0.22, 0.22]) {
        const origin = this.position.clone().add(new THREE.Vector3(0, 1.8, 0));
        const dir = player.position.clone().add(new THREE.Vector3(0, 1.0, 0)).sub(origin).normalize();
        dir.applyAxisAngle(new THREE.Vector3(0, 1, 0), offset);
        const mesh = new THREE.Mesh(
          new THREE.TorusGeometry(0.9, 0.14, 6, 16, Math.PI),
          new THREE.MeshBasicMaterial({ color: 0x38e8ff }),
        );
        mesh.position.copy(origin);
        this.scene.add(mesh);
        this.onSpawnProjectile?.({
          mesh,
          pos: origin,
          vel: dir.multiplyScalar(19),
          damage: 20,
          telegraph: 'GOLD',
          owner: this,
          reflected: false,
          age: 0,
          maxAge: 3.8,
          radius: 1.0,
        });
      }
      return;
    }

    // Melee flurry / blink flank / mirror assault
    this.velocity.x = Math.sin(this.yaw) * 14;
    this.velocity.z = Math.cos(this.yaw) * 14;
    if (dist < 5.8 || this.moveKind === 'MIRROR_ASSAULT') {
      const dmg = this.moveKind === 'QUAD_FLURRY' ? 16 : 24;
      const res = player.receiveAttack(dmg, 'GOLD', this.position);
      if (res === 'PERFECT_PARRY') {
        this.applyPostureDamage(45);
      }
    }
  }
}
