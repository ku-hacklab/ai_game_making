import * as THREE from 'three';

/**
 * Sculpted multi-tier feathered Seraphic Wings (primaries / secondaries / coverts).
 * Every feather is a curved, tapered card with a baked alpha-cutout barb texture. All feathers of both
 * wings live in ONE dynamic BufferGeometry (1 draw call); a tiny CPU "wing skeleton" (shoulder -> wrist
 * arm with shoulder-to-tip phase lag) re-poses the ~44 cards each frame.
 */

export interface WingDrive {
  flying: boolean;
  /** 0..1 forward speed fraction. */
  speed: number;
  /** vertical velocity (m/s) */
  vy: number;
  /** 0..1 aerial-dash flare */
  dash: number;
}

interface Feather {
  side: number;
  tier: number; // 0 primary, 1 secondary, 2 covert
  r: number; // 0..1 position along the wing arm
  droop: number; // spread angle away from the arm (rad)
  len: number;
  width: number;
  z: number;
}

const SEGS = 6; // length segments per card
const VPF = (SEGS + 1) * 2; // verts per feather
const ARM_LEN = 0.46;

function bakeFeatherTexture(): THREE.CanvasTexture {
  const w = 64, h = 256;
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d')!;
  g.clearRect(0, 0, w, h);
  // Vane envelope (tapered leaf, slightly asymmetric like a real flight feather)
  g.fillStyle = 'rgba(255,255,255,0.92)';
  g.beginPath();
  g.moveTo(w * 0.5, h);
  g.bezierCurveTo(w * 0.02, h * 0.8, w * 0.04, h * 0.25, w * 0.5, 0);
  g.bezierCurveTo(w * 0.98, h * 0.3, w * 0.92, h * 0.82, w * 0.5, h);
  g.fill();
  // Barbs: angled strokes, then cut tiny notches so the silhouette reads as feathered, not oval
  g.globalCompositeOperation = 'destination-out';
  g.lineWidth = 1.2;
  for (let y = 10; y < h - 6; y += 5) {
    const off = (Math.sin(y * 0.37) * 0.5 + 0.5) * 3;
    g.strokeStyle = 'rgba(0,0,0,0.55)';
    g.beginPath(); g.moveTo(w * 0.5, y); g.lineTo(0, y - 14 - off); g.stroke();
    g.beginPath(); g.moveTo(w * 0.5, y + 2); g.lineTo(w, y - 12 - off); g.stroke();
  }
  for (let i = 0; i < 9; i++) {
    const y = 30 + Math.random() * (h - 60);
    const left = Math.random() < 0.5;
    g.beginPath();
    g.moveTo(left ? 0 : w, y);
    g.lineTo(w * 0.5 + (left ? -4 : 4), y + 6);
    g.lineTo(left ? 0 : w, y + 9);
    g.fill();
  }
  // Shaft (rachis)
  g.globalCompositeOperation = 'source-over';
  const grad = g.createLinearGradient(0, h, 0, 0);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(1, 'rgba(255,255,255,0.4)');
  g.strokeStyle = grad;
  g.lineWidth = 2.2;
  g.beginPath(); g.moveTo(w * 0.5, h); g.quadraticCurveTo(w * 0.53, h * 0.5, w * 0.5, 4); g.stroke();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.NoColorSpace;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  return tex;
}

