import * as THREE from 'three';
import { EnemyBase } from './EnemyBase';
import type { AssetKey } from '../core/AssetManifest';
import type { AssetManager } from '../core/AssetManager';
import type { TerrainSystem } from '../world/TerrainSystem';
import type { VFXManager } from '../vfx/VFXManager';
import type { PlayerLike } from '../game/PlayerLike';
import type { ProjectileSpawnRequest } from '../combat/ProjectileSystem';
import { ENEMY_STATS } from '../combat/CombatConstants';
import { ZONE_LEVELS } from '../game/Progression';
import { ZONES } from '../world/WorldMapConfig';

type RoamerType = 'mob_shadow' | 'mob_ice_brute' | 'mob_rift_beetle' | 'mob_cinder_gargoyle' | 'mob_obsidian_knight';

const _candPos = new THREE.Vector3();
const _toCand = new THREE.Vector3();
const _spawnPos = new THREE.Vector3();

/**
 * Zero-GC Pooled Roaming Mob Spawner (docs/open-world-plan.md Section 5):
 * - Pre-allocates all roaming mob models once at startup (zero runtime loading/cloning!)
 * - Spawns 1 pack every 12s at 25-45m outside camera forward cone; despawns silently past 60m
 * - Enforces max 8 active (5 in Zone 4), max 1 Elite (10% chance), max 2 simultaneous attackers
 * - Never spawns near Shrines (<15m), inside boss arenas, during boss fights/cutscenes/flight, or on water/cliffs
 */
export class RoamerSpawner {
  readonly pool: EnemyBase[] = [];
  private readonly poolsByType: Record<RoamerType, EnemyBase[]> = {
    mob_shadow: [],
    mob_ice_brute: [],
    mob_rift_beetle: [],
    mob_cinder_gargoyle: [],
    mob_obsidian_knight: [],
  };
  private spawnTimer = 6.0;

  constructor(
    scene: THREE.Scene,
    assets: AssetManager,
    vfx: VFXManager,
    onSpawnProjectile: (req: ProjectileSpawnRequest) => void,
  ) {
    const prewarm = (
      type: RoamerType,
      count: number,
      statKey: keyof typeof ENEMY_STATS,
      height: number,
      isAerial = false,
    ) => {
      const st = ENEMY_STATS[statKey];
      const xp = 'xp' in st ? st.xp : 10;
      const spd = 'speed' in st ? st.speed : 5.0;
      const dmg = 'damage' in st ? st.damage : 12;
      for (let i = 0; i < count; i++) {
        const mob = new EnemyBase(scene, assets, vfx, {
          id: `roamer_${type}_${i}`,
          assetKey: type as AssetKey,
          zoneId: 0,
          pos: new THREE.Vector3(0, -50, 0),
          maxHp: st.maxHp,
          maxPosture: st.maxPosture,
          speed: spd,
          damage: dmg,
          radius: st.radius,
          height,
          isAerial,
          level: 1,
          baseXp: xp,
          isRoamer: true,
        });
        mob.despawnRoamer();
        mob.onSpawnProjectile = onSpawnProjectile;
        this.poolsByType[type].push(mob);
        this.pool.push(mob);
      }
    };

    prewarm('mob_shadow', 6, 'mob_shadow', 1.45, false);
    prewarm('mob_ice_brute', 2, 'mob_ice_brute', 2.35, false);
    prewarm('mob_rift_beetle', 3, 'rift_beetle', 1.7, false);
    prewarm('mob_cinder_gargoyle', 3, 'cinder_gargoyle', 2.4, true);
    prewarm('mob_obsidian_knight', 2, 'obsidian_knight', 2.5, false);
  }

  despawnAll(): void {
    for (let i = 0; i < this.pool.length; i++) {
      this.pool[i].despawnRoamer();
    }
    this.spawnTimer = 6.0;
  }

