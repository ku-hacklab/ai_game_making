import * as THREE from 'three';
import type { AnimPose } from './ProceduralAnimator';

const { smoothstep, damp } = THREE.MathUtils;
type Part = 'wing' | 'arm' | 'leg' | 'neck' | 'head' | 'tail';
interface Joint { part: Part; side: number; front: boolean; at: [number, number, number]; parentIdx?: number }
type Weigh = (x: number, y: number, z: number) => [number, number] | [number, number, number, number];

/**
 * Limb layer for the four static Tripo bosses. Adds a small skeleton on clearly separated
 * extremities only (wings, scythe arms, legs, head, tail) and leaves the torso rigid, so the
 * ProceduralAnimator body motion (bob, lean, lunge) keeps working underneath.
 * Joint coordinates are in the raw GLB space (feet at y=0, facing +Z).
 */
const layouts: Record<string, { joints: Joint[]; weigh: Weigh }> = {
  boss_frostfang: {
    joints: [
      { part: 'leg', side: -1, front: true, at: [-0.13, 0.2, 0.22] }, { part: 'leg', side: 1, front: true, at: [0.13, 0.2, 0.22] },
      { part: 'leg', side: -1, front: false, at: [-0.13, 0.2, -0.12] }, { part: 'leg', side: 1, front: false, at: [0.13, 0.2, -0.12] },
      { part: 'head', side: 0, front: true, at: [0, 0.4, 0.3] }, { part: 'tail', side: 0, front: false, at: [0, 0.22, -0.26] },
    ],
    weigh: (x, y, z) => {
      const leg = (1 - smoothstep(y, 0.12, 0.22)) * smoothstep(Math.abs(x), 0.04, 0.09);
      if (leg > 0.01) return [(x < 0 ? 1 : 2) + (z > 0.05 ? 0 : 2), leg];
      if (z > 0.28) return [5, smoothstep(z, 0.28, 0.38) * smoothstep(y, 0.22, 0.3)];
      if (z < -0.24) return [6, smoothstep(-z, 0.24, 0.34)];
      return [0, 0];
    },
  },
  boss_phoenix: {
    joints: [
      { part: 'wing', side: -1, front: true, at: [-0.15, 0.55, 0] }, { part: 'wing', side: 1, front: true, at: [0.15, 0.55, 0] },
      { part: 'head', side: 0, front: true, at: [0, 0.6, 0.1] }, { part: 'tail', side: 0, front: false, at: [0, 0.35, -0.05] },
    ],
    weigh: (x, y, z) => {
      const wing = smoothstep(Math.abs(x), 0.12, 0.25);
      if (wing > 0.01) return [x < 0 ? 1 : 2, wing];
      if (z > 0.08 && y > 0.55) return [3, smoothstep(z, 0.08, 0.16) * smoothstep(y, 0.55, 0.62)];
      if (z < -0.02 && y < 0.4) return [4, smoothstep(-z, 0.02, 0.12) * (1 - smoothstep(y, 0.3, 0.4))];
      return [0, 0];
    },
  },
  boss_ignis_rex: {
    // 9-bone articulated dragon skeleton matched to boss_ignis_rex.glb bounds (x:±0.5, y:0..0.76, z:±0.34):
    // 1:wing.R, 2:wing.L, 3:neck, 4:head (child of neck), 5:arm.R, 6:arm.L, 7:leg.R, 8:leg.L, 9:tail
    joints: [
      { part: 'wing', side: -1, front: true, at: [-0.17, 0.46, 0.02] },
      { part: 'wing', side: 1, front: true, at: [0.17, 0.46, 0.02] },
      { part: 'neck', side: 0, front: true, at: [0, 0.40, 0.13] },
      { part: 'head', side: 0, front: true, at: [0, 0.56, 0.22], parentIdx: 2 },
      { part: 'arm', side: -1, front: true, at: [-0.14, 0.28, 0.18] },
      { part: 'arm', side: 1, front: true, at: [0.14, 0.28, 0.18] },
      { part: 'leg', side: -1, front: false, at: [-0.12, 0.22, -0.02] },
      { part: 'leg', side: 1, front: false, at: [0.12, 0.22, -0.02] },
      { part: 'tail', side: 0, front: false, at: [0, 0.16, -0.13] },
    ],
    weigh: (x, y, z) => {
      const ax = Math.abs(x);
      // 1. Wings (upper-outer span)
      const wing = smoothstep(ax, 0.16, 0.27) * smoothstep(y, 0.28, 0.42);
      if (wing > 0.02) return [x < 0 ? 1 : 2, wing];
      // 2. Neck & Head (smooth hierarchical split so neck curves & head tilts cleanly)
      const neckZone = smoothstep(z, 0.11, 0.19) * smoothstep(y, 0.36, 0.46) * (1 - smoothstep(ax, 0.14, 0.24));
      if (neckZone > 0.02) {
        const headFrac = smoothstep(y, 0.52, 0.62) * 0.7 + smoothstep(z, 0.21, 0.28) * 0.3;
        const headW = neckZone * Math.min(1, headFrac);
        const neckW = neckZone - headW;
        return [3, neckW, 4, headW];
      }
      // 3. Front Forearms / Claws (lower-front left & right)
      const arm = (1 - smoothstep(y, 0.24, 0.36)) * smoothstep(z, 0.10, 0.17) * smoothstep(ax, 0.03, 0.09);
      if (arm > 0.02) return [x < 0 ? 5 : 6, arm];
      // 4. Hind Legs (lower-mid left & right)
      const leg = (1 - smoothstep(y, 0.16, 0.27)) * (1 - smoothstep(z, 0.08, 0.13)) * smoothstep(z, -0.14, -0.08);
      if (leg > 0.02) return [x < 0 ? 7 : 8, leg];
      // 5. Tail (posterior behind hind legs)
      const tail = smoothstep(-z, 0.11, 0.22);
      if (tail > 0.02) return [9, tail];
      return [0, 0];
    },
  },
  boss_mantis: {
    joints: [
      { part: 'arm', side: -1, front: true, at: [-0.2, 0.6, 0] }, { part: 'arm', side: 1, front: true, at: [0.2, 0.6, 0] },
      { part: 'leg', side: -1, front: true, at: [-0.25, 0.3, 0] }, { part: 'leg', side: 1, front: false, at: [0.25, 0.3, 0] },
    ],
    weigh: (x, y) => {
      const ax = Math.abs(x);
      const arm = smoothstep(ax, 0.18, 0.28) * smoothstep(y, 0.32, 0.42);
      if (arm > 0.01) return [x < 0 ? 1 : 2, arm];
      const leg = smoothstep(ax, 0.2, 0.3) * (1 - smoothstep(y, 0.25, 0.35));
      if (leg > 0.01) return [x < 0 ? 3 : 4, leg];
      return [0, 0];
    },
  },
};

