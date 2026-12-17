import * as T from 'three';

/** Axis-aligned walkable box (legacy gray-box collision); the world uses floorSampler instead. */
export interface Block {
  bounds: T.Box3;
  ramp: boolean;
}

const { smoothstep, lerp, damp } = T.MathUtils;
const tau = Math.PI * 2;

export type Human = 'hero_boy' | 'npc_father' | 'npc_mother';
export type HeroCutscenePose = 'none' | 'lying' | 'bed_rise' | 'getting_up' | 'standing' | 'falling' | 'fallen';

const proportions = {
  hero_boy: { neck: 0.825, upper: [0.127,0.751,0], elbow: [0.27,0.74,0], hand: [0.38,0.738,0] },
  npc_father: { neck: 0.84, upper: [0.15,0.765,-0.04], elbow: [0.27,0.66,-0.04], hand: [0.38,0.61,0.01] },
  npc_mother: { neck: 0.81, upper: [0.107,0.75,0], elbow: [0.207,0.606,0.01], hand: [0.293,0.545,0.047] },
} as const;

// Coordinates are in the Tripo exports' one-unit, +Z-facing bind space.
export class HeroRig {
  readonly bones: T.Bone[] = [];
  private hips = this.joint('hips', null, 0, 0.47, -0.01);
  private chest = this.joint('chest', this.hips, 0, 0.56, 0);
  private head: T.Bone;
  private limbs: ReturnType<HeroRig['limb']>[];
  private limb(side: number) {
    const { upper: a, elbow: b, hand: c } = proportions[this.model];
    const arm = this.joint('arm', this.chest, side * a[0], a[1], a[2]);
    const elbow = this.joint('elbow', arm, side * b[0], b[1], b[2]);
    const wrist = this.joint('wrist', elbow, side * c[0], c[1], c[2]);
    const thigh = this.joint('thigh', this.hips, side * 0.055, 0.47, -0.01);
    const knee = this.joint('knee', thigh, side * 0.08, 0.265, -0.01);
    const ankle = this.joint('ankle', knee, side * 0.108, 0.06, -0.01);
    return {
      side, arm, elbow, wrist, thigh, knee, ankle, z: 0, lift: 0, floor: 0, slope: 0, fold: 0,
      anchor: new T.Vector3(), planted: false, heading: 0, yaw: 0, x: 0, correction: 0,
    };
  }

  private previousYaw = 0;
  private stopped = 1;
  private time = 0;
  private cycle = 0;
  private speed = 0;
  private air = 0;
  private landing = 0;
  private takeoff = 0;
  private fallVy = 0;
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
  private q0 = new T.Quaternion();
  private q1 = new T.Quaternion();

  // End-of-frame damping state (see finish()).
  private damped: T.Quaternion[] = [];
  private lambdas: number[] = [];
  private legOf: (ReturnType<HeroRig['limb']> | null)[] = [];
  private dampedHip = new T.Vector3();
  private hipComp = 0;
  private primed = false;