  update(
    dt: number,
    activeZoneId: number,
    player: PlayerLike,
    terrain: TerrainSystem,
    cameraPos: THREE.Vector3,
    camFwdXZ: THREE.Vector3,
    playerLevel: number,
    allowSpawning: boolean,
  ): void {
    let activeCount = 0;
    let eliteAlive = false;
    let activeAttackers = 0;

    for (let i = 0; i < this.pool.length; i++) {
      const m = this.pool[i];
      if (!m.alive) continue;
      // Silent despawn past 60m (grants no XP)
      if (m.position.distanceToSquared(player.position) > 60 * 60) {
        m.despawnRoamer();
        continue;
      }
      activeCount++;
      if (m.elite) eliteAlive = true;
      const s = m.state;
      if (s === 'TELEGRAPH' || s === 'SKILL_PREP' || s === 'SKILL_CAST' || s === 'ATTACK') {
        activeAttackers++;
      }
    }

    // Update active roamers
    for (let i = 0; i < this.pool.length; i++) {
      const m = this.pool[i];
      if (!m.alive) {
        if (m.stateTimer > 0) m.update(dt, player, terrain, cameraPos, playerLevel, false);
        continue;
      }
      const canAttack = activeAttackers < 2;
      const prevState = m.state;
      m.update(dt, player, terrain, cameraPos, playerLevel, canAttack);
      if (
        prevState !== m.state &&
        (m.state === 'TELEGRAPH' || m.state === 'SKILL_PREP' || m.state === 'SKILL_CAST' || m.state === 'ATTACK')
      ) {
        activeAttackers++;
      }
    }

    if (!allowSpawning || player.flying) return;

    const maxAllowed = activeZoneId === 4 ? 5 : 8;
    this.spawnTimer -= dt;
    if (this.spawnTimer > 0 || activeCount >= maxAllowed) return;
    this.spawnTimer = 12.0;

    // Pick valid spawn center 25-45m outside camera forward cone
    if (!this.findValidSpawnPoint(player.position, camFwdXZ, terrain, activeZoneId, _candPos)) {
      return;
    }

    const pack = this.rollZonePack(activeZoneId);
    const level = ZONE_LEVELS[Math.max(0, Math.min(ZONE_LEVELS.length - 1, activeZoneId))] ?? 1;
    const slotsLeft = maxAllowed - activeCount;
    const count = Math.min(pack.count, slotsLeft);

    for (let i = 0; i < count; i++) {
      const mob = this.acquireFree(pack.type);
      if (!mob) break;
      const ang = (i / Math.max(1, count)) * Math.PI * 2;
      const off = count > 1 ? 2.2 : 0;
      const sx = _candPos.x + Math.cos(ang) * off;
      const sz = _candPos.z + Math.sin(ang) * off;
      const sy = activeZoneId === 4 ? 92 : terrain.getTerrainHeight(sx, sz);
      _spawnPos.set(sx, mob.isAerial ? sy + 2.8 : sy, sz);

      const makeElite = !eliteAlive && i === 0 && Math.random() < 0.1;
      if (makeElite) eliteAlive = true;
      mob.spawnAsRoamer(_spawnPos, level, makeElite);
    }
  }

  private acquireFree(type: RoamerType): EnemyBase | null {
    const arr = this.poolsByType[type];
    for (let i = 0; i < arr.length; i++) {
      if (!arr[i].alive && arr[i].stateTimer <= 0) return arr[i];
    }
    return null;
  }

  private rollZonePack(zoneId: number): { type: RoamerType; count: number } {
    const r = Math.random();
    switch (zoneId) {
      case 0:
        return { type: 'mob_shadow', count: 3 };
      case 1:
        return r < 0.6 ? { type: 'mob_shadow', count: 3 } : { type: 'mob_ice_brute', count: 1 };
      case 2:
        if (r < 0.45) return { type: 'mob_shadow', count: 3 };
        if (r < 0.85) return { type: 'mob_rift_beetle', count: 2 };
        return { type: 'mob_obsidian_knight', count: 1 };
      case 3:
        if (r < 0.45) return { type: 'mob_cinder_gargoyle', count: 2 };
        if (r < 0.8) return { type: 'mob_shadow', count: 3 };
        return { type: 'mob_obsidian_knight', count: 1 };
      case 4:
        return r < 0.6 ? { type: 'mob_obsidian_knight', count: 1 } : { type: 'mob_cinder_gargoyle', count: 2 };
      default:
        return { type: 'mob_shadow', count: 3 };
    }
  }

  private findValidSpawnPoint(
    playerPos: THREE.Vector3,
    camFwdXZ: THREE.Vector3,
    terrain: TerrainSystem,
    zoneId: number,
    out: THREE.Vector3,
  ): boolean {
    for (let attempt = 0; attempt < 8; attempt++) {
      const ang = Math.random() * Math.PI * 2;
      const dist = 25 + Math.random() * 20;
      const x = THREE.MathUtils.clamp(playerPos.x + Math.cos(ang) * dist, -178, 178);
      const z = THREE.MathUtils.clamp(playerPos.z + Math.sin(ang) * dist, -178, 178);

      // Must be outside camera forward view cone (behind or to the side)
      _toCand.set(x - playerPos.x, 0, z - playerPos.z).normalize();
      if (_toCand.dot(camFwdXZ) > 0.35) continue;

      const y = zoneId === 4 ? 92 : terrain.getTerrainHeight(x, z);
      // Avoid water
      if (zoneId !== 4 && y < 0.6) continue;

      // Avoid steep slopes
      if (zoneId !== 4) {
        const y2 = terrain.getTerrainHeight(x + 2, z);
        const y3 = terrain.getTerrainHeight(x, z + 2);
        if (Math.abs(y2 - y) > 1.8 || Math.abs(y3 - y) > 1.8) continue;
      }

      // Avoid Shrines (<15m) and Boss Arenas (<28m)
      let blocked = false;
      for (let zi = 0; zi < ZONES.length; zi++) {
        const zn = ZONES[zi];
        if (Math.hypot(x - zn.shrinePos.x, z - zn.shrinePos.z) < 15) {
          blocked = true;
          break;
        }
        if (zn.arenaCenter && Math.hypot(x - zn.arenaCenter.x, z - zn.arenaCenter.z) < 28) {
          blocked = true;
          break;
        }
      }
      if (blocked) continue;

      out.set(x, y, z);
      return true;
    }
    return false;
  }
}
