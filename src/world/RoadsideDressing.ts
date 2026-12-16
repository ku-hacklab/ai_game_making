import * as THREE from 'three';
import type { AssetManager } from '../core/AssetManager';
import type { BakedTextures } from '../shaders/TextureBaker';
import type { TerrainSystem } from './TerrainSystem';
import {
  GOTHIC_BRIDGE_POS,
  RIVER_CONTROL_POINTS,
  ROAD_CONTROL_POINTS,
  WATERFALL_POS,
  WIND_GEYSERS,
  ZONES,
  getZoneAtPosition,
} from './WorldMapConfig';

/**
 * Pure-visual roadside & zone dressing for Zones 0-3 (no collision, no lights).
 * Everything is baked into world-space merged geometry per zone + material, so draw calls stay tiny:
 *   zone 0: opaque + glow                         2
 *   zone 1: opaque + glow                         2
 *   zone 2: opaque + glow + ferns + flora tufts   4
 *   zone 3: opaque + glow + banners               3   => 11 draw calls total
 */

type RGB = [number, number, number];
type VFn = (p: THREE.Vector3) => RGB;

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function n3(x: number, y: number, z: number, s: number): number {
  return (
    Math.sin(x * 1.9 + y * 3.1 + z * 0.7 + s) * Math.sin(y * 2.3 - z * 1.7 + x * 0.5 + s * 1.3) * Math.sin(z * 2.9 + x * 1.3 - s * 0.7) +
    0.5 * Math.sin(x * 4.7 - z * 3.9 + s * 2.1) * Math.sin(y * 5.3 + x * 2.2)
  );
}

function hashPos(x: number, y: number, z: number): number {
  const n = Math.sin(x * 127.1 + y * 269.5 + z * 311.7) * 43758.5453;
  return n - Math.floor(n);
}

function smooth(e0: number, e1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - e0) / Math.max(e1 - e0, 0.0001)));
  return t * t * (3 - 2 * t);
}

function distToPolyline(x: number, z: number, pts: readonly THREE.Vector2[]): number {
  let best = Infinity;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const dx = b.x - a.x;
    const dz = b.y - a.y;
    const t = Math.min(1, Math.max(0, ((x - a.x) * dx + (z - a.y) * dz) / Math.max(dx * dx + dz * dz, 0.0001)));
    const d = Math.hypot(x - (a.x + dx * t), z - (a.y + dz * t));
    if (d < best) best = d;
  }
  return best;
}

/** Accumulates transformed, non-indexed triangles into one world-space geometry. */
class GeoBuilder {
  private readonly pos: number[] = [];
  private readonly nrm: number[] = [];
  private readonly uv: number[] = [];
  private readonly col: number[] = [];
  private readonly ext: number[] = [];
  private readonly lp = new THREE.Vector3();
  private readonly wp = new THREE.Vector3();
  private readonly wn = new THREE.Vector3();
  private readonly nm = new THREE.Matrix3();

  constructor(
    private readonly colorName = 'color',
    private readonly extName: string | null = null,
  ) {}

  get empty(): boolean {
    return this.pos.length === 0;
  }

  add(src: THREE.BufferGeometry, m: THREE.Matrix4, color: RGB | VFn, ext: RGB | VFn = [0, 0, 0]): void {
    const p = src.attributes.position;
    const n = src.attributes.normal;
    const t = src.attributes.uv;
    this.nm.getNormalMatrix(m);
    for (let i = 0; i < p.count; i++) {
      this.lp.fromBufferAttribute(p, i);
      this.wp.copy(this.lp).applyMatrix4(m);
      this.wn.fromBufferAttribute(n, i).applyMatrix3(this.nm).normalize();
      this.pos.push(this.wp.x, this.wp.y, this.wp.z);
      this.nrm.push(this.wn.x, this.wn.y, this.wn.z);
      if (t) this.uv.push(t.getX(i), t.getY(i));
      else this.uv.push(0, 0);
      const c = typeof color === 'function' ? color(this.lp) : color;
      this.col.push(c[0], c[1], c[2]);
      const e = typeof ext === 'function' ? ext(this.lp) : ext;
      this.ext.push(e[0], e[1], e[2]);
    }
  }

  /** Raw world-space quad (a,b,c,d counter-clockwise seen from above). */
  addQuad(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3, color: RGB, ext: RGB): void {
    const tri = [a, b, c, a, c, d];
    const uvs = [0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1];
    for (let i = 0; i < 6; i++) {
      const v = tri[i];
      this.pos.push(v.x, v.y, v.z);
      this.nrm.push(0, 1, 0);
      this.uv.push(uvs[i * 2], uvs[i * 2 + 1]);
      this.col.push(color[0], color[1], color[2]);
      this.ext.push(ext[0], ext[1], ext[2]);
    }
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nrm, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute(this.colorName, new THREE.Float32BufferAttribute(this.col, 3));
    if (this.extName) g.setAttribute(this.extName, new THREE.Float32BufferAttribute(this.ext, 3));
    g.computeBoundingSphere();
    g.computeBoundingBox();
    return g;
  }
}

const GLOW_VERT = /* glsl */ `
attribute vec3 aCol;
attribute vec3 aGlow; // phase, amplitude, speed
uniform float uTime;
varying vec3 vColor;
#include <common>
#include <fog_pars_vertex>
void main() {
  float pulse = 0.5 + 0.5 * sin(uTime * aGlow.z + aGlow.x);
  float flick = 0.5 + 0.5 * sin(uTime * aGlow.z * 3.7 + aGlow.x * 2.3);
  float k = 1.0 - aGlow.y + aGlow.y * (pulse * 0.8 + flick * 0.2);
  vColor = aCol * max(k, 0.0001);
  vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}
`;

const GLOW_FRAG = /* glsl */ `
varying vec3 vColor;
#include <common>
#include <fog_pars_fragment>
void main() {
  vec3 col = vColor;
  #ifdef USE_FOG
    #ifdef FOG_EXP2
      float ff = 1.0 - exp(-fogDensity * fogDensity * vFogDepth * vFogDepth);
    #else
      float ff = smoothstep(fogNear, max(fogFar, fogNear + 0.0001), vFogDepth);
    #endif
    col *= 1.0 - clamp(ff, 0.0, 1.0) * 0.85;
  #endif
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}
`;

