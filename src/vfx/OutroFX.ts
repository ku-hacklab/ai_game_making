import * as THREE from 'three';

/**
 * Outro finale VFX — every beam / barrier here is layered custom GLSL, never a plain solid cylinder
 * or sphere:
 *  - PlasmaBeam: view-space billboarded noise-eroded plasma core + outer glow sheath, twin
 *    counter-rotating helical ribbons, 4 crackling lightning arcs (CPU re-jagged), 3 Fresnel shock
 *    cones at the source and a non-shadow PointLight. ~7 draw calls.
 *  - BarrierDome: Fresnel rim + hex lattice + scrolling noise ripples + beam-impact ripple + cracks.
 * All shaders clamp/guard divisions (NaN-safe for bloom).
 */

export interface BeamPalette {
  core: number; // blinding centre
  mid: number; // body
  edge: number; // eroded plasma edge
  ribbon: number;
  arc: number;
  light: number;
}

export const APOCALYPSE_PALETTE: BeamPalette = {
  core: 0xfff6c8, mid: 0xff3a12, edge: 0x2a0008, ribbon: 0xff5a1e, arc: 0xff2a3a, light: 0xff2a12,
};
export const JUDGMENT_PALETTE: BeamPalette = {
  core: 0xffffff, mid: 0xffd56b, edge: 0x3fc8ff, ribbon: 0x7ae8ff, arc: 0xfff0b8, light: 0xffe6a0,
};

const NOISE_GLSL = /* glsl */ `
  float h21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float vnoise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(h21(i), h21(i + vec2(1.0, 0.0)), f.x), mix(h21(i + vec2(0.0, 1.0)), h21(i + 1.0), f.x), f.y);
  }
`;

/** Beam ribbon whose width is extruded in VIEW space so it always faces the camera. Local axis = +Z. */
const CORE_VERT = /* glsl */ `
  uniform float uLen;
  uniform float uWidth;
  uniform float uTime;
  varying vec2 vUv;
  varying float vAlong;
  void main() {
    vUv = uv;
    float z = uv.y;
    vAlong = z * uLen;
    vec4 a = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
    vec4 b = modelViewMatrix * vec4(0.0, 0.0, uLen, 1.0);
    vec3 p = mix(a.xyz, b.xyz, z);
    vec3 axis = b.xyz - a.xyz;
    vec3 side = cross(axis, -p);
    side /= max(length(side), 0.0001);
    // Slight bulge + flicker along the beam, tapered at the source
    float w = uWidth * (0.55 + 0.45 * smoothstep(0.0, 0.06, z)) * (1.0 + 0.08 * sin(vAlong * 0.9 - uTime * 30.0));
    p += side * (uv.x * 2.0 - 1.0) * w;
    gl_Position = projectionMatrix * vec4(p, 1.0);
  }
`;

const CORE_FRAG = /* glsl */ `
  uniform sampler2D uNoise;
  uniform float uTime;
  uniform float uIntensity;
  uniform float uErode;
  uniform vec3 uCore;
  uniform vec3 uMid;
  uniform vec3 uEdge;
  varying vec2 vUv;
  varying float vAlong;
  ${NOISE_GLSL}
  void main() {
    float x = abs(vUv.x * 2.0 - 1.0);
    float n1 = texture2D(uNoise, vec2(vUv.x * 0.6 + uTime * 0.3, vAlong * 0.045 - uTime * 3.2)).r;
    float n2 = texture2D(uNoise, vec2(vUv.x * 1.3 - uTime * 0.2, vAlong * 0.11 - uTime * 5.1)).r;
    float n = n1 * 0.6 + n2 * 0.4;
    float prof = 1.0 - x;
    // Jagged eroded edges: the noise eats inward from the sheath
    float body = smoothstep(uErode * n, uErode * n + 0.18, prof);
    float core = pow(max(prof, 0.0001), 7.0);
    vec3 col = mix(uEdge, uMid, smoothstep(0.0, 0.55, prof * (0.7 + n * 0.6)));
    col = mix(col, uCore, core * 0.95);
    float tail = smoothstep(0.0, 0.02, vUv.y) * (1.0 - smoothstep(0.985, 1.0, vUv.y));
    vec3 c = col * body * tail * uIntensity * (1.2 + core * 2.5);
    gl_FragColor = vec4(clamp(c, 0.0, 8.0), 1.0);
  }
`;

