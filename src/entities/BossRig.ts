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
    skin.updateMatrixWorld(true);
    skin.bind(new THREE.Skeleton(this.bones));
  }

  /**
   * Scripted flight (story flyovers). `phase` is the wingbeat angle (sin > 0 = downstroke),
   * `amp` 0 (glide, wings spread) to 1 (full beat). Head and tail follow with a lag and lean into `turn`.
   */
  flight(phase: number, amp: number, turn: number): void {
    const beat = Math.sin(phase);
    this.driveDragon(phase, amp, turn, 0);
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
    this.driveDragon(this.flap, airborne ? 1 : moving ? 0.45 : 0.25, 0, Math.max(wind, strike * 0.6));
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
          float lagWave = sin(uFlap - span * 7.0) - sin(uFlap);
          transformed.y += wingW * span * lagWave * 0.5 * uAmp;
          transformed.z -= wingW * span * span * cos(uFlap - span * 7.0) * 0.6 * uAmp;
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
          vec3 q = vDragonLocal * vec3(38.0, 44.0, 36.0);
          float crack = abs(sin(q.x + sin(q.y * 0.7 + q.z * 0.5) * 2.2) * sin(q.z * 0.8 + sin(q.x * 0.6) * 1.8));
          float chest = smoothstep(0.2, 0.0, abs(vDragonLocal.x)) * smoothstep(0.05, 0.3, vDragonLocal.z) * smoothstep(0.2, 0.42, vDragonLocal.y);
          float flick = 0.7 + 0.3 * sin(uTime * 6.0 + q.x * 0.3) * sin(uTime * 3.7 + q.z * 0.2);
          float rage = max(uRage, uCoreOverload);
          float fiss = pow(1.0 - crack, max(10.0 - rage * 4.0, 5.0));
          totalEmissiveRadiance += vec3(1.0, 0.32, 0.06) * fiss * flick * (0.35 + rage * 1.8 + chest * (0.6 + rage * 2.0 + uCoreOverload * 4.0));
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
