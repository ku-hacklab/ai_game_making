import * as T from 'three';
import type { Block } from './TestScene';

const { smoothstep, lerp, damp } = T.MathUtils;
const tau = Math.PI * 2;

// Joint coordinates are in hero_boy.glb's one-unit, +Z-facing bind pose.
export class HeroRig {
  private bones: T.Bone[] = [];
  private hips = this.joint('hips', null, 0, 0.47, -0.01);
  private chest = this.joint('chest', this.hips, 0, 0.56, 0);
  private head = this.joint('head', this.chest, 0, 0.825, 0);
  private limbs = [-1, 1].map(side => {
    const arm = this.joint('arm', this.chest, side * 0.127, 0.751, 0);
    const elbow = this.joint('elbow', arm, side * 0.27, 0.74, 0);
    const thigh = this.joint('thigh', this.hips, side * 0.055, 0.47, -0.01);
    const knee = this.joint('knee', thigh, side * 0.08, 0.265, -0.01);
    const ankle = this.joint('ankle', knee, side * 0.108, 0.06, -0.01);
    return { side, arm, elbow, thigh, knee, ankle, z: 0, lift: 0, floor: 0, slope: 0 };
  });

  private time = 0;
  private cycle = 0;
  private speed = 0;
  private air = 0;
  private landing = 0;
  private wasGrounded = true;

  private joint(name: string, parent: T.Bone | null, x: number, y: number, z: number) {
    const bone = new T.Bone();
    bone.name = name + (x === 0 ? '' : x > 0 ? '.L' : '.R');
    bone.position.set(x, y, z);
    if (parent) {
      bone.position.sub(parent.getWorldPosition(new T.Vector3()));
      parent.add(bone);
    }
    this.bones.push(bone);
    return bone;
  }

  private rest = new Map<T.Bone, T.Quaternion>();
  private offset = new T.Quaternion();
  private angles = new T.Euler();
  private pelvisY = 0;

  constructor(source: T.Mesh, private root: T.Group, private blocks: Block[], private scale: number) {
    const geometry = source.geometry;
    const p = geometry.attributes.position;
    const indices = new Uint16Array(p.count * 4);
    const weights = new Float32Array(p.count * 4);
    for (let i = 0; i < p.count; i++) {
      const x = Math.abs(p.getX(i));
      const y = p.getY(i);
      const limb = this.limbs[Number(p.getX(i) > 0)];
      let slot = i * 4;
      const add = (bone: T.Bone, weight: number) => {
        indices[slot] = this.bones.indexOf(bone);
        weights[slot++] = weight;
      };
      if (y > 0.64) {
        const arm = smoothstep(x, 0.085, 0.16) * smoothstep(y, 0.64, 0.70);
        const elbow = smoothstep(x, 0.235, 0.30);
        const head = smoothstep(y, 0.812, 0.858) * (1 - arm);
        add(this.head, head);
        add(this.chest, 1 - arm - head);
        add(limb.arm, arm * (1 - elbow));
        add(limb.elbow, arm * elbow);
      } else if (y >= 0.49) {
        const spine = smoothstep(y, 0.49, 0.62);
        add(this.hips, 1 - spine);
        add(this.chest, spine);
      } else {
        // Keep the middle of the tunic attached to the pelvis.
        const center = (1 - smoothstep(x, 0, 0.045)) * smoothstep(y, 0.31, 0.36);
        const hip = lerp(center, 1, smoothstep(y, 0.34, 0.49));
        const shin = 1 - smoothstep(y, 0.23, 0.30);
        const foot = 1 - smoothstep(y, 0.065, 0.125);
        add(this.hips, hip);
        add(limb.thigh, 1 - hip - shin);
        add(limb.knee, shin - foot);
        add(limb.ankle, foot);
      }
    }
    geometry.setAttribute('skinIndex', new T.Uint16BufferAttribute(indices, 4));
    geometry.setAttribute('skinWeight', new T.Float32BufferAttribute(weights, 4));
    const mesh = new T.SkinnedMesh(geometry, source.material);
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.add(this.hips);
    mesh.bind(new T.Skeleton(this.bones));
    // Bind at the original flared leg centers, then align both links under each hip.
    for (const { knee, ankle } of this.limbs) {
      knee.position.x = ankle.position.x = 0;
    }
    for (const bone of this.bones) this.rest.set(bone, bone.quaternion.clone());
    source.parent!.add(mesh);
    source.removeFromParent();
    this.reset();
  }

  private pose(bone: T.Bone, pitch: number, yaw = 0, roll = 0) {
    this.offset.setFromEuler(this.angles.set(pitch, yaw, roll, 'XYZ'));
    bone.quaternion.copy(this.rest.get(bone)!).multiply(this.offset);
  }

  reset() {
    this.time = this.cycle = this.speed = this.air = this.landing = 0;
    this.wasGrounded = true;
    this.pelvisY = this.root.position.y;
    this.update(0, 0, true, 0);
  }

