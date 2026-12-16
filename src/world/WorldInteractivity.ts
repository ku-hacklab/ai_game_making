import * as THREE from 'three';
import type { AssetKey } from '../core/AssetManifest';
import type { AssetManager } from '../core/AssetManager';
import type { CombatTarget } from '../game/PlayerLike';
import type { VFXManager } from '../vfx/VFXManager';
import { bus } from '../core/EventBus';

export interface InteractiveInstance {
  id: string;
  key: AssetKey;
  zoneId: number;
  position: THREE.Vector3;
  rotationY: number;
  scale: number;
  radius: number;
  height: number;
  flammable: boolean;
  isIcePillar: boolean;
  batchIndex: number;
  instanceIndex: number;
  originalMatrix: THREE.Matrix4;
  promoted: boolean;
  intact: boolean;
}

export interface DynamicProp {
  inst: InteractiveInstance;
  root: THREE.Group;
  velocity: THREE.Vector3;
  fallAxis: THREE.Vector3;
  fallAngle: number;
  fallSpeed: number;
  falling: boolean;
  crushDealt: boolean;
  state: 'NORMAL' | 'FROZEN' | 'BURNING' | 'SLICED' | 'SHATTERED';
  stateTimer: number;
  burnLight?: THREE.PointLight;
}

const _zeroMat = new THREE.Matrix4().makeScale(0, 0, 0);
const _tmpDir = new THREE.Vector3();

/**
 * Instance-to-Dynamic Swap System:
 * - Renders trees, pillars, statues, boulders, watchtowers & props in ultra-fast InstancedMesh batches
 * - On hit/spell/slice: zeroes the instance matrix and spawns a live dynamic clone supporting:
 *   Toppling Crush Damage (85 dmg + instant Posture stagger), FROZEN brittle shatter, BURNING spread, and MeshSlicer bisection!
 * - Press [R] or Time Reverse to restore all scenery cleanly.
 */
export class WorldInteractivity {
  private readonly scene: THREE.Scene;
  private readonly burnLights: THREE.PointLight[] = [];
  private readonly assets: AssetManager;
  private readonly vfx: VFXManager;

  readonly batches: Array<{ key: AssetKey; zoneId: number; meshes: THREE.InstancedMesh[] }> = [];
  readonly instances: InteractiveInstance[] = [];
  readonly dynamics: DynamicProp[] = [];

  constructor(scene: THREE.Scene, assets: AssetManager, vfx: VFXManager) {
    this.scene = scene;
    for (let i = 0; i < 3; i++) {
      const light = new THREE.PointLight(0xff6b22, 0, 16, 1.6);
      light.castShadow = false;
      scene.add(light);
      this.burnLights.push(light);
    }
    this.assets = assets;
    this.vfx = vfx;
  }

  /** Registers an InstancedMesh batch of interactive scenery for a specific asset key & zone. */
  addBatch(
    key: AssetKey,
    zoneId: number,
    placements: Array<{ x: number; y: number; z: number; rotY: number; scale?: number }>,
    opts: { radius: number; height: number; flammable?: boolean; isIcePillar?: boolean },
  ): void {
    if (placements.length === 0) return;
    const parts = this.assets.extractInstancedParts(key);
    const meshes: THREE.InstancedMesh[] = [];
    const batchIndex = this.batches.length;

    const dummy = new THREE.Object3D();
    const matrices: THREE.Matrix4[] = [];

    for (let i = 0; i < placements.length; i++) {
      const p = placements[i];
      const sc = p.scale ?? 1.0;
      dummy.position.set(p.x, p.y, p.z);
      dummy.rotation.set(0, p.rotY, 0);
      dummy.scale.setScalar(sc);
      dummy.updateMatrix();
      matrices.push(dummy.matrix.clone());

      this.instances.push({
        id: `${key}_${batchIndex}_${i}`,
        key,
        zoneId,
        position: new THREE.Vector3(p.x, p.y, p.z),
        rotationY: p.rotY,
        scale: sc,
        radius: opts.radius * sc,
        height: opts.height * sc,
        flammable: opts.flammable ?? false,
        isIcePillar: opts.isIcePillar ?? false,
        batchIndex,
        instanceIndex: i,
        originalMatrix: dummy.matrix.clone(),
        promoted: false,
        intact: true,
      });
    }

    for (const part of parts) {
      const im = new THREE.InstancedMesh(part.geometry, part.material, placements.length);
      im.castShadow = zoneId <= 3 && opts.height >= 4.0;
      im.receiveShadow = true;
      im.matrixAutoUpdate = false;
      for (let i = 0; i < matrices.length; i++) {
        im.setMatrixAt(i, matrices[i]);
      }
      im.instanceMatrix.needsUpdate = true;
      im.computeBoundingSphere();
      this.scene.add(im);
      meshes.push(im);
    }

    this.batches.push({ key, zoneId, meshes });
  }

