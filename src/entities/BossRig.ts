import * as THREE from 'three';
import type { AnimPose } from './ProceduralAnimator';

const { smoothstep } = THREE.MathUtils;
type Part = 'wing' | 'arm' | 'leg' | 'head' | 'tail';
interface Joint { part: Part; side: number; front: boolean; at: [number, number, number] }
type Weigh = (x: number, y: number, z: number) => [number, number];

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
    joints: [
      { part: 'wing', side: -1, front: true, at: [-0.18, 0.5, 0] }, { part: 'wing', side: 1, front: true, at: [0.18, 0.5, 0] },
      { part: 'head', side: 0, front: true, at: [0, 0.5, 0.2] }, { part: 'tail', side: 0, front: false, at: [0, 0.15, -0.2] },
    ],
    weigh: (x, y, z) => {
      const wing = smoothstep(Math.abs(x), 0.16, 0.28) * smoothstep(y, 0.35, 0.45);
      if (wing > 0.01) return [x < 0 ? 1 : 2, wing];
      if (z > 0.18 && y > 0.4) return [3, smoothstep(z, 0.18, 0.26) * smoothstep(y, 0.4, 0.5)];
      if (z < -0.22) return [4, smoothstep(-z, 0.22, 0.3)];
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

  /** Returns null when the model has no layout or is already skinned. */
  static attach(key: string, model: THREE.Object3D): BossRig | null {
    const layout = layouts[key];
    let mesh: THREE.Mesh | null = null;
    model.traverse((o) => { if (!mesh && o instanceof THREE.Mesh && !(o instanceof THREE.SkinnedMesh)) mesh = o; });
    if (!layout || !mesh) return null;
    return new BossRig(layout, mesh);
  }

  private constructor(layout: { joints: Joint[]; weigh: Weigh }, source: THREE.Mesh) {
    this.joints = layout.joints;
    const root = new THREE.Bone();
    this.bones.push(root);
    for (const j of layout.joints) {
      const b = new THREE.Bone();
      b.position.set(...j.at);
      root.add(b);
      this.bones.push(b);
    }
    // Per-instance geometry: the bosses are unique, and story props may share the template.
    const geo = source.geometry.clone();
    const pos = geo.attributes.position;
    const ids = new Uint16Array(pos.count * 4), weights = new Float32Array(pos.count * 4);
    for (let i = 0; i < pos.count; i++) {
      const [joint, w] = layout.weigh(pos.getX(i), pos.getY(i), pos.getZ(i));
      ids[i * 4 + 1] = joint;
      weights[i * 4] = 1 - w;
      weights[i * 4 + 1] = w;
    }
    geo.setAttribute('skinIndex', new THREE.BufferAttribute(ids, 4));
    geo.setAttribute('skinWeight', new THREE.BufferAttribute(weights, 4));
    const skin = new THREE.SkinnedMesh(geo, source.material);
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
    skin.updateMatrixWorld(true);
    skin.bind(new THREE.Skeleton(this.bones));
  }

  /**
   * Scripted flight (story flyovers). `phase` is the wingbeat angle (sin > 0 = downstroke),
   * `amp` 0 (glide, wings spread) to 1 (full beat). Head and tail follow with a lag and lean into `turn`.
   */
  flight(phase: number, amp: number, turn: number): void {
    const beat = Math.sin(phase);
    for (let i = 0; i < this.joints.length; i++) {
      const j = this.joints[i], b = this.bones[i + 1], side = j.side;
      switch (j.part) {
        case 'wing':
          // Wings sweep forward a little on the downstroke, fold back on the upstroke.
          b.rotation.set(0, side * (0.22 * Math.cos(phase) * amp - 0.06),
            side * (0.1 + (0.62 * beat) * amp + 0.06 * (1 - amp)));
          break;
        case 'head':
          b.rotation.set(-0.08 * Math.sin(phase - 0.9) * amp + 0.05, turn * 0.45, -turn * 0.12);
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
    const moving = pose === 'walk' || pose === 'run' || speed > 0.6;
    const airborne = pose === 'fly' || pose === 'hover';
    const wind = pose === 'windup' ? smoothstep(t, 0, 0.45) : 0;
    const strike = pose === 'lunge' || pose.startsWith('attack') ? Math.sin(Math.PI * Math.min(1, t / 0.55)) : 0;
    const stagger = pose === 'stagger' ? Math.sin(Math.PI * Math.min(1, t / 0.6)) : 0;
    const dead = pose === 'dead' ? smoothstep(t, 0, 0.8) : 0;
    const swing = pose === 'attack2' ? -1 : 1;
    this.flap += dt * (airborne ? 7 : moving ? 4.5 : 2.4) * (1 - dead);
    this.stride += dt * (moving ? 2.2 + speed * 1.1 : 1.2);
    const f = Math.sin(this.flap), s = Math.sin(this.stride);
    for (let i = 0; i < this.joints.length; i++) {
      const j = this.joints[i], b = this.bones[i + 1], side = j.side;
      switch (j.part) {
        case 'wing':
          b.rotation.set(0, side * (0.25 * Math.cos(this.flap) - strike * 0.5),
            side * ((airborne ? 0.55 : 0.32) * f - wind * 0.7 + strike * 0.45 + dead * 0.9 + stagger * 0.4));
          break;
        case 'arm': {
          const raise = -wind * 1.1 + strike * 1.3 * (side === swing ? 1 : 0.35);
          b.rotation.set(0, side * (0.15 * s + strike * 0.4), side * (0.12 * f + raise + dead * 0.8 + stagger * 0.5));
          break;
        }
        case 'leg': {
          const phase = (side < 0) === j.front ? 1 : -1;
          b.rotation.set(moving ? 0.45 * phase * s : 0.04 * phase * f, 0, side * (dead * 0.5 + stagger * 0.2));
          break;
        }
        case 'head':
          b.rotation.set(0.06 * f - wind * 0.35 + strike * 0.4 + stagger * 0.3 + dead * 0.5, 0.08 * s, 0);
          break;
        case 'tail':
          b.rotation.set(-0.08 * f + dead * 0.2, (moving ? 0.35 : 0.18) * s - strike * 0.25, 0);
          break;
      }
    }
  }
}
