import * as THREE from 'three';
import { bus } from '../core/EventBus';
import type { Inventory } from './Inventory';
import type { Progression } from './Progression';
import { computeLevelGapScaling } from './Progression';
import type { PlayerController } from '../combat/PlayerController';
import type { VFXManager } from '../vfx/VFXManager';

export type LootItemId = 'flask' | 'whetstone' | 'soul_orb' | 'ember_shard';

interface GroundDrop {
  active: boolean;
  itemId: LootItemId;
  root: THREE.Group;
  pillarMat: THREE.MeshBasicMaterial;
  orbMesh: THREE.Mesh;
  orbMat: THREE.MeshBasicMaterial;
  pos: THREE.Vector3;
  age: number;
  magnetized: boolean;
}

const MAX_DROPS = 12;
const DROP_LIFETIME = 45.0;
const MAGNET_RADIUS = 4.0;
const PICKUP_RADIUS = 1.1;

const ITEM_COLORS: Record<LootItemId, number> = {
  ember_shard: 0x5ce67d,
  flask: 0xff8c38,
  whetstone: 0xffe066,
  soul_orb: 0x52e5ff,
};

const _toPlayer = new THREE.Vector3();

/**
 * Pooled Ground Loot System (docs/open-world-plan.md Section 6):
 * - 2 independent rolls on enemy:killed (25% Ember Shard +10% HP; 10% Item: 60% Flask / 30% Whetstone / 10% Soul Orb +25 XP)
 * - Helper rules: 10-kill pity, 0-flask 20% guaranteed flask, full-bag -> +15 XP, low-level 20%-XP mob -> 3% drop, Elite 100% item
 * - Max 12 pooled light pillars on ground, 45s lifetime, auto-magnet at 4m, zero frame-loop allocations
 */
export class LootSystem {
  private readonly drops: GroundDrop[] = [];
  private readonly inventory: Inventory;
  private readonly progression: Progression;
  private readonly vfx: VFXManager;
  private killsSinceItem = 0;
  private elapsed = 0;