  /** Spatial sector streaming: hide distant prop batches (> 1 active zone away) to stay well under 140 draw calls. */
  updateStreaming(activeZoneId: number): void {
    for (let i = 0; i < this.batches.length; i++) {
      const b = this.batches[i];
      const visible = Math.abs(b.zoneId - activeZoneId) <= 1 || (activeZoneId === 3 && b.zoneId === 4) || (activeZoneId === 4 && b.zoneId === 3);
      for (let m = 0; m < b.meshes.length; m++) {
        b.meshes[m].visible = visible;
      }
    }
  }

  /** Promotes an instanced prop into a live dynamic clone at its exact world transform. */
  promoteInstance(inst: InteractiveInstance): DynamicProp {
    const existing = this.dynamics.find((d) => d.inst === inst);
    if (existing) return existing;

    inst.promoted = true;
    const batch = this.batches[inst.batchIndex];
    for (const m of batch.meshes) {
      m.setMatrixAt(inst.instanceIndex, _zeroMat);
      m.instanceMatrix.needsUpdate = true;
    }

    const clone = this.assets.instantiate(inst.key).root;
    clone.position.copy(inst.position);
    clone.rotation.set(0, inst.rotationY, 0);
    clone.scale.setScalar(inst.scale);
    this.scene.add(clone);

    const dyn: DynamicProp = {
      inst,
      root: clone,
      velocity: new THREE.Vector3(),
      fallAxis: new THREE.Vector3(1, 0, 0),
      fallAngle: 0,
      fallSpeed: 0,
      falling: false,
      crushDealt: false,
      state: 'NORMAL',
      stateTimer: 0,
    };
    this.dynamics.push(dyn);
    return dyn;
  }

  /** Applies impact, freeze, burn, or shatter to all interactive props within a sphere. */
  affectArea(
    center: THREE.Vector3,
    radius: number,
    effect: 'TOPLE' | 'FREEZE' | 'BURN' | 'SHATTER',
    pushOrigin?: THREE.Vector3,
  ): number {
    let hitCount = 0;
    for (let i = 0; i < this.instances.length; i++) {
      const inst = this.instances[i];
      if (!inst.intact) continue;
      const dist = Math.hypot(inst.position.x - center.x, inst.position.z - center.z);
      if (dist > radius + inst.radius || Math.abs(inst.position.y - center.y) > inst.height + radius) continue;

      const dyn = this.promoteInstance(inst);
      hitCount++;

      if (effect === 'FREEZE') {
        if (dyn.state === 'BURNING') {
          // Extinguish fire with billowing white steam plume!
          dyn.state = 'NORMAL';
          this.releaseBurnLight(dyn);
          this.vfx.spawnBurst(inst.position.clone().add(new THREE.Vector3(0, 2.2, 0)), 0xeef8ff, 18, 6, 1.3, 0.9, 3.5);
        } else {
          dyn.state = 'FROZEN';
          dyn.stateTimer = 8.0;
          this.tintDynamic(dyn.root, 0x8be2ff, 0.55);
        }
      } else if (effect === 'BURN') {
        if (inst.flammable || inst.isIcePillar) {
          if (inst.isIcePillar) {
            this.shatterDynamic(dyn);
          } else {
            dyn.state = 'BURNING';
            dyn.stateTimer = 6.0;
            this.tintDynamic(dyn.root, 0xff5a1a, 0.8);
            if (!dyn.burnLight) {
              const light = this.burnLights.find((l) => l.intensity === 0);
              if (light) {
                light.position.copy(inst.position).y += 2.4;
                light.intensity = 2.2;
                dyn.burnLight = light;
              }
            }
          }
        }
      } else if (effect === 'SHATTER' || dyn.state === 'FROZEN' || inst.isIcePillar) {
        this.shatterDynamic(dyn);
      } else if (effect === 'TOPLE' && !dyn.falling) {
        this.startTopple(dyn, pushOrigin ?? center);
      }
    }
    return hitCount;
  }