export class BossRig {
  private readonly bones: THREE.Bone[] = [];
  private readonly joints: Joint[];
  private flap = 0;
  private stride = 0;
  private prevBeat = 0;
  /** Per-instance dragon vertex-skinning uniforms (Ignis Rex only). */
  readonly dragon: { uFlap: { value: number }; uAmp: { value: number }; uTime: { value: number };
    uRage: { value: number }; uTurn: { value: number }; uDeathAgony: { value: number };
    uJawOpen: { value: number }; uCoreOverload: { value: number }; uDissolve: { value: number } } | null = null;
  /** Outro overrides (0..1): death throes, jaw/neck pull-back inhale, chest overload, golden disintegration. */
  setOutro(agony: number, jaw: number, core: number, dissolve: number): void {
    const d = this.dragon;
    if (!d) return;
    d.uDeathAgony.value = agony;
    d.uJawOpen.value = jaw;
    d.uCoreOverload.value = core;
    d.uDissolve.value = dissolve;
  }

  /** Resets all shader outro/dissolve uniforms and bone rotations so a respawned boss is 100% visible & upright. */
  reset(): void {
    this.setOutro(0, 0, 0, 0);
    if (this.dragon) {
      this.dragon.uRage.value = 0;
      this.dragon.uTurn.value = 0;
      this.dragon.uAmp.value = 0.24;
    }
    for (let i = 1; i < this.bones.length; i++) {
      this.bones[i].rotation.set(0, 0, 0);
    }
  }
  /** Fired once per wing downstroke (air-thump audio / dust). */
  onDownstroke?: () => void;

