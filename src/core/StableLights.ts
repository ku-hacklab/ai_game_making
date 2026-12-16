import * as THREE from 'three';

interface Logical { light: THREE.PointLight; parent: THREE.Object3D }

const BUDGET = 8;
const _world = new THREE.Vector3();
const _cam = new THREE.Vector3();

/**
 * Point-light budget with a constant light count.
 *
 * three.js bakes the number of lights into every shader, so adding, removing or hiding a light
 * (zone streaming, boss culling, per-cast spell lights) recompiles every material in the scene
 * (0.3–2 s freeze), and every light costs per-pixel work even at intensity 0.
 *
 * All game point lights are taken out of the scene and become "logical" lights: game code keeps
 * writing their position (local to the original parent), color and intensity exactly as before.
 * Each frame the BUDGET most relevant ones (bright, close to the camera, parent visible) are
 * copied onto a fixed pool of real lights. No allocation per frame.
 */
export class StableLights {
  private readonly logical: Logical[] = [];
  private readonly real: THREE.PointLight[] = [];
  private readonly pick = new Int32Array(BUDGET);
  private readonly score = new Float32Array(BUDGET);
  private readonly pos: THREE.Vector3[] = [];

  constructor(private readonly scene: THREE.Scene, private readonly camera: THREE.Camera) {
    for (let i = 0; i < BUDGET; i++) {
      const l = new THREE.PointLight(0xffffff, 0, 1, 2);
      l.castShadow = false;
      l.userData.budget = true;
      scene.add(l);
      this.real.push(l);
    }
  }

  /** Take every game point light out of the scene. Call once after the world is built. */
  adoptAll(): void {
    const found: THREE.PointLight[] = [];
    this.scene.traverse((o) => {
      const l = o as THREE.PointLight;
      if (l.isPointLight && !l.userData.budget && !l.castShadow) found.push(l);
    });
    for (const light of found) {
      const parent = light.parent!;
      parent.remove(light);
      this.logical.push({ light, parent });
      this.pos.push(new THREE.Vector3());
    }
  }

  private attached(o: THREE.Object3D): boolean {
    for (let n: THREE.Object3D | null = o; n; n = n.parent) {
      if (!n.visible) return false;
      if (n === this.scene) return true;
    }
    return false;
  }

  beforeRender(): void {
    this.camera.getWorldPosition(_cam);
    this.pick.fill(-1);
    this.score.fill(0);
    for (let i = 0; i < this.logical.length; i++) {
      const { light, parent } = this.logical[i];
      if (!light.visible || light.intensity <= 0 || !this.attached(parent)) continue;
      parent.updateWorldMatrix(true, false);
      _world.copy(light.position).applyMatrix4(parent.matrixWorld);
      const range = light.distance > 0 ? light.distance : 60;
      const d = _world.distanceTo(_cam);
      if (d > range + 45) continue; // can't light anything on screen
      const s = light.intensity / (1 + (d * d) / (range * range));
      // Insert into the top-BUDGET list (small fixed array, no sort/alloc).
      let slot = -1;
      for (let k = 0; k < BUDGET; k++) if (this.pick[k] < 0 || s > this.score[k]) { slot = k; break; }
      if (slot < 0) continue;
      for (let k = BUDGET - 1; k > slot; k--) { this.pick[k] = this.pick[k - 1]; this.score[k] = this.score[k - 1]; }
      this.pick[slot] = i;
      this.score[slot] = s;
      this.pos[i].copy(_world);
    }
    for (let k = 0; k < BUDGET; k++) {
      const r = this.real[k], i = this.pick[k];
      if (i < 0) { r.intensity = 0; continue; }
      const l = this.logical[i].light;
      r.position.copy(this.pos[i]);
      r.color.copy(l.color);
      r.intensity = l.intensity;
      r.distance = l.distance;
      r.decay = l.decay;
    }
  }
}
