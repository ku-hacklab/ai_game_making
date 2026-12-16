import * as THREE from 'three';

/**
 * Soft volumetric particle layer for skills, breath, projectiles and impacts.
 * Two point clouds (additive glow + alpha-blended smoke), CPU-simulated, one draw call each.
 * Colour runs through a 3-stop ramp over life (white-hot -> element colour -> ember/dark) so
 * effects read as fire/frost/energy instead of solid geometric shapes.
 */
export type FxPalette = 'FIRE' | 'FROST' | 'RIFT' | 'SOLAR' | 'DARK' | 'HOLY' | 'ARC';

interface PaletteDef {
  c0: THREE.Color; // birth
  c1: THREE.Color; // mid
  c2: THREE.Color; // end
  smoke: THREE.Color | null;
}

const hdr = (hex: number, k: number): THREE.Color => new THREE.Color(hex).multiplyScalar(k);

const PALETTES: Record<FxPalette, PaletteDef> = {
  FIRE: { c0: hdr(0xfff2c0, 2.4), c1: hdr(0xff7a1e, 1.9), c2: hdr(0x9a1c06, 0.9), smoke: new THREE.Color(0x2a1d18) },
  FROST: { c0: hdr(0xf2ffff, 2.0), c1: hdr(0x6fd6ff, 1.5), c2: hdr(0x1f5fb8, 0.7), smoke: new THREE.Color(0xa9d8ee) },
  RIFT: { c0: hdr(0xf6e6ff, 2.2), c1: hdr(0xa64dff, 1.7), c2: hdr(0x2b2bb8, 0.8), smoke: new THREE.Color(0x1a0f2e) },
  SOLAR: { c0: hdr(0xffffff, 2.6), c1: hdr(0xffcf4a, 2.0), c2: hdr(0xff6a1a, 0.9), smoke: null },
  DARK: { c0: hdr(0xd9b8ff, 1.6), c1: hdr(0x6a24c8, 1.3), c2: hdr(0x12061f, 0.5), smoke: new THREE.Color(0x0c0614) },
  HOLY: { c0: hdr(0xffffff, 2.4), c1: hdr(0xffe7a6, 1.7), c2: hdr(0xffb35c, 0.8), smoke: null },
  ARC: { c0: hdr(0xf0ffff, 2.4), c1: hdr(0x38e8ff, 1.8), c2: hdr(0x1440b0, 0.7), smoke: null },
};

const PALETTE_LIST: FxPalette[] = ['FIRE', 'FROST', 'RIFT', 'SOLAR', 'DARK', 'HOLY', 'ARC'];

class Layer {
  readonly points: THREE.Points;
  readonly mat: THREE.ShaderMaterial;
  private readonly geo: THREE.BufferGeometry;
  private readonly posA: Float32Array;
  private readonly colA: Float32Array;
  private readonly sizeA: Float32Array;
  private readonly alphaA: Float32Array;
  private readonly seedA: Float32Array;
  // sim state
  private readonly vel: Float32Array;
  private readonly age: Float32Array;
  private readonly life: Float32Array;
  private readonly s0: Float32Array;
  private readonly s1: Float32Array;
  private readonly drag: Float32Array;
  private readonly buoy: Float32Array;
  private readonly pal: Uint8Array;
  private readonly a0: Float32Array;
  private cursor = 0;
  private liveCount = 0;
  readonly max: number;

