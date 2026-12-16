import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { Input } from './Input';
import type { Block } from './TestScene';

const radius = 0.3;
const up = new T.Vector3(0, 1, 0);

export class Player {
  readonly root = new T.Group();
  private body = new T.Group();
  private velocity = new T.Vector3();
  private desired = new T.Vector3();
  private grounded = true;
  private grace = 0;
  private buffer = 0;
  private phase = 0;

  constructor(private blocks: Block[]) {
    this.root.add(this.body);
    this.reset();
  }

  async load() {
    const { scene } = await new GLTFLoader().loadAsync(
      import.meta.env.BASE_URL + 'models/hero_boy.glb'
    );
    // Static Tripo mesh, toes along +Z. Rotate the parent for movement.
    const bounds = new T.Box3().setFromObject(scene);
    const scale = 1.7 / (bounds.max.y - bounds.min.y);
    scene.scale.multiplyScalar(scale);
    bounds.getCenter(scene.position).setY(bounds.min.y).multiplyScalar(-scale);
    scene.traverse(node => {
      if (!(node instanceof T.Mesh)) return;
      node.castShadow = node.receiveShadow = true;
      // Use mesh normals. The exported normal map turns the hero black in Chrome.
      if (node.material instanceof T.MeshStandardMaterial) node.material.normalMap = null;
    });
    this.body.add(scene);
  }

  reset() {
    this.root.position.set(0, 0, 7);
    this.root.rotation.y = Math.PI;
    this.velocity.setScalar(0);
    this.grounded = true;
    this.grace = this.buffer = this.phase = 0;
    this.body.position.y = this.body.rotation.x = 0;
  }

  // Highest support beneath the square footprint, including the uphill edge.
  private support(x: number, z: number) {
    let height = 0;
    for (const { bounds: { min, max }, ramp } of this.blocks) {
      if (x + radius <= min.x || x - radius >= max.x ||
          z + radius <= min.z || z - radius >= max.z) continue;
      const slope = Math.min(1, (max.z - z + radius) / (max.z - min.z));
      height = Math.max(height, ramp ? max.y * slope : max.y);
    }
    return height;
  }

  step(input: Input, dt: number) {
    const p = this.root.position;
    const v = this.velocity;
    this.desired.set(input.x, 0, input.z).normalize().multiplyScalar(input.speed)
      .applyAxisAngle(up, input.yaw);
    const acceleration = this.grounded ? 32 : 15;
    v.x += T.MathUtils.clamp(this.desired.x - v.x, -acceleration * dt, acceleration * dt);
    v.z += T.MathUtils.clamp(this.desired.z - v.z, -acceleration * dt, acceleration * dt);

    this.grace = this.grounded ? 0.1 : this.grace - dt;
    this.buffer = input.jump ? 0.1 : this.buffer - dt;
    input.jump = false;
    if (this.buffer > 0 && this.grace > 0) {
      v.y = 9;
      this.grounded = false;
      this.grace = this.buffer = 0;
    }

    // Resolve independently so a blocked axis leaves tangent motion intact.
    const stepUp = this.grounded ? 0.3 : 0;
    for (const axis of ['x', 'z'] as const) {
      const old = p[axis];
      p[axis] += v[axis] * dt;
      if (Math.abs(p[axis]) > 50 - radius || this.support(p.x, p.z) > p.y + stepUp) {
        p[axis] = old;
        v[axis] = 0;
      }
    }
    const floor = this.support(p.x, p.z);
    v.y -= 25 * dt;
    p.y += v.y * dt;
    this.grounded = v.y <= 0 && p.y <= floor + stepUp;
    if (this.grounded) {
      p.y = floor;
      v.y = 0;
    }

    const speed = Math.hypot(v.x, v.z);
    if (speed > 0.05) {
      const delta = Math.atan2(v.x, v.z) - this.root.rotation.y;
      this.root.rotation.y += Math.atan2(Math.sin(delta), Math.cos(delta)) * (1 - Math.exp(-16 * dt));
    }
    const stride = this.grounded ? speed : 0;
    this.phase += stride * dt * 2.6;
    this.body.position.y = Math.abs(Math.sin(this.phase)) * stride * 0.011;
    this.body.rotation.x = speed * 0.016;
  }

  debug() {
    const format = (v: T.Vector3) => v.toArray().map(n => n.toFixed(2)).join(' ');
    return `position ${format(this.root.position)}\nvelocity ${format(this.velocity)}\ngrounded ${this.grounded}`;
  }
}
