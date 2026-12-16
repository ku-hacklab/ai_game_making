import * as THREE from 'three';
import { EnemyBase } from './EnemyBase';
import { ProjectileSystem, type ProjectileSpawnRequest } from '../combat/ProjectileSystem';
import type { AssetManager } from '../core/AssetManager';
import type { TerrainSystem } from '../world/TerrainSystem';
import type { VFXManager } from '../vfx/VFXManager';
import type { PlayerLike } from '../game/PlayerLike';
import { ENEMY_STATS } from '../combat/CombatConstants';
import { bus } from '../core/EventBus';
import { ZONE_LEVELS } from '../game/Progression';

/**
 * Zone-Streamed Action Playground Fodder Mobs across Zones 1-4:
 * - Zone 1 Bridge: 5 Ice Crawlers (Gold melee + Gold Ice Shard GLB projectiles for Baseball Parry!)
 * - Zone 2 Entrance Gauntlet: 9 Rift Beetles (Dark Magic GLB orbs + cluster playground for [1] Ice!)
 * - Zone 3 Spire: 6 Cinder Gargoyles (Aerial swoops + Fireball GLB projectiles!)
 * - Zone 4 Skybridge: 5 Obsidian Knights (3-hit sword combos + Dark Magic GLB projectiles!)
 */
export class EnemyManager {
  readonly enemies: EnemyBase[] = [];
  readonly projectileSystem: ProjectileSystem;
  private readonly scene: THREE.Scene;
  private readonly vfx: VFXManager;

  constructor(scene: THREE.Scene, assets: AssetManager, terrain: TerrainSystem, vfx: VFXManager) {
    this.scene = scene;
    this.vfx = vfx;
    this.projectileSystem = new ProjectileSystem(scene, assets, vfx);
    const yAt = (x: number, z: number) => terrain.getTerrainHeight(x, z);

    // 1. Zone 1 Bridge: 5 Ice Crawlers
    const z1Spots: Array<[number, number]> = [
      [-64, 68], [-56, 67], [-74, 62], [-80, 58], [-86, 44],
    ];
    z1Spots.forEach(([x, z], i) => {
      const st = ENEMY_STATS.ice_crawler;
      this.spawnMob(assets, {
        id: `ice_crawler_${i}`,
        assetKey: 'mob_ice_crawler',
        zoneId: 1,
        pos: new THREE.Vector3(x, yAt(x, z), z),
        maxHp: st.maxHp,
        maxPosture: st.maxPosture,
        speed: st.speed,
        damage: st.damage,
        radius: st.radius,
        height: 1.3,
        level: ZONE_LEVELS[1],
        baseXp: st.xp,
      });
    });

    // 2. Zone 2 Entrance Gauntlet (-90, -30): 9 Rift Beetles
    const z2Spots: Array<[number, number]> = [
      [-94, -24], [-88, -26], [-84, -22], [-96, -32], [-90, -34],
      [-83, -33], [-93, -40], [-86, -42], [-80, -38],
    ];
    z2Spots.forEach(([x, z], i) => {
      const st = ENEMY_STATS.rift_beetle;
      this.spawnMob(assets, {
        id: `rift_beetle_${i}`,
        assetKey: 'mob_rift_beetle',
        zoneId: 2,
        pos: new THREE.Vector3(x, yAt(x, z), z),
        maxHp: st.maxHp,
        maxPosture: st.maxPosture,
        speed: st.speed,
        damage: st.damage,
        radius: st.radius,
        height: 1.7,
        level: ZONE_LEVELS[2],
        baseXp: st.xp,
      });
    });

    // 3. Zone 3 Spire: 6 Cinder Gargoyles (aerial)
    const z3Spots: Array<[number, number]> = [
      [18, -86], [28, -94], [38, -98], [48, -104], [54, -92], [44, -112],
    ];
    z3Spots.forEach(([x, z], i) => {
      const st = ENEMY_STATS.cinder_gargoyle;
      this.spawnMob(assets, {
        id: `cinder_gargoyle_${i}`,
        assetKey: 'mob_cinder_gargoyle',
        zoneId: 3,
        pos: new THREE.Vector3(x, yAt(x, z) + 3.2, z),
        maxHp: st.maxHp,
        maxPosture: st.maxPosture,
        speed: st.speed,
        damage: st.damage,
        radius: st.radius,
        height: 2.4,
        isAerial: true,
        level: ZONE_LEVELS[3],
        baseXp: st.xp,
      });
    });

    // 4. Zone 4 Skybridge (y = 92m): 5 Obsidian Knights
    const z4Spots: Array<[number, number]> = [
      [62, -78], [68, -78], [65, -86], [62, -94], [68, -94],
    ];
    z4Spots.forEach(([x, z], i) => {
      const st = ENEMY_STATS.obsidian_knight;
      this.spawnMob(assets, {
        id: `obsidian_knight_${i}`,
        assetKey: 'mob_obsidian_knight',
        zoneId: 4,
        pos: new THREE.Vector3(x, 92, z),
        maxHp: st.maxHp,
        maxPosture: st.maxPosture,
        speed: st.speed,
        damage: st.damage,
        radius: st.radius,
        height: 2.5,
        level: ZONE_LEVELS[4],
        baseXp: st.xp,
      });
    });

    // Shrine rest respawns all fixed mobs farther than 25m from the shrine!
    bus.on('shrine:rested', ({ position }) => {
      for (let i = 0; i < this.enemies.length; i++) {
        const e = this.enemies[i];
        if (!e.alive && !e.isRoamer && e.homePos.distanceTo(position) > 25) {
          e.respawn();
        }
      }
    });
  }

