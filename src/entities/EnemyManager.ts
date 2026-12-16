import * as THREE from 'three';
import { EnemyBase, type EnemyProjectile } from './EnemyBase';
import type { AssetManager } from '../core/AssetManager';
import type { TerrainSystem } from '../world/TerrainSystem';
import type { VFXManager } from '../vfx/VFXManager';
import type { PlayerController } from '../combat/PlayerController';
import { ENEMY_STATS } from '../combat/CombatConstants';
import { bus } from '../core/EventBus';

/**
 * Zone-Streamed Action Playground Fodder Mobs across Zones 1-4:
 * - Zone 1 Bridge: 5 Ice Crawlers (Gold melee + Gold Frost Bolts for Baseball Parry!)
 * - Zone 2 Entrance Gauntlet: 9 Rift Beetles (Cluster playground for [1] Ice freeze & shatter!)
 * - Zone 3 Spire: 6 Cinder Gargoyles (Aerial swoops + Cyan sliceable constructs!)
 * - Zone 4 Skybridge: 5 Obsidian Knights (3-hit sword combos + Cyan ground waves!)
 */
export class EnemyManager {
  readonly enemies: EnemyBase[] = [];
  readonly projectiles: EnemyProjectile[] = [];
  private readonly scene: THREE.Scene;
  private readonly vfx: VFXManager;

  constructor(scene: THREE.Scene, assets: AssetManager, terrain: TerrainSystem, vfx: VFXManager) {
    this.scene = scene;
    this.vfx = vfx;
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
      });
    });
  }

  private spawnMob(assets: AssetManager, cfg: ConstructorParameters<typeof EnemyBase>[3]): void {
    const mob = new EnemyBase(this.scene, assets, this.vfx, cfg);
    mob.animator.root.visible = false; // Culled until player approaches zone (<110m)
    mob.onSpawnProjectile = (p) => this.projectiles.push(p);
    this.enemies.push(mob);
  }

  addExternalProjectile(proj: EnemyProjectile): void {
    this.projectiles.push(proj);
  }

  /** Bisects all Cyan-telegraphed projectiles/constructs within a cleave corridor! */
  sliceCyanProjectiles(center: THREE.Vector3, radius: number, player: PlayerController): number {
    let count = 0;
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      if (p.telegraph !== 'CYAN') continue;
      if (p.pos.distanceTo(center) < radius + p.radius) {
        // Send molten chunk slamming back into caster!
        p.reflected = true;
        p.vel.subVectors(p.owner.position, p.pos).normalize().multiplyScalar(36);
        p.damage = Math.round(p.damage * 3.0);
        (p.mesh.material as THREE.MeshBasicMaterial).color.setHex(0xffe08a);
        this.vfx.spawnBurst(p.pos, 0x38e8ff, 16, 10, 0.55, 0.45, -10);
        player.addStylePoints('construct_slice', 40);
        count++;
      }
    }
    return count;
  }

  respawnAllInZone(zoneId: number): void {
    for (const e of this.enemies) {
      if (e.zoneId === zoneId) e.respawn();
    }
  }

  update(dt: number, activeZoneId: number, player: PlayerController, terrain: TerrainSystem, cameraPos: THREE.Vector3): void {
    // Spatial Sector Streaming: keep active mob draw calls tight (< 78m radius, HP bars only when close/engaged)
    for (let i = 0; i < this.enemies.length; i++) {
      const e = this.enemies[i];
      const distSq = e.position.distanceToSquared(player.position);
      const near = Math.abs(e.zoneId - activeZoneId) <= 1 && distSq < 78 * 78;
      if (!near) {
        if (e.alive) e.animator.root.visible = false;
        continue;
      }
      if (e.alive) e.animator.root.visible = true;
      e.update(dt, player, terrain, cameraPos);

      // Blazing Rift fire walls scorch enemies passing through!
      for (let f = 0; f < this.vfx.activeFireWalls.length; f++) {
        const fw = this.vfx.activeFireWalls[f];
        if (e.alive && e.position.distanceTo(fw.pos) < fw.radius + e.radius) {
          e.applyBurn(4.0);
        }
      }
    }

    // Update active projectiles (including Baseball Perfect Parry reflection at 2.2x speed!)
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.age += dt;
      p.pos.addScaledVector(p.vel, dt);
      p.mesh.position.copy(p.pos);
      p.mesh.rotation.x += dt * 7;
      p.mesh.rotation.y += dt * 9;

      let remove = p.age >= p.maxAge;

      if (!p.reflected) {
        const distPlayer = p.pos.distanceTo(player.position.clone().add(new THREE.Vector3(0, 1.1, 0)));
        if (distPlayer < p.radius + 0.95) {
          const res = player.receiveAttack(p.damage, p.telegraph, p.pos, true);
          if (res === 'PERFECT_PARRY') {
            // Baseball Perfect Parry: violently bat projectile straight back at 2.2x speed to stun caster!
            p.reflected = true;
            p.age = 0;
            const spd = Math.max(24, p.vel.length() * 2.2);
            p.vel.subVectors(p.owner.position.clone().add(new THREE.Vector3(0, p.owner.height * 0.5, 0)), p.pos).normalize().multiplyScalar(spd);
            (p.mesh.material as THREE.MeshBasicMaterial).color.setHex(0xffd24c);
            bus.emit('vfx:comboBanner', {
              title: 'BASEBALL PARRY!',
              subtitle: 'PROJECTILE RETURNED AT 2.2x VELOCITY',
              color: '#ffd24c',
            });
          } else {
            remove = true;
          }
        }
      } else {
        // Roaring golden plasma comet tail trailing reflected Baseball Parry projectile!
        this.vfx.spawnSparks(p.pos, 0xffd24c, 4, 7, 1.15, 0.32, 0);
        // Reflected projectile slams into original caster for heavy stun, Impact Frame & Posture break!
        const distOwner = p.pos.distanceTo(p.owner.position.clone().add(new THREE.Vector3(0, p.owner.height * 0.5, 0)));
        if (p.owner.alive && distOwner < p.owner.radius + p.radius + 1.5) {
          p.owner.takeDamage(Math.max(54, p.damage * 2.2), 100, p.vel.clone().normalize(), 10, 'parry_reflect');
          this.vfx.spawnSparks(p.pos, 0xffe066, 55, 19, 1.4, 0.6, -14);
          this.vfx.spawnRing(p.pos, 0xffd24c, 1.0, 14.0, 0.45);
          this.vfx.flashSpellLight(p.pos, 0xffd24c, 34, 48, 0.5);
          this.vfx.triggerImpact('HEAVY', p.pos);
          remove = true;
        }
      }

      if (remove) {
        this.scene.remove(p.mesh);
        p.mesh.geometry.dispose();
        (p.mesh.material as THREE.Material).dispose();
        this.projectiles.splice(i, 1);
      }
    }
  }
}