/** Helix / lightning ribbons in the beam's local frame (built on the CPU or in the vertex shader). */
const HELIX_VERT = /* glsl */ `
  uniform float uLen;
  uniform float uTime;
  uniform float uRadius;
  attribute float aSign;
  attribute float aSide;
  varying vec2 vUv;
  void main() {
    vUv = uv;
    float z = uv.y;
    float turns = uLen * 0.16;
    float ang = z * turns * 6.2831 + uTime * 9.0 * aSign + (aSign > 0.0 ? 0.0 : 3.1416);
    float r = uRadius * (0.6 + 0.4 * smoothstep(0.0, 0.08, z)) * (1.0 + 0.12 * sin(z * 40.0 - uTime * 12.0));
    vec3 p = vec3(cos(ang) * r, sin(ang) * r, z * uLen);
    vec3 tangentOut = vec3(cos(ang), sin(ang), 0.0);
    p += tangentOut * aSide * uRadius * 0.22;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  }
`;

const RIBBON_FRAG = /* glsl */ `
  uniform sampler2D uNoise;
  uniform float uTime;
  uniform float uIntensity;
  uniform vec3 uColor;
  varying vec2 vUv;
  void main() {
    float n = texture2D(uNoise, vec2(vUv.x * 0.5, vUv.y * 6.0 - uTime * 2.4)).r;
    float edge = 1.0 - abs(vUv.x * 2.0 - 1.0);
    float a = smoothstep(0.25, 0.75, n + edge * 0.5) * edge;
    float fade = smoothstep(0.0, 0.05, vUv.y) * (1.0 - smoothstep(0.92, 1.0, vUv.y));
    gl_FragColor = vec4(clamp(uColor * a * fade * uIntensity * 1.8, 0.0, 8.0), 1.0);
  }
`;

const ARC_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
`;
const ARC_FRAG = /* glsl */ `
  uniform float uIntensity;
  uniform vec3 uColor;
  varying vec2 vUv;
  void main() {
    float e = 1.0 - abs(vUv.x * 2.0 - 1.0);
    vec3 c = uColor * pow(max(e, 0.0001), 1.5) * uIntensity * 2.2 + vec3(1.0) * pow(max(e, 0.0001), 6.0) * uIntensity;
    gl_FragColor = vec4(clamp(c, 0.0, 8.0), 1.0);
  }
`;

const FRESNEL_VERT = /* glsl */ `
  varying vec3 vN;
  varying vec3 vV;
  varying vec3 vLocal;
  void main() {
    vLocal = position;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vN = normalize(normalMatrix * normal);
    vV = normalize(-mv.xyz);
    gl_Position = projectionMatrix * mv;
  }
`;
const CONE_FRAG = /* glsl */ `
  uniform float uIntensity;
  uniform float uTime;
  uniform vec3 uColor;
  varying vec3 vN;
  varying vec3 vV;
  varying vec3 vLocal;
  void main() {
    float f = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 2.0);
    float rings = 0.5 + 0.5 * sin(vLocal.y * 6.0 + uTime * 25.0);
    gl_FragColor = vec4(clamp(uColor * f * (0.4 + rings * 0.6) * uIntensity, 0.0, 6.0), 1.0);
  }