  /** Finds and promotes up to `maxProps` interactive props intersected by a 3D world ray/segment for MeshSlicer. */
  findPropsNearSegment(p1: THREE.Vector3, p2: THREE.Vector3, maxRadius = 4.5, maxProps = 4): DynamicProp[] {
    const out: DynamicProp[] = [];
    const seg = _tmpDir.subVectors(p2, p1);
    const lenSq = Math.max(seg.lengthSq(), 0.001);

    for (let i = 0; i < this.instances.length && out.length < maxProps; i++) {
      const inst = this.instances[i];
      if (!inst.intact) continue;
      const t = Math.min(1, Math.max(0, ((inst.position.x - p1.x) * seg.x + (inst.position.y + inst.height * 0.45 - p1.y) * seg.y + (inst.position.z - p1.z) * seg.z) / lenSq));
      const cx = p1.x + seg.x * t;
      const cy = p1.y + seg.y * t;
      const cz = p1.z + seg.z * t;
      const d = Math.hypot(inst.position.x - cx, inst.position.y + inst.height * 0.45 - cy, inst.position.z - cz);
      if (d < maxRadius + inst.radius) {
        const dyn = this.promoteInstance(inst);
        if (dyn.state !== 'SHATTERED' && dyn.state !== 'SLICED') {
          out.push(dyn);
        }
      }
    }
    return out;
  }

  /** Checks if an entity (e.g. Frostfang Drake horn charge) slams into an intact Ice Pillar! */
  checkIcePillarCollision(pos: THREE.Vector3, radius: number): boolean {
    for (let i = 0; i < this.instances.length; i++) {
      const inst = this.instances[i];
      if (!inst.isIcePillar || !inst.intact) continue;
      const d = Math.hypot(inst.position.x - pos.x, inst.position.z - pos.z);
      if (d < radius + inst.radius + 0.8) {
        const dyn = this.promoteInstance(inst);
        this.shatterDynamic(dyn);
        return true;
      }
    }
    return false;
  }

  private startTopple(dyn: DynamicProp, fromPos: THREE.Vector3): void {
    dyn.falling = true;
    dyn.fallSpeed = 1.6;
    const dx = dyn.inst.position.x - fromPos.x;
    const dz = dyn.inst.position.z - fromPos.z;
    const len = Math.max(Math.hypot(dx, dz), 0.001);
    // Axis perpendicular to push direction
    dyn.fallAxis.set(-dz / len, 0, dx / len).normalize();
    bus.emit('audio:sfx', { name: 'hit_heavy', intensity: 0.7 });
  }

  private shatterDynamic(dyn: DynamicProp): void {
    const wasFrozen = dyn.state === 'FROZEN';
    dyn.inst.intact = false;
    dyn.state = 'SHATTERED';
    dyn.root.visible = false;
    const burstColor = dyn.inst.isIcePillar || wasFrozen ? 0x8be2ff : 0xd4c8b8;
    this.vfx.spawnBurst(dyn.inst.position.clone().add(new THREE.Vector3(0, dyn.inst.height * 0.4, 0)), burstColor, 26, 11, 0.75, 0.75, -16);
    bus.emit('audio:sfx', { name: dyn.inst.isIcePillar ? 'ice_shatter' : 'hit_heavy' });
  }