const vert = /* glsl */ `
  attribute float aTier;
  attribute float aAlong;
  varying vec2 vUv;
  varying float vTier;
  varying float vAlong;
  void main() {
    vUv = uv;
    vTier = aTier;
    vAlong = aAlong;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const frag = /* glsl */ `
  uniform sampler2D uMap;
  uniform float uTime;
  uniform float uGlow;
  varying vec2 vUv;
  varying float vTier;
  varying float vAlong;
  void main() {
    vec4 t = texture2D(uMap, vUv);
    if (t.a < 0.42) discard;
    // Ivory-gold root -> luminous cyan plasma tip; primaries glow hottest along the outer wing.
    vec3 root = vec3(1.0, 0.86, 0.55);
    vec3 tip = vec3(0.32, 0.9, 1.0);
    float k = clamp(vUv.y * 0.85 + vAlong * 0.35, 0.0, 1.0);
    vec3 col = mix(root, tip, smoothstep(0.25, 1.0, k));
    float edge = 1.0 - smoothstep(0.0, 0.32, abs(vUv.x - 0.5) * 2.0 - 0.55);
    float shimmer = 0.5 + 0.5 * sin(uTime * 3.0 - vUv.y * 9.0 + vAlong * 6.0);
    float tierDim = vTier < 0.5 ? 1.0 : vTier < 1.5 ? 0.82 : 0.7;
    vec3 c = col * (0.55 + 0.3 * shimmer) * tierDim + tip * edge * 0.55 * uGlow;
    gl_FragColor = vec4(min(c, vec3(4.0)), 1.0);
  }