  /** Returns null when the model has no layout or is already skinned. */
  private mouthBone = -1;
  private mouthRel: THREE.Vector3 | null = null;
  /** World position of the jaw tip (follows the head bone). Returns false if the rig has no head. */
  mouthWorld(out: THREE.Vector3): boolean {
    if (!this.mouthRel || this.mouthBone < 0) return false;
    const bone = this.bones[this.mouthBone];
    bone.updateWorldMatrix(true, false);
    out.copy(this.mouthRel);
    bone.localToWorld(out);
    return Number.isFinite(out.x + out.y + out.z);
  }

  static attach(key: string, model: THREE.Object3D): BossRig | null {
    const layout = layouts[key];
    let mesh: THREE.Mesh | null = null;
    model.traverse((o) => { if (!mesh && o instanceof THREE.Mesh && !(o instanceof THREE.SkinnedMesh)) mesh = o; });
    if (!layout || !mesh) return null;
    return new BossRig(layout, mesh, key);
  }

  private constructor(layout: { joints: Joint[]; weigh: Weigh }, source: THREE.Mesh, key: string) {
    this.joints = layout.joints;
    const root = new THREE.Bone();
    this.bones.push(root);
    for (let i = 0; i < layout.joints.length; i++) {
      const j = layout.joints[i];
      const b = new THREE.Bone();
      if (j.parentIdx !== undefined) {
        const pJoint = layout.joints[j.parentIdx];
        b.position.set(j.at[0] - pJoint.at[0], j.at[1] - pJoint.at[1], j.at[2] - pJoint.at[2]);
        this.bones[j.parentIdx + 1].add(b);
      } else {
        b.position.set(...j.at);
        root.add(b);
      }
      this.bones.push(b);
    }
    // Per-instance geometry: the bosses are unique, and story props may share the template.
    const geo = source.geometry.clone();
    const pos = geo.attributes.position;
    const ids = new Uint16Array(pos.count * 4), weights = new Float32Array(pos.count * 4);
    for (let i = 0; i < pos.count; i++) {
      const res = layout.weigh(pos.getX(i), pos.getY(i), pos.getZ(i));
      if (res.length === 4) {
        const [j1, w1, j2, w2] = res;
        const rootW = Math.max(0, 1 - w1 - w2);
        ids[i * 4] = 0;
        ids[i * 4 + 1] = j1;
        ids[i * 4 + 2] = j2;
        weights[i * 4] = rootW;
        weights[i * 4 + 1] = w1;
        weights[i * 4 + 2] = w2;
      } else {
        const [joint, w] = res;
        ids[i * 4 + 1] = joint;
        weights[i * 4] = 1 - w;
        weights[i * 4 + 1] = w;
      }
    }
    // Mouth = centroid of the front-most head vertices, kept relative to the head bone
    const headIdx = layout.joints.findIndex((j) => j.part === 'head');
    if (headIdx >= 0) {
      let maxZ = -Infinity;
      for (let i = 0; i < pos.count; i++) if (pos.getY(i) > layout.joints[headIdx].at[1] - 0.15) maxZ = Math.max(maxZ, pos.getZ(i));
      const c = new THREE.Vector3();
      let n = 0;
      for (let i = 0; i < pos.count; i++) {
        if (pos.getZ(i) > maxZ - 0.03 && pos.getY(i) > layout.joints[headIdx].at[1] - 0.15) { c.x += pos.getX(i); c.y += pos.getY(i); c.z += pos.getZ(i); n++; }
      }
      if (n > 0) {
        c.multiplyScalar(1 / n);
        this.mouthBone = headIdx + 1;
        this.mouthRel = c.sub(new THREE.Vector3(...layout.joints[headIdx].at));
      }
    }
    geo.setAttribute('skinIndex', new THREE.BufferAttribute(ids, 4));
    geo.setAttribute('skinWeight', new THREE.BufferAttribute(weights, 4));
    let material = source.material;
    if (key === 'boss_ignis_rex' && !Array.isArray(material)) {
      material = material.clone();
      (this as { dragon: BossRig['dragon'] }).dragon = injectDragonShader(material);
    }
    const skin = new THREE.SkinnedMesh(geo, material);
    skin.position.copy(source.position);
    skin.quaternion.copy(source.quaternion);
    skin.scale.copy(source.scale);
    skin.castShadow = source.castShadow;
    skin.receiveShadow = source.receiveShadow;
    skin.frustumCulled = false;
    const parent = source.parent!;
    parent.add(skin);
    parent.remove(source);
    skin.add(root);
    skin.updateWorldMatrix(true, true);
    skin.bind(new THREE.Skeleton(this.bones));
  }