  constructor(scene: THREE.Scene, max: number, additive: boolean) {
    this.max = max;
    this.geo = new THREE.BufferGeometry();
    this.posA = new Float32Array(max * 3);
    this.colA = new Float32Array(max * 3);
    this.sizeA = new Float32Array(max);
    this.alphaA = new Float32Array(max);
    this.seedA = new Float32Array(max);
    for (let i = 0; i < max; i++) this.seedA[i] = Math.random();
    this.vel = new Float32Array(max * 3);
    this.age = new Float32Array(max).fill(1);
    this.life = new Float32Array(max).fill(1);
    this.s0 = new Float32Array(max);
    this.s1 = new Float32Array(max);
    this.drag = new Float32Array(max);
    this.buoy = new Float32Array(max);
    this.pal = new Uint8Array(max);
    this.a0 = new Float32Array(max);
    const dyn = (arr: Float32Array, n: number): THREE.BufferAttribute => {
      const a = new THREE.BufferAttribute(arr, n);
      a.setUsage(THREE.DynamicDrawUsage);
      return a;
    };
    this.geo.setAttribute('position', dyn(this.posA, 3));
    this.geo.setAttribute('aColor', dyn(this.colA, 3));
    this.geo.setAttribute('aSize', dyn(this.sizeA, 1));
    this.geo.setAttribute('aAlpha', dyn(this.alphaA, 1));
    this.geo.setAttribute('aSeed', new THREE.BufferAttribute(this.seedA, 1));

    this.mat = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uViewH: { value: 720 } },
      vertexShader: /* glsl */ `
        attribute vec3 aColor; attribute float aSize; attribute float aAlpha; attribute float aSeed;
        uniform float uViewH;
        varying vec3 vColor; varying float vAlpha; varying float vSeed;
        void main() {
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mv;
          float px = aSize * projectionMatrix[1][1] * uViewH * 0.5 / max(0.1, -mv.z);
          gl_PointSize = aAlpha > 0.001 ? min(px, 512.0) : 0.0;
          vColor = aColor; vAlpha = aAlpha; vSeed = aSeed;
        }`,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        varying vec3 vColor; varying float vAlpha; varying float vSeed;
        float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float n2(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
          return mix(mix(h(i),h(i+vec2(1,0)),f.x), mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x), f.y); }
        void main() {
          vec2 p = gl_PointCoord * 2.0 - 1.0;
          float a = vSeed * 6.2831 + uTime * (vSeed - 0.5) * 2.0;
          p = mat2(cos(a), -sin(a), sin(a), cos(a)) * p;
          float r = length(p);
          float n = n2(p * 2.6 + vSeed * 17.0 + uTime * 0.7) * 0.6 + n2(p * 5.3 - vSeed * 9.0) * 0.4;
          float m = 1.0 - smoothstep(0.25, 1.0, r + (n - 0.5) * 0.55);
          m *= m;
          if (m * vAlpha < 0.004) discard;
          ${additive
            ? 'vec3 c = vColor + vec3(0.6) * smoothstep(0.45, 0.0, r) * vAlpha; gl_FragColor = vec4(c * m * vAlpha, 1.0);'
            : 'gl_FragColor = vec4(vColor * (0.75 + 0.35 * n), m * vAlpha);'}
        }`,
      transparent: true,
      depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    if (additive) {
      // Additive output: src*1 + dst*1 (alpha channel unused)
      this.mat.blending = THREE.CustomBlending;
      this.mat.blendSrc = THREE.OneFactor;
      this.mat.blendDst = THREE.OneFactor;
    }
    this.points = new THREE.Points(this.geo, this.mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = additive ? 12 : 11;
    scene.add(this.points);
  }

  emit(
    x: number, y: number, z: number,
    vx: number, vy: number, vz: number,
    life: number, size0: number, size1: number,
    pal: number, drag: number, buoy: number, alpha: number,
  ): void {
    const i = this.cursor;
    this.cursor = (this.cursor + 1) % this.max;
    const i3 = i * 3;
    this.posA[i3] = x; this.posA[i3 + 1] = y; this.posA[i3 + 2] = z;
    this.vel[i3] = vx; this.vel[i3 + 1] = vy; this.vel[i3 + 2] = vz;
    this.age[i] = 0;
    this.life[i] = life;
    this.s0[i] = size0;
    this.s1[i] = size1;
    this.pal[i] = pal;
    this.drag[i] = drag;
    this.buoy[i] = buoy;
    this.a0[i] = alpha;
    this.liveCount = Math.min(this.max, this.liveCount + 1);
  }

  update(dt: number, time: number, viewH: number, smoke: boolean): void {
    this.mat.uniforms.uTime.value = time;
    this.mat.uniforms.uViewH.value = viewH;
    if (this.liveCount === 0) return;
    let live = 0;
    for (let i = 0; i < this.max; i++) {
      if (this.age[i] >= this.life[i]) {
        if (this.alphaA[i] !== 0) this.alphaA[i] = 0;
        continue;
      }
      live++;
      this.age[i] += dt;
      const t = Math.min(1, this.age[i] / this.life[i]);
      const i3 = i * 3;
      const k = Math.max(0, 1 - this.drag[i] * dt);
      this.vel[i3] *= k;
      this.vel[i3 + 1] = this.vel[i3 + 1] * k + this.buoy[i] * dt;
      this.vel[i3 + 2] *= k;
      this.posA[i3] += this.vel[i3] * dt;
      this.posA[i3 + 1] += this.vel[i3 + 1] * dt;
      this.posA[i3 + 2] += this.vel[i3 + 2] * dt;
      this.sizeA[i] = this.s0[i] + (this.s1[i] - this.s0[i]) * Math.sqrt(t);
      const pd = PALETTES[PALETTE_LIST[this.pal[i]]];
      if (smoke) {
        const c = pd.smoke!;
        this.colA[i3] = c.r; this.colA[i3 + 1] = c.g; this.colA[i3 + 2] = c.b;
        // fade in quickly, fade out slowly
        this.alphaA[i] = this.a0[i] * Math.min(1, t * 6) * (1 - t) * (1 - t);
      } else {
        let r: number, g: number, b: number;
        if (t < 0.35) {
          const u = t / 0.35;
          r = pd.c0.r + (pd.c1.r - pd.c0.r) * u; g = pd.c0.g + (pd.c1.g - pd.c0.g) * u; b = pd.c0.b + (pd.c1.b - pd.c0.b) * u;
        } else {
          const u = (t - 0.35) / 0.65;
          r = pd.c1.r + (pd.c2.r - pd.c1.r) * u; g = pd.c1.g + (pd.c2.g - pd.c1.g) * u; b = pd.c1.b + (pd.c2.b - pd.c1.b) * u;
        }
        this.colA[i3] = r; this.colA[i3 + 1] = g; this.colA[i3 + 2] = b;
        this.alphaA[i] = this.a0[i] * Math.min(1, t * 12) * (1 - t * t);
      }
    }
    this.liveCount = live;
    const at = this.geo.attributes;
    at.position.needsUpdate = true;
    at.aColor.needsUpdate = true;
    at.aSize.needsUpdate = true;
    at.aAlpha.needsUpdate = true;
  }

  clear(): void {
    this.age.fill(1);
    this.life.fill(1);
    this.alphaA.fill(0);
    this.liveCount = 0;
    (this.geo.attributes.aAlpha as THREE.BufferAttribute).needsUpdate = true;
  }
}

const rnd = (a: number, b: number): number => a + Math.random() * (b - a);
const _side = new THREE.Vector3();
const _up2 = new THREE.Vector3();
const _Y = new THREE.Vector3(0, 1, 0);
const _X = new THREE.Vector3(1, 0, 0);

export class ParticleFX {
  private readonly glow: Layer;
  private readonly smoke: Layer;
  private time = 0;
  /** Global density multiplier (lower on weak GPUs). */
  density = 1;

  constructor(scene: THREE.Scene) {
    this.glow = new Layer(scene, 2600, true);
    this.smoke = new Layer(scene, 900, false);
  }

  private pi(p: FxPalette): number {
    return PALETTE_LIST.indexOf(p);
  }

  private n(count: number): number {
    const c = count * this.density;
    return Math.floor(c) + (Math.random() < c % 1 ? 1 : 0);
  }

  /**
   * Continuous cone stream (dragon breath, flamethrower). Call every frame while active.
   * `dir` must be normalized. `rate` = particles per second.
   */
  stream(origin: THREE.Vector3, dir: THREE.Vector3, palette: FxPalette, dt: number, opts: {
    rate?: number; speed?: number; spread?: number; size?: number; life?: number;
  } = {}): void {
    const rate = opts.rate ?? 260;
    const speed = opts.speed ?? 22;
    const spread = opts.spread ?? 0.22;
    const size = opts.size ?? 1.6;
    const life = opts.life ?? 0.6;
    const pal = this.pi(palette);
    _side.crossVectors(dir, Math.abs(dir.y) > 0.9 ? _X : _Y).normalize();
    _up2.crossVectors(_side, dir).normalize();
    const count = this.n(rate * dt);
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const s = Math.sqrt(Math.random()) * spread;
      const sx = Math.cos(a) * s, sy = Math.sin(a) * s;
      const spd = speed * rnd(0.7, 1.15);
      const vx = (dir.x + _side.x * sx + _up2.x * sy) * spd;
      const vy = (dir.y + _side.y * sx + _up2.y * sy) * spd;
      const vz = (dir.z + _side.z * sx + _up2.z * sy) * spd;
      const l = life * rnd(0.7, 1.2);
      this.glow.emit(origin.x, origin.y, origin.z, vx, vy, vz, l, size * 0.35, size * rnd(2.2, 3.4), pal, 1.6, 3.5, rnd(0.2, 0.38));
    }
    const pd = PALETTES[palette];
    if (pd.smoke) {
      const sc = this.n(rate * dt * 0.18);
      for (let i = 0; i < sc; i++) {
        const spd = speed * rnd(0.45, 0.8);
        this.smoke.emit(
          origin.x + dir.x * 2, origin.y + dir.y * 2, origin.z + dir.z * 2,
          (dir.x + rnd(-spread, spread)) * spd, (dir.y + rnd(0, spread)) * spd, (dir.z + rnd(-spread, spread)) * spd,
          life * rnd(1.4, 2.0), size * 1.2, size * rnd(4.0, 5.5), pal, 1.8, 2.5, palette === 'FROST' ? 0.35 : 0.55,
        );
      }
    }
  }

  /** Trail puff behind a moving body (projectile, lance, wyrm). Call every frame. */
  trail(pos: THREE.Vector3, palette: FxPalette, dt: number, opts: {
    rate?: number; size?: number; life?: number; jitter?: number; smoke?: boolean;
  } = {}): void {
    const rate = opts.rate ?? 90;
    const size = opts.size ?? 0.9;
    const life = opts.life ?? 0.45;
    const j = opts.jitter ?? 0.25;
    const pal = this.pi(palette);
    const c = this.n(rate * dt);
    for (let i = 0; i < c; i++) {
      this.glow.emit(
        pos.x + rnd(-j, j), pos.y + rnd(-j, j), pos.z + rnd(-j, j),
        rnd(-0.8, 0.8), rnd(0, 1.4), rnd(-0.8, 0.8),
        life * rnd(0.7, 1.2), size * rnd(0.9, 1.3), size * 0.2, pal, 2.5, 1.5, rnd(0.35, 0.6),
      );
    }
    if (opts.smoke !== false && PALETTES[palette].smoke) {
      const sc = this.n(rate * dt * 0.15);
      for (let i = 0; i < sc; i++) {
        this.smoke.emit(pos.x, pos.y, pos.z, rnd(-0.5, 0.5), rnd(0.4, 1.2), rnd(-0.5, 0.5),
          life * 2.2, size * 0.8, size * 2.6, pal, 1.2, 1.0, 0.4);
      }
    }
  }

  /** Glowing core (projectile body / charge orb). Short-lived, dense, re-emitted each frame. */
  core(pos: THREE.Vector3, palette: FxPalette, dt: number, size = 1.2): void {
    const pal = this.pi(palette);
    const c = this.n(70 * dt) + 1;
    for (let i = 0; i < c; i++) {
      this.glow.emit(pos.x + rnd(-0.08, 0.08), pos.y + rnd(-0.08, 0.08), pos.z + rnd(-0.08, 0.08),
        0, 0, 0, rnd(0.06, 0.1), size * rnd(1.1, 1.5), size * 0.9, pal, 0, 0, 0.9);
    }
  }

  /** Particles converge toward `pos` (charging cast). */
  converge(pos: THREE.Vector3, palette: FxPalette, dt: number, radius = 2.2, size = 0.4): void {
    const pal = this.pi(palette);
    const c = this.n(60 * dt);
    for (let i = 0; i < c; i++) {
      const a = Math.random() * Math.PI * 2;
      const e = rnd(-0.6, 0.9);
      const ox = Math.cos(a) * Math.cos(e) * radius, oy = Math.sin(e) * radius, oz = Math.sin(a) * Math.cos(e) * radius;
      const l = rnd(0.28, 0.42);
      this.glow.emit(pos.x + ox, pos.y + oy, pos.z + oz, -ox / l, -oy / l, -oz / l, l, size * 0.4, size * 1.3, pal, 0, 0, 0.85);
    }
  }

  /** Spherical explosion: hot flash + expanding fireball + optional rolling smoke. */
  burst(pos: THREE.Vector3, palette: FxPalette, opts: {
    count?: number; speed?: number; size?: number; life?: number; smoke?: number; upward?: number;
  } = {}): void {
    const count = this.n(opts.count ?? 60);
    const speed = opts.speed ?? 9;
    const size = opts.size ?? 1.4;
    const life = opts.life ?? 0.6;
    const up = opts.upward ?? 0.35;
    const pal = this.pi(palette);
    // Hot flash
    this.glow.emit(pos.x, pos.y, pos.z, 0, 0, 0, 0.14, size * 3.2, size * 5.0, pal, 0, 0, 1.0);
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const u = rnd(-0.6, 1);
      const r = Math.sqrt(1 - u * u);
      const spd = speed * Math.cbrt(Math.random());
      this.glow.emit(pos.x, pos.y, pos.z, Math.cos(a) * r * spd, (u + up) * spd, Math.sin(a) * r * spd,
        life * rnd(0.6, 1.2), size * rnd(0.6, 1.0), size * rnd(1.8, 2.8), pal, 3.2, 2.5, rnd(0.4, 0.75));
    }
    const sm = this.n(opts.smoke ?? (PALETTES[palette].smoke ? Math.round(count * 0.3) : 0));
    for (let i = 0; i < sm; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = speed * rnd(0.2, 0.55);
      this.smoke.emit(pos.x, pos.y, pos.z, Math.cos(a) * spd, rnd(0.3, 1.0) * spd, Math.sin(a) * spd,
        life * rnd(2.0, 3.2), size * 1.2, size * rnd(3.5, 5.0), pal, 2.2, 1.8, 0.5);
    }
  }

  /** Flat ground-hugging shock ring made of particles (slams, landing, roar). */
  groundRing(pos: THREE.Vector3, palette: FxPalette, radius: number, opts: { count?: number; size?: number; life?: number } = {}): void {
    const count = this.n(opts.count ?? 70);
    const size = opts.size ?? 1.3;
    const life = opts.life ?? 0.55;
    const pal = this.pi(palette);
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + rnd(-0.05, 0.05);
      const spd = (radius / life) * rnd(0.85, 1.1);
      this.glow.emit(pos.x + Math.cos(a) * 0.6, pos.y + 0.25, pos.z + Math.sin(a) * 0.6,
        Math.cos(a) * spd, rnd(0.5, 2.5), Math.sin(a) * spd, life * rnd(0.8, 1.1), size * 0.7, size * 2.2, pal, 2.0, 0, 0.8);
    }
    if (PALETTES[palette].smoke) {
      const sc = this.n(count * 0.35);
      for (let i = 0; i < sc; i++) {
        const a = Math.random() * Math.PI * 2;
        const spd = (radius / life) * rnd(0.3, 0.6);
        this.smoke.emit(pos.x, pos.y + 0.4, pos.z, Math.cos(a) * spd, rnd(0.4, 1.5), Math.sin(a) * spd,
          life * 2.6, size, size * 4.0, pal, 2.4, 0.8, 0.45);
      }
    }
  }

  update(dt: number, viewH: number): void {
    this.time += dt;
    this.glow.update(dt, this.time, viewH, false);
    this.smoke.update(dt, this.time, viewH, true);
  }

  clear(): void {
    this.glow.clear();
    this.smoke.clear();
  }
}