const FLORA_VERT = /* glsl */ `
attribute vec3 aCol;
attribute vec3 aGlow;
uniform float uTime;
varying vec3 vColor;
varying vec2 vUv;
#include <common>
#include <fog_pars_vertex>
void main() {
  vUv = uv;
  float pulse = 0.5 + 0.5 * sin(uTime * aGlow.z + aGlow.x);
  vColor = aCol * (1.0 - aGlow.y + aGlow.y * pulse);
  vec3 p = position;
  p.xz += vec2(sin(uTime * 1.3 + aGlow.x), cos(uTime * 1.1 + aGlow.x)) * 0.06 * uv.y;
  vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}
`;

const FLORA_FRAG = /* glsl */ `
uniform sampler2D uMap;
varying vec3 vColor;
varying vec2 vUv;
#include <common>
#include <fog_pars_fragment>
void main() {
  vec4 t = texture2D(uMap, vUv);
  if (t.a < 0.4) discard;
  float lum = dot(t.rgb, vec3(0.299, 0.587, 0.114));
  vec3 col = vColor * (0.35 + lum * 2.4);
  #ifdef USE_FOG
    #ifdef FOG_EXP2
      float ff = 1.0 - exp(-fogDensity * fogDensity * vFogDepth * vFogDepth);
    #else
      float ff = smoothstep(fogNear, max(fogFar, fogNear + 0.0001), vFogDepth);
    #endif
    col = mix(col, fogColor, clamp(ff, 0.0, 1.0) * 0.8);
  #endif
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}
`;

export class RoadsideDressing {
  /** One Group per zone id 0..3 (index = zone). */
  readonly zoneGroups: THREE.Group[] = [];

  private readonly uTime = { value: 0 };
  private readonly rand = mulberry32(31337);
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly e = new THREE.Euler();
  private readonly v = new THREE.Vector3();
  private readonly s = new THREE.Vector3();
  private readonly tmp = new THREE.Vector3();

  private readonly opaque: GeoBuilder[] = [];
  private readonly glow: GeoBuilder[] = [];
  private readonly ferns = new GeoBuilder('color');
  private readonly flora = new GeoBuilder('aCol', 'aGlow');
  private readonly banners = new GeoBuilder('color', 'aWave');

  // Unit templates (non-indexed)
  private readonly rocks: THREE.BufferGeometry[];
  private readonly drift: THREE.BufferGeometry;
  private readonly box: THREE.BufferGeometry;
  private readonly cyl6: THREE.BufferGeometry;
  private readonly cyl8: THREE.BufferGeometry;
  private readonly column: THREE.BufferGeometry;
  private readonly cone4: THREE.BufferGeometry;
  private readonly octa: THREE.BufferGeometry;
  private readonly spires: THREE.BufferGeometry[];
  private readonly card: THREE.BufferGeometry;
  private readonly beam: THREE.BufferGeometry;
  private readonly bannerCloth: THREE.BufferGeometry[];

  constructor(
    private readonly terrain: TerrainSystem,
    private readonly textures: BakedTextures,
    _assets: AssetManager,
  ) {
    for (let i = 0; i < 4; i++) {
      const g = new THREE.Group();
      g.name = `RoadsideDressing_zone${i}`;
      this.zoneGroups.push(g);
      this.opaque.push(new GeoBuilder('color'));
      this.glow.push(new GeoBuilder('aCol', 'aGlow'));
    }

    this.rocks = [0, 1, 2].map((i) => this.makeRock(i * 7.3 + 1.1, 1, 0.3));
    this.drift = this.makeRock(4.2, 2, 0.16);
    this.box = new THREE.BoxGeometry(1, 1, 1).toNonIndexed();
    this.cyl6 = new THREE.CylinderGeometry(0.5, 0.5, 1, 6, 1).toNonIndexed();
    this.cyl8 = new THREE.CylinderGeometry(0.5, 0.5, 1, 8, 1).toNonIndexed();
    this.column = this.makeColumn();
    this.cone4 = new THREE.ConeGeometry(0.5, 1, 4).toNonIndexed();
    this.octa = new THREE.OctahedronGeometry(1, 0);
    this.spires = [0, 1, 2].map((i) => this.makeSpire(i * 3.7 + 0.4));
    this.card = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0).toNonIndexed();
    this.beam = new THREE.PlaneGeometry(1, 1, 4, 6).translate(0, 0.5, 0).toNonIndexed();
    this.bannerCloth = [0, 1].map((i) => this.makeBanner(i * 5.1 + 0.3));