`;

const _a = new THREE.Vector3();
const _d = new THREE.Vector3();
const _p = new THREE.Vector3();

export class FeatherWings {
  readonly group = new THREE.Group();
  private readonly feathers: Feather[] = [];
  private readonly geo = new THREE.BufferGeometry();
  private readonly posAttr: THREE.BufferAttribute;
  private readonly mat: THREE.ShaderMaterial;
  private phase = 0;
  private spread = 0;
  private flapAmp = 0;
  private flare = 0;
  private time = 0;
  /** Wingtip positions in group-local space (index 0 = left, 1 = right). */
  readonly tips = [new THREE.Vector3(), new THREE.Vector3()];

  constructor() {
    for (const side of [-1, 1]) {
      for (let i = 0; i < 9; i++) {
        const t = i / 8; // 0 = outermost primary
        this.feathers.push({ side, tier: 0, r: 1 - t * 0.32, droop: 0.18 + t * 1.05, len: 0.74 - t * 0.2, width: 0.13, z: 0 });
      }
      for (let i = 0; i < 7; i++) {
        const t = i / 6;
        this.feathers.push({ side, tier: 1, r: 0.66 - t * 0.5, droop: 1.3 + t * 0.32, len: 0.5 - t * 0.12, width: 0.12, z: 0.012 });
      }
      for (let i = 0; i < 6; i++) {
        const t = i / 5;
        this.feathers.push({ side, tier: 2, r: 0.88 - t * 0.72, droop: 1.15 + t * 0.3, len: 0.27 - t * 0.04, width: 0.11, z: 0.024 });
      }
    }
    const n = this.feathers.length;
    const pos = new Float32Array(n * VPF * 3);
    const uv = new Float32Array(n * VPF * 2);
    const tier = new Float32Array(n * VPF);
    const along = new Float32Array(n * VPF);
    const idx: number[] = [];
    for (let f = 0; f < n; f++) {
      const base = f * VPF;
      for (let s = 0; s <= SEGS; s++) {
        for (let e = 0; e < 2; e++) {
          const v = base + s * 2 + e;
          uv[v * 2] = e;
          uv[v * 2 + 1] = s / SEGS;
          tier[v] = this.feathers[f].tier;
          along[v] = this.feathers[f].r;
        }
        if (s < SEGS) {
          const a = base + s * 2;
          idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
        }
      }
    }
    this.posAttr = new THREE.BufferAttribute(pos, 3);
    this.posAttr.setUsage(THREE.DynamicDrawUsage);
    this.geo.setAttribute('position', this.posAttr);
    this.geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    this.geo.setAttribute('aTier', new THREE.BufferAttribute(tier, 1));
    this.geo.setAttribute('aAlong', new THREE.BufferAttribute(along, 1));
    this.geo.setIndex(idx);
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uMap: { value: bakeFeatherTexture() }, uTime: { value: 0 }, uGlow: { value: 0.6 } },
      vertexShader: vert,
      fragmentShader: frag,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(this.geo, this.mat);
    mesh.frustumCulled = false;
    mesh.castShadow = false;
    this.group.add(mesh);
    this.group.scale.setScalar(0.92);
    this.update(0, { flying: false, speed: 0, vy: 0, dash: 0 });
  }

  update(dt: number, s: WingDrive): void {
    this.time += dt;
    const climb = THREE.MathUtils.smoothstep(s.vy, 1, 10);
    const dive = THREE.MathUtils.smoothstep(-s.vy, 4, 14);
    // Targets: folded on the ground, open hover, deep beats on climb, tucked on dive, wide flare on dash.
    const spreadT = !s.flying ? 0 : THREE.MathUtils.clamp(0.75 + climb * 0.25 - dive * 0.55 + s.dash, 0, 1.2);
    const ampT = !s.flying ? 0.04 : (0.32 + climb * 0.42) * (1 - dive * 0.8) * (1 - s.dash * 0.85) * (1 - s.speed * 0.35);
    const k = Math.min(1, dt * 6);
    this.spread += (spreadT - this.spread) * k;
    this.flapAmp += (ampT - this.flapAmp) * k;
    this.flare += (s.dash - this.flare) * Math.min(1, dt * 10);
    this.phase += dt * (s.flying ? 5.2 + climb * 3.4 - s.speed * 1.5 : 1.4);
    this.mat.uniforms.uTime.value = this.time;
    this.mat.uniforms.uGlow.value = 0.45 + this.flare * 1.6 + climb * 0.4;

    const arr = this.posAttr.array as Float32Array;
    const fold = 1 - Math.min(1, this.spread);
    for (let f = 0; f < this.feathers.length; f++) {
      const fe = this.feathers[f];
      const side = fe.side;
      // Wing arm: shoulder raise angle with travelling lag toward the wrist (power stroke -> folded upstroke).
      const lag = Math.sin(this.phase - fe.r * 1.4);
      const armAng = -0.75 + this.spread * 0.95 + lag * this.flapAmp * (0.6 + fe.r * 0.6) + this.flare * 0.2;
      const armLen = ARM_LEN * (0.55 + 0.45 * Math.min(1, this.spread));
      _p.set(side * (0.07 + Math.cos(armAng) * armLen * fe.r), 0.1 + Math.sin(armAng) * armLen * fe.r,
        -0.1 - fe.r * 0.12 * (0.5 + fold) + fe.z);
      // Feather direction: arm direction rotated downward by droop (compressed when folded).
      const droop = fe.droop * (0.35 + 0.65 * Math.min(1, this.spread)) * (1 + this.flare * 0.15) + fold * 0.9;
      const ang = armAng - droop - lag * this.flapAmp * 0.25 * fe.r;
      _d.set(side * Math.cos(ang), Math.sin(ang), -0.18 - fold * 0.5).normalize();
      _a.set(-_d.y * side, _d.x * side, 0).normalize();
      const len = fe.len * (1 + this.flare * 0.12) * (0.6 + 0.4 * Math.min(1, this.spread));
      const base = f * VPF;
      for (let sgi = 0; sgi <= SEGS; sgi++) {
        const y = sgi / SEGS;
        const taper = fe.width * (0.35 + 0.65 * Math.sin(Math.PI * Math.min(1, y * 0.9 + 0.1)));
        const curve = -y * y * 0.16 * len - lag * this.flapAmp * 0.08 * y * y;
        for (let e = 0; e < 2; e++) {
          const xo = (e - 0.5) * taper;
          const v = (base + sgi * 2 + e) * 3;
          arr[v] = _p.x + _d.x * y * len + _a.x * xo;
          arr[v + 1] = _p.y + _d.y * y * len + _a.y * xo;
          arr[v + 2] = _p.z + _d.z * y * len + curve;
        }
      }
      if (fe.tier === 0 && fe.r === 1) {
        this.tips[side < 0 ? 0 : 1].set(_p.x + _d.x * len, _p.y + _d.y * len, _p.z + _d.z * len);
      }
    }
    this.posAttr.needsUpdate = true;
  }
}