`;

function additive(vert: string, frag: string, uniforms: Record<string, THREE.IUniform>, side: THREE.Side = THREE.DoubleSide): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms, vertexShader: vert, fragmentShader: frag, transparent: true, depthWrite: false,
    blending: THREE.AdditiveBlending, side,
  });
}

const ARC_COUNT = 4;
const ARC_SEGS = 18;
const _from = new THREE.Vector3();

const _pwEnd = new THREE.Vector3();

export class PlasmaBeam {
  readonly group = new THREE.Group();
  /** Lives directly in the scene and never toggles visibility, so the light count stays constant (no program recompiles). */
  readonly light: THREE.PointLight | null;
  private readonly coreMat: THREE.ShaderMaterial;
  private readonly glowMat: THREE.ShaderMaterial;
  private readonly helixMat: THREE.ShaderMaterial;
  private readonly arcMat: THREE.ShaderMaterial;
  private readonly arcGeo: THREE.BufferGeometry;
  private readonly cones: THREE.Mesh[] = [];
  private readonly coneMat: THREE.ShaderMaterial;
  private time = 0;
  private arcTimer = 0;
  private len = 1;
  readonly start = new THREE.Vector3();
  readonly end = new THREE.Vector3();

  constructor(scene: THREE.Scene, noise: THREE.Texture, pal: BeamPalette, private readonly width: number, withLight = true) {
    const ribbonGeo = (segs: number) => {
      const g = new THREE.PlaneGeometry(1, 1, 1, segs);
      g.translate(0.5, 0.5, 0); // uv == position for the shader
      return g;
    };
    const shared = { uLen: { value: 1 }, uTime: { value: 0 } };
    const coreU = (w: number, erode: number) => ({
      ...shared, uWidth: { value: w }, uNoise: { value: noise }, uIntensity: { value: 0 }, uErode: { value: erode },
      uCore: { value: new THREE.Color(pal.core) }, uMid: { value: new THREE.Color(pal.mid) }, uEdge: { value: new THREE.Color(pal.edge) },
    });
    this.glowMat = additive(CORE_VERT, CORE_FRAG, coreU(width * 2.4, 1.1));
    this.coreMat = additive(CORE_VERT, CORE_FRAG, coreU(width, 0.6));
    const glow = new THREE.Mesh(ribbonGeo(48), this.glowMat);
    const core = new THREE.Mesh(ribbonGeo(48), this.coreMat);

    // Twin counter-rotating helices (one geometry, aSign selects direction)
    const hSegs = 160;
    const hg = new THREE.BufferGeometry();
    const hp: number[] = [], huv: number[] = [], hs: number[] = [], hside: number[] = [], hi: number[] = [];
    for (let h = 0; h < 2; h++) {
      const base = h * (hSegs + 1) * 2;
      for (let i = 0; i <= hSegs; i++) {
        for (let e = 0; e < 2; e++) {
          hp.push(0, 0, 0);
          huv.push(e, i / hSegs);
          hs.push(h === 0 ? 1 : -1);
          hside.push(e * 2 - 1);
        }
        if (i < hSegs) {
          const a = base + i * 2;
          hi.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
        }
      }
    }
    hg.setAttribute('position', new THREE.Float32BufferAttribute(hp, 3));
    hg.setAttribute('uv', new THREE.Float32BufferAttribute(huv, 2));
    hg.setAttribute('aSign', new THREE.Float32BufferAttribute(hs, 1));
    hg.setAttribute('aSide', new THREE.Float32BufferAttribute(hside, 1));
    hg.setIndex(hi);
    this.helixMat = additive(HELIX_VERT, RIBBON_FRAG, {
      ...shared, uRadius: { value: width * 1.5 }, uNoise: { value: noise }, uIntensity: { value: 0 },
      uColor: { value: new THREE.Color(pal.ribbon) },
    });
    const helix = new THREE.Mesh(hg, this.helixMat);

    // Lightning arcs: CPU-jagged ribbons in local space (one geometry for all 4)
    this.arcGeo = new THREE.BufferGeometry();
    const ap = new Float32Array(ARC_COUNT * (ARC_SEGS + 1) * 2 * 3);
    const auv: number[] = [], ai: number[] = [];
    for (let a = 0; a < ARC_COUNT; a++) {
      const base = a * (ARC_SEGS + 1) * 2;
      for (let i = 0; i <= ARC_SEGS; i++) {
        auv.push(0, i / ARC_SEGS, 1, i / ARC_SEGS);
        if (i < ARC_SEGS) {
          const v = base + i * 2;
          ai.push(v, v + 1, v + 2, v + 1, v + 3, v + 2);
        }
      }
    }
    this.arcGeo.setAttribute('position', new THREE.BufferAttribute(ap, 3).setUsage(THREE.DynamicDrawUsage));
    this.arcGeo.setAttribute('uv', new THREE.Float32BufferAttribute(auv, 2));
    this.arcGeo.setIndex(ai);
    this.arcMat = additive(ARC_VERT, ARC_FRAG, { uIntensity: { value: 0 }, uColor: { value: new THREE.Color(pal.arc) } });
    const arcs = new THREE.Mesh(this.arcGeo, this.arcMat);

    // Fresnel pressure / shock cones at the source
    this.coneMat = additive(FRESNEL_VERT, CONE_FRAG, { uIntensity: { value: 0 }, uTime: { value: 0 }, uColor: { value: new THREE.Color(pal.mid) } });
    for (let i = 0; i < 3; i++) {
      const cg = new THREE.ConeGeometry(1, 1.6, 24, 4, true);
      cg.rotateX(-Math.PI / 2);
      cg.translate(0, 0, 0.8);
      const cone = new THREE.Mesh(cg, this.coneMat);
      this.cones.push(cone);
      this.group.add(cone);
    }

    for (const m of [glow, core, helix, arcs]) {
      m.frustumCulled = false;
      this.group.add(m);
    }
    this.light = withLight ? new THREE.PointLight(pal.light, 0, 60, 1.4) : null;
    if (this.light) {
      this.light.castShadow = false;
      scene.add(this.light);
    }
    this.group.visible = false;
    scene.add(this.group);
  }

  /** Render every material once at zero intensity so the first real shot doesn't hitch on shader compiles. */
  prewarm(at: THREE.Vector3): void {
    this.setEnds(at, _pwEnd.set(at.x, at.y, at.z - 4));
    this.group.visible = true;
    for (const m of [this.coreMat, this.glowMat, this.helixMat, this.arcMat, this.coneMat]) m.uniforms.uIntensity.value = 0;
  }

  setEnds(a: THREE.Vector3, b: THREE.Vector3): void {
    this.start.copy(a);
    this.end.copy(b);
    this.group.position.copy(a);
    if (a.distanceToSquared(b) > 1e-6) this.group.lookAt(b);
    this.len = Math.max(0.01, a.distanceTo(b));
  }

  /** `intensity` 0..1 overall, `reach` 0..1 how far the beam has extended toward the end point. */
  update(dt: number, intensity: number, reach = 1): void {
    this.group.visible = intensity > 0.01;
    if (!this.group.visible) {
      if (this.light) this.light.intensity = 0;
      return;
    }
    this.time += dt;
    const len = this.len * Math.max(0.01, reach);
    for (const m of [this.coreMat, this.glowMat, this.helixMat]) {
      m.uniforms.uLen.value = len;
      m.uniforms.uTime.value = this.time;
    }
    const flick = 0.85 + 0.15 * Math.sin(this.time * 47);
    this.coreMat.uniforms.uIntensity.value = intensity * flick;
    this.glowMat.uniforms.uIntensity.value = intensity * 0.3;
    this.helixMat.uniforms.uIntensity.value = intensity;
    this.arcMat.uniforms.uIntensity.value = intensity;
    this.coneMat.uniforms.uIntensity.value = intensity * 0.45;
    this.coneMat.uniforms.uTime.value = this.time;
    for (let i = 0; i < this.cones.length; i++) {
      const ph = (this.time * 2.2 + i / 3) % 1;
      const s = this.width * (1.1 + ph * 1.8);
      this.cones[i].scale.set(s, s, this.width * (0.8 + ph * 1.6));
    }
    if (this.light) {
      this.light.position.copy(this.end).sub(this.start).normalize().multiplyScalar(Math.min(len, 6)).add(this.start);
      this.light.intensity = intensity * (30 + 10 * Math.sin(this.time * 33));
    }

    // Re-jag lightning every ~50ms
    this.arcTimer -= dt;
    if (this.arcTimer <= 0) {
      this.arcTimer = 0.05;
      const arr = this.arcGeo.attributes.position.array as Float32Array;
      for (let a = 0; a < ARC_COUNT; a++) {
        const z0 = Math.random() * len * 0.7;
        const span = Math.min(len - z0, 4 + Math.random() * len * 0.3);
        const baseAng = Math.random() * Math.PI * 2;
        const r0 = this.width * (1.6 + Math.random());
        for (let i = 0; i <= ARC_SEGS; i++) {
          const t = i / ARC_SEGS;
          const ang = baseAng + t * (Math.random() * 0.6 + 1.2) + (Math.random() - 0.5) * 0.5;
          const r = r0 * (1 + Math.sin(t * Math.PI) * 0.6) + (Math.random() - 0.5) * this.width * 0.6;
          _from.set(Math.cos(ang) * r, Math.sin(ang) * r, z0 + t * span);
          const w = this.width * 0.09 * Math.sin(Math.PI * Math.min(1, t * 1.05 + 0.02));
          const o = ((a * (ARC_SEGS + 1) + i) * 2) * 3;
          arr[o] = _from.x - Math.sin(ang) * w; arr[o + 1] = _from.y + Math.cos(ang) * w; arr[o + 2] = _from.z;
          arr[o + 3] = _from.x + Math.sin(ang) * w; arr[o + 4] = _from.y - Math.cos(ang) * w; arr[o + 5] = _from.z;
        }
      }
      this.arcGeo.attributes.position.needsUpdate = true;
    }
  }

  /** World-space point at fraction t along the current beam. */
  pointAt(t: number, out: THREE.Vector3): THREE.Vector3 {
    return out.lerpVectors(this.start, this.end, t);
  }
}

const DOME_FRAG = /* glsl */ `
  uniform sampler2D uNoise;
  uniform float uTime;
  uniform float uStrength;
  uniform float uCrack;
  uniform vec3 uImpact;
  uniform vec3 uGold;
  uniform vec3 uBlue;
  varying vec3 vN;
  varying vec3 vV;
  varying vec3 vLocal;
  ${NOISE_GLSL}
  float hexEdge(vec2 p) {
    p *= vec2(1.0, 1.1547);
    p.x += mod(floor(p.y), 2.0) * 0.5;
    vec2 f = abs(fract(p) - 0.5);
    return smoothstep(0.42, 0.5, max(f.x * 1.5 + f.y, f.y * 2.0));
  }
  void main() {
    vec3 n = normalize(vLocal);
    float fres = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 2.2);
    vec2 sph = vec2(atan(n.z, n.x) * 3.0, n.y * 5.0);
    float hex = hexEdge(sph * 2.2 + vec2(0.0, uTime * 0.15));
    float rip = texture2D(uNoise, sph * 0.25 + vec2(uTime * 0.07, -uTime * 0.11)).r;
    float d = distance(n, normalize(uImpact));
    float impactRing = sin(d * 24.0 - uTime * 18.0) * 0.5 + 0.5;
    float impact = exp(-d * 3.0) * (0.6 + impactRing * 0.8);
    float crack = 0.0;
    if (uCrack > 0.001) {
      vec2 q = sph * 3.0;
      float c = abs(sin(q.x * 1.7 + vnoise(q * 1.3) * 4.0) * sin(q.y * 2.1 + vnoise(q.yx * 1.1) * 4.0));
      crack = pow(max(1.0 - c, 0.0001), 18.0) * smoothstep(1.0 - uCrack * 1.2, 1.0, 1.0 - d * 0.5 + rip * 0.3);
    }
    vec3 col = mix(uBlue, uGold, 0.5 + 0.5 * sin(sph.x * 0.5 + uTime * 1.3 + rip * 3.0));
    float a = (fres * 0.55 + hex * 0.22 * (0.4 + rip) + rip * 0.05 + impact * 0.9) * uStrength;
    vec3 c = col * a + vec3(1.0, 0.97, 0.9) * crack * 2.4 * uStrength;
    gl_FragColor = vec4(clamp(c, 0.0, 6.0), 1.0);
  }
