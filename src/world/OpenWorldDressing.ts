import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { AssetManager } from '../core/AssetManager';
import type { AssetKey } from '../core/AssetManifest';
import type { TerrainSystem } from './TerrainSystem';
import type { FoliageAndClutter } from './FoliageAndClutter';
import type { BakedTextures } from '../shaders/TextureBaker';
import { WATERFALL_POS, WIND_GEYSERS, ZONES } from './WorldMapConfig';

/**
 * Open-world dressing between and around the 4 ground zones (static, never streamed out, so vistas stay full):
 * - Instanced rock outcrops, boulders and tall rock spires with biome caps (snow / moss / ash)      3 draws
 * - 7 hand-laid ruin POIs (chapel, fort, stone circle, colonnade, sunken hall, ash altar, frost keep) 1 draw
 * - Landmark Tripo GLBs re-used as silhouettes (watchtowers, obelisks, arches, statues)            ~6 draws
 * - Noise-clustered biome forests (groves + clearings) chunked per 120m cell for shadow/frustum culling
 */

type Biome = 0 | 1 | 2 | 3;

interface Keepout {
  x: number;
  z: number;
  r: number;
}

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

function hash2(x: number, z: number): number {
  const n = Math.sin(x * 127.1 + z * 311.7) * 43758.5453;
  return n - Math.floor(n);
}

function vnoise(x: number, z: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz);
  const b = hash2(ix + 1, iz);
  const c = hash2(ix, iz + 1);
  const d = hash2(ix + 1, iz + 1);
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}

const KEEPOUTS: Keepout[] = [
  { x: 0, z: 140, r: 62 }, // Village plateau
  { x: 0, z: 102, r: 22 }, // Gate shrine
  { x: -105, z: 15, r: 46 }, // Frostfang arena
  { x: -88, z: 52, r: 18 },
  { x: -75, z: -105, r: 36 }, // Cursed arena
  { x: -82, z: -55, r: 20 },
  { x: 65, z: -125, r: 38 }, // Spire summit arena
  { x: 32, z: -82, r: 16 },
  { x: WATERFALL_POS.x, z: WATERFALL_POS.z, r: 24 },
  { x: -62, z: 68, r: 14 }, // Gothic bridge
  ...WIND_GEYSERS.map((g) => ({ x: g.pos.x, z: g.pos.z, r: 9 })),
];

export class OpenWorldDressing {
  private readonly rand = mulberry32(90210);
  private readonly norm = new THREE.Vector3();
  private readonly dummy = new THREE.Object3D();
  private ruinPieces: THREE.BufferGeometry[] = [];

  constructor(
    private readonly scene: THREE.Scene,
    private readonly assets: AssetManager,
    private readonly terrain: TerrainSystem,
    private readonly clutter: FoliageAndClutter,
    private readonly textures: BakedTextures,
  ) {
    this.buildRuins();
    this.buildRocks();
    this.buildForests();
  }

  // ---------------------------------------------------------------------------------------------
  // Helpers
  // ---------------------------------------------------------------------------------------------

  private biomeAt(x: number, z: number): Biome {
    let best: Biome = 0;
    let bestScore = Infinity;
    for (let i = 0; i < 4; i++) {
      const zc = ZONES[i];
      const d = Math.hypot(x - zc.center.x, z - zc.center.z) / zc.radius;
      if (d < bestScore) {
        bestScore = d;
        best = i as Biome;
      }
    }
    return best;
  }

  private blocked(x: number, z: number, pad = 0, roadMargin = 7, riverMargin = 13): boolean {
    if (Math.max(Math.abs(x), Math.abs(z)) > 186) return true;
    for (const k of KEEPOUTS) {
      if (Math.hypot(x - k.x, z - k.z) < k.r + pad) return true;
    }
    if (this.terrain.isOnRoad(x, z, roadMargin + pad)) return true;
    if (this.terrain.isInRiver(x, z, riverMargin + pad)) return true;
    return false;
  }