  // Point sample for the visual sole, independent of the controller's wide footprint.
  private sample(leg: typeof this.limbs[number], grounded: boolean, dt: number) {
    const p = this.root.position;
    if (!grounded) {
      leg.floor = p.y;
      leg.slope = 0;
      return;
    }
    let floor = 0;
    let slope = 0;
    const sin = Math.sin(this.root.rotation.y);
    const cos = Math.cos(this.root.rotation.y);
    const lateral = leg.thigh.position.x * this.scale;
    const forward = (leg.z + 0.01) * this.scale;
    const x = p.x + cos * lateral + sin * forward;
    const z = p.z - sin * lateral + cos * forward;
    for (const { bounds: { min, max }, ramp } of this.blocks) {
      // Test the toe as well as the ankle when approaching a riser.
      const toe = ramp ? 0 : 0.105;
      const inside = (dx: number, dz: number) =>
        dx >= min.x && dx <= max.x && dz >= min.z && dz <= max.z;
      if (!inside(x, z) && !inside(x + sin * toe, z + cos * toe)) continue;
      const grade = ramp ? max.y / (max.z - min.z) : 0;
      const y = max.y - grade * (z - min.z);
      if (y > floor && y <= p.y + 0.3) {
        floor = y;
        slope = Math.atan(grade * cos);
      }
    }
    // Don't stretch down over a ledge.
    floor = Math.max(floor, p.y - 0.3);
    leg.floor = dt && leg.lift > 0.05 ? damp(leg.floor, floor, 40, dt) : floor;
    leg.slope = dt ? damp(leg.slope, slope, 36, dt) : slope;
  }

  update(speed: number, vy: number, grounded: boolean, dt: number) {
    if (grounded && !this.wasGrounded) this.landing = 1;
    this.wasGrounded = grounded;
    this.landing = damp(this.landing, 0, 12, dt);
    this.speed = damp(this.speed, speed, 18, dt);
    this.air = damp(this.air, grounded ? 0 : 1, 24, dt);
    const run = smoothstep(this.speed, 4, 7);
    const move = smoothstep(this.speed, 0, 3.8);
    const stride = move * (1 - this.air);
    const rise = grounded ? 0 : smoothstep(vy, -6, 6);
    this.time += dt;
    // Resolved horizontal velocity includes wall slides. Only travel advances phase.
    const length = lerp(1.96, 2.68, run);
    if (grounded) this.cycle = (this.cycle + speed * dt / length) % 1;
    const breath = Math.sin(this.time * 2.5) * (1 - move);
    const swing = Math.sin(tau * this.cycle);
    const twist = swing * stride;
    const contact = lerp(0.37, 0.27, run);
    const span = length * contact / this.scale;
    let support = Infinity;
    for (const leg of this.limbs) {
      // Center stance on the zero crossing. During contact dz/distance = -1.
      const phase = (this.cycle + (leg.side > 0 ? 0.5 : 0) + contact / 2) % 1;
      const recovery = Math.max(0, (phase - contact) / (1 - contact));
      // Peak clearance early, then extend the lower leg into the next plant.
      leg.lift = Math.sin(Math.PI * recovery) * (1.25 - 0.65 * recovery) * move;
      leg.z = move * (phase < contact
        ? span * (0.5 - phase / contact)
        : -0.5 * span * Math.cos(Math.PI * recovery));
      this.sample(leg, grounded, dt);
      // Allow the swing foot to clear a higher tread without raising the pelvis.
      support = Math.min(support, leg.floor + leg.lift * 0.36);
    }

    const y = this.root.position.y;
    this.pelvisY = grounded ? damp(this.pelvisY, Math.min(y, support), 28, dt) : y;
    const walkDrop = 0.035 - 0.029 * Math.cos(2 * tau * this.cycle);
    const runDrop = 0.05 + 0.018 * Math.cos(2 * tau * this.cycle);
    const drop = stride * lerp(walkDrop, runDrop, run) +
      0.032 * this.landing + 0.003 * (1 - breath);
    this.hips.position.y = 0.47 - drop + (this.pelvisY - y) / this.scale;
    const lean = 0.025 + stride * (0.08 + run * 0.15) + this.air * 0.13 +
      this.landing * 0.22 + breath * 0.018;
    this.pose(this.chest, lean, 0.13 * twist, 0.025 * twist);
    this.pose(this.head, -lean * 0.7, -0.1 * twist);

    for (const { side, arm, elbow, thigh, knee, ankle, z, lift, floor, slope } of this.limbs) {
      const down = 0.41 - drop + (this.pelvisY - floor) / this.scale -
        lift * (0.065 + run * 0.075);
      const bend = Math.acos(Math.min(1, Math.hypot(z, down) / 0.41));
      const angle = -Math.atan2(z, down) - bend;
      const lead = side > 0;
      this.pose(thigh, lerp(angle, lead ? -0.52 - rise * 0.74 : 0.18 - rise * 0.3, this.air));
      this.pose(knee, lerp(2 * bend, lead ? 0.85 : 0.72 + rise * 0.84, this.air));
      // Fixed toe-in offsets cancel the outward angle sculpted into the boots.
      this.pose(ankle, lerp(slope - angle - 2 * bend + lift * 0.32, 0.24, this.air), -side * 0.32);

      const pump = move * (0.19 + 0.2 * run + side * swing * (0.36 + 0.1 * run));
      this.pose(arm, lerp(0.08 + pump, lead ? 0.82 : -0.75, this.air), 0,
        -side * (1.37 - 0.035 * breath - this.air * (0.62 - rise * 0.32)));
      this.pose(elbow, 0, -side * lerp(0.22 + move * (0.46 + 0.65 * run), 0.7, this.air));
    }
  }
}
