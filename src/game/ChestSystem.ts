import * as THREE from 'three';
import type { TerrainSystem } from '../world/TerrainSystem';
import type { Inventory } from './Inventory';
import type { Progression } from './Progression';
import type { VFXManager } from '../vfx/VFXManager';
import { bus } from '../core/EventBus';

export interface ChestSpec {
  id: string;
  zoneId: number;
  x: number;
  z: number;
  yOverride?: number;
  flasks?: number;
  whetstones?: number;
  charm?: boolean;
  xp?: number;
  label: string;
}

/** Exact 10 open-world chests from docs/open-world-plan.md Section 7. */
export const CHEST_SPECS: readonly ChestSpec[] = [
  { id: 'chest_0a', zoneId: 0, x: -34, z: 150, flasks: 1, label: 'Ember Flask ×1' },
  { id: 'chest_0b', zoneId: 0, x: 36, z: 122, whetstones: 1, label: 'Whetstone ×1' },
  { id: 'chest_1a', zoneId: 1, x: -130, z: 50, flasks: 1, xp: 20, label: 'Ember Flask ×1 + 20 XP' },
  { id: 'chest_1b', zoneId: 1, x: -48, z: 40, whetstones: 1, label: 'Whetstone ×1' },
  { id: 'chest_2a', zoneId: 2, x: -112, z: -70, charm: true, label: 'Ash Charm (+10 Stamina)' },
  { id: 'chest_2b', zoneId: 2, x: -48, z: -70, flasks: 2, label: 'Ember Flask ×2' },
  { id: 'chest_2c', zoneId: 2, x: -108, z: -118, xp: 40, label: '+40 XP' },
  { id: 'chest_3a', zoneId: 3, x: 8, z: -120, flasks: 1, whetstones: 1, label: 'Ember Flask ×1 + Whetstone ×1' },
  { id: 'chest_3b', zoneId: 3, x: 84, z: -86, xp: 60, label: '+60 XP' },
  { id: 'chest_sky', zoneId: 3, x: 50, z: -84, yOverride: 64, flasks: 2, whetstones: 2, label: 'Ember Flask ×2 + Whetstone ×2' },
] as const;

interface ChestInstance {
  spec: ChestSpec;
  root: THREE.Group;
  lidPivot: THREE.Group;
  beaconMesh: THREE.Mesh;
  position: THREE.Vector3;
  opened: boolean;
  openAnim: number;
}

const _fxPos = new THREE.Vector3();

/**
 * 10 One-Time Open-World Treasure Chests (docs/open-world-plan.md Section 7):
 * - Built with shared primitive geometries & materials (zero shadow-casting lights)
 * - Press [E] within 3m to open -> lid animates open, golden burst, awards items/XP/Ash Charm, persists to SaveData
 */
export class ChestSystem {
  private readonly chests: ChestInstance[] = [];
  private readonly inventory: Inventory;
  private readonly progression: Progression;
  private readonly vfx: VFXManager;
  private nearestUnopened: ChestInstance | null = null;

  constructor(
    scene: THREE.Scene,
    terrain: TerrainSystem,
    inventory: Inventory,
    progression: Progression,
    vfx: VFXManager,
    openedIds: readonly string[] = [],
  ) {
    this.inventory = inventory;
    this.progression = progression;
    this.vfx = vfx;

    const openedSet = new Set(openedIds);
    const woodMat = new THREE.MeshStandardMaterial({ color: 0x5c3a21, roughness: 0.82, metalness: 0.08 });
    const goldMat = new THREE.MeshStandardMaterial({ color: 0xd9a84c, roughness: 0.38, metalness: 0.78 });
    const stoneMat = new THREE.MeshStandardMaterial({ color: 0x58535c, roughness: 0.9, metalness: 0.04 });
    const beaconMat = new THREE.MeshBasicMaterial({
      color: 0xffd25a,
      transparent: true,
      opacity: 0.38,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });

    const baseGeo = new THREE.BoxGeometry(1.15, 0.56, 0.72);
    const bandGeo = new THREE.BoxGeometry(1.19, 0.1, 0.76);
    const lidGeo = new THREE.BoxGeometry(1.17, 0.22, 0.74);
    const claspGeo = new THREE.BoxGeometry(0.18, 0.2, 0.08);
    const beaconGeo = new THREE.CylinderGeometry(0.12, 0.34, 3.6, 8, 1, true);
    beaconGeo.translate(0, 1.8, 0);
    const skyRockGeo = new THREE.CylinderGeometry(2.6, 1.8, 1.2, 8);

    for (const spec of CHEST_SPECS) {
      const y = spec.yOverride !== undefined ? spec.yOverride : terrain.getTerrainHeight(spec.x, spec.z);
      const root = new THREE.Group();
      root.position.set(spec.x, y, spec.z);

      if (spec.yOverride !== undefined) {
        const pedestal = new THREE.Mesh(skyRockGeo, stoneMat);
        pedestal.position.y = -0.6;
        root.add(pedestal);
      }

      const base = new THREE.Mesh(baseGeo, woodMat);
      base.position.y = 0.28;
      const band = new THREE.Mesh(bandGeo, goldMat);
      band.position.y = 0.48;
      const clasp = new THREE.Mesh(claspGeo, goldMat);
      clasp.position.set(0, 0.52, 0.37);

      const lidPivot = new THREE.Group();
      lidPivot.position.set(0, 0.56, -0.36);
      const lid = new THREE.Mesh(lidGeo, woodMat);
      lid.position.set(0, 0.11, 0.36);
      const lidBand = new THREE.Mesh(bandGeo, goldMat);
      lidBand.position.set(0, 0.14, 0.36);
      lidPivot.add(lid, lidBand);

      const beaconMesh = new THREE.Mesh(beaconGeo, beaconMat);

      root.add(base, band, clasp, lidPivot, beaconMesh);
      scene.add(root);

      const isOpened = openedSet.has(spec.id);
      if (isOpened) {
        lidPivot.rotation.x = -1.65;
        beaconMesh.visible = false;
      }

      this.chests.push({
        spec,
        root,
        lidPivot,
        beaconMesh,
        position: new THREE.Vector3(spec.x, y, spec.z),
        opened: isOpened,
        openAnim: isOpened ? 1 : 0,
      });
    }
  }