  private tintDynamic(root: THREE.Group, emissiveHex: number, intensity: number): void {
    root.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of mats) {
          if (m instanceof THREE.MeshStandardMaterial) {
            const cloned = m.clone();
            cloned.emissive.setHex(emissiveHex);
            cloned.emissiveIntensity = intensity;
            obj.material = cloned;
          }
        }
      }
    });
  }

  /** Burn lights are a fixed pool at scene root: adding/removing lights recompiles every shader. */
  private releaseBurnLight(dyn: DynamicProp): void {
    if (!dyn.burnLight) return;
    dyn.burnLight.intensity = 0;
    dyn.burnLight = undefined;
  }

  /** Restores all promoted, toppled, burned, or sliced scenery cleanly (triggered by R or Time Reverse). */
  restoreAll(): void {
    for (const dyn of this.dynamics) {
      this.releaseBurnLight(dyn);
      this.scene.remove(dyn.root);
    }
    this.dynamics.length = 0;

    for (let i = 0; i < this.instances.length; i++) {
      const inst = this.instances[i];
      if (inst.promoted || !inst.intact) {
        inst.promoted = false;
        inst.intact = true;
        const batch = this.batches[inst.batchIndex];
        for (const m of batch.meshes) {
          m.setMatrixAt(inst.instanceIndex, inst.originalMatrix);
          m.instanceMatrix.needsUpdate = true;
        }
      }
    }
  }

  update(dt: number, enemies: readonly CombatTarget[]): void {
    for (let i = 0; i < this.dynamics.length; i++) {
      const d = this.dynamics[i];
      if (!d.root.visible) continue;

      if (d.state === 'BURNING') {
        d.stateTimer -= dt;
        if (Math.random() < dt * 8) {
          this.vfx.spawnBurst(d.inst.position.clone().add(new THREE.Vector3(0, 2.2, 0)), 0xff6b22, 2, 3.8, 0.6, 0.6, 3.2);
        }
        if (d.stateTimer <= 0 && !d.falling) {
          this.releaseBurnLight(d);
          this.startTopple(d, d.inst.position.clone().add(new THREE.Vector3(1, 0, 1)));
        }
      }

      if (d.falling) {
        d.fallSpeed += dt * 4.8;
        d.fallAngle = Math.min(Math.PI * 0.48, d.fallAngle + d.fallSpeed * dt);
        d.root.quaternion.setFromAxisAngle(d.fallAxis, d.fallAngle);

        // Toppling Crush Damage (85 environmental damage + instant Posture stagger!)
        if (!d.crushDealt && d.fallAngle > 0.72) {
          d.crushDealt = true;
          d.inst.intact = false;
          // Landing impact spot along fall direction
          const landX = d.inst.position.x + d.fallAxis.z * (d.inst.height * 0.55);
          const landZ = d.inst.position.z - d.fallAxis.x * (d.inst.height * 0.55);
          const landPos = new THREE.Vector3(landX, d.inst.position.y + 0.5, landZ);
          this.vfx.spawnBurst(landPos, 0xd8c6a8, 18, 7, 0.9, 0.65, -10);
          bus.emit('camera:trauma', { amount: 0.35 });

          for (let e = 0; e < enemies.length; e++) {
            const target = enemies[e];
            if (!target.alive) continue;
            const dist = Math.hypot(target.position.x - landX, target.position.z - landZ);
            if (dist < d.inst.radius + target.radius + 3.4) {
              target.takeDamage(85, 95, new THREE.Vector3(0, -1, 0), 8, 'crush');
              bus.emit('vfx:comboBanner', {
                title: 'ENVIRONMENTAL CRUSH!',
                subtitle: '85 DMG + INSTANT POSTURE STAGGER',
                color: '#ffd24c',
              });
            }
          }
        }
      }
    }
  }
}