  /**
   * Scripted flight (story flyovers). `phase` is the wingbeat angle (sin > 0 = downstroke),
   * `amp` 0 (glide, wings spread) to 1 (full beat). Head and tail follow with a lag and lean into `turn`.
   */
  flight(phase: number, amp: number, turn: number, tilt = 0): void {
    // The sculpt stands upright; when the body is tilted forward by `tilt`, the wings must still
    // beat around the direction of travel and sweep around world up.
    const forward = new THREE.Vector3(0, Math.sin(tilt), Math.cos(tilt));
    const up = new THREE.Vector3(0, Math.cos(tilt), -Math.sin(tilt));
    const sweep = new THREE.Quaternion();
    // Wing height: top at phase 0, pulled down while sin > 0. The skew makes the power stroke
    // quicker than the recovery, which reads as weight.
    const warped = phase - 0.35 * Math.sin(phase);
    const beat = Math.cos(warped), power = Math.sin(warped);
    this.driveDragon(phase, amp, turn, 0);
    if (this.dragon) this.dragon.uFlap.value = warped + Math.PI / 2; // shader wave is sine-based
    for (let i = 0; i < this.joints.length; i++) {
      const j = this.joints[i], b = this.bones[i + 1], side = j.side;
      switch (j.part) {
        case 'wing':
          // Wings sweep forward a little on the downstroke, fold back on the upstroke.
          b.quaternion.setFromAxisAngle(forward, side * (0.12 + 0.7 * beat * amp + 0.06 * (1 - amp)))
            .multiply(sweep.setFromAxisAngle(up, side * (-0.26 * power * amp + 0.04)));
          break;
        case 'neck':
          b.rotation.set(-0.06 * Math.sin(phase - 0.6) * amp + 0.08 - tilt * 0.25, turn * 0.35, -turn * 0.08);
          break;
        case 'head':
          b.rotation.set(-0.08 * Math.sin(phase - 1.0) * amp + 0.04 - tilt * 0.3, turn * 0.35, -turn * 0.12);
          break;
        case 'arm':
          // Forearms tuck sleekly back under the chest during flight
          b.rotation.set(0.55 + 0.08 * beat * amp, 0, side * -0.18);
          break;
        case 'leg':
          // Hind legs trail gracefully backward during flight
          b.rotation.set(0.48 + 0.06 * Math.sin(phase - 1.2) * amp, 0, side * -0.1);
          break;
        case 'tail':
          b.rotation.set(0.1 * Math.sin(phase - 1.8) * amp, -turn * 0.6 + 0.12 * Math.sin(phase * 0.5 - 2.4), 0);
          break;
        default:
          break;
      }
    }
  }

