import * as T from 'three';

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
    const knee = this.joint('knee', thigh, side * 0.07, 0.265, -0.01);
    const ankle = this.joint('ankle', knee, side * 0.09, 0.06, -0.01);
    return { side, arm, elbow, thigh, knee, ankle };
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

  constructor(source: T.Mesh) {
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
        const foot = 1 - smoothstep(y, 0.04, 0.095);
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
    source.parent!.add(mesh);
    source.removeFromParent();
    this.reset();
  }

  reset() {
    this.time = this.cycle = this.speed = this.air = this.landing = 0;
    this.wasGrounded = true;
    this.update(0, 0, true, 0);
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
    this.cycle = (this.cycle + dt * this.speed / lerp(2.05, 2.85, run)) % 1;
    const breath = Math.sin(this.time * 2.5) * (1 - move);
    const twist = Math.cos(tau * this.cycle) * stride;
    // Walking is tallest at mid-stance. Running compresses on the supporting leg.
    const walkDrop = 0.033 + 0.026 * Math.cos(2 * tau * (this.cycle + 0.04));
    const runDrop = 0.048 + 0.032 * Math.cos(2 * tau * (this.cycle - 0.16));
    const drop = stride * lerp(walkDrop, runDrop, run) +
      0.032 * this.landing + 0.003 * (1 - breath);
    this.hips.position.y = 0.47 - drop;
    this.hips.rotation.y = -0.08 * twist;
    this.chest.rotation.set(0.025 + stride * (0.08 + run * 0.15) + this.air * 0.13 +
      this.landing * 0.22 + breath * 0.018, 0.23 * twist, 0.035 * twist);
    this.head.rotation.set(-this.chest.rotation.x * 0.7, -0.12 * twist, 0);

    for (const { side, arm, elbow, thigh, knee, ankle } of this.limbs) {
      const phase = (this.cycle + (side < 0 ? 0.5 : 0)) % 1;
      const swing = Math.cos(phase * tau);
      // Foot travels backward during stance, then lifts and swings forward.
      const contact = lerp(0.42, 0.32, run);
      const recovery = Math.max(0, (phase - contact) / (1 - contact));
      const lift = Math.sin(Math.PI * recovery);
      const reach = phase < contact ? 1 - 2 * phase / contact : -Math.cos(Math.PI * recovery);
      const z = move * (reach * lerp(0.20, 0.225, run) - lift * run * 0.09);
      const down = 0.41 - drop - move * lift * (0.095 + run * 0.125);
      // Equal-length two-link inverse kinematics, with knees bending forward.
      const bend = Math.acos(Math.min(1, Math.hypot(z, down) / 0.41));
      const angle = -Math.atan2(z, down) - bend;
      const lead = side > 0;
      thigh.rotation.x = lerp(angle, lead ? -0.52 - rise * 0.74 : 0.18 - rise * 0.3, this.air);
      knee.rotation.x = lerp(2 * bend, lead ? 0.85 : 0.72 + rise * 0.84, this.air);
      ankle.rotation.x = lerp(-angle - 2 * bend + lift * move * 0.45, 0.24, this.air);

      const pump = move * (0.25 + 0.24 * run + swing * (0.52 + 0.38 * run));
      arm.rotation.set(lerp(0.08 + pump, lead ? 0.82 : -0.75, this.air), 0,
        -side * (1.37 - 0.035 * breath - this.air * (0.62 - rise * 0.32)), 'XYZ');
      elbow.rotation.y = -side * lerp(0.22 + move * (0.46 + 0.65 * run), 0.7, this.air);
    }
  }
}