  getOpenedIds(): string[] {
    const out: string[] = [];
    for (let i = 0; i < this.chests.length; i++) {
      if (this.chests[i].opened) out.push(this.chests[i].spec.id);
    }
    return out;
  }

  loadOpened(ids: readonly string[]): void {
    const set = new Set(ids);
    for (let i = 0; i < this.chests.length; i++) {
      const c = this.chests[i];
      c.opened = set.has(c.spec.id);
      c.openAnim = c.opened ? 1 : 0;
      c.lidPivot.rotation.x = c.opened ? -1.65 : 0;
      c.beaconMesh.visible = !c.opened;
    }
  }

  reset(): void {
    this.loadOpened([]);
  }

  /** Called on [E] interact. Returns true if a chest within 3m was opened. */
  tryOpenNear(playerPos: THREE.Vector3): boolean {
    if (!this.nearestUnopened || this.nearestUnopened.opened) return false;
    if (playerPos.distanceTo(this.nearestUnopened.position) > 3.2) return false;

    const c = this.nearestUnopened;
    c.opened = true;
    c.beaconMesh.visible = false;

    const s = c.spec;
    if (s.flasks) {
      for (let i = 0; i < s.flasks; i++) {
        if (!this.inventory.add('flask', 1)) this.progression.grantXp(15);
      }
      bus.emit('loot:picked', { itemId: 'flask', amount: s.flasks });
    }
    if (s.whetstones) {
      for (let i = 0; i < s.whetstones; i++) {
        if (!this.inventory.add('whetstone', 1)) this.progression.grantXp(15);
      }
      bus.emit('loot:picked', { itemId: 'whetstone', amount: s.whetstones });
    }
    if (s.charm) {
      this.inventory.add('charm', 1);
      bus.emit('loot:picked', { itemId: 'charm', amount: 1 });
    }
    if (s.xp) {
      this.progression.grantXp(s.xp);
      bus.emit('loot:picked', { itemId: 'soul_orb', amount: s.xp });
    }

    _fxPos.set(c.position.x, c.position.y + 0.8, c.position.z);
    this.vfx.spawnSparks(_fxPos, 0xffd25a, 32, 12, 1.0, 0.65, 2);
    this.vfx.spawnRing(_fxPos, 0xffd25a, 0.5, 5.5, 0.4);
    this.vfx.flashSpellLight(_fxPos, 0xffd25a, 18, 22, 0.35);
    bus.emit('audio:sfx', { name: 'ui_save', intensity: 1.0 });
    bus.emit('chest:opened', { id: s.id });
    bus.emit('story:prompt', { visible: false });
    this.nearestUnopened = null;
    return true;
  }

  update(dt: number, playerPos: THREE.Vector3, allowPrompt: boolean): void {
    let best: ChestInstance | null = null;
    let bestDist = 3.2;

    for (let i = 0; i < this.chests.length; i++) {
      const c = this.chests[i];
      if (c.opened && c.openAnim < 1) {
        c.openAnim = Math.min(1, c.openAnim + dt * 3.2);
        c.lidPivot.rotation.x = -1.65 * (c.openAnim * (2 - c.openAnim));
      }
      if (!c.opened) {
        const d = playerPos.distanceTo(c.position);
        if (d < bestDist) {
          bestDist = d;
          best = c;
        }
      }
    }

    if (allowPrompt && best !== this.nearestUnopened) {
      this.nearestUnopened = best;
      if (best) {
        bus.emit('story:prompt', { visible: true, key: 'E', text: `Open Chest (${best.spec.label})` });
      } else {
        bus.emit('story:prompt', { visible: false });
      }
    } else if (!allowPrompt) {
      this.nearestUnopened = null;
    }
  }
}