  pose(pose: AnimPose, t: number, dt: number, speed: number): void {
    if (!Number.isFinite(dt) || dt < 0) dt = 0;
    if (!Number.isFinite(t) || t < 0) t = 0;
    if (!Number.isFinite(speed) || speed < 0) speed = 0;
    const moving = pose === 'walk' || pose === 'run' || speed > 0.6;
    const airborne = pose === 'fly' || pose === 'hover';
    const wind = pose === 'windup' ? smoothstep(t, 0, 0.45) : 0;
    const castPrep = pose === 'cast_prep' ? smoothstep(t, 0, 0.55) : 0;
    const castRel = pose === 'cast_release' ? Math.sin(Math.PI * Math.min(1, t / 0.75)) : 0;
    const heavy = pose === 'heavy_attack' ? Math.sin(Math.PI * Math.min(1, t / 0.58)) : 0;
    const strike = pose === 'lunge' || pose.startsWith('attack') ? Math.sin(Math.PI * Math.min(1, t / 0.55)) : 0;
    const recover = pose === 'recover' ? 1 - smoothstep(t, 0, 0.7) : 0;
    const stagger = pose === 'stagger' ? Math.sin(Math.PI * Math.min(1, t / 0.6)) : 0;
    const dead = pose === 'dead' ? smoothstep(t, 0, 0.8) : 0;
    const isClaw = pose === 'attack1';
    const isTailWhip = pose === 'attack2';
    const swing = isTailWhip ? -1 : 1;

    const flapRate = airborne ? 6.4 : castPrep > 0.1 || castRel > 0.1 ? 5.2 : moving ? 3.8 : 2.1;
    this.flap += dt * flapRate * (1 - dead);
    this.stride += dt * (moving ? 2.4 + Math.min(speed, 12) * 0.75 : 1.15);
    const f = Math.sin(this.flap);
    const fCos = Math.cos(this.flap);
    const s = Math.sin(this.stride);
    const sCos = Math.cos(this.stride);

    const wingAmp = airborne ? 1.0 : castPrep > 0.1 || castRel > 0.1 ? 0.72 : moving ? 0.42 : 0.24;
    const rage = Math.max(wind, castPrep, castRel * 0.9, heavy * 0.85, strike * 0.65);
    this.driveDragon(this.flap, wingAmp, isTailWhip ? strike * 0.8 : 0, rage);
    if (this.dragon && (castPrep > 0.05 || castRel > 0.05)) {
      this.dragon.uJawOpen.value = damp(this.dragon.uJawOpen.value, Math.max(castPrep * 0.85, castRel * 0.95), 8, dt);
    } else if (this.dragon && dead < 0.05) {
      this.dragon.uJawOpen.value = damp(this.dragon.uJawOpen.value, wind * 0.35, 6, dt);
    }

    const k = dt > 0 ? (strike > 0.05 || heavy > 0.05 ? 16 : 9) : 60;
    for (let i = 0; i < this.joints.length; i++) {
      const j = this.joints[i], b = this.bones[i + 1], side = j.side;
      let rx = 0, ry = 0, rz = 0;
      switch (j.part) {
        case 'wing': {
          const baseBeat = (airborne ? 0.62 : moving ? 0.28 : 0.18) * f;
          const flareBack = -(wind * 0.65 + castPrep * 0.85);
          const slamSpread = strike * 0.42 + heavy * 0.68 + castRel * 0.55;
          const asymClaw = isClaw ? (side < 0 ? -0.35 : 0.25) * strike : 0;
          ry = side * (0.24 * fCos - strike * 0.42 - castPrep * 0.38 + castRel * 0.28 + asymClaw);
          rz = side * (baseBeat + flareBack + slamSpread + dead * 0.95 + stagger * 0.45 + recover * 0.18);
          rx = heavy * 0.25 - castPrep * 0.16;
          break;
        }
        case 'arm': {
          // Forelimbs: quadruped diagonal walk/run, aerodynamic tuck in flight, brutal claw slash / slam in combat!
          const diag = side < 0 ? 1 : -1;
          const walkSwing = moving && !airborne ? 0.48 * diag * s : 0.05 * f;
          const flightTuck = airborne ? 0.62 + 0.08 * f : 0;
          const clawSlash = isClaw && side < 0 ? -0.95 * wind + 1.35 * strike : 0;
          const slamArm = heavy ? -0.85 * Math.max(0, 0.5 - t) + 1.15 * heavy : 0;
          const roarRaise = -(wind * 0.65 + castPrep * 0.82) + castRel * 0.55;
          rx = walkSwing + flightTuck + clawSlash + slamArm + roarRaise + stagger * 0.35 + recover * 0.15;
          ry = side * (0.14 * s + (isClaw && side < 0 ? strike * 0.72 : 0) + castRel * 0.28);
          rz = side * (0.1 * f - wind * 0.35 - castPrep * 0.42 + (isClaw ? strike * 0.55 : 0) + dead * 0.75 + stagger * 0.4);
          break;
        }
        case 'leg': {
          // Hind legs: counter-phase diagonal stride on ground, trailing in flight, planted firmly on windup/roar!
          const phase = (side < 0) === j.front ? 1 : -1;
          const walkLeg = moving && !airborne ? 0.52 * phase * s : 0.04 * phase * f;
          const flightTrail = airborne ? 0.52 + 0.07 * Math.sin(this.flap - 1.1) : 0;
          const brace = -(wind * 0.22 + castPrep * 0.26) + heavy * 0.28;
          rx = walkLeg + flightTrail + brace + recover * 0.12;
          ry = isTailWhip ? -strike * 0.32 : 0;
          rz = side * (dead * 0.5 + stagger * 0.24 - castPrep * 0.1);
          break;
        }
        case 'neck': {
          // Articulated neck: curves back on inhale/windup, lunges forward on breath/bite/slam, bobs with gait!
          const breathBob = 0.07 * f + (moving ? 0.09 * sCos : 0);
          const pullBack = -(wind * 0.36 + castPrep * 0.52);
          const thrustFwd = strike * 0.34 + heavy * 0.48 + castRel * 0.38;
          rx = breathBob + pullBack + thrustFwd + stagger * 0.32 + recover * 0.24 + dead * 0.45;
          ry = (moving ? 0.14 * s : 0.1 * Math.sin(this.flap * 0.5)) + (isClaw ? -strike * 0.28 : 0) + (isTailWhip ? strike * 0.4 : 0);
          rz = (isClaw ? strike * 0.15 : 0) + stagger * 0.18 * Math.sin(t * 18);
          break;
        }
        case 'head': {
          // Head child bone: tracks targets, tilts up to roar, snaps down on claw/dive, sweeps on breath!
          const idleScan = 0.12 * Math.sin(this.flap * 0.42);
          const breathSweep = castRel > 0.05 ? Math.sin(t * 5.2) * 0.34 * castRel : 0;
          rx = 0.06 * f - wind * 0.28 - castPrep * 0.35 + strike * 0.32 + heavy * 0.38 + castRel * 0.22 + stagger * 0.25 + dead * 0.42;
          ry = (moving ? 0.1 * s : idleScan) + breathSweep + (isClaw ? strike * 0.25 * swing : 0);
          rz = (isClaw ? -strike * 0.2 : 0) + (castRel > 0.05 ? Math.cos(t * 5.2) * 0.12 * castRel : 0);
          break;
        }
        case 'tail': {
          // Heavy tail: counter-balances stride, whips hard across on TAIL attack, undulates in flight!
          const swayYaw = (airborne ? 0.28 : moving ? 0.42 : 0.22) * s;
          const tailWhipYaw = isTailWhip ? Math.sin(Math.min(1, t / 0.55) * Math.PI * 1.4) * 1.35 : -strike * 0.28;
          rx = -0.09 * f + (isTailWhip ? 0.24 * strike : 0) - castPrep * 0.15 + dead * 0.25;
          ry = swayYaw + tailWhipYaw + (isClaw ? strike * 0.35 : 0);
          rz = isTailWhip ? strike * 0.22 : 0;
          break;
        }
      }
      if (Number.isFinite(rx)) b.rotation.x = damp(b.rotation.x, rx, k, dt);
      if (Number.isFinite(ry)) b.rotation.y = damp(b.rotation.y, ry, k, dt);
      if (Number.isFinite(rz)) b.rotation.z = damp(b.rotation.z, rz, k, dt);
    }
  }