`;

export class BarrierDome {
  readonly mesh: THREE.Mesh;
  private readonly mat: THREE.ShaderMaterial;
  private time = 0;

  constructor(scene: THREE.Scene, noise: THREE.Texture) {
    this.mat = additive(FRESNEL_VERT, DOME_FRAG, {
      uNoise: { value: noise }, uTime: { value: 0 }, uStrength: { value: 0 }, uCrack: { value: 0 },
      uImpact: { value: new THREE.Vector3(0, 0.3, -1) },
      uGold: { value: new THREE.Color(0xffd56b) }, uBlue: { value: new THREE.Color(0x5fdcff) },
    });
    // Half-dome shell (open bottom) — the shader provides all the surface detail.
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24, 0, Math.PI * 2, 0, Math.PI * 0.62), this.mat);
    this.mesh.visible = false;
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);
  }

  /** `impactWorld`: point where the beam strikes (drives the impact ripple). */
  update(dt: number, center: THREE.Vector3, radius: number, strength: number, crack: number, impactWorld?: THREE.Vector3): void {
    this.time += dt;
    this.mesh.visible = strength > 0.01;
    if (!this.mesh.visible) return;
    this.mesh.position.copy(center);
    this.mesh.scale.set(radius, radius * 0.9, radius);
    const u = this.mat.uniforms;
    u.uTime.value = this.time;
    u.uStrength.value = strength * (0.9 + 0.1 * Math.sin(this.time * 29));
    u.uCrack.value = crack;
    if (impactWorld) (u.uImpact.value as THREE.Vector3).subVectors(impactWorld, center).normalize();
  }
}