  constructor(source: T.Mesh | null, private root: T.Group, private blocks: Block[], private scale: number,
    private model: Human, private floorSampler?: (x: number, z: number, y: number) => number) {
    const profile = proportions[model];
    this.head = this.joint('head', this.chest, 0, profile.neck, 0);
    this.limbs = [this.limb(-1), this.limb(1)];
    for (const bone of this.bones) {
      this.rest.set(bone, bone.quaternion.clone());
      this.damped.push(bone.quaternion.clone());
      const leg = this.limbs.find((l) => l.thigh === bone || l.knee === bone || l.ankle === bone) ?? null;
      this.legOf.push(leg);
      const n = bone.name;
      this.lambdas.push(leg ? 32 : n === 'hips' ? 20 : n === 'chest' ? 16 : n === 'head' ? 13
        : n.startsWith('arm') ? 16 : n.startsWith('elbow') ? 18 : 20);
    }
    if (!source) return;
    const hero = model === 'hero_boy';
    const mother = model === 'npc_mother';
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
      if (y > (hero ? 0.64 : 0.46)) {
        // The parents have lowered sleeves. Separate them from the waist and skirt.
        const edge = mother ? 0.135 - 0.072 * smoothstep(y, 0.54, 0.78) : 0.142;
        const arm = hero ? smoothstep(x, 0.085, 0.16) * smoothstep(y, 0.64, 0.70) :
          smoothstep(x, edge, edge + 0.055) * smoothstep(y, 0.46, 0.55);
        const elbow = smoothstep(x, profile.elbow[0] - 0.035, profile.elbow[0] + 0.03);
        const head = smoothstep(y, profile.neck - 0.013, profile.neck + 0.033) * (1 - arm);
        // Only four influences per vertex. The wrist is well outside the torso.
        const hand = smoothstep(x, profile.hand[0] - 0.035, profile.hand[0] + 0.025);
        if (hand > 0) {
          add(limb.elbow, 1 - hand);
          add(limb.wrist, hand);
          continue;
        }
        add(this.head, head);
        add(this.chest, 1 - arm - head);
        add(limb.arm, arm * (1 - elbow));
        add(limb.elbow, arm * elbow);
      } else if (!hero) {
        // Parents: legs drive boots, trousers and skirt. Cloth near the middle is shared by both
        // legs, so aprons and skirts fold and swing instead of tearing down the centre line.
        const gap = mother ? 0.07 : 0.035;
        const hip = smoothstep(y, 0.39, 0.5);
        const shin = 1 - smoothstep(y, 0.23, 0.31);
        const foot = 1 - smoothstep(y, 0.065, 0.125);
        const near = smoothstep(x, 0, foot > 0.5 ? 0.001 : gap);
        const other = this.limbs[1 - Number(p.getX(i) > 0)];
        const own = 0.5 + 0.5 * near;
        if (hip > 0.999) add(this.hips, 1);
        else if (foot > 0.001) {
          add(limb.knee, 1 - foot);
          add(limb.ankle, foot);
        } else {
          // Four influences: the two main bones per side, hips blend folded into the thighs.
          const thigh = (1 - hip) * (1 - shin);
          const knee = (1 - hip) * shin;
          if (hip > 0.001) {
            add(this.hips, hip);
            add(limb.thigh, thigh * own);
            add(other.thigh, thigh * (1 - own));
            add(limb.knee, knee);
          } else {
            add(limb.thigh, thigh * own);
            add(other.thigh, thigh * (1 - own));
            add(limb.knee, knee * own);
            add(other.knee, knee * (1 - own));
          }
        }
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
    if (hero) for (const { knee, ankle } of this.limbs) {
      knee.position.x = ankle.position.x = 0;
    }
    source.parent!.add(mesh);
    source.removeFromParent();
    this.reset();
  }

  private pose(bone: T.Bone, pitch: number, yaw = 0, roll = 0, order: T.EulerOrder = 'XYZ') {
    this.offset.setFromEuler(this.angles.set(pitch, yaw, roll, order));
    bone.quaternion.copy(this.rest.get(bone)!).multiply(this.offset);
  }

  reset() {
    this.time = this.cycle = this.speed = this.air = this.landing = 0;
    this.wasGrounded = true;
    this.previousYaw = this.root.rotation.y;
    this.stopped = 1;
    for (const leg of this.limbs) {
      leg.planted = false;
      leg.correction = leg.x = leg.yaw = 0;
    }
    this.takeoff = this.fallVy = 0;
    this.pelvisY = this.root.position.y;
    this.primed = false;
    if (this.model === 'hero_boy') this.update(0, 0, true, 0);
    else this.social('idle', 0, 0);
  }

  /**
   * End-of-frame smoothing. Call ONCE per frame after update()/cutscenePose() and every layer
   * (attack, quickstep, fly, channel, guard, hug, shield, skyCast). Each bone eases from last
   * frame's displayed rotation toward this frame's target (frame-rate independent). Planted legs
   * are never damped so IK feet stay locked. The first frame, after reset(), or on a hitch
   * (dt <= 0 or > 0.25 s) it snaps. Skipping the call simply leaves the raw (undamped) pose.
   */
  finish(dt: number) {
    const bones = this.bones;
    if (!this.primed || !(dt > 0) || dt > 0.25 || !Number.isFinite(dt)) {
      for (let i = 0; i < bones.length; i++) this.damped[i].copy(bones[i].quaternion);
      const h = this.hips.position;
      this.dampedHip.set(h.x, h.y - this.hipComp, h.z);
      this.primed = Number.isFinite(h.y);
      return;
    }
    const grounded = this.wasGrounded;
    let planted = false;
    for (let i = 0; i < bones.length; i++) {
      const bone = bones[i], d = this.damped[i], leg = this.legOf[i];
      if ((leg && leg.planted && grounded) || !Number.isFinite(d.x + d.y + d.z + d.w)) {
        if (leg && leg.planted) planted = true;
        d.copy(bone.quaternion);
        continue;
      }
      d.slerp(bone.quaternion, 1 - Math.exp(-this.lambdas[i] * dt));
      bone.quaternion.copy(d);
    }
    // Damp the pelvis offset only; the root-height compensation term must stay instantaneous.
    const h = this.hips.position, k = 1 - Math.exp(-(planted ? 45 : 22) * dt);
    const dh = this.dampedHip;
    if (!Number.isFinite(dh.x + dh.y + dh.z)) dh.set(h.x, h.y - this.hipComp, h.z);
    dh.x += (h.x - dh.x) * k;
    dh.y += (h.y - this.hipComp - dh.y) * k;
    dh.z += (h.z - dh.z) * k;
    h.set(dh.x, dh.y + this.hipComp, dh.z);
  }

  /** Rotate the pelvis toward a layer pose while counter-rotating the thighs so feet stay put. */
  protected turnHips(weight: number, x: number, y: number, z: number) {
    this.q0.copy(this.hips.quaternion);
    this.blend(this.hips, weight, x, y, z);
    this.q1.copy(this.hips.quaternion).invert().multiply(this.q0);
    for (const l of this.limbs) l.thigh.quaternion.premultiply(this.q1);
  }

  // Store a world-space ankle target at touchdown. Convert it back to the
  // current hip frame each tick so a changing stride or heading can't drag it.
  private plant(leg: typeof this.limbs[number], contact: boolean, anticipation: number, dt: number) {
    const yaw = this.root.rotation.y;
    const sin = Math.sin(yaw);
    const cos = Math.cos(yaw);
    const p = this.root.position;
    const hip = leg.thigh.position.x;
    const restZ = this.hips.position.z;
    if (contact && !leg.planted) {
      const x = hip + leg.x;
      const z = restZ + leg.z + leg.correction;
      leg.anchor.set(p.x + (cos * x + sin * z) * this.scale, 0,
        p.z + (cos * z - sin * x) * this.scale);
      leg.heading = yaw + leg.yaw;
    }
    leg.planted = contact;
    if (contact) {
      const dx = (leg.anchor.x - p.x) / this.scale;
      const dz = (leg.anchor.z - p.z) / this.scale;
      // Allow a pivot on sharp reversals instead of crossing the legs.
      leg.x = T.MathUtils.clamp(cos * dx - sin * dz - hip, -0.042, 0.042);
      leg.correction = T.MathUtils.clamp(sin * dx + cos * dz - restZ, -0.245, 0.245) - leg.z;
      leg.yaw = T.MathUtils.clamp(leg.heading - yaw, -0.48, 0.48);
    } else {
      const release = this.stopped > 0 ? 6 + 38 * smoothstep(this.stopped, 0.08, 0.19) : 30;
      leg.x = damp(leg.x, anticipation * 0.036, release, dt);
      leg.correction = damp(leg.correction, 0, release, dt);
      leg.yaw = damp(leg.yaw, anticipation * 0.22, release, dt);
    }
    leg.z += leg.correction;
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
    const lateral = (leg.thigh.position.x + leg.x) * this.scale;
    const forward = (leg.z + 0.01) * this.scale;
    const x = p.x + cos * lateral + sin * forward;
    const z = p.z - sin * lateral + cos * forward;
    if (this.floorSampler) {
      const y = this.floorSampler(x, z, p.y + 0.5);
      const yAhead = this.floorSampler(x + sin * 0.14, z + cos * 0.14, p.y + 0.5);
      floor = Math.max(y, p.y - 0.35);
      slope = T.MathUtils.clamp(Math.atan2(y - yAhead, 0.14), -0.45, 0.45);
      leg.floor = dt && leg.lift > 0.05 ? damp(leg.floor, floor, 40, dt) : floor;
      leg.slope = dt ? damp(leg.slope, slope, 36, dt) : slope;
      return;
    }
    // NPCs without floorSampler or test blocks already have root.position.y snapped to terrain!
    if (this.blocks.length === 0) {
      leg.floor = p.y;
      leg.slope = 0;
      return;
    }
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

  update(speed: number, vy: number, grounded: boolean, dt: number, preview = false) {
    dt = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.1) : 0;
    if (!Number.isFinite(speed)) speed = 0;
    if (!Number.isFinite(vy)) vy = 0;
    // Harder falls cushion deeper; leaving the ground upward starts a push-off/arm-sweep envelope.
    if (grounded && !this.wasGrounded) {
      this.landing = Math.max(this.landing, 0.45 + 0.55 * smoothstep(-this.fallVy, 2, 11));
    }
    if (!grounded && this.wasGrounded && vy > 0.5) this.takeoff = 1;
    if (!grounded) this.fallVy = vy;
    this.wasGrounded = grounded;
    this.landing = damp(this.landing, 0, 7, dt);
    this.takeoff = damp(this.takeoff, 0, 5, dt);
    this.speed = damp(this.speed, speed, 18, dt);
    this.air = damp(this.air, grounded ? 0 : 1, 24, dt);
    const run = smoothstep(this.speed, 4, 7);
    const move = smoothstep(this.speed, 0, 3.8);
    const stride = move * (1 - this.air);
    const idle = (1 - move) * (1 - this.air);
    const rise = grounded ? 0 : smoothstep(vy, -6, 6);
    const fall = grounded ? 0 : smoothstep(-vy, 1, 9) * this.air;
    this.time += dt;
    // Resolved horizontal velocity includes wall slides. Only travel advances phase.
    const length = lerp(1.96, 2.68, run);
    this.stopped = speed < 0.01 && grounded ? this.stopped + dt : 0;
    if (this.stopped > 0.32) this.cycle = 0;
    if (grounded) this.cycle = (this.cycle + speed * dt / length) % 1;
    const breath = Math.sin(this.time * 2.5) * (1 - move);
    const swing = Math.sin(tau * this.cycle);
    const twist = swing * stride;
    const contact = lerp(0.37, 0.27, run);
    const span = length * contact / this.scale;
    const turnRate = dt ? (this.root.rotation.y - this.previousYaw) / dt : 0;
    this.previousYaw = this.root.rotation.y;
    const pivot = smoothstep(Math.abs(turnRate), 5, 14);
    let support = Infinity;
    for (const leg of this.limbs) {
      // Center stance on the zero crossing. During contact dz/distance = -1.
      const phase = (this.cycle + (leg.side > 0 ? 0.5 : 0) + contact / 2) % 1;
      const recovery = Math.max(0, (phase - contact) / (1 - contact));
      // Peak clearance early, then extend the lower leg into the next plant.
      leg.lift = Math.sin(Math.PI * recovery) * (1.25 - 0.65 * recovery) * move;
      // Extra heel kick while running (folds the knee beyond the IK solution mid-swing).
      leg.fold = Math.sin(Math.PI * recovery) * (1 - 0.5 * recovery) * stride * run;
      leg.z = move * (phase < contact
        ? span * (0.5 - phase / contact)
        : -0.5 * span * Math.cos(Math.PI * recovery));
      // Aim the swinging foot into a turn before it takes weight. A fast
      // reversal needs a short pivot step instead of a locked, twisted ankle.
      const anticipation = T.MathUtils.clamp(turnRate / 3, -1, 1) *
        smoothstep(recovery, 0.45, 0.9) * stride;
      const stance = grounded && phase < contact;
      this.plant(leg, !preview && stance && this.stopped < 0.08 && pivot === 0, anticipation, dt);
      if (stance) {
        leg.lift += 0.28 * pivot;
        // Let the other foot settle first, then recover the last support foot.
        const settle = T.MathUtils.clamp((this.stopped - 0.08) / 0.2, 0, 1);
        leg.lift += 0.24 * Math.sin(Math.PI * settle);
      }
      this.sample(leg, grounded, dt);
      // Allow the swing foot to clear a higher tread without raising the pelvis.
      support = Math.min(support, leg.floor + leg.lift * 0.36);
    }

    const y = this.root.position.y;
    if (!Number.isFinite(this.pelvisY) || Math.abs(this.pelvisY - y) > 0.85) this.pelvisY = y;
    this.pelvisY = grounded ? damp(this.pelvisY, Math.min(y, support), 28, dt) : y;
    const walkDrop = 0.035 - 0.029 * Math.cos(2 * tau * this.cycle);
    const runDrop = 0.05 + 0.018 * Math.cos(2 * tau * this.cycle);
    let drop = stride * lerp(walkDrop, runDrop, run) +
      0.06 * this.landing + 0.003 * (1 - breath);
    // Keep planted legs within reach, including the first accelerating step.
    for (const leg of this.limbs) {
      if (!leg.planted && this.stopped === 0) continue;
      const reach = Math.sqrt(Math.max(0, 0.41 ** 2 - leg.x ** 2 - leg.z ** 2));
      drop = Math.max(drop, 0.41 - reach);
    }
    this.hipComp = (this.pelvisY - y) / this.scale;
    this.hips.position.set(0, 0.47 - drop + this.hipComp, -0.01);
    // Pelvis: drops toward the swing leg and counter-twists against the chest; idle weight shift.
    // Thighs are counter-rotated below, so none of this moves the IK feet.
    const t = this.time;
    const hipRoll = -stride * lerp(0.03, 0.045, run) * Math.cos(tau * this.cycle) +
      idle * 0.022 * Math.sin(t * 0.83);
    const hipYaw = -stride * lerp(0.09, 0.05, run) * swing + idle * 0.02 * Math.sin(t * 0.53);
    const hipPitch = stride * run * 0.07 + this.landing * 0.1 - this.takeoff * rise * 0.06;
    this.pose(this.hips, hipPitch, hipYaw, hipRoll);
    this.q1.copy(this.hips.quaternion).invert();
    // ~12 degrees total forward lean at a run, split between pelvis and spine.
    const lean = 0.025 + stride * (0.07 + run * 0.115) + this.air * (0.1 + fall * 0.08) +
      this.landing * 0.3 + breath * 0.018;
    this.pose(this.chest, lean - hipPitch, 0.11 * twist - hipYaw, 0.025 * twist - hipRoll * 0.75);
    this.pose(this.head, -lean * 0.7 - this.takeoff * rise * 0.12,
      -0.1 * twist + idle * (0.07 * Math.sin(t * 0.41) + 0.025 * Math.sin(t * 1.37 + 1)),
      idle * 0.025 * Math.sin(t * 0.29) - hipRoll * 0.2);

    const push = this.takeoff * rise;
    for (const { side, arm, elbow, wrist, thigh, knee, ankle, x, yaw, z, lift, floor, slope, fold } of this.limbs) {
      const down = 0.41 - drop + (this.pelvisY - floor) / this.scale -
        lift * (0.065 + run * 0.085);
      const bend = Math.acos(Math.min(1, Math.hypot(x, z, down) / 0.41));
      const angle = -Math.atan2(z, Math.hypot(x, down)) - bend;
      const roll = Math.atan2(x, down) * (1 - this.air);
      const lead = side > 0;
      // Air: lead knee drives high while rising, trail leg extends on push-off, then the legs
      // stagger and the lead reaches down to meet the ground while falling.
      const airThigh = lead ? -0.52 - rise * 0.74 + fall * 0.22 : 0.18 - rise * 0.3 + push * 0.3 + fall * 0.1;
      const airKnee = lead ? 0.85 - fall * 0.3 : (0.72 + rise * 0.84) * (1 - push * 0.6) + fall * 0.2;
      this.pose(thigh, lerp(angle, airThigh, this.air), 0, roll, 'ZXY');
      thigh.quaternion.premultiply(this.q1);
      this.pose(knee, lerp(2 * bend + fold * 0.75, airKnee, this.air));
      // Fixed toe-in offsets cancel the outward angle sculpted into the boots.
      this.pose(ankle, lerp(slope - angle - 2 * bend + lift * 0.32 - fold * 0.35, 0.24 + push * 0.3, this.air),
        yaw - (this.model === 'hero_boy' ? side * 0.32 : 0), -roll);

      // Swing from the shoulder. Flex on the forward stroke, extend behind
      // the body and twist along the forearm so the palms face the thighs.
      const stroke = side * Math.sin(tau * this.cycle - 0.24);
      const pump = move * (0.13 + 0.17 * run + stroke * (0.45 + 0.22 * run));
      // Arms sweep forward-up on the rise, open out for balance on the fall, brace on landing.
      const sweep = rise * (0.4 + 0.6 * this.takeoff);
      const airArm = lead ? 0.82 - sweep * 0.9 : -0.75 - sweep * 0.75;
      const armRest = this.model === 'hero_boy' ? 1.37 : this.model === 'npc_mother' ? 0.37 : 0.74;
      this.pose(arm, lerp(0.04 + pump, airArm, this.air) - this.landing * 0.3, 0,
        -side * (armRest - 0.035 * breath - this.air * (0.62 - rise * 0.32 + fall * 0.15) - this.landing * 0.25));
      const flex = 0.26 + 0.04 * breath + move * (0.24 + 0.82 * run - stroke * (0.2 + 0.1 * run)) +
        this.landing * 0.3;
      // Both thumbs point along +Y in the bind mesh. Twist about +X on
      // both sides so they face forward, mirroring only the elbow bend.
      this.pose(elbow, 0.65, -side * lerp(flex, 0.7, this.air), 0, 'YXZ');
      const follow = side * Math.sin(tau * this.cycle - 0.65) * stride;
      this.pose(wrist, 0.83 + 0.13 * follow, side * (0.06 + 0.15 * follow),
        side * (0.06 - 0.09 * follow), 'YZX');
    }
  }

  // Layer the strike over locomotion after posing the legs. Full-body kinetic chain: the pelvis
  // coils first, the chest follows, the arm whips through and the wrist snaps last; the follow-
  // through overshoots slightly and decelerates. Pelvis turns are leg-compensated (feet stay planted).
  attack(stage: number, t: number) {
    if (!Number.isFinite(t)) return;
    t = T.MathUtils.clamp(t, 0, 1);
    const right = this.limbs[0], left = this.limbs[1];
    const weight = smoothstep(t, 0, 0.22) * (1 - smoothstep(t, 0.72, 1));
    if (weight <= 0.001) return;
    const hipTurn = smoothstep(t, 0.14, 0.5);
    const turn = smoothstep(t, 0.21, 0.61);
    const swing = smoothstep(t, 0.27, 0.67);
    const settle = Math.sin(Math.PI * smoothstep(t, 0.55, 0.95));
    const direction = stage === 2 ? -1 : 1;
    const overhead = stage === 3;
    const twist = direction * ((turn * 2 - 1) * (overhead ? 0.34 : 0.76) + settle * 0.1);
    const hipTwist = direction * ((hipTurn * 2 - 1) * (overhead ? 0.12 : 0.3) + settle * 0.05);
    const hipPitch = overhead ? lerp(-0.05, 0.14, hipTurn) : 0.04 * hipTurn;
    const lean = overhead ? lerp(-0.32, 0.49, turn) : lerp(-0.02, 0.18, turn) - 0.06 * settle;
    this.turnHips(weight, hipPitch, hipTwist, -hipTwist * 0.12);
    this.blend(this.chest, weight, lean - hipPitch, twist - hipTwist, -twist * 0.16);
    this.blend(this.head, weight, -lean * 0.65, -twist * 0.75, 0);
    const lift = overhead ? lerp(-2.72, -0.64, swing) : -1.27 + direction * (swing - 0.5) * 0.65;
    const across = overhead ? 0 : direction * ((swing * 2 - 1) * 0.84 + settle * 0.12);
    this.blend(right.arm, weight, lift, across, 1.48, 'YXZ');
    this.blend(right.elbow, weight, 0.7, 0.88 - 0.78 * smoothstep(t, 0.27, 0.51) + 0.15 * settle, 0, 'YXZ');
    this.blend(right.wrist, weight, 1.61 + 0.17 * across, lerp(-0.18, -1.3, smoothstep(t, 0.3, 0.55)), 0, 'YZX');
    // Off arm counter-swings against the chest for balance.
    this.blend(left.arm, weight, 0.1 + twist * 0.65, 0, -1.1 + 0.12 * Math.abs(twist));
    this.blend(left.elbow, weight, 0.65, -0.95, 0, 'YXZ');
  }

  /**
   * Seraphic flight layer over the airborne pose: graceful arched body (pelvis tips into the
   * direction of travel, spine arches back, gaze forward), legs trailing with pointed toes,
   * knees tucking on climbs, arms swept back on Aerial Dash. `fwd` 0..1 = cruise fraction.
   */
  fly(weight: number, fwd: number, vy: number, dash: number, dt: number) {
    if (!(weight > 0.001)) return;
    if (!Number.isFinite(vy)) vy = 0;
    if (!Number.isFinite(fwd)) fwd = 0;
    // Hover: upright, legs dangling, arms out for balance, body bobbing with each wingbeat.
    // Cruise: "superman" glide — pelvis pitched near-horizontal, chest arched, head up to look ahead,
    // legs trailing long behind, arms swept back along the body. Climb tucks the knees; dive stretches.
    const climb = smoothstep(vy, 2, 10), dive = smoothstep(-vy, 3, 12);
    const cruise = Math.max(smoothstep(fwd, 0.08, 0.7), dash);
    const beat = Math.sin(this.time * 5.2);
    const hipPitch = 0.12 + cruise * 0.95 + dive * 0.3 - climb * 0.35 + dash * 0.15 + beat * 0.03 * (1 - cruise);
    this.blend(this.hips, weight, hipPitch, 0, 0);
    this.blend(this.chest, weight, -0.16 * cruise - 0.08 * dash + climb * 0.12 + beat * 0.04, 0, Math.sin(this.time * 1.3) * 0.025 * (1 - dash));
    this.blend(this.head, weight, -0.1 - hipPitch * 0.55 + 0.16 * cruise, 0, 0);
    for (const l of this.limbs) {
      const flutter = Math.sin(this.time * 2.4 + (l.side > 0 ? 0 : 1.9)) * 0.07 * (1 - dash);
      const lead = l.side > 0;
      // Thighs: hover = slightly forward & dangling; cruise = trailing along the body line; climb = tucked
      this.blend(l.thigh, weight, lerp(-0.14, 0.16, cruise) - climb * 0.5 + flutter + (lead ? -0.06 : 0.04), 0, l.side * 0.05, 'ZXY');
      this.blend(l.knee, weight, lerp(0.42, 0.16, cruise) + climb * 0.75 + (lead ? 0.2 : 0.04) * (1 - dash) - dash * 0.1, 0, 0);
      this.blend(l.ankle, weight, lerp(0.32, 0.78, cruise), -l.side * 0.28, 0);
      // Arms: out to the sides while hovering, swept back alongside the body while gliding
      const sweep = Math.max(cruise, dive * 0.8);
      this.blend(l.arm, weight, lerp(0.02, 0.92, sweep) + flutter * 0.4, 0, -l.side * lerp(0.92, 1.32, sweep));
      this.blend(l.elbow, weight, 0.55, -l.side * lerp(0.42, 0.12, sweep), 0, 'YXZ');
      this.blend(l.wrist, weight, 0.83, l.side * 0.18, l.side * lerp(0.1, 0.35, sweep), 'YZX');
    }
    void dt;
  }

  /** Upper-body bone the seraphic wings ride on (so they bend with the spine). */
  get chestBone(): T.Bone { return this.chest; }

  /** Advances internal animation clock for NPC social/hug breathing when locomotion update() isn't called. */
  tickTime(dt: number): void {
    if (Number.isFinite(dt) && dt > 0) this.time += Math.min(dt, 0.1);
  }

  /**
   * Reunion 3-way family embrace (Outro Beat 6):
   * - Compensates for each model's bind pose (hero_boy T-pose vs npc_father/npc_mother A-pose)
   *   so every arm lifts cleanly to shoulder/upper-back height!
   * - Keeps NPC hips anchored at y >= 0.47 because parent meshes skin y <= 0.46 rigidly to hips
   *   (prevents feet from ever sinking into the ground).
   * - w = 0..0.45: opens arms wide in warm welcome while stepping in
   * - w = 0.45..1.0: pulls tight into a full wrap-around family embrace with gentle breathing sway,
   *   head nestling, Father leaning tenderly over Hero's shoulder, and Mother's comforting back-pat!
   */
  hug(weight: number, tilt = 1) {
    if (!(weight > 0.001)) return;
    const w = Math.min(1, weight);
    const wrap = smoothstep(w, 0.42, 1.0);
    const open = smoothstep(w, 0.0, 0.48) * (1 - wrap * 0.75);
    const breathe = Math.sin(this.time * 2.0) * 0.032;
    const sway = Math.sin(this.time * 1.15) * 0.042 * wrap;
    const isMom = this.model === 'npc_mother';
    const isDad = this.model === 'npc_father';

    // Warm forward chest lean + affectionate swaying & head nestling (no pelvis drop on NPCs so feet stay grounded)
    const chestPitch = (isDad ? 0.30 : isMom ? 0.24 : 0.14) * wrap + 0.06 * open + breathe;
    const chestYaw = (isMom ? -0.14 : isDad ? 0.14 : 0.0) * wrap;
    this.blend(this.chest, w, chestPitch, chestYaw, sway);
    this.blend(
      this.head,
      w,
      (isDad ? 0.28 : isMom ? 0.22 : 0.08) * wrap + breathe * 0.5,
      (isMom ? -0.20 : isDad ? 0.20 : 0.08 * tilt) * wrap,
      (isMom ? -0.20 : isDad ? 0.20 : 0.15 * tilt) * wrap + sway * 0.6,
    );

    // Exact bind-pose Z-roll lift so all 3 models raise arms cleanly to shoulder/upper-back hug height:
    // mother bind -55° (+0.68 -> -16°), father bind -41° (+0.44 -> -16°), hero bind -4° (-0.18 -> -15°)
    const liftZ = isMom ? 0.68 : isDad ? 0.44 : -0.18;
    const pat = isMom ? Math.sin(this.time * 3.2) * 0.14 * wrap : 0;

    for (const l of this.limbs) {
      const s = l.side; // -1 = right arm, +1 = left arm
      // Stagger left/right arm height slightly so arms layer cleanly around backs without clipping
      const heightStagger = s > 0 ? 0.08 : -0.06;
      // Y-swing: -s * angle swings arm FORWARD (+Z); open phase spreads wide, wrap phase pulls tight inward
      const swingFwd = lerp(0.42, isMom || isDad ? 1.12 : 1.05, wrap) + breathe * 0.4;
      const armZ = s * (liftZ + heightStagger * wrap - open * 0.08);
      const armPitch = -0.04 * wrap + (isMom && s < 0 ? pat * 0.28 : 0);
      this.blend(l.arm, w, armPitch, -s * swingFwd, armZ, 'XYZ');

      // Forearms curl snugly inward around shoulders/back; Mother gently pats Hero's back
      const elbowCurl = lerp(0.30, isMom || isDad ? 1.42 : 1.35, wrap) + (isMom && s < 0 ? pat : 0);
      this.blend(l.elbow, w, 0.22, -s * elbowCurl, 0, 'YXZ');
      this.blend(l.wrist, w, 0.38, -s * 0.42 * wrap, 0, 'YZX');
    }
  }

  /** Final spell (Outro Judgment): chest arched, gaze up, both open hands thrust to the heavens. */
  skyCast(weight: number, power: number) {
    if (weight <= 0.001) return;
    const tremor = Math.sin(this.time * 34) * 0.03 * power;
    this.blend(this.chest, weight, -0.22 - power * 0.1, 0, tremor);
    this.blend(this.head, weight, -0.38 - power * 0.08, 0, 0);
    for (const l of this.limbs) {
      this.blend(l.arm, weight, -2.55 - power * 0.25, -l.side * 0.2, -l.side * (0.95 - power * 0.15), 'YXZ');
      this.blend(l.elbow, weight, 0.3, -l.side * (0.35 - power * 0.2), 0, 'YXZ');
      this.blend(l.wrist, weight, 0.6, 0, -l.side * 0.3, 'YZX');
    }
  }

  /** Spirit shield stance (Outro Beat 2): both arms raised forward-up, palms pushing the barrier. */
  shield(weight: number, strain: number) {
    if (weight <= 0.001) return;
    const shake = Math.sin(this.time * 37) * 0.025 * strain;
    this.blend(this.chest, weight, -0.08 + strain * 0.1, 0, shake);
    this.blend(this.head, weight, -0.2, 0, 0);
    for (const l of this.limbs) {
      this.blend(l.arm, weight, 0, -l.side * (1.05 + shake), l.side * (0.55 - strain * 0.15));
      this.blend(l.elbow, weight, 0, -l.side * (0.25 + strain * 0.25), 0, 'YXZ');
      this.blend(l.wrist, weight, 0, 0, l.side * 0.6, 'YZX');
    }
  }

  /**
   * Elemental Spell Channeling Stance: wide grounded stance (knees bent, feet apart), spine arched
   * slightly back, left hand bracing forward toward the conjuration core, right arm rising higher
   * as `progress` builds, with a subtle power tremor.
   */
  channel(weight: number, progress: number) {
    if (!(weight > 0.001)) return;
    const p = Number.isFinite(progress) ? T.MathUtils.clamp(progress, 0, 1) : 0;
    const right = this.limbs[0], left = this.limbs[1];
    const tremor = Math.sin(this.time * 32) * 0.025 * p;
    // Stance only while (nearly) standing so walking IK stays in charge.
    const stance = weight * (1 - smoothstep(this.speed, 0.3, 2.5)) * (1 - this.air);
    if (stance > 0.001) {
      this.hips.position.y -= 0.014 * stance;
      for (const l of this.limbs) {
        this.blend(l.thigh, stance, -0.2, 0, l.side * 0.13, 'ZXY');
        this.blend(l.knee, stance, 0.4, 0, 0);
        this.blend(l.ankle, stance, -0.2, -l.side * 0.32, -l.side * 0.13);
      }
    }
    this.turnHips(weight, -0.04, -0.1, 0);
    this.blend(this.chest, weight, -0.12 - p * 0.14, -0.1, tremor);
    this.blend(this.head, weight, -0.1 - p * 0.12, 0.16, 0);
    this.blend(right.arm, weight, -1.9 - p * 0.75, 0.25, 1.12, 'YXZ');
    this.blend(right.elbow, weight, 0.45, 0.65 - p * 0.3, 0, 'YXZ');
    this.blend(left.arm, weight, -1.45, -0.45, -0.85, 'YXZ');
    this.blend(left.elbow, weight, 0.35, -0.4, 0, 'YXZ');
  }

  /**
   * Snappy Bloodborne/DMC-style directional Quickstep:
   * Immediately drops center of mass (-0.28m crouch), leans sharply into local dodge direction
   * (sidestep sway, forward duck-slip, or quick back-hop), tucks elbows/weapon tightly, snaps upright cleanly.
   */
  quickstep(localX: number, localZ: number, t: number): void {
    const p = T.MathUtils.clamp(t, 0, 1);
    // Sharp immediate crouch-in (first 15%), hold low, crisp snap upright over final 30%
    const env = smoothstep(p, 0, 0.14) * (1 - smoothstep(p, 0.68, 1.0));
    if (env <= 0.001) return;

    // Drop pelvis -0.28m in world space (-0.28 / 1.65 ≈ -0.17 in unit rig space)
    this.hips.position.y -= (0.28 / this.scale) * env;
    const pitchLean = localZ >= 0 ? 0.34 + localZ * 0.24 : -0.16; // forward duck-slip vs back-hop
    const bankRoll = -localX * 0.42; // sharp lean into sidestep direction
    const yawTwist = localX * 0.32;
    this.blend(this.hips, env, pitchLean * 0.35, yawTwist * 0.4, bankRoll * 0.45);
    this.blend(this.chest, env, pitchLean, yawTwist, bankRoll);
    this.blend(this.head, env, -pitchLean * 0.65, -yawTwist * 0.55, -bankRoll * 0.4);

    // Braced athletic knees + tightly tucked elbows/weapon
    const right = this.limbs[0], left = this.limbs[1];
    this.blend(right.thigh, env, -0.58 - localZ * 0.18, 0, 0.08, 'ZXY');
    this.blend(right.knee, env, 1.05, 0, 0);
    this.blend(left.thigh, env, -0.52 + localZ * 0.14, 0, -0.08, 'ZXY');
    this.blend(left.knee, env, 0.98, 0, 0);

    this.blend(right.arm, env, -0.35, 0.45, 1.15, 'YXZ');
    this.blend(right.elbow, env, 0.85, 1.05, 0, 'YXZ');
    this.blend(right.wrist, env, 1.15, -0.35, 0.18, 'YZX');
    this.blend(left.arm, env, -0.42, -0.45, -1.08, 'YXZ');
    this.blend(left.elbow, env, 0.78, -1.05, 0, 'YXZ');
  }

  /**
   * Sekiro-style Weapon-Up Guard & Active Deflect Riposte:
   * - Braced knees, lead shoulder forward, weapon raised diagonally (~50°) across upper chest/face
   * - `flick` (0..1): crisp upward/outward active deflect flick on Right-Click tap
   * - `deflectSnap` (0..1): decisive outward riposte snap on Perfect Parry contact
   * - `blockRecoil` (0..1): slight backward jolt on normal block impact
   */
  guard(weight: number, flick = 0, deflectSnap = 0, blockRecoil = 0) {
    if (weight <= 0.001) return;
    const right = this.limbs[0], left = this.limbs[1];

    // Knees braced, lead shoulder turned forward, slight forward lean into incoming blows
    this.hips.position.y -= (0.09 / this.scale) * weight;
    const chestPitch = 0.14 - blockRecoil * 0.14 + deflectSnap * 0.08;
    const chestYaw = -0.38 + deflectSnap * 0.56 - blockRecoil * 0.16;
    this.blend(this.chest, weight, chestPitch, chestYaw, deflectSnap * 0.12);
    this.blend(this.head, weight, -0.08, 0.32 - deflectSnap * 0.35, 0);

    // Slight athletic knee brace
    this.blend(right.thigh, weight * 0.55, -0.32, 0, 0.06, 'ZXY');
    this.blend(right.knee, weight * 0.55, 0.58, 0, 0);
    this.blend(left.thigh, weight * 0.55, -0.28, 0, -0.06, 'ZXY');
    this.blend(left.knee, weight * 0.55, 0.52, 0, 0);

    // Weapon arm raised high in front of upper chest/face, angled ~50° diagonally across guard line
    const armLift = -1.62 - flick * 0.28 + deflectSnap * 0.36 + blockRecoil * 0.24;
    const armAcross = 0.68 - flick * 0.22 - deflectSnap * 0.95 + blockRecoil * 0.18;
    this.blend(right.arm, weight, armLift, armAcross, 1.38 - deflectSnap * 0.25, 'YXZ');
    this.blend(right.elbow, weight, 0.62, 1.12 - deflectSnap * 0.65 + blockRecoil * 0.18, 0, 'YXZ');
    // Wrist angles blade ~50° diagonally (0.87 rad) across guard line; snaps outward on deflect
    this.blend(right.wrist, weight, 1.28 - flick * 0.26 - deflectSnap * 0.48, -0.62 + deflectSnap * 0.75, 0.87 - deflectSnap * 0.65, 'YZX');

    // Off-hand braced near hilt/chest for two-handed parry stability
    this.blend(left.arm, weight, -0.95, -0.52 - deflectSnap * 0.2, -1.05);
    this.blend(left.elbow, weight, 0.72, -1.08, 0, 'YXZ');
  }

  /** Procedural cutscene poses (lying on bed, getting up, falling from blast, unconscious). Zero allocations. */
  cutscenePose(pose: HeroCutscenePose, progress: number, dt: number): void {
    if (Number.isFinite(dt) && dt > 0) this.time += Math.min(dt, 0.1);
    this.hipComp = 0;
    const t = T.MathUtils.clamp(progress, 0, 1);
    const breath = Math.sin(this.time * 2.1);

    if (pose === 'lying') {
      this.hips.position.set(0, 0.16, -0.01);
      this.pose(this.hips, -Math.PI * 0.48, 0, 0);
      this.pose(this.chest, 0.06 + breath * 0.025, 0, 0);
      this.pose(this.head, 0.18, Math.sin(this.time * 0.6) * 0.05, 0);
      for (const { side, arm, elbow, wrist, thigh, knee, ankle } of this.limbs) {
        this.pose(thigh, 0.05, 0, side * 0.04, 'ZXY');
        this.pose(knee, 0.12);
        this.pose(ankle, 0.14, -side * 0.22, 0);
        this.pose(arm, 0.08, 0, -side * 1.32);
        this.pose(elbow, 0.55, -side * 0.25, 0, 'YXZ');
        this.pose(wrist, 0.8, 0, 0, 'YZX');
      }
      return;
    }

    if (pose === 'bed_rise') {
      this.bedRise(t, breath);
      return;
    }

    if (pose === 'getting_up') {
      const sit = smoothstep(t, 0.0, 0.52);
      const stand = smoothstep(t, 0.46, 1.0);
      const hipsY = lerp(0.16, 0.47, stand) - Math.sin(stand * Math.PI) * 0.06;
      const hipsPitch = lerp(-Math.PI * 0.48, -0.14, sit) * (1 - stand);
      this.hips.position.set(0, hipsY, -0.01);
      this.pose(this.hips, hipsPitch, 0, 0);
      this.pose(this.chest, lerp(0.06, 0.34, sit) * (1 - stand * 0.85) + 0.03, 0, 0);
      this.pose(this.head, lerp(0.18, -0.15, sit) * (1 - stand), 0, 0);
      const kneeBend = Math.sin(t * Math.PI) * 1.05;
      const thighPitch = -Math.sin(t * Math.PI) * 0.62;
      for (const { side, arm, elbow, wrist, thigh, knee, ankle } of this.limbs) {
        this.pose(thigh, thighPitch, 0, side * 0.04 * (1 - stand), 'ZXY');
        this.pose(knee, kneeBend);
        this.pose(ankle, -thighPitch - kneeBend * 0.5, -side * 0.28, 0);
        // Push off bed with hands while sitting up, then relax to sides
        const push = Math.sin(sit * Math.PI) * (1 - stand * 0.6);
        this.pose(arm, lerp(0.08, -0.45, push), 0, -side * lerp(1.32, 1.05, push));
        this.pose(elbow, 0.62, -side * lerp(0.24, 0.65, push), 0, 'YXZ');
        this.pose(wrist, 0.82, 0, 0, 'YZX');
      }
      return;
    }

    if (pose === 'falling' || pose === 'fallen') {
      const f = pose === 'fallen' ? 1 : t;
      const jolt = smoothstep(f, 0.0, 0.28);
      const drop = smoothstep(f, 0.22, 1.0);
      const hipsY = lerp(0.47, 0.14, drop);
      const hipsPitch = lerp(0, -0.35, jolt) * (1 - drop) + lerp(0, -Math.PI * 0.45, drop);
      const hipsRoll = lerp(0, 0.54, drop);
      this.hips.position.set(0, hipsY, -0.01);
      this.pose(this.hips, hipsPitch, 0, hipsRoll);
      this.pose(this.chest, lerp(0.04, -0.25, jolt) * (1 - drop) + 0.12 * drop + breath * 0.012, 0.18 * drop, 0.15 * drop);
      this.pose(this.head, lerp(0, -0.3, jolt) * (1 - drop) + 0.22 * drop, -0.35 * drop, 0.28 * drop);
      for (const { side, arm, elbow, wrist, thigh, knee, ankle } of this.limbs) {
        const isRight = side < 0;
        this.pose(thigh, lerp(0, isRight ? -0.32 : 0.12, drop), 0, side * 0.12 * drop, 'ZXY');
        this.pose(knee, lerp(0.05, isRight ? 0.68 : 0.28, drop));
        this.pose(ankle, 0.18 * drop, -side * 0.26, 0);
        // Arms fly up on shockwave jolt, then splay limp on ground
        const flail = jolt * (1 - drop * 0.5);
        this.pose(arm, lerp(0.06, -0.85, flail) + 0.35 * drop, 0, -side * lerp(1.32, 0.72, jolt));
        this.pose(elbow, 0.55, -side * lerp(0.22, 0.85, flail), 0, 'YXZ');
        this.pose(wrist, 0.78, 0, 0, 'YZX');
      }
      return;
    }
  }

  /**
   * Waking up in bed, all in rig space so the root never slides: the root stands on the floor at the
   * bed's edge facing away from it (+Z), and the body starts lying along the mattress behind it.
   * 0-0.14 asleep, stirs and stretches · 0.14-0.44 sits up and swings the legs over the edge ·
   * 0.44-0.6 sits, rubs an eye · 0.6-0.86 leans forward, hands on knees, pushes up · 0.86-1 settles.
   * Bind units (hero is 1 unit tall): mattress top 0.35, bed centre 0.55 behind the root.
   */
  private bedRise(t: number, breath: number) {
    const stretch = Math.sin(Math.PI * smoothstep(t, 0.02, 0.14));
    const sit = smoothstep(t, 0.14, 0.44);
    const seated = smoothstep(t, 0.44, 0.6);
    const rub = Math.sin(Math.PI * smoothstep(t, 0.45, 0.6));
    const lean = Math.sin(Math.PI * smoothstep(t, 0.58, 0.82));
    const rise = smoothstep(t, 0.66, 0.88);
    const settle = smoothstep(t, 0.84, 1);

    // Pelvis: lying on the mattress -> seated on its edge -> standing over the feet
    const seatY = 0.345, seatZ = -0.21;
    const hy = lerp(lerp(0.41, seatY, sit), 0.47, rise) - lean * 0.02 * (1 - rise) - Math.sin(Math.PI * rise) * 0.015;
    const hz = lerp(lerp(-0.55, seatZ, sit), -0.01, smoothstep(t, 0.6, 0.86));
    this.hips.position.set(lerp(-0.03, 0, sit), hy, hz);
    // Lying = turned a quarter towards the pillow (yaw) and on its back (pitch), unwound while sitting up
    const yaw = (Math.PI / 2) * (1 - smoothstep(t, 0.16, 0.46));
    const back = (-Math.PI / 2) * (1 - smoothstep(t, 0.14, 0.4));
    this.pose(this.hips, back + 0.08 * Math.sin(Math.PI * sit) - 0.05 * Math.sin(Math.PI * rise), yaw, 0, 'YXZ');
    const sleepBreath = breath * 0.025 * (1 - sit);
    this.pose(this.chest, 0.05 + sleepBreath + 0.22 * Math.sin(Math.PI * sit) + 0.08 * seated * (1 - rise)
      + lean * 0.55 - stretch * 0.12 - 0.04 * settle * Math.sin(Math.PI * settle), 0, 0);
    this.pose(this.head, lerp(0.16, 0, sit) + 0.18 * seated * (1 - rise) - lean * 0.3 + rub * 0.12,
      Math.sin(this.time * 0.6) * 0.05 * (1 - sit) + rub * 0.12 - 0.15 * Math.sin(Math.PI * settle), 0);

    // Thigh angle that keeps the feet on the floor while seated, then straightens to stand
    const legsOut = smoothstep(t, 0.18, 0.44);
    const thigh = lerp(0, -1.17, legsOut) * (1 - rise) - lean * 0.18 * (1 - rise);
    const knee = lerp(0.06, 1.17, legsOut) * (1 - rise) + lean * 0.12 * (1 - rise);
    for (const { side, arm, elbow, wrist, thigh: th, knee: kn, ankle } of this.limbs) {
      const right = side < 0;
      this.pose(th, thigh + (right ? 0.04 : -0.04) * (1 - sit), 0, side * lerp(0.04, 0.09, seated) * (1 - rise), 'ZXY');
      this.pose(kn, knee);
      this.pose(ankle, -(thigh + knee) * 0.9 + 0.12 * (1 - legsOut), -side * 0.2, 0);
      // Arms: at rest on the quilt, stretch overhead, push on the mattress, rub an eye, hands on knees
      const push = Math.sin(Math.PI * smoothstep(t, 0.16, 0.44));
      const eye = right ? rub : 0;
      const knees = lean * (1 - rise * 0.6);
      const pitch = 0.08 - stretch * 0.3 - push * 0.35 - eye * 1.6 - knees * 0.55 + settle * 0.04;
      const down = 1.32 - stretch * 2.2 - push * 0.2 - eye * 0.35 - knees * 0.15;
      this.pose(arm, pitch, -side * eye * 0.45, -side * down);
      this.pose(elbow, 0.55 - eye * 0.2, -side * (0.25 + stretch * -0.15 + push * 0.4 + eye * 2.1 + knees * 0.35), 0, 'YXZ');
      this.pose(wrist, 0.8 - eye * 0.5, 0, 0, 'YZX');
    }
  }

  private blend(bone: T.Bone, weight: number, x: number, y: number, z: number, order: T.EulerOrder = 'XYZ') {
    this.offset.setFromEuler(this.angles.set(x, y, z, order)).premultiply(this.rest.get(bone)!);
    bone.quaternion.slerp(this.offset, weight);
  }

  stroll(speed: number, dt: number) {
    const mom = this.model === 'npc_mother';
    const run = smoothstep(speed, 2.6, 5);
    // One full cycle (two steps) covers this much ground.
    this.cycle = (this.cycle + speed * Math.max(0, dt) / lerp(1.5, 2.9, run)) % 1;
    // The long skirt takes a shorter stride so the cloth does not stretch.
    const reach = lerp(0.46, 0.72, run) * (mom ? 0.6 : 1);
    let height = 0;
    for (const leg of this.limbs) {
      const p = tau * this.cycle + (leg.side > 0 ? Math.PI : 0);
      const thigh = -reach * Math.sin(p) - run * 0.12;
      // The knee folds only while the foot swings forward.
      const knee = 0.06 + Math.max(0, Math.cos(p)) * lerp(0.85, 1.45, run) * (mom ? 0.55 : 1) + run * 0.2;
      this.pose(leg.thigh, thigh);
      this.pose(leg.knee, knee);
      this.pose(leg.ankle, -thigh - knee);
      height = Math.max(height, 0.205 * (Math.cos(thigh) + Math.cos(thigh + knee)));
    }
    // Hips follow the longer (supporting) leg, so that foot always rests on the ground.
    this.hipComp = 0;
    this.hips.position.set(0, 0.06 + height, -0.01);
    const swing = Math.sin(tau * this.cycle);
    this.pose(this.hips, 0, -0.07 * swing, 0);
    this.pose(this.chest, lerp(0.05, 0.22, run), 0.15 * swing, 0);
    this.pose(this.head, -lerp(0.04, 0.16, run), -0.08 * swing, 0);
    const rest = mom ? 0.37 : 0.74;
    for (const { side, arm, elbow, wrist } of this.limbs) {
      // Arms swing opposite to the leg on the same side.
      const s = Math.sin(tau * this.cycle + (side > 0 ? Math.PI : 0));
      this.pose(arm, s * lerp(0.55, 0.9, run), 0, -side * rest);
      this.pose(elbow, 0.12, -side * (lerp(0.3, 1.15, run) + 0.3 * Math.max(0, -s)), 0, 'YXZ');
      this.pose(wrist, 0);
    }
  }

  social(state: string, t: number, gaze: number) {
    const mom = this.model === 'npc_mother';
    const talk = state === 'talk' ? 1 : 0;
    const guard = state === 'sparring' ? 1 : 0;
    const sway = Math.sin(t * 1.65);
    const breath = Math.sin(t * 2.4);
    const calm = 1 - guard;
    this.hipComp = 0;
    this.hips.position.set(0, 0.47, -0.01);
    this.pose(this.hips, 0, 0, 0);
    for (const l of this.limbs) {
      this.pose(l.thigh, 0, 0, 0);
      this.pose(l.knee, 0);
      this.pose(l.ankle, 0);
    }
    this.pose(this.chest, 0.03 * breath + 0.14 * guard, -0.32 * guard + calm * 0.07 * Math.sin(t * 0.7), sway * 0.045);
    this.pose(this.head, 0.04 * breath + talk * 0.07 * Math.sin(t * 4),
      gaze + guard * 0.24 + calm * 0.14 * Math.sin(t * 0.53 + (mom ? 2 : 0)), -0.04 * sway);
    for (const { arm, elbow, wrist, side } of this.limbs) {
      const wave = state === 'wave' && side > 0;
      // One hand talks; the other stays down (two alternating hands read as a weighing-scales pose).
      const gesture = side > 0 ? talk * (0.45 + 0.2 * Math.sin(t * 2.2)) : 0;
      const rest = mom ? 0.37 : 0.74;
      this.pose(arm, -0.06 + 0.04 * breath - gesture * 0.42 - guard * 0.82,
        side * 0.06, wave ? 0.98 : -side * (rest - 0.16 * gesture - 0.19 * guard));
      this.pose(elbow, 0.12, -side * (0.16 + gesture * 0.46 + guard * 0.78),
        wave ? 1.26 + 0.24 * Math.sin(t * 7) : 0, 'YXZ');
      this.pose(wrist, 0, -side * gesture * 0.22, wave ? 0.4 * Math.sin(t * 7 - 0.45) : 0);
    }
  }

  /** Seated at the supper table. weight 0..1 blends from standing; `eat` moves a spoon hand. */
  sit(weight: number, t: number, eat: number) {
    if (weight <= 0.001) return;
    const w = Math.min(1, weight);
    this.hips.position.y = lerp(this.hips.position.y, 0.325, w);
    const bite = eat * smoothstep(Math.sin(t * 1.5), 0.1, 0.9);
    this.blend(this.chest, w, 0.1 + bite * 0.06, 0, 0);
    this.blend(this.head, w, 0.06 + bite * 0.1, 0.12 * Math.sin(t * 0.6), 0);
    const rest = this.model === 'npc_mother' ? 0.37 : 0.74;
    for (const l of this.limbs) {
      const s = l.side;
      const lift = s < 0 ? bite : 0;
      this.blend(l.thigh, w, -1.4, 0, s * 0.04);
      this.blend(l.knee, w, 1.5, 0, 0);
      this.blend(l.ankle, w, -0.1, 0, 0);
      this.blend(l.arm, w, -0.45 - lift * 0.35, 0, -s * rest);
      this.blend(l.elbow, w, 0, -s * (1.05 + lift * 0.85), 0, 'YXZ');
      this.blend(l.wrist, w, 0, 0, 0);
    }
  }

  /** Father's sparring swing with the right (club) arm: raise 0..1 winds up, swing 0..1 chops down. */
  clubStrike(raise: number, swing: number) {
    if (raise <= 0.001) return;
    const right = this.limbs[0];
    this.blend(this.chest, raise, lerp(-0.14, 0.34, swing), lerp(-0.4, 0.34, swing), 0);
    this.blend(this.head, raise, 0, lerp(0.3, -0.2, swing), 0);
    this.blend(right.arm, raise, lerp(-2.5, -0.55, swing), 0, 0.85, 'YXZ');
    this.blend(right.elbow, raise, 0, lerp(1.25, 0.15, swing), 0, 'YXZ');
    this.blend(right.wrist, raise, lerp(0.5, -0.2, swing), 0, 0);
    // Free arm points at the target on the wind-up, then pulls back to drive the chop.
    const left = this.limbs[1];
    this.blend(left.arm, raise, lerp(-0.9, 0.35, swing), 0, -0.6);
    this.blend(left.elbow, raise, 0, -lerp(0.25, 1.1, swing), 0, 'YXZ');
    this.blend(left.wrist, raise, 0, 0, 0);
    // Staggered stance: the front (left) foot steps in and takes the weight.
    this.hips.position.y -= raise * lerp(0.012, 0.045, swing);
    this.blend(left.thigh, raise, lerp(-0.22, -0.55, swing), 0, 0);
    this.blend(left.knee, raise, lerp(0.22, 0.65, swing), 0, 0);
    this.blend(left.ankle, raise, lerp(0, -0.1, swing), 0, 0);
    this.blend(right.thigh, raise, lerp(0.12, 0.3, swing), 0, 0);
    this.blend(right.knee, raise, lerp(0.3, 0.2, swing), 0, 0);
    this.blend(right.ankle, raise, lerp(-0.42, -0.5, swing), 0, 0);
  }

  reaction(state: string, t: number) {
    const weight = Math.sin(Math.PI * t);
    if (state === 'hit') {
      this.blend(this.chest, weight, -0.46, -0.26, 0.15);
      this.blend(this.head, weight, 0.38, 0.25, 0);
    } else if (state === 'dodge' || state === 'death' || state === 'land') {
      const dodge = state === 'dodge';
      this.blend(this.chest, weight, 0.65, dodge ? 0.65 : 0, dodge ? -0.46 : 0);
      this.hips.position.y -= weight * 0.102;
      for (const leg of this.limbs) {
        this.blend(leg.thigh, weight, -0.74, 0, 0);
        this.blend(leg.knee, weight, 1.48, 0, 0);
        this.blend(leg.ankle, weight, -0.74, -0.32 * leg.side, 0);
      }
    }
  }
}