  private driveDragon(phase: number, amp: number, turn: number, rage: number): void {
    const beat = Math.sin(phase);
    if (this.prevBeat <= 0 && beat > 0 && amp > 0.6) this.onDownstroke?.();
    this.prevBeat = beat;
    const d = this.dragon;
    if (!d) return;
    d.uFlap.value = phase;
    d.uAmp.value += (amp - d.uAmp.value) * 0.1;
    d.uTime.value = performance.now() * 0.001;
    d.uTurn.value += (turn - d.uTurn.value) * 0.1;
    d.uRage.value += (rage - d.uRage.value) * 0.15;
  }
}

/**
 * Dragon vertex-skinning layer on top of the 4-bone BossRig: travelling wing wave with
 * shoulder->wingtip phase lag (power downstroke, folded upstroke), S-wave spine undulation
 * whipping the tail and swaying the neck into turns, plus flickering magma fissures that
 * widen and blaze during windups/roars. Coordinates are raw GLB space (facing +Z, ~1 unit).
 */
function injectDragonShader(mat: THREE.Material): NonNullable<BossRig['dragon']> {
  const u = { uFlap: { value: 0 }, uAmp: { value: 0 }, uTime: { value: 0 }, uRage: { value: 0 }, uTurn: { value: 0 },
    uDeathAgony: { value: 0 }, uJawOpen: { value: 0 }, uCoreOverload: { value: 0 }, uDissolve: { value: 0 } };
  mat.customProgramCacheKey = () => 'ignis-dragon-skin';
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, u);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        uniform float uFlap; uniform float uAmp; uniform float uTime; uniform float uRage; uniform float uTurn;
        uniform float uDeathAgony; uniform float uJawOpen;
        varying vec3 vDragonLocal;`)
      .replace('#include <skinning_vertex>', `#include <skinning_vertex>
        {
          vDragonLocal = position;
          float ax = abs(position.x);
          float wingW = smoothstep(0.17, 0.34, ax) * smoothstep(0.33, 0.45, position.y);
          float span = max(0.0, ax - 0.17);
          // Tip lags the shoulder: extra bend = wave(at span) - wave(at shoulder)
          float lagWave = sin(uFlap - span * 3.0) - sin(uFlap);
          transformed.y += wingW * span * lagWave * 0.3 * uAmp;
          transformed.z -= wingW * span * span * cos(uFlap - span * 3.0) * 0.3 * uAmp;
          // Travelling S-wave along the spine: tail whips, neck sways and leans into turns
          float tailW = smoothstep(-0.1, -0.42, position.z);
          float neckW = smoothstep(0.1, 0.36, position.z) * smoothstep(0.32, 0.46, position.y);
          float wave = sin(uTime * 2.3 - position.z * 9.0);
          transformed.x += tailW * wave * 0.07 * (-position.z) * 2.5 + neckW * (sin(uTime * 1.5 + position.z * 6.0) * 0.012 + uTurn * 0.07 * position.z * 3.0);
          transformed.y += tailW * sin(uTime * 1.7 - position.z * 6.0) * 0.02;
          // Neck pulls back before breath / roar (and the desperation inhale)
          float pull = max(uRage, uJawOpen);
          transformed.z -= neckW * pull * 0.07;
          transformed.y += neckW * pull * 0.04;
          // Death throes: wings spasm out of sync and drag asymmetrically on the stones
          float sideK = position.x > 0.0 ? 1.0 : 0.45;
          transformed.y += wingW * span * (sin(uTime * 13.0 + sign(position.x) * 1.7) * 0.35 - 0.9 * sideK) * uDeathAgony;
          transformed.x += tailW * sin(uTime * 9.0 - position.z * 14.0) * 0.05 * uDeathAgony;
        }`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform float uTime; uniform float uRage; uniform float uCoreOverload; uniform float uDissolve;
        varying vec3 vDragonLocal;
        float dgH(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        {
          // Subtle chest-core warmth ONLY during exposed core overload (preserves real Tripo dragon PBR texture)
          if (uCoreOverload > 0.01) {
            float chest = smoothstep(0.18, 0.0, abs(vDragonLocal.x)) * smoothstep(0.08, 0.30, vDragonLocal.z) * smoothstep(0.22, 0.42, vDragonLocal.y);
            totalEmissiveRadiance += vec3(1.0, 0.42, 0.12) * chest * uCoreOverload * 1.1;
          }
          // Golden disintegration: cells burn away from the edges with a hot gold rim
          if (uDissolve > 0.001) {
            float n = dgH(floor(vDragonLocal * 55.0)) * 0.7 + (vDragonLocal.y * 0.6 + 0.2) * 0.3;
            if (n < uDissolve) discard;
            totalEmissiveRadiance += vec3(1.0, 0.82, 0.4) * smoothstep(uDissolve + 0.1, uDissolve, n) * 6.0;
          }
        }`);
  };
  mat.needsUpdate = true;
  return u;
}