  /** Lowest terrain under a footprint (nothing hangs over slopes). */
  private groundAt(x: number, z: number, r: number): number {
    const t = this.terrain;
    return Math.min(
      t.computeBaseHeight(x, z),
      t.computeBaseHeight(x + r, z),
      t.computeBaseHeight(x - r, z),
      t.computeBaseHeight(x, z + r),
      t.computeBaseHeight(x, z - r),
    );
  }

  private slopeY(x: number, z: number): number {
    return this.terrain.getTerrainNormal(x, z, this.norm).y;
  }

  // ---------------------------------------------------------------------------------------------
  // Rocks: boulders, outcrops, spires
  // ---------------------------------------------------------------------------------------------

  private makeRockGeo(seed: number, detail: number, stretchY: number, taper: number): THREE.BufferGeometry {
    const src = new THREE.IcosahedronGeometry(1, detail);
    src.deleteAttribute('uv');
    src.deleteAttribute('normal');
    const g = mergeVertices(src); // welded -> smooth weathered shading instead of CG facets
    src.dispose();
    const p = g.attributes.position as THREE.BufferAttribute;
    const uv = new THREE.BufferAttribute(new Float32Array(p.count * 2), 2);
    g.setAttribute('uv', uv);
    const v = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).normalize();
      // Same position -> same displacement, so faceted seams stay watertight
      const d =
        1 +
        0.3 * Math.sin(v.x * 3.1 + seed) * Math.cos(v.y * 2.7 - seed) * Math.sin(v.z * 3.3 + seed * 0.5) +
        0.13 * Math.sin(v.x * 7.3 + v.y * 5.1 + v.z * 6.7 + seed * 1.7) +
        0.06 * Math.sin(v.x * 15.1 - v.z * 13.7 + seed) +
        0.07 * Math.abs(Math.sin(v.y * 11.0 + v.x * 2.0 + seed)); // horizontal strata ledges
      v.multiplyScalar(d);
      if (v.y < -0.25) v.y = -0.25 + (v.y + 0.25) * 0.25; // flat-ish base
      const h01 = (v.y + 0.3) / 1.6;
      const tp = 1 - Math.max(0, h01) * taper;
      v.x *= tp;
      v.z *= tp;
      v.y = (v.y + 0.25) * stretchY;
      p.setXYZ(i, v.x, v.y, v.z);
      // World-ish planar UVs (side projection) avoid the polar pinch of sphere UVs
      uv.setXY(i, (v.x + v.z) * 0.3, v.y * 0.3);
    }
    g.computeVertexNormals();
    return g;
  }

  private makeRockMaterial(): THREE.MeshStandardMaterial {
    const mat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: this.textures.rockAlbedo,
      normalMap: this.textures.rockNormal,
      roughnessMap: this.textures.rockRoughness,
      normalScale: new THREE.Vector2(0.9, 0.9),
      roughness: 0.92,
      metalness: 0.03,
      envMapIntensity: 0.8,
    });
    mat.customProgramCacheKey = () => 'ow_rock_caps_v1';
    mat.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          '#include <common>\nattribute vec4 aCap;\nvarying vec4 vCap;\nvarying vec3 vRockWn;\nvarying float vRockH;',
        )
        .replace(
          '#include <worldpos_vertex>',
          `#include <worldpos_vertex>
          vCap = aCap;
          mat3 im3 = mat3(modelMatrix);
          #ifdef USE_INSTANCING
            im3 = im3 * mat3(instanceMatrix);
          #endif
          vRockWn = normalize(im3 * objectNormal);
          vRockH = position.y;`,
        );
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec4 vCap;\nvarying vec3 vRockWn;\nvarying float vRockH;')
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
          float rl = dot(diffuseColor.rgb, vec3(0.333));
          diffuseColor.rgb = mix(vec3(rl), diffuseColor.rgb, 0.85) * 0.75 + vColor.rgb * 0.12;
          float capUp = smoothstep(0.45, 0.85, vRockWn.y);
          // Dark wet/dirty foot where the rock meets the ground (grounding cue)
          diffuseColor.rgb *= mix(0.55, 1.0, smoothstep(0.0, 0.7, vRockH));
          diffuseColor.rgb = mix(diffuseColor.rgb, vCap.rgb, capUp * vCap.a);`,
        );
    };
    return mat;
  }

  private capFor(b: Biome, y: number): [number, number, number, number] {
    if (b === 1 || y > 30) return [0.86, 0.91, 0.97, 0.92]; // snow
    if (b === 0) return [0.28, 0.38, 0.15, 0.6]; // moss
    if (b === 2) return [0.18, 0.27, 0.16, 0.7]; // dark moss
    return [0.12, 0.1, 0.1, 0.55]; // ash
  }

  private tintFor(b: Biome, out: THREE.Color): THREE.Color {
    const j = this.rand() * 0.18;
    if (b === 0) return out.setRGB(0.78 + j, 0.74 + j, 0.68 + j);
    if (b === 1) return out.setRGB(0.6 + j, 0.66 + j, 0.74 + j);
    if (b === 2) return out.setRGB(0.5 + j, 0.5 + j, 0.52 + j);
    return out.setRGB(0.36 + j, 0.3 + j, 0.29 + j);
  }

  private buildRocks(): void {
    const mat = this.makeRockMaterial();
    const variants = [
      { geo: this.makeRockGeo(1.3, 3, 0.75, 0.15), count: 240, minS: 0.7, maxS: 2.4, slopeMin: 0.7, cluster: 0.45 },
      { geo: this.makeRockGeo(4.7, 3, 1.1, 0.35), count: 90, minS: 2.4, maxS: 5.5, slopeMin: 0.5, cluster: 0.55 },
      { geo: this.makeRockGeo(8.9, 3, 3.4, 0.62), count: 55, minS: 2.0, maxS: 4.6, slopeMin: 0.35, cluster: 0.6 },
    ];
    const col = new THREE.Color();

    for (const v of variants) {
      const mats: THREE.Matrix4[] = [];
      const cols: THREE.Color[] = [];
      const caps: number[] = [];
      let attempts = 0;
      while (mats.length < v.count && attempts < v.count * 40) {
        attempts++;
        const x = (this.rand() * 2 - 1) * 184;
        const z = (this.rand() * 2 - 1) * 184;
        // Rocks gather in outcrop fields on high ground (Elden-style tors), sparse elsewhere
        const field = vnoise(x * 0.028 + 7.1, z * 0.028 - 3.3);
        if (field < v.cluster) continue;
        if (this.blocked(x, z, 2)) continue;
        const ny = this.slopeY(x, z);
        if (ny < v.slopeMin) continue;
        const s = v.minS + this.rand() * (v.maxS - v.minS);
        const y = this.groundAt(x, z, s * 0.8);
        if (y < 0.4) continue;
        const b = this.biomeAt(x, z);
        this.dummy.position.set(x, y - s * 0.22, z);
        // Spires lean into the slope; boulders tumble
        this.dummy.rotation.set((this.rand() - 0.5) * 0.3, this.rand() * Math.PI * 2, (this.rand() - 0.5) * 0.3);
        this.dummy.scale.set(s * (0.8 + this.rand() * 0.5), s, s * (0.8 + this.rand() * 0.5));
        this.dummy.updateMatrix();
        mats.push(this.dummy.matrix.clone());
        cols.push(this.tintFor(b, col).clone());
        caps.push(...this.capFor(b, y));
        if (s > 1.6) this.clutter.registerContactShadow(x, y, z, s * 1.3);
      }
      if (mats.length === 0) continue;
      v.geo.setAttribute('aCap', new THREE.InstancedBufferAttribute(new Float32Array(caps), 4));
      const im = new THREE.InstancedMesh(v.geo, mat, mats.length);
      mats.forEach((m, i) => {
        im.setMatrixAt(i, m);
        im.setColorAt(i, cols[i]);
      });
      im.instanceMatrix.needsUpdate = true;
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
      im.castShadow = true;
      im.receiveShadow = true;
      im.matrixAutoUpdate = false;
      im.computeBoundingSphere();
      this.scene.add(im);
    }
  }

  // ---------------------------------------------------------------------------------------------
  // Ruins (all POIs merged into ONE static draw call)
  // ---------------------------------------------------------------------------------------------

  private placePiece(geo: THREE.BufferGeometry, x: number, z: number, rotY: number, sink: number, tilt = 0): void {
    geo.computeBoundingBox();
    const bb = geo.boundingBox!;
    const foot = Math.max(bb.max.x - bb.min.x, bb.max.z - bb.min.z) * 0.5;
    const y = this.groundAt(x, z, Math.min(foot, 4)) - sink;
    const m = new THREE.Matrix4().compose(
      new THREE.Vector3(x, y, z),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(tilt, rotY, tilt * 0.6)),
      new THREE.Vector3(1, 1, 1),
    );
    geo.applyMatrix4(m);
    this.ruinPieces.push(geo);
  }

  /** Broken wall: jagged crumbled top, base at y=0. */
  private wall(len: number, h: number, thick: number): THREE.BufferGeometry {
    const segs = Math.max(2, Math.round(len / 1.1));
    const g = new THREE.BoxGeometry(len, h, thick, segs, 3, 1);
    g.translate(0, h * 0.5, 0);
    const p = g.attributes.position as THREE.BufferAttribute;
    const seed = this.rand() * 100;
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i);
      if (y > h * 0.4) {
        const k = Math.round(p.getX(i) * 10) / 10;
        const drop = (0.5 + 0.5 * Math.sin(k * 1.7 + seed)) * (0.5 + 0.5 * Math.sin(k * 0.6 - seed * 0.3));
        p.setY(i, y - drop * (y - h * 0.35) * 0.95);
      }
    }
    g.computeVertexNormals();
    return g;
  }

  private column(r: number, h: number, intact: boolean): THREE.BufferGeometry {
    const parts: THREE.BufferGeometry[] = [];
    const base = new THREE.BoxGeometry(r * 2.6, 0.5, r * 2.6);
    base.translate(0, 0.25, 0);
    parts.push(base);
    const shaft = new THREE.CylinderGeometry(r * 0.88, r, h, 12, 1);
    shaft.translate(0, 0.5 + h * 0.5, 0);
    parts.push(shaft);
    if (intact) {
      const cap = new THREE.BoxGeometry(r * 2.4, 0.45, r * 2.4);
      cap.translate(0, 0.5 + h + 0.22, 0);
      parts.push(cap);
    }
    return mergeGeometries(parts, false)!;
  }

  private toppled(r: number, len: number): THREE.BufferGeometry {
    const g = new THREE.CylinderGeometry(r * 0.9, r, len, 12, 1);
    g.rotateZ(Math.PI * 0.5);
    g.translate(0, r * 0.75, 0);
    return g;
  }

  private slab(w: number, d: number, t = 0.35): THREE.BufferGeometry {
    const g = new THREE.BoxGeometry(w, t, d, 2, 1, 2);
    g.translate(0, t * 0.5, 0);
    return g;
  }

  private towerStump(r: number, h: number): THREE.BufferGeometry {
    const g = new THREE.CylinderGeometry(r, r * 1.08, h, 14, 3, false);
    g.translate(0, h * 0.5, 0);
    const p = g.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i);
      if (y > h * 0.5) {
        const a = Math.atan2(p.getZ(i), p.getX(i));
        const drop = 0.5 + 0.5 * Math.sin(a * 3 + r);
        p.setY(i, y - drop * (y - h * 0.45));
      }
    }
    g.computeVertexNormals();
    return g;
  }

  /** Local-to-world helper for laying out a POI around (cx, cz) rotated by rot. */
  private at(cx: number, cz: number, rot: number, lx: number, lz: number): [number, number] {
    const c = Math.cos(rot);
    const s = Math.sin(rot);
    return [cx + lx * c + lz * s, cz - lx * s + lz * c];
  }

  private buildRuins(): void {
    const R = () => this.rand();

    // 1. Ruined Chapel on the central broken highland
    {
      const cx = -22, cz = -12, rot = 0.35;
      for (const side of [-1, 1]) {
        for (let i = 0; i < 3; i++) {
          const [x, z] = this.at(cx, cz, rot, side * 5.2, -7 + i * 6.2);
          this.placePiece(this.wall(5.4, 4.5 + R() * 3, 0.9), x, z, rot + Math.PI * 0.5, 0.4);
        }
        for (let i = 0; i < 4; i++) {
          const [x, z] = this.at(cx, cz, rot, side * 2.6, -6 + i * 4.4);
          this.placePiece(this.column(0.45, 3 + R() * 4, R() > 0.5), x, z, rot, 0.2);
        }
      }
      const [ax, az] = this.at(cx, cz, rot, 0, 10.5);
      this.placePiece(this.wall(11, 8.5, 1.1), ax, az, rot, 0.4);
      const [fx, fz] = this.at(cx, cz, rot, 0, 0);
      this.placePiece(this.slab(9, 20), fx, fz, rot, 0.25);
      const [tx, tz] = this.at(cx, cz, rot, 3.5, -12);
      this.placePiece(this.toppled(0.45, 5.5), tx, tz, rot + 0.7, 0.15);
    }

    // 2. Eastern Highland Fort (curtain walls + corner tower stumps + broken gate)
    {
      const cx = 118, cz = 18, rot = -0.2, half = 11;
      const corners: Array<[number, number]> = [[-half, -half], [half, -half], [half, half], [-half, half]];
      corners.forEach(([lx, lz], i) => {
        const [x, z] = this.at(cx, cz, rot, lx, lz);
        this.placePiece(this.towerStump(2.6, 7 + R() * 5 + (i === 0 ? 5 : 0)), x, z, rot, 0.5);
      });
      for (let e = 0; e < 4; e++) {
        for (let k = 0; k < 3; k++) {
          if (e === 3 && k === 1) continue; // gate gap
          const t = -half + 3.7 + k * 7.3;
          const lx = e === 0 ? t : e === 2 ? t : e === 1 ? half : -half;
          const lz = e === 0 ? -half : e === 2 ? half : t;
          const [x, z] = this.at(cx, cz, rot, lx, lz);
          const r = rot + (e === 1 || e === 3 ? Math.PI * 0.5 : 0);
          this.placePiece(this.wall(7.2, 3.5 + R() * 3.5, 1.4), x, z, r, 0.4);
        }
      }
    }

    // 3. Stone circle on the meadows east of the village
    {
      const cx = 78, cz = 124;
      for (let i = 0; i < 9; i++) {
        const a = (i / 9) * Math.PI * 2;
        const g = new THREE.BoxGeometry(1.3, 4.2 + R() * 1.8, 0.7, 1, 2, 1);
        g.translate(0, 2.0, 0);
        this.placePiece(g, cx + Math.cos(a) * 9, cz + Math.sin(a) * 9, -a, 0.6, (R() - 0.5) * 0.18);
      }
      this.placePiece(this.slab(3.6, 2.2, 0.9), cx, cz, 0.3, 0.2);
    }

    // 4. Western Colonnade (two rows, half fallen)
    {
      const cx = -138, cz = -62, rot = 0.9;
      for (const side of [-1, 1]) {
        for (let i = 0; i < 7; i++) {
          const [x, z] = this.at(cx, cz, rot, side * 4.5, -15 + i * 5);
          if (R() < 0.3) {
            this.placePiece(this.toppled(0.55, 5 + R() * 2), x + 1.5, z, rot + R() * 1.5, 0.15);
          } else {
            this.placePiece(this.column(0.55, 3.5 + R() * 4.5, R() > 0.45), x, z, rot, 0.25);
          }
        }
      }
      const [sx, sz] = this.at(cx, cz, rot, 0, 0);
      this.placePiece(this.slab(11, 34, 0.4), sx, sz, rot, 0.3);
    }

    // 5. Sunken hall deep in the cursed forest (half-buried, tilted)
    {
      const cx = -124, cz = -130, rot = -0.4;
      for (let i = 0; i < 5; i++) {
        const [x, z] = this.at(cx, cz, rot, (i % 2 ? 1 : -1) * 6, -8 + i * 4);
        this.placePiece(this.wall(6 + R() * 2, 5 + R() * 3, 1.0), x, z, rot + Math.PI * 0.5 + (R() - 0.5) * 0.3, 1.4, (R() - 0.5) * 0.25);
      }
      for (let i = 0; i < 4; i++) {
        const [x, z] = this.at(cx, cz, rot, (R() - 0.5) * 6, -6 + i * 4);
        this.placePiece(this.column(0.5, 4 + R() * 3, false), x, z, rot, 1.0, (R() - 0.5) * 0.3);
      }
    }

    // 6. Ash altar ring on the volcanic slope
    {
      const cx = 102, cz = -78;
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2 + 0.3;
        this.placePiece(this.wall(4.5, 2.5 + R() * 3, 0.9), cx + Math.cos(a) * 8, cz + Math.sin(a) * 8, -a + Math.PI * 0.5, 0.4);
      }
      this.placePiece(this.slab(5, 5, 1.0), cx, cz, 0.6, 0.2);
    }

    // 7. Frost keep on the north-west massif
    {
      const cx = -150, cz = -20, rot = 0.2;
      this.placePiece(this.towerStump(4.2, 15), cx, cz, rot, 0.6);
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2;
        const [x, z] = this.at(cx, cz, rot, Math.cos(a) * 10, Math.sin(a) * 10);
        this.placePiece(this.wall(8, 3 + R() * 3, 1.3), x, z, -a + Math.PI * 0.5, 0.5);
      }
    }

    // Merge every ruin piece into one static mesh (uniform attributes: position/normal/uv, indexed)
    const merged = mergeGeometries(this.ruinPieces, false);
    this.ruinPieces.forEach((g) => g.dispose());
    this.ruinPieces = [];
    if (!merged) return;
    // Box/cylinder UVs are 0..1 per face: scale up for believable block size
    const uv = merged.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 2.2, uv.getY(i) * 2.2);

    const mat = new THREE.MeshStandardMaterial({
      color: 0xa29b90,
      map: this.textures.rockAlbedo,
      normalMap: this.textures.rockNormal,
      roughnessMap: this.textures.rockRoughness,
      normalScale: new THREE.Vector2(1.1, 1.1),
      roughness: 0.9,
      metalness: 0.02,
      envMapIntensity: 0.8,
    });
    const mesh = new THREE.Mesh(merged, mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    this.scene.add(mesh);

    // Landmark GLB silhouettes at the POIs (watchtowers on the highlands, obelisk in the circle, arches, statues)
    this.addLandmarks('env_watchtower', [
      { x: 118 + 9.5, z: 18 - 12, s: 1.45, r: 0.4 },
      { x: -22 + 14, z: -12 + 16, s: 1.15, r: 2.1 },
    ]);
    this.addLandmarks('env_solar_obelisk', [
      { x: 78, z: 124, s: 1.0, r: 0.2 },
      { x: 102, z: -78, s: 1.25, r: 1.1 },
    ]);
    this.addLandmarks('env_ruin_arch', [
      { x: -138 + Math.sin(0.9) * 21, z: -62 + Math.cos(0.9) * 21, s: 1.2, r: 0.9 },
      { x: -124, z: -142, s: 1.05, r: -0.4 },
    ]);
    this.addLandmarks('env_knight_statue', [
      { x: -22 + Math.sin(0.35) * 14, z: -12 + Math.cos(0.35) * 14, s: 1.6, r: 0.35 + Math.PI },
      { x: 118 - 15, z: 18 + 2, s: 1.4, r: -Math.PI * 0.5 },
    ]);
  }

  private addLandmarks(key: AssetKey, spots: Array<{ x: number; z: number; s: number; r: number }>): void {
    const valid = spots.filter((p) => p.s > 0);
    if (valid.length === 0) return;
    let parts: Array<{ geometry: THREE.BufferGeometry; material: THREE.Material }>;
    try {
      parts = this.assets.extractInstancedParts(key);
    } catch {
      return;
    }
    for (const part of parts) {
      const im = new THREE.InstancedMesh(part.geometry, part.material, valid.length);
      valid.forEach((p, i) => {
        const y = this.groundAt(p.x, p.z, 2.0 * p.s) - 0.3;
        this.dummy.position.set(p.x, y, p.z);
        this.dummy.rotation.set(0, p.r, 0);
        this.dummy.scale.setScalar(p.s);
        this.dummy.updateMatrix();
        im.setMatrixAt(i, this.dummy.matrix);
      });
      im.instanceMatrix.needsUpdate = true;
      im.castShadow = true;
      im.receiveShadow = true;
      im.matrixAutoUpdate = false;
      im.computeBoundingSphere();
      this.scene.add(im);
    }
    valid.forEach((p) => this.clutter.registerContactShadow(p.x, this.groundAt(p.x, p.z, 1), p.z, 3.2 * p.s));
  }

  // ---------------------------------------------------------------------------------------------
  // Forests: groves & clearings by biome, chunked per 120m cell
  // ---------------------------------------------------------------------------------------------

  private buildForests(): void {
    const kinds: Array<{ key: AssetKey; biome: Biome; max: number; thresh: number; minS: number; maxS: number }> = [
      { key: 'env_tree_oak', biome: 0, max: 70, thresh: 0.55, minS: 0.8, maxS: 1.25 },
      { key: 'env_tree_snow_pine', biome: 1, max: 120, thresh: 0.46, minS: 0.7, maxS: 1.3 },
      { key: 'env_tree_cursed', biome: 2, max: 110, thresh: 0.4, minS: 0.8, maxS: 1.35 },
      { key: 'env_tree_deadwood', biome: 3, max: 50, thresh: 0.56, minS: 0.7, maxS: 1.2 },
    ];
    const CELL = 120;

    for (const k of kinds) {
      const cells = new Map<string, THREE.Matrix4[]>();
      let placed = 0;
      // Jittered grid scan (5.5m) keeps trunks apart; density noise forms groves with open clearings
      for (let gz = -184; gz <= 184 && placed < k.max; gz += 5.5) {
        for (let gx = -184; gx <= 184 && placed < k.max; gx += 5.5) {
          const x = gx + (hash2(gx * 0.37, gz * 0.11) - 0.5) * 4.5;
          const z = gz + (hash2(gx * 0.13, gz * 0.41) - 0.5) * 4.5;
          if (this.biomeAt(x, z) !== k.biome) continue;
          const dens = vnoise(x * 0.035 + k.biome * 17.0, z * 0.035 - k.biome * 9.0) * 0.75 + vnoise(x * 0.11, z * 0.11) * 0.25;
          if (dens < k.thresh) continue;
          if (hash2(x * 1.7, z * 2.3) > 0.55) continue; // thin the grove canopy
          if (this.blocked(x, z, 1.5)) continue;
          if (this.slopeY(x, z) < 0.78) continue;
          const sc = k.minS + hash2(x, z) * (k.maxS - k.minS);
          const y = this.groundAt(x, z, 1.4 * sc) - 0.3;
          if (y < 0.6) continue;
          this.dummy.position.set(x, y, z);
          this.dummy.rotation.set((hash2(z, x) - 0.5) * 0.08, hash2(x * 3.1, z) * Math.PI * 2, (hash2(x, z * 3.1) - 0.5) * 0.08);
          this.dummy.scale.setScalar(sc);
          this.dummy.updateMatrix();
          const key = `${Math.floor(x / CELL)}_${Math.floor(z / CELL)}`;
          let list = cells.get(key);
          if (!list) {
            list = [];
            cells.set(key, list);
          }
          list.push(this.dummy.matrix.clone());
          this.clutter.registerContactShadow(x, y + 0.3, z, 2.6 * sc);
          placed++;
        }
      }
      if (placed === 0) continue;
      let parts: Array<{ geometry: THREE.BufferGeometry; material: THREE.Material }>;
      try {
        parts = this.assets.extractInstancedParts(k.key);
      } catch {
        continue;
      }
      for (const list of cells.values()) {
        for (const part of parts) {
          const im = new THREE.InstancedMesh(part.geometry, part.material, list.length);
          list.forEach((m, i) => im.setMatrixAt(i, m));
          im.instanceMatrix.needsUpdate = true;
          im.castShadow = true;
          im.receiveShadow = true;
          im.matrixAutoUpdate = false;
          im.computeBoundingSphere(); // per-cell bounds -> frustum + shadow-camera culling works
          this.scene.add(im);
        }
      }
    }
  }
}