  private spawnMob(assets: AssetManager, cfg: ConstructorParameters<typeof EnemyBase>[3]): void {
    const mob = new EnemyBase(this.scene, assets, this.vfx, cfg);
    mob.animator.root.visible = false; // Culled until player approaches zone (<110m)
    mob.onSpawnProjectile = (req) => this.projectileSystem.spawn(req);
    this.enemies.push(mob);
  }

  addExternalProjectile(req: ProjectileSpawnRequest): void {
    this.projectileSystem.spawn(req);
  }

  clearProjectiles(): void {
    this.projectileSystem.clearAll();
  }

  /** Bisects all Cyan-telegraphed projectiles/constructs within a cleave corridor! */
  sliceCyanProjectiles(center: THREE.Vector3, radius: number, player: PlayerLike): number {
    return this.projectileSystem.sliceCyanProjectiles(center, radius, player);
  }

  respawnAllInZone(zoneId: number): void {
    for (const e of this.enemies) {
      if (e.zoneId === zoneId) e.respawn();
    }
  }

  update(
    dt: number,
    activeZoneId: number,
    player: PlayerLike,
    terrain: TerrainSystem,
    cameraPos: THREE.Vector3,
    playerLevel = 1,
  ): void {
    // Count how many mobs are currently attacking so at most 2 attack simultaneously (rest use STRAFE)
    let activeAttackers = 0;
    for (let i = 0; i < this.enemies.length; i++) {
      const s = this.enemies[i].state;
      if (this.enemies[i].alive && (s === 'TELEGRAPH' || s === 'SKILL_PREP' || s === 'SKILL_CAST' || s === 'ATTACK')) {
        activeAttackers++;
      }
    }

    // Spatial Sector Streaming + Distance/Time Respawn for fixed 25 mobs
    for (let i = 0; i < this.enemies.length; i++) {
      const e = this.enemies[i];
      if (!e.alive && !e.isRoamer) {
        e.deadTime += dt;
        if (e.deadTime >= 60 && e.homePos.distanceToSquared(player.position) > 90 * 90) {
          e.respawn();
        }
      }

      const distSq = e.position.distanceToSquared(player.position);
      const near = Math.abs(e.zoneId - activeZoneId) <= 1 && distSq < 78 * 78;
      if (!near) {
        if (e.alive) e.animator.root.visible = false;
        continue;
      }
      if (e.alive) e.animator.root.visible = true;
      const canAttack = activeAttackers < 2;
      const prevState = e.state;
      e.update(dt, player, terrain, cameraPos, playerLevel, canAttack);
      if (
        prevState !== e.state &&
        (e.state === 'TELEGRAPH' || e.state === 'SKILL_PREP' || e.state === 'SKILL_CAST' || e.state === 'ATTACK')
      ) {
        activeAttackers++;
      }

      // Blazing Rift fire walls scorch enemies passing through!
      for (let f = 0; f < this.vfx.activeFireWalls.length; f++) {
        const fw = this.vfx.activeFireWalls[f];
        if (e.alive && e.position.distanceTo(fw.pos) < fw.radius + e.radius) {
          e.applyBurn(4.0);
        }
      }
    }

    // Update pooled GLB projectiles (flight animation, trails, lighting, collision & Baseball Parry!)
    this.projectileSystem.update(dt, player, terrain);
  }
}