    this.buildRoad();
    this.buildFrostfang();
    this.buildCursedForest();
    this.buildSpire();
    this.finalize();
  }

  update(elapsed: number): void {
    this.uTime.value = elapsed;
  }

  // ---------------------------------------------------------------- templates
  private makeRock(seed: number, detail: number, amp: number): THREE.BufferGeometry {
    const g = new THREE.IcosahedronGeometry(1, detail);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      this.v.fromBufferAttribute(p, i);
      const k = 1 + n3(this.v.x * 1.7, this.v.y * 1.7, this.v.z * 1.7, seed) * amp;
      this.v.multiplyScalar(k);
      this.v.y = Math.max(this.v.y, -0.55);
      p.setXYZ(i, this.v.x, this.v.y, this.v.z);
    }
    g.computeVertexNormals();
    return g;
  }

  private makeColumn(): THREE.BufferGeometry {
    const g = new THREE.CylinderGeometry(0.5, 0.56, 1, 10, 1).toNonIndexed();
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i);
      if (y > 0.4) p.setY(i, 0.5 - hashPos(p.getX(i), 0, p.getZ(i)) * 0.38);
    }
    g.computeVertexNormals();
    return g;
  }

  private makeSpire(seed: number): THREE.BufferGeometry {
    const g = new THREE.CylinderGeometry(0.08, 0.6, 1, 6, 5).toNonIndexed();
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      this.v.fromBufferAttribute(p, i);
      const r = 1 + n3(this.v.x * 3, this.v.y * 6, this.v.z * 3, seed) * 0.22;
      const lean = (this.v.y + 0.5) * (this.v.y + 0.5) * 0.12;
      p.setXYZ(i, this.v.x * r + lean, this.v.y, this.v.z * r);
    }
    g.computeVertexNormals();
    return g;
  }

  private makeBanner(seed: number): THREE.BufferGeometry {
    // local x 0..1 (hangs from crossbar), y 0 (bottom) .. 1 (top)
    const g = new THREE.PlaneGeometry(1, 1, 5, 8).translate(0.5, 0.5, 0);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i);
      const y = p.getY(i);
      if (y < 0.3) {
        const tear = hashPos(x * 7 + seed, seed, 1) * 0.28 * (1 - y / 0.3);
        p.setY(i, y + tear);
      }
    }
    const ng = g.toNonIndexed();
    ng.computeVertexNormals();
    return ng;
  }

  // ---------------------------------------------------------------- helpers
  private r(a: number, b: number): number {
    return a + (b - a) * this.rand();
  }

  private h(x: number, z: number): number {
    return this.terrain.getTerrainHeight(x, z);
  }

  private zoneOf(x: number, y: number, z: number): number {
    this.tmp.set(x, Math.min(y, 50), z);
    return Math.min(3, Math.max(0, getZoneAtPosition(this.tmp).id));
  }

  /** Placement validity: road corridor, arenas, shrines, geysers, bridge, waterfall, village plateau. */
  private clear(x: number, z: number, roadMin = 4.5, pad = 1): boolean {
    if (distToPolyline(x, z, ROAD_CONTROL_POINTS) < roadMin) return false;
    for (let i = 0; i < 4; i++) {
      const zc = ZONES[i];
      if (Math.hypot(x - zc.shrinePos.x, z - zc.shrinePos.z) < 9 + pad) return false;
      if (zc.arenaCenter && zc.arenaRadius !== undefined) {
        if (Math.hypot(x - zc.arenaCenter.x, z - zc.arenaCenter.z) < zc.arenaRadius + pad) return false;
      }
    }
    if (Math.hypot(x, z - 140) < 46) return false;
    for (const g of WIND_GEYSERS) if (Math.hypot(x - g.pos.x, z - g.pos.z) < 8 + pad) return false;
    if (Math.hypot(x - GOTHIC_BRIDGE_POS.x, z - GOTHIC_BRIDGE_POS.z) < 12 + pad) return false;
    if (Math.hypot(x - WATERFALL_POS.x, z - WATERFALL_POS.z) < 18 + pad) return false;
    return true;
  }

  private put(px: number, py: number, pz: number, rx: number, ry: number, rz: number, sx: number, sy: number, sz: number): THREE.Matrix4 {
    this.e.set(rx, ry, rz, 'YXZ');
    this.q.setFromEuler(this.e);
    this.v.set(px, py, pz);
    this.s.set(sx, sy, sz);
    return this.m.compose(this.v, this.q, this.s);
  }

  private tint(c: RGB, v = 0.12): RGB {
    const k = 1 + (this.rand() - 0.5) * 2 * v;
    return [c[0] * k, c[1] * k, c[2] * k];
  }

  private rock(zone: number, x: number, y: number, z: number, sx: number, sy: number, sz: number, col: RGB): void {
    const tpl = this.rocks[Math.floor(this.rand() * 3)];
    this.opaque[zone].add(tpl, this.put(x, y, z, this.r(-0.2, 0.2), this.r(0, Math.PI * 2), this.r(-0.2, 0.2), sx, sy, sz), this.tint(col));
  }

  private snowCap(zone: number, x: number, y: number, z: number, sx: number, sz: number): void {
    this.opaque[zone].add(this.drift, this.put(x, y, z, 0, this.r(0, 6.28), 0, sx, Math.min(sx, sz) * 0.28, sz), this.tint([1.55, 1.62, 1.75], 0.05));
  }

  private crossCard(b: GeoBuilder, tpl: THREE.BufferGeometry, x: number, y: number, z: number, w: number, hgt: number, col: RGB, ext: RGB): void {
    const yaw = this.r(0, Math.PI);
    const tilt = this.r(-0.15, 0.15);
    b.add(tpl, this.put(x, y, z, tilt, yaw, 0, w, hgt, 1), col, ext);
    b.add(tpl, this.put(x, y, z, tilt, yaw + Math.PI / 2, 0, w, hgt, 1), col, ext);
  }

  private curve(pts: readonly THREE.Vector2[]): THREE.CatmullRomCurve3 {
    return new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(p.x, 0, p.y)), false, 'catmullrom', 0.5);
  }

  // ---------------------------------------------------------------- road (all zones)
  private buildRoad(): void {
    const curve = this.curve(ROAD_CONTROL_POINTS);
    const L = curve.getLength();
    const p = new THREE.Vector3();
    const t = new THREE.Vector3();
    const sample = (s: number, off: number, side: number): { x: number; z: number; nx: number; nz: number; tx: number; tz: number } => {
      const u = Math.min(1, Math.max(0, s / L));
      curve.getPointAt(u, p);
      curve.getTangentAt(u, t);
      const nx = -t.z * side;
      const nz = t.x * side;
      return { x: p.x + nx * off, z: p.z + nz * off, nx, nz, tx: t.x, tz: t.z };
    };
    const stone: RGB = [0.62, 0.6, 0.55];

    // Weathered mile-marker stones
    let side = 1;
    for (let s = 24; s < L; s += this.r(34, 46)) {
      side = -side;
      const a = sample(s, this.r(5.0, 6.0), side);
      if (!this.clear(a.x, a.z, 4.6)) continue;
      const y = this.h(a.x, a.z);
      const zn = this.zoneOf(a.x, y, a.z);
      const yaw = Math.atan2(a.tx, a.tz);
      const lx = this.r(-0.12, 0.12);
      const lz = this.r(-0.12, 0.12);
      this.opaque[zn].add(this.box, this.put(a.x, y + 0.4, a.z, lx, yaw, lz, 0.55, 1.2, 0.32), this.tint(stone));
      this.opaque[zn].add(this.cone4, this.put(a.x, y + 1.12, a.z, lx, yaw + Math.PI / 4, lz, 0.74, 0.28, 0.74), this.tint([0.55, 0.56, 0.5]));
      this.rock(zn, a.x + a.nx * 0.5, y, a.z + a.nz * 0.5, 0.3, 0.2, 0.3, [0.4, 0.45, 0.32]);
    }

    // Rustic lantern posts (emissive box, no lights)
    side = -1;
    for (let s = 12; s < L; s += this.r(20, 27)) {
      side = -side;
      const a = sample(s, this.r(5.2, 5.8), side);
      if (!this.clear(a.x, a.z, 4.8)) continue;
      const y = this.h(a.x, a.z);
      const zn = this.zoneOf(a.x, y, a.z);
      const dx = -a.nx;
      const dz = -a.nz; // towards road
      const armYaw = Math.atan2(-dz, dx);
      const wood: RGB = [0.32, 0.22, 0.15];
      this.opaque[zn].add(this.cyl6, this.put(a.x, y + 1.35, a.z, 0, 0, 0, 0.18, 2.9, 0.18), this.tint(wood));
      this.opaque[zn].add(this.box, this.put(a.x + dx * 0.4, y + 2.72, a.z + dz * 0.4, 0, armYaw, 0, 0.95, 0.09, 0.09), this.tint(wood));
      const lx = a.x + dx * 0.78;
      const lz = a.z + dz * 0.78;
      this.opaque[zn].add(this.cone4, this.put(lx, y + 2.54, lz, 0, armYaw + Math.PI / 4, 0, 0.46, 0.18, 0.46), [0.18, 0.16, 0.15]);
      this.opaque[zn].add(this.box, this.put(lx, y + 2.13, lz, 0, armYaw, 0, 0.34, 0.06, 0.34), [0.18, 0.16, 0.15]);
      const warm: RGB = zn === 1 ? [0.55, 0.85, 1.25] : zn === 2 ? [0.85, 0.55, 1.3] : [1.5, 0.75, 0.28];
      this.glow[zn].add(this.box, this.put(lx, y + 2.32, lz, 0, armYaw, 0, 0.26, 0.34, 0.26), warm, [this.r(0, 6.28), 0.22, this.r(2.0, 3.2)]);
    }

    // Low broken stone wall segments parallel to the road
    for (let s = 30; s < L; s += this.r(26, 42)) {
      if (this.rand() < 0.35) continue;
      const sd = this.rand() < 0.5 ? -1 : 1;
      const off = this.r(6.2, 7.2);
      const blocks = 3 + Math.floor(this.rand() * 4);
      const start = sample(s, off, sd);
      if (!this.clear(start.x, start.z, 5.5)) continue;
      const zn = this.zoneOf(start.x, this.h(start.x, start.z), start.z);
      const yaw = Math.atan2(start.tx, start.tz) + Math.PI / 2;
      let along = 0;
      for (let b = 0; b < blocks; b++) {
        const len = this.r(1.0, 1.5);
        const gap = this.rand() < 0.25 ? this.r(0.6, 1.4) : 0.05;
        const x = start.x + start.tx * (along + len / 2);
        const z = start.z + start.tz * (along + len / 2);
        along += len + gap;
        if (!this.clear(x, z, 5.5)) continue;
        const hh = this.r(0.35, 1.25);
        const y = this.h(x, z);
        this.opaque[zn].add(this.box, this.put(x, y + hh / 2 - 0.12, z, this.r(-0.05, 0.05), yaw + this.r(-0.06, 0.06), this.r(-0.06, 0.06), len, hh, 0.58), this.tint(stone, 0.15));
        if (this.rand() < 0.35) {
          const fx = x + start.nx * this.r(0.7, 1.3);
          const fz = z + start.nz * this.r(0.7, 1.3);
          this.opaque[zn].add(this.box, this.put(fx, this.h(fx, fz) + 0.15, fz, this.r(-0.3, 0.3), this.r(0, 6.28), this.r(-0.3, 0.3), 0.6, 0.4, 0.45), this.tint(stone, 0.15));
        }
      }
    }

    // Boulder clusters on the outside of bends
    for (let i = 1; i < ROAD_CONTROL_POINTS.length - 1; i++) {
      const a = ROAD_CONTROL_POINTS[i - 1];
      const b = ROAD_CONTROL_POINTS[i];
      const c = ROAD_CONTROL_POINTS[i + 1];
      const d1x = b.x - a.x;
      const d1z = b.y - a.y;
      const d2x = c.x - b.x;
      const d2z = c.y - b.y;
      const cross = d1x * d2z - d1z * d2x;
      const l1 = Math.hypot(d1x, d1z) || 1;
      const l2 = Math.hypot(d2x, d2z) || 1;
      // bisector of outward normals
      const sgn = cross > 0 ? 1 : -1;
      let ox = (d1z / l1 + d2z / l2) * sgn;
      let oz = (-d1x / l1 - d2x / l2) * sgn;
      const ol = Math.hypot(ox, oz) || 1;
      ox /= ol;
      oz /= ol;
      const cx = b.x + ox * this.r(8, 10);
      const cz = b.y + oz * this.r(8, 10);
      const n = 3 + Math.floor(this.rand() * 3);
      for (let k = 0; k < n; k++) {
        const x = cx + this.r(-2.5, 2.5);
        const z = cz + this.r(-2.5, 2.5);
        const sz = this.r(0.6, 1.8);
        if (!this.clear(x, z, 4.5 + sz)) continue;
        const y = this.h(x, z);
        const zn = this.zoneOf(x, y, z);
        const col: RGB = zn === 3 ? [0.22, 0.19, 0.18] : zn === 2 ? [0.42, 0.48, 0.36] : [0.55, 0.56, 0.58];
        this.rock(zn, x, y + sz * 0.25, z, sz * this.r(0.9, 1.3), sz * this.r(0.6, 0.9), sz, col);
        if (zn === 1) this.snowCap(zn, x, y + sz * 0.75, z, sz * 0.8, sz * 0.75);
      }
    }
  }

  // ---------------------------------------------------------------- zone 1
  private buildFrostfang(): void {
    const Z = 1;
    const zone = ZONES[1];
    const river = this.curve(RIVER_CONTROL_POINTS);
    const L = river.getLength();
    const p = new THREE.Vector3();
    const t = new THREE.Vector3();
    const iceRock: RGB = [0.5, 0.56, 0.64];

    // Snow-dusted boulders & frozen driftwood along the riverbanks
    for (let s = 4; s < L; s += this.r(5, 8)) {
      river.getPointAt(s / L, p);
      river.getTangentAt(s / L, t);
      for (const side of [-1, 1]) {
        if (this.rand() < 0.4) continue;
        const off = this.r(3.5, 8);
        const x = p.x - t.z * side * off;
        const z = p.z + t.x * side * off;
        if (!this.clear(x, z, 6)) continue;
        const y = this.h(x, z);
        if (this.zoneOf(x, y, z) !== Z) continue;
        if (this.rand() < 0.62) {
          const sz = this.r(0.7, 2.0);
          this.rock(Z, x, y + sz * 0.2, z, sz * this.r(1, 1.4), sz * this.r(0.55, 0.85), sz, iceRock);
          this.snowCap(Z, x, y + sz * 0.68, z, sz * 0.9, sz * 0.85);
        } else {
          const len = this.r(3, 5.2);
          const rad = this.r(0.22, 0.38);
          const yaw = Math.atan2(t.x, t.z) + this.r(-0.6, 0.6);
          const tilt = this.r(-0.08, 0.08);
          const drift: RGB = [0.58, 0.6, 0.64];
          this.opaque[Z].add(this.cyl6, this.put(x, y + rad * 0.6, z, Math.PI / 2 + tilt, yaw, 0, rad * 2, len, rad * 2), this.tint(drift));
          this.opaque[Z].add(this.box, this.put(x, y + rad * 1.45, z, tilt, yaw, 0, rad * 1.1, 0.08, len * 0.8), [1.5, 1.58, 1.7]);
          const bx = x + Math.sin(yaw) * len * 0.25;
          const bz = z + Math.cos(yaw) * len * 0.25;
          this.opaque[Z].add(this.cyl6, this.put(bx, y + rad * 1.3, bz, this.r(0.5, 0.9), yaw + Math.PI / 2, 0, rad * 0.6, len * 0.3, rad * 0.6), this.tint(drift));
        }
      }
    }

    // Stone cairns at the Gothic bridge approaches
    const bi = ROAD_CONTROL_POINTS.findIndex((q) => Math.abs(q.x - GOTHIC_BRIDGE_POS.x) < 0.5 && Math.abs(q.y - GOTHIC_BRIDGE_POS.z) < 0.5);
    if (bi > 0 && bi < ROAD_CONTROL_POINTS.length - 1) {
      for (const nb of [ROAD_CONTROL_POINTS[bi - 1], ROAD_CONTROL_POINTS[bi + 1]]) {
        let dx = nb.x - GOTHIC_BRIDGE_POS.x;
        let dz = nb.y - GOTHIC_BRIDGE_POS.z;
        const dl = Math.hypot(dx, dz) || 1;
        dx /= dl;
        dz /= dl;
        for (const side of [-1, 1]) {
          const along = this.r(15, 19);
          const x = GOTHIC_BRIDGE_POS.x + dx * along - dz * side * 5.6;
          const z = GOTHIC_BRIDGE_POS.z + dz * along + dx * side * 5.6;
          if (!this.clear(x, z, 4.8, 0)) continue;
          const zn = this.zoneOf(x, 2, z);
          let y = this.h(x, z);
          const levels = 4 + Math.floor(this.rand() * 3);
          for (let k = 0; k < levels; k++) {
            const rr = 0.62 - k * (0.38 / levels);
            const hh = rr * 0.55;
            this.rock(zn, x + this.r(-0.05, 0.05), y + hh * 0.5, z + this.r(-0.05, 0.05), rr, hh, rr * this.r(0.85, 1.1), [0.52, 0.53, 0.55]);
            y += hh * 0.85;
          }
          this.snowCap(zn, x, y + 0.02, z, 0.26, 0.24);
        }
      }
    }

    // Translucent cyan frost crystal clusters ringing Frostfang's arena
    const ac = zone.arenaCenter!;
    const ar = zone.arenaRadius ?? 24;
    const clusters = 22;
    for (let i = 0; i < clusters; i++) {
      const ang = (i / clusters) * Math.PI * 2 + this.r(-0.1, 0.1);
      const rad = ar + this.r(2.5, 8);
      const cx = ac.x + Math.cos(ang) * rad;
      const cz = ac.z + Math.sin(ang) * rad;
      if (!this.clear(cx, cz, 6.5, 2)) continue;
      const y = this.h(cx, cz);
      const n = 3 + Math.floor(this.rand() * 4);
      for (let k = 0; k < n; k++) {
        const x = cx + this.r(-1.2, 1.2);
        const z = cz + this.r(-1.2, 1.2);
        const hh = this.r(1.3, 4.2) * (k === 0 ? 1.25 : 1);
        const w = this.r(0.22, 0.5);
        const rx = this.r(-0.45, 0.45);
        const rz = this.r(-0.45, 0.45);
        const yaw = this.r(0, 6.28);
        this.opaque[Z].add(this.octa, this.put(x, y + hh * 0.3, z, rx, yaw, rz, w * 0.62, hh * 0.62, w * 0.62), [0.16, 0.3, 0.42]);
        this.glow[Z].add(this.octa, this.put(x, y + hh * 0.3, z, rx, yaw, rz, w, hh, w), (lp) => {
          const k2 = 0.35 + 0.45 * (lp.y + 1) * 0.5;
          return [0.18 * k2, 0.75 * k2, 1.0 * k2];
        }, [this.r(0, 6.28), 0.35, this.r(0.6, 1.2)]);
      }
      this.rock(Z, cx, y, cz, 1.1, 0.35, 1.0, iceRock);
    }

    // Low snow-drift mounds
    for (let i = 0, placed = 0; i < 160 && placed < 30; i++) {
      const a = this.r(0, Math.PI * 2);
      const d = Math.sqrt(this.rand()) * zone.radius * 0.95;
      const x = zone.center.x + Math.cos(a) * d;
      const z = zone.center.z + Math.sin(a) * d;
      if (!this.clear(x, z, 6.5, 1.5)) continue;
      if (distToPolyline(x, z, RIVER_CONTROL_POINTS) < 10) continue;
      const y = this.h(x, z);
      if (this.zoneOf(x, y, z) !== Z) continue;
      const sx = this.r(2.4, 5);
      const sy = this.r(0.3, 0.75);
      this.opaque[Z].add(this.drift, this.put(x, y - sy * 0.25, z, 0, this.r(0, 6.28), 0, sx, sy, sx * this.r(0.5, 0.8)), this.tint([1.5, 1.56, 1.68], 0.05));
      placed++;
    }
  }

  // ---------------------------------------------------------------- zone 2
  private buildCursedForest(): void {
    const Z = 2;
    const zone = ZONES[2];
    const ac = zone.arenaCenter!;
    const ar = zone.arenaRadius ?? 25;
    const randomSpot = (rMax: number, roadMin: number, pad: number): THREE.Vector3 | null => {
      for (let tries = 0; tries < 12; tries++) {
        const a = this.r(0, Math.PI * 2);
        const d = Math.sqrt(this.rand()) * rMax;
        const x = zone.center.x + Math.cos(a) * d;
        const z = zone.center.z + Math.sin(a) * d;
        if (!this.clear(x, z, roadMin, pad)) continue;
        const y = this.h(x, z);
        if (this.zoneOf(x, y, z) !== Z) continue;
        return new THREE.Vector3(x, y, z);
      }
      return null;
    };

    // Fern clusters (crossed alpha cards)
    const fern = (x: number, z: number): void => {
      if (!this.clear(x, z, 5, 0.5)) return;
      const s = this.r(1.0, 1.9);
      this.crossCard(this.ferns, this.card, x, this.h(x, z) - 0.05, z, s * 1.2, s, this.tint([0.85, 1.0, 0.8], 0.15), [0, 0, 0]);
    };
    for (let i = 0; i < 46; i++) {
      const c = randomSpot(70, 5.5, 1);
      if (!c) continue;
      const n = 3 + Math.floor(this.rand() * 3);
      for (let k = 0; k < n; k++) fern(c.x + this.r(-1.8, 1.8), c.z + this.r(-1.8, 1.8));
    }

    // Mossy fallen logs
    const bark: RGB = [0.4, 0.3, 0.22];
    for (let i = 0; i < 12; i++) {
      const c = randomSpot(65, 7.5, 3);
      if (!c) continue;
      const len = this.r(4, 7);
      const rad = this.r(0.35, 0.6);
      const yaw = this.r(0, Math.PI * 2);
      this.opaque[Z].add(this.cyl8, this.put(c.x, c.y + rad * 0.65, c.z, Math.PI / 2 + this.r(-0.06, 0.06), yaw, 0, rad * 2, len, rad * 2), this.tint(bark));
      this.opaque[Z].add(this.drift, this.put(c.x, c.y + rad * 1.4, c.z, 0, yaw, 0, rad * 0.9, rad * 0.35, len * 0.42), this.tint([0.3, 0.5, 0.2]));
      const ex = c.x + Math.sin(yaw) * len * 0.5;
      const ez = c.z + Math.cos(yaw) * len * 0.5;
      fern(ex + this.r(-0.6, 0.6), ez + this.r(-0.6, 0.6));
      fern(c.x + this.r(-1.2, 1.2), c.z + this.r(-1.2, 1.2));
    }

    // Crumbling temple columns & carved ruin stones lining the approach to the Mantis arena
    const ruin: VFn = (lp) => (lp.y > 0.3 ? [0.38, 0.5, 0.3] : [0.6, 0.62, 0.55]);
    const sh = zone.shrinePos;
    const dx0 = ac.x - sh.x;
    const dz0 = ac.z - sh.z;
    const segLen = Math.hypot(dx0, dz0);
    const tx = dx0 / segLen;
    const tz = dz0 / segLen;
    for (let a = 11; a < segLen - ar - 1; a += this.r(6, 8)) {
      for (const side of [-1, 1]) {
        const off = this.r(6.5, 8.5);
        const x = sh.x + tx * a - tz * side * off;
        const z = sh.z + tz * a + tx * side * off;
        if (!this.clear(x, z, 5.5, 1)) continue;
        const y = this.h(x, z);
        const zn = this.zoneOf(x, y, z);
        const pick = this.rand();
        if (pick < 0.5) {
          const hh = this.r(1.8, 4.8);
          this.opaque[zn].add(this.box, this.put(x, y + 0.2, z, 0, this.r(0, 1.5), 0, 1.5, 0.55, 1.5), this.tint([0.55, 0.56, 0.5]));
          this.opaque[zn].add(this.column, this.put(x, y + 0.45 + hh / 2, z, this.r(-0.06, 0.06), this.r(0, 6.28), this.r(-0.06, 0.06), 1.05, hh, 1.05), ruin);
        } else if (pick < 0.75) {
          const yaw = this.r(0, 6.28);
          const l1 = this.r(1.6, 2.6);
          this.opaque[zn].add(this.column, this.put(x, y + 0.45, z, Math.PI / 2, yaw, 0, 0.95, l1, 0.95), ruin);
          const ox = x + Math.sin(yaw) * (l1 * 0.5 + 0.9);
          const oz = z + Math.cos(yaw) * (l1 * 0.5 + 0.9);
          this.opaque[zn].add(this.column, this.put(ox, this.h(ox, oz) + 0.42, oz, Math.PI / 2 + 0.1, yaw + 0.25, 0, 0.9, this.r(1.1, 1.8), 0.9), ruin);
        } else {
          const yaw = this.r(0, 6.28);
          const bw = this.r(1.2, 1.8);
          const bh = this.r(0.8, 1.3);
          this.opaque[zn].add(this.box, this.put(x, y + bh / 2 - 0.1, z, this.r(-0.1, 0.1), yaw, this.r(-0.1, 0.1), bw, bh, 0.8), ruin);
          // carved relief band + glyph panel
          this.opaque[zn].add(this.box, this.put(x, y + bh * 0.55, z, 0, yaw, 0, bw * 1.04, 0.12, 0.86), this.tint([0.48, 0.47, 0.42]));
          this.opaque[zn].add(this.box, this.put(x, y + bh * 0.3, z, 0, yaw, 0, bw * 0.5, bh * 0.28, 0.88), this.tint([0.35, 0.36, 0.32]));
          this.opaque[zn].add(this.box, this.put(x + this.r(-1, 1), y + 0.15, z + this.r(-1, 1), this.r(-0.3, 0.3), this.r(0, 6), 0, 0.6, 0.35, 0.5), ruin);
        }
      }
    }

    // Glowing emerald / violet flora tufts
    for (let i = 0; i < 30; i++) {
      const c = randomSpot(70, 5, 0.5);
      if (!c) continue;
      const col: RGB = this.rand() < 0.5 ? [0.18, 1.0, 0.5] : [0.75, 0.32, 1.1];
      const n = 2 + Math.floor(this.rand() * 2);
      for (let k = 0; k < n; k++) {
        const x = c.x + this.r(-0.9, 0.9);
        const z = c.z + this.r(-0.9, 0.9);
        if (!this.clear(x, z, 5, 0.5)) continue;
        const s = this.r(0.55, 1.0);
        this.crossCard(this.flora, this.card, x, this.h(x, z) - 0.03, z, s, s * 0.9, this.tint(col, 0.1), [this.r(0, 6.28), 0.4, this.r(0.8, 1.6)]);
      }
    }

    // Angled additive sunbeam planes
    for (let i = 0; i < 7; i++) {
      const c = randomSpot(55, 7, 2);
      if (!c) continue;
      const w = this.r(2.5, 4.2);
      const hh = this.r(18, 26);
      const yaw = this.r(0, Math.PI);
      const beamCol: VFn = (lp) => {
        const k = smooth(0, 0.3, lp.y) * (1 - smooth(0.7, 1, lp.y)) * (1 - Math.abs(lp.x) * 2) * 0.22;
        return [0.55 * k, 0.5 * k, 0.85 * k];
      };
      const ext: RGB = [this.r(0, 6.28), 0.3, this.r(0.2, 0.45)];
      this.glow[Z].add(this.beam, this.put(c.x, c.y - 0.5, c.z, 0.32, yaw, 0, w, hh, 1), beamCol, ext);
      this.glow[Z].add(this.beam, this.put(c.x, c.y - 0.5, c.z, 0.32, yaw, 0, w, hh, 1).multiply(new THREE.Matrix4().makeRotationY(Math.PI / 2)), beamCol, ext);
    }
  }

  // ---------------------------------------------------------------- zone 3
  private buildSpire(): void {
    const Z = 3;
    const curve = this.curve(ROAD_CONTROL_POINTS);
    const L = curve.getLength();
    const p = new THREE.Vector3();
    const t = new THREE.Vector3();
    const at = (s: number, off: number, side: number): { x: number; z: number; nx: number; nz: number; tx: number; tz: number } => {
      const u = Math.min(1, Math.max(0, s / L));
      curve.getPointAt(u, p);
      curve.getTangentAt(u, t);
      const nx = -t.z * side;
      const nz = t.x * side;
      return { x: p.x + nx * off, z: p.z + nz * off, nx, nz, tx: t.x, tz: t.z };
    };
    const inZone3 = (x: number, z: number): boolean => this.zoneOf(x, this.h(x, z), z) === Z;
    const basalt: VFn = (lp) => {
      const k = smooth(-0.5, -0.2, lp.y);
      return [0.17 + (1 - k) * 0.12, 0.13 + (1 - k) * 0.03, 0.13];
    };
    const ash: RGB = [0.2, 0.17, 0.16];

    // Jagged basalt spires framing the climb
    for (let s = 0; s < L; s += this.r(8, 12)) {
      const side = this.rand() < 0.5 ? -1 : 1;
      const a = at(s, this.r(10, 17), side);
      if (!inZone3(a.x, a.z) || !this.clear(a.x, a.z, 8.5, 4)) continue;
      const n = 1 + Math.floor(this.rand() * 3);
      for (let k = 0; k < n; k++) {
        const x = a.x + (k === 0 ? 0 : this.r(-2.5, 2.5));
        const z = a.z + (k === 0 ? 0 : this.r(-2.5, 2.5));
        if (!this.clear(x, z, 8, 4)) continue;
        const y = Math.min(this.h(x, z), this.h(x + 1.5, z), this.h(x - 1.5, z), this.h(x, z + 1.5), this.h(x, z - 1.5));
        const hh = this.r(6, 16) * (k === 0 ? 1 : 0.55);
        const rr = this.r(1.1, 2.3) * (k === 0 ? 1 : 0.65);
        const tpl = this.spires[Math.floor(this.rand() * 3)];
        this.opaque[Z].add(tpl, this.put(x, y + hh * 0.5 - 1.2, z, this.r(-0.12, 0.12), this.r(0, 6.28), this.r(-0.12, 0.12), rr * 2, hh, rr * 2), basalt);
      }
    }

    // Cracked volcanic rubble piles
    for (let i = 0, placed = 0; i < 80 && placed < 16; i++) {
      const s = this.r(0, L);
      const a = at(s, this.r(5.8, 11), this.rand() < 0.5 ? -1 : 1);
      if (!inZone3(a.x, a.z) || !this.clear(a.x, a.z, 5.5, 1)) continue;
      placed++;
      const n = 6 + Math.floor(this.rand() * 6);
      for (let k = 0; k < n; k++) {
        const x = a.x + this.r(-1.8, 1.8);
        const z = a.z + this.r(-1.8, 1.8);
        if (!this.clear(x, z, 4.6, 0.5)) continue;
        const sz = this.r(0.25, 0.85);
        this.rock(Z, x, this.h(x, z) + sz * 0.15, z, sz * this.r(0.9, 1.4), sz * this.r(0.5, 0.8), sz, ash);
      }
    }

    // Tattered warning banners on poles
    let side = 1;
    for (let s = 0, placed = 0; s < L && placed < 11; s += this.r(14, 20)) {
      side = -side;
      const a = at(s, this.r(5.0, 5.8), side);
      if (!inZone3(a.x, a.z) || !this.clear(a.x, a.z, 4.6, 1)) continue;
      placed++;
      const y = this.h(a.x, a.z);
      const dx = -a.nx;
      const dz = -a.nz;
      const yaw = Math.atan2(-dz, dx);
      const iron: RGB = [0.14, 0.12, 0.12];
      this.opaque[Z].add(this.cyl6, this.put(a.x, y + 2.1, a.z, 0, 0, 0, 0.14, 4.4, 0.14), iron);
      this.opaque[Z].add(this.box, this.put(a.x + dx * 0.6, y + 4.1, a.z + dz * 0.6, 0, yaw, 0, 1.4, 0.08, 0.08), iron);
      this.opaque[Z].add(this.cone4, this.put(a.x, y + 4.45, a.z, 0, 0, 0, 0.22, 0.4, 0.22), iron);
      const bw = this.r(1.0, 1.25);
      const bh = this.r(2.0, 2.6);
      const tpl = this.bannerCloth[Math.floor(this.rand() * 2)];
      const phase = this.r(0, 6.28);
      const speed = this.r(2.6, 3.6);
      // banner local x along crossbar (toward road), y down from crossbar
      this.banners.add(
        tpl,
        this.put(a.x + dx * 0.1, y + 4.05 - bh, a.z + dz * 0.1, 0, yaw, 0, bw, bh, 1),
        (lp) => {
          const stripe = lp.y > 0.62 && lp.y < 0.72;
          return stripe ? [0.75, 0.55, 0.2] : [0.5, 0.08, 0.06];
        },
        (lp) => [Math.max(0, 1 - lp.y) * (0.4 + 0.6 * lp.x), phase + lp.x * 1.5, speed],
      );
    }

    // Glowing ember vents along the path to the Phoenix arena
    const a0 = new THREE.Vector3();
    const a1 = new THREE.Vector3();
    const b0 = new THREE.Vector3();
    const b1 = new THREE.Vector3();
    for (let i = 0, placed = 0; i < 90 && placed < 15; i++) {
      const s = this.r(L * 0.55, L);
      const a = at(s, this.r(5.5, 9), this.rand() < 0.5 ? -1 : 1);
      if (!inZone3(a.x, a.z) || !this.clear(a.x, a.z, 5.5, 1)) continue;
      placed++;
      const ext: RGB = [this.r(0, 6.28), 0.55, this.r(1.2, 2.2)];
      const branches = 3 + Math.floor(this.rand() * 3);
      for (let b = 0; b < branches; b++) {
        let x = a.x;
        let z = a.z;
        let dir = this.r(0, Math.PI * 2);
        let w = this.r(0.16, 0.26);
        const segs = 3 + Math.floor(this.rand() * 3);
        for (let k = 0; k < segs; k++) {
          dir += this.r(-0.6, 0.6);
          const len = this.r(0.5, 1.1);
          const nx2 = x + Math.cos(dir) * len;
          const nz2 = z + Math.sin(dir) * len;
          if (!this.clear(nx2, nz2, 4.6, 0.5)) break;
          const w2 = w * 0.7;
          const px = -Math.sin(dir);
          const pz = Math.cos(dir);
          a0.set(x - px * w, this.h(x - px * w, z - pz * w) + 0.06, z - pz * w);
          a1.set(x + px * w, this.h(x + px * w, z + pz * w) + 0.06, z + pz * w);
          b1.set(nx2 + px * w2, this.h(nx2 + px * w2, nz2 + pz * w2) + 0.06, nz2 + pz * w2);
          b0.set(nx2 - px * w2, this.h(nx2 - px * w2, nz2 - pz * w2) + 0.06, nz2 - pz * w2);
          const heat = 1.0 - k / (segs + 1);
          this.glow[Z].addQuad(a0, a1, b1, b0, [1.5 * heat, 0.45 * heat, 0.08 * heat], ext);
          x = nx2;
          z = nz2;
          w = w2;
        }
      }
      // charred rim stones
      for (let k = 0; k < 4; k++) {
        const ang = this.r(0, 6.28);
        const rx = a.x + Math.cos(ang) * this.r(1.2, 2.2);
        const rz = a.z + Math.sin(ang) * this.r(1.2, 2.2);
        if (!this.clear(rx, rz, 4.6, 0.5)) continue;
        this.rock(Z, rx, this.h(rx, rz), rz, 0.35, 0.22, 0.3, [0.12, 0.1, 0.1]);
      }
    }
  }

  // ---------------------------------------------------------------- meshes
  private finalize(): void {
    const opaqueMat = new THREE.MeshStandardMaterial({
      map: this.textures.rockAlbedo,
      normalMap: this.textures.rockNormal,
      normalScale: new THREE.Vector2(0.8, 0.8),
      vertexColors: true,
      roughness: 0.92,
      metalness: 0.0,
    });
    const glowMat = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uTime: { value: 0 } }]),
      vertexShader: GLOW_VERT,
      fragmentShader: GLOW_FRAG,
      blending: THREE.AdditiveBlending,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      fog: true,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    glowMat.uniforms.uTime = this.uTime;
    const fernMat = new THREE.MeshLambertMaterial({
      map: this.textures.fernCard,
      alphaTest: 0.4,
      side: THREE.DoubleSide,
      vertexColors: true,
    });
    const floraMat = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uTime: { value: 0 }, uMap: { value: null } }]),
      vertexShader: FLORA_VERT,
      fragmentShader: FLORA_FRAG,
      side: THREE.DoubleSide,
      fog: true,
    });
    floraMat.uniforms.uTime = this.uTime;
    floraMat.uniforms.uMap = { value: this.textures.grassTuftCard };
    const bannerMat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
    const uTime = this.uTime;
    bannerMat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = uTime;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float uTime;\nattribute vec3 aWave;')
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          float wv = sin(uTime * aWave.z + aWave.y + aWave.x * 3.5) + 0.35 * sin(uTime * aWave.z * 2.3 + aWave.y * 1.7);
          transformed += normalize(normal + vec3(0.0001)) * wv * 0.22 * aWave.x;
          transformed.y += abs(wv) * 0.04 * aWave.x;`,
        );
    };
    bannerMat.customProgramCacheKey = () => 'roadside-banner-v1';

    const addMesh = (zone: number, b: GeoBuilder, mat: THREE.Material, name: string, cast: boolean, receive: boolean, order = 0): void => {
      if (b.empty) return;
      const mesh = new THREE.Mesh(b.build(), mat);
      mesh.name = name;
      mesh.castShadow = cast;
      mesh.receiveShadow = receive;
      mesh.renderOrder = order;
      mesh.matrixAutoUpdate = false;
      mesh.updateMatrix();
      this.zoneGroups[zone].add(mesh);
    };

    for (let z = 0; z < 4; z++) {
      addMesh(z, this.opaque[z], opaqueMat, `roadside_opaque_${z}`, true, true);
      addMesh(z, this.glow[z], glowMat, `roadside_glow_${z}`, false, false, 2);
    }
    addMesh(2, this.ferns, fernMat, 'roadside_ferns', false, true);
    addMesh(2, this.flora, floraMat, 'roadside_flora', false, false);
    addMesh(3, this.banners, bannerMat, 'roadside_banners', false, true);

    for (const g of this.zoneGroups) {
      g.matrixAutoUpdate = false;
      g.updateMatrix();
    }

    // Templates are baked into world geometry; release them.
    for (const g of [...this.rocks, this.drift, this.box, this.cyl6, this.cyl8, this.column, this.cone4, this.octa, ...this.spires, this.card, this.beam, ...this.bannerCloth]) {
      g.dispose();
    }
  }
}