  constructor(scene: THREE.Scene, inventory: Inventory, progression: Progression, vfx: VFXManager) {
    this.inventory = inventory;
    this.progression = progression;
    this.vfx = vfx;

    const pillarGeo = new THREE.CylinderGeometry(0.08, 0.24, 2.2, 8, 1, true);
    pillarGeo.translate(0, 1.1, 0);
    const orbGeo = new THREE.OctahedronGeometry(0.24, 0);

    for (let i = 0; i < MAX_DROPS; i++) {
      const root = new THREE.Group();
      root.visible = false;
      const pillarMat = new THREE.MeshBasicMaterial({
        color: 0xff8c38,
        transparent: true,
        opacity: 0.55,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const pillar = new THREE.Mesh(pillarGeo, pillarMat);
      const orbMat = new THREE.MeshBasicMaterial({ color: 0xffe09e });
      const orbMesh = new THREE.Mesh(orbGeo, orbMat);
      orbMesh.position.y = 0.7;
      root.add(pillar, orbMesh);
      scene.add(root);

      this.drops.push({
        active: false,
        itemId: 'flask',
        root,
        pillarMat,
        orbMesh,
        orbMat,
        pos: new THREE.Vector3(),
        age: 0,
        magnetized: false,
      });
    }

    bus.on('enemy:killed', (ev) => this.handleEnemyKilled(ev.level, ev.elite, ev.position));
  }

  clearAll(): void {
    this.killsSinceItem = 0;
    for (let i = 0; i < this.drops.length; i++) {
      this.drops[i].active = false;
      this.drops[i].root.visible = false;
    }
  }

  private handleEnemyKilled(enemyLevel: number, elite: boolean, pos: THREE.Vector3): void {
    // Roll 1: Ember Shard (25% chance, instant +10% HP heal on pickup)
    if (Math.random() < 0.25) {
      this.spawnDrop('ember_shard', pos.x - 0.45, pos.y, pos.z);
    }

    // Roll 2: Item drop with pity & helper rules
    const gapInfo = computeLevelGapScaling(this.progression.level, enemyLevel);
    const noFlasks = this.inventory.count('flask') === 0;
    let chance = gapInfo.isLowLevel ? 0.03 : 0.1;
    if (noFlasks && !gapInfo.isLowLevel) chance = 0.2;
    if (elite || this.killsSinceItem >= 10) chance = 1.0;

    if (Math.random() < chance) {
      this.killsSinceItem = 0;
      let itemId: LootItemId = 'flask';
      if (!noFlasks) {
        const r = Math.random();
        itemId = r < 0.6 ? 'flask' : r < 0.9 ? 'whetstone' : 'soul_orb';
      }
      this.spawnDrop(itemId, pos.x + 0.45, pos.y, pos.z);
    } else {
      this.killsSinceItem++;
    }
  }

  private spawnDrop(itemId: LootItemId, x: number, y: number, z: number): void {
    // Acquire inactive slot or recycle oldest
    let slot = this.drops[0];
    let oldestAge = -1;
    for (let i = 0; i < this.drops.length; i++) {
      if (!this.drops[i].active) {
        slot = this.drops[i];
        break;
      }
      if (this.drops[i].age > oldestAge) {
        oldestAge = this.drops[i].age;
        slot = this.drops[i];
      }
    }

    const col = ITEM_COLORS[itemId];
    slot.active = true;
    slot.itemId = itemId;
    slot.age = 0;
    slot.magnetized = false;
    slot.pos.set(x, y + 0.05, z);
    slot.root.position.copy(slot.pos);
    slot.pillarMat.color.setHex(col);
    slot.orbMat.color.setHex(col);
    slot.root.visible = true;
  }

  update(dt: number, player: PlayerController): void {
    this.elapsed += dt;
    for (let i = 0; i < this.drops.length; i++) {
      const d = this.drops[i];
      if (!d.active) continue;

      d.age += dt;
      if (d.age >= DROP_LIFETIME) {
        d.active = false;
        d.root.visible = false;
        continue;
      }

      d.orbMesh.rotation.y += dt * 3.2;
      d.orbMesh.position.y = 0.68 + Math.sin(this.elapsed * 3.8 + i) * 0.14;

      _toPlayer.set(player.position.x - d.pos.x, player.position.y + 1.0 - d.pos.y, player.position.z - d.pos.z);
      const dist = _toPlayer.length();

      if (dist < MAGNET_RADIUS) {
        d.magnetized = true;
      }
      if (d.magnetized && dist > 0.01) {
        const pull = Math.min(dist, 16 * dt);
        d.pos.addScaledVector(_toPlayer, pull / dist);
        d.root.position.copy(d.pos);
      }

      if (dist <= PICKUP_RADIUS) {
        this.collect(d, player);
        d.active = false;
        d.root.visible = false;
      }
    }
  }

  private collect(d: GroundDrop, player: PlayerController): void {
    if (d.itemId === 'ember_shard') {
      player.hp = Math.min(player.maxHp, player.hp + Math.round(player.maxHp * 0.1));
      player.animator.triggerHitFlash(0x5ce67d, 0.2);
      bus.emit('audio:sfx', { name: 'flask', intensity: 0.45 });
      bus.emit('loot:picked', { itemId: 'ember_shard', amount: 1 });
      return;
    }

    if (d.itemId === 'soul_orb') {
      this.progression.grantXp(25);
      this.vfx.spawnSparks(player.position, 0x52e5ff, 14, 8, 0.8, 0.4, 2);
      bus.emit('audio:sfx', { name: 'ui_confirm', intensity: 0.8 });
      bus.emit('loot:picked', { itemId: 'soul_orb', amount: 25 });
      return;
    }

    // Flask or Whetstone — if bag stack is full (5), convert to +15 XP!
    const added = this.inventory.add(d.itemId, 1);
    if (added) {
      bus.emit('audio:sfx', { name: 'ui_confirm', intensity: 0.8 });
      bus.emit('loot:picked', { itemId: d.itemId, amount: 1 });
    } else {
      this.progression.grantXp(15);
      bus.emit('audio:sfx', { name: 'ui_confirm', intensity: 0.65 });
      bus.emit('loot:picked', { itemId: 'soul_orb', amount: 15 });
    }
  }
}
