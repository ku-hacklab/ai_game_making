import * as THREE from 'three';
import {
  GOTHIC_BRIDGE_POS,
  GOTHIC_BRIDGE_ROT_Y,
  RIVER_CONTROL_POINTS,
  ROAD_CONTROL_POINTS,
  WORLD_SIZE,
  ZONES,
  WATERFALL_POS,
} from './WorldMapConfig';
import { BRIDGE } from './StoneBridge';
import type { BakedTextures } from '../shaders/TextureBaker';
import { createTerrainSplatMaterial } from '../shaders/TerrainSplatShader';

export interface TerrainGash {
  x1: number;
  z1: number;
  x2: number;
  z2: number;
  depth: number;
  width: number;
}

const SEGMENTS = 256;

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function hash2(ix: number, iz: number): number {
  const n = Math.sin(ix * 127.1 + iz * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}

function valueNoise2D(x: number, z: number): number {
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

/** Asymmetrical 4-octave domain-warped ridged alpine noise (1 - |n|): rugged crags, ZERO smooth cones! */
function ridgeNoise(x: number, z: number): number {
  const wx = x * 0.022 + valueNoise2D(x * 0.015 + 11.3, z * 0.015 - 5.7) * 1.6;
  const wz = z * 0.022 + valueNoise2D(x * 0.015 - 8.1, z * 0.015 + 17.2) * 1.6;
  let sum = 0;
  let amp = 0.56;
  let freq = 1.0;
  let weight = 1.0;
  for (let o = 0; o < 4; o++) {
    const n = valueNoise2D(wx * freq + o * 19.7, wz * freq - o * 13.1) * 2.0 - 1.0;
    let r = 1.0 - Math.abs(n);
    r = r * r * weight;
    weight = Math.min(1.0, Math.max(0.2, r * 1.8));
    sum += r * amp;
    freq *= 2.08;
    amp *= 0.48;
  }
  return Math.min(1.2, Math.max(0, sum));
}

/** Stratified rock terraces: flat ledges with steep risers (lerped with source so steps never look CG-perfect). */
function terrace(h: number, step: number, mixAmt = 0.72): number {
  const t = h / step;
  const fl = Math.floor(t);
  const f = t - fl;
  const stepped = (fl + smoothstep(0.42, 0.96, f)) * step; // risers ~half a step wide so the 1.6m mesh resolves them
  return h + (stepped - h) * mixAmt;
}

function distToPolyline(x: number, z: number, pts: readonly THREE.Vector2[]): { dist: number; t: number } {
  let minD = Infinity;
  let bestT = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const abx = b.x - a.x;
    const abz = b.y - a.y;
    const lenSq = Math.max(abx * abx + abz * abz, 0.0001);
    const u = Math.min(1, Math.max(0, ((x - a.x) * abx + (z - a.y) * abz) / lenSq));
    const px = a.x + abx * u;
    const pz = a.y + abz * u;
    const d = Math.hypot(x - px, z - pz);
    if (d < minD) {
      minD = d;
      bestT = (i + u) / (pts.length - 1);
    }
  }
  return { dist: minD, t: bestT };
}

/**
 * AAA 256x256 Sculpted Action-World Terrain (420m x 420m):
 * - Terraced flat plateaus under Village cottages, Shrine plazas, and Boss Arenas (ZERO floating/clipping!)
 * - Recessed river canyon/gorge (y = -2.4m riverbed, waterY = 0.0m) with gently sloped pebbled banks
 * - Layered jagged mountain ridges framing the entire world perimeter naturally
 * - Winding cliff ascent up to Zone 3 volcanic summit + dynamic Cleave ravine gashes
 */
export class TerrainSystem {
  readonly mesh: THREE.Mesh;
  readonly geometry: THREE.BufferGeometry;
  readonly material: THREE.MeshStandardMaterial;
  readonly baseHeights: Float32Array;
  readonly gashes: TerrainGash[] = [];

  private readonly elevatedRects: Array<{
    cx: number;
    cz: number;
    hx: number;
    hz: number;
    y: number;
    rotY: number;
    slope: number;
  }> = [];
  private readonly elevatedDisks: Array<{ cx: number; cz: number; radius: number; y: number }> = [];

  constructor(textures: BakedTextures) {
    this.geometry = new THREE.PlaneGeometry(WORLD_SIZE, WORLD_SIZE, SEGMENTS, SEGMENTS);
    this.geometry.rotateX(-Math.PI / 2);

    const pos = this.geometry.attributes.position as THREE.BufferAttribute;
    const count = pos.count;
    this.baseHeights = new Float32Array(count);
    const biomeW = new Float32Array(count * 4);
    const surfInfo = new Float32Array(count * 3);

    for (let i = 0; i < count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const y = this.computeBaseHeight(x, z);
      this.baseHeights[i] = y;
      pos.setY(i, y);

      // Smooth biome blending weights (x=Village, y=Frostfang, z=CursedForest, w=VolcanicSpire)
      const d0 = Math.hypot(x - ZONES[0].center.x, z - ZONES[0].center.z);
      const d1 = Math.hypot(x - ZONES[1].center.x, z - ZONES[1].center.z);
      const d2 = Math.hypot(x - ZONES[2].center.x, z - ZONES[2].center.z);
      const d3 = Math.hypot(x - ZONES[3].center.x, z - ZONES[3].center.z);
      // Cubed gaussians: crisp biome identity (no snow bleeding into the forest) with ~15m soft borders
      const w0 = Math.exp(-(d0 * d0) / (2 * 64 * 64)) ** 3;
      const w1 = Math.exp(-(d1 * d1) / (2 * 68 * 68)) ** 3;
      const w2 = Math.exp(-(d2 * d2) / (2 * 72 * 72)) ** 3;
      const w3 = Math.exp(-(d3 * d3) / (2 * 76 * 76)) ** 3;
      const wSum = Math.max(w0 + w1 + w2 + w3, 1e-300);
      biomeW[i * 4] = w0 / wSum;
      biomeW[i * 4 + 1] = w1 / wSum;
      biomeW[i * 4 + 2] = w2 / wSum;
      biomeW[i * 4 + 3] = w3 / wSum;

      // Cobblestone road & wet riverbed masks
      const road = distToPolyline(x, z, ROAD_CONTROL_POINTS);
      const roadMask = 1.0 - smoothstep(2.6, 4.9, road.dist);
      const river = distToPolyline(x, z, RIVER_CONTROL_POINTS);
      const riverBedMask = 1.0 - smoothstep(5.5, 13.5, river.dist);

      surfInfo[i * 3] = roadMask;
      surfInfo[i * 3 + 1] = 0.0;
      surfInfo[i * 3 + 2] = riverBedMask;
    }

    this.geometry.setAttribute('aBiomeWeights', new THREE.BufferAttribute(biomeW, 4));
    this.geometry.setAttribute('aSurfaceInfo', new THREE.BufferAttribute(surfInfo, 3));
    this.geometry.computeVertexNormals();

    this.material = createTerrainSplatMaterial(textures);
    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.receiveShadow = true;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.updateMatrix();

    // Register Gothic Bridge walkable deck aligned straight along the road crossing the river (exact top surface y = 2.64m)
    // The deck and the south ramp of the great bridge (slope is height gained per metre along +x).
    const along = (d: number) => [GOTHIC_BRIDGE_POS.x + Math.cos(GOTHIC_BRIDGE_ROT_Y) * d, GOTHIC_BRIDGE_POS.z - Math.sin(GOTHIC_BRIDGE_ROT_Y) * d] as const;
    const { deck, end, rampTop, rampStart, rampBase } = BRIDGE;
    const hz = BRIDGE.halfWidth - 0.3;
    this.registerElevatedRect(...along((rampTop + end) / 2), (end - rampTop) / 2, hz, deck, GOTHIC_BRIDGE_ROT_Y);
    this.registerElevatedRect(...along((rampStart + rampTop) / 2), (rampTop - rampStart) / 2, hz,
      (deck + rampBase) / 2, GOTHIC_BRIDGE_ROT_Y, (deck - rampBase) / (rampTop - rampStart));
  }

  registerElevatedRect(cx: number, cz: number, hx: number, hz: number, y: number, rotY = 0, slope = 0): void {
    this.elevatedRects.push({ cx, cz, hx, hz, y, rotY, slope });
  }

  registerElevatedDisk(cx: number, cz: number, radius: number, y: number): void {
    this.elevatedDisks.push({ cx, cz, radius, y });
  }

  /**
   * The river crosses the bridge at an angle, which left one corner of each bridge end hanging over
   * the bank. Build up (or trim) the ground there so the road meets the stonework across its width.
   */
  private bridgeAbutments(x: number, z: number, h: number): number {
    const c = Math.cos(GOTHIC_BRIDGE_ROT_Y), s = Math.sin(GOTHIC_BRIDGE_ROT_Y);
    const dx = x - GOTHIC_BRIDGE_POS.x, dz = z - GOTHIC_BRIDGE_POS.z;
    const along = dx * c - dz * s, across = Math.abs(dx * s + dz * c);
    if (along < -30 || along > 24 || across > 11) return h;
    const side = 1.0 - smoothstep(6.8, 11, across);
    const { rampStart, rampBase, deck, end } = BRIDGE;
    // North end: level with the deck, then climbing with the road.
    const north = side * smoothstep(9.5, end - 1, along) * (1.0 - smoothstep(18, 23, along));
    h = THREE.MathUtils.lerp(h, THREE.MathUtils.lerp(deck - 0.08, 5.3, smoothstep(end, 21, along)), north);
    // South end: level with the foot of the ramp.
    const south = side * smoothstep(-29, -24, along) * (1.0 - smoothstep(rampStart + 0.5, rampStart + 3.5, along));
    return THREE.MathUtils.lerp(h, THREE.MathUtils.lerp(rampBase - 0.04, 2.4, smoothstep(-rampStart, 29, -along)), south);
  }

  /** Multi-scale handcrafted heightmap with terraced plateaus, river gorge, and dramatic perimeter mountain ridges. */
  computeBaseHeight(x: number, z: number): number {
    const road = distToPolyline(x, z, ROAD_CONTROL_POINTS);
    const roadKeep = 1.0 - smoothstep(4.0, 16.0, road.dist); // 1 on the road corridor, 0 in the wilds

    // Base undulating valley + hills
    let h =
      3.8 +
      Math.sin(x * 0.024) * Math.cos(z * 0.021) * 4.4 +
      Math.sin(x * 0.056 + z * 0.039) * 1.45 +
      (ridgeNoise(x, z) - 0.45) * 3.2;

    // Open-world wilds: broad ridged highlands, gullies and rocky knolls between the zones
    const wild = 1.0 - roadKeep;
    const highland = ridgeNoise(x * 0.55 + 31.0, z * 0.55 - 17.0);
    const knolls = ridgeNoise(x * 2.2 - 9.0, z * 2.2 + 23.0);
    h += ((highland - 0.32) * 10.0 + (knolls - 0.4) * 2.6) * wild;

    // Stratified massifs (terraced cliff bands, no domes) separating biomes, road passes left clear
    const massif = (cx: number, cz: number, r0: number, r1: number, height: number, crag: number, step: number) => {
      const m = 1.0 - smoothstep(r0, r1, Math.hypot(x - cx, z - cz));
      if (m <= 0) return 0;
      const raw = m * (height + ridgeNoise(x * 1.3 + cx, z * 1.3 - cz) * crag) + ridgeNoise(x * 3.1, z * 3.1) * 2.2 * m;
      // Warp the strata input so ledges wander, split and pinch out instead of forming concentric rings
      const warp = (valueNoise2D(x * 0.045 + cx, z * 0.045 - cz) - 0.5) * step * 1.4 + (valueNoise2D(x * 0.13, z * 0.13) - 0.5) * step * 0.4;
      return (terrace(raw + warp * m, step) - warp * m) * wild + raw * roadKeep * 0.35;
    };
    h += massif(52, 36, 12, 54, 15.0, 11.0, 6.5);
    h += massif(-148, -18, 14, 48, 17.0, 12.0, 7.0);
    h += massif(-22, -12, 10, 42, 16.0, 10.0, 6.0); // Central broken highland (ruined chapel)
    h += massif(118, 18, 12, 50, 20.0, 12.0, 7.5); // Eastern watch highland (ruined fort)

    // Zone 0: Village of Home — Terraced flat plateau (0, 140), y = 4.0m (zero floating cottages!)
    const dVillage = Math.hypot(x - 0, z - 140);
    h = THREE.MathUtils.lerp(4.0, h, smoothstep(34, 62, dVillage));
    // Village Gate Shrine plaza (0, 102)
    const dGateShrine = Math.hypot(x - 0, z - 102);
    h = THREE.MathUtils.lerp(4.0, h, smoothstep(8, 22, dGateShrine));

    // Zone 1: Frostfang Valley & Frozen Glade Arena (-105, 15), y = 2.0m
    const dFrostArena = Math.hypot(x + 105, z - 15);
    h = THREE.MathUtils.lerp(2.0, h, smoothstep(25, 50, dFrostArena));
    const dZ1Shrine = Math.hypot(x + 88, z - 52);
    h = THREE.MathUtils.lerp(2.4, h, smoothstep(7, 19, dZ1Shrine));

    // Zone 2: Cursed Ancient Forest Sunken Temple Clearing (-75, -105), y = 8.0m
    const dCursed = Math.hypot(x + 75, z + 105);
    h = THREE.MathUtils.lerp(8.0, h, smoothstep(26, 58, dCursed));
    const dCursedShrine = Math.hypot(x + 82, z + 55);
    h = THREE.MathUtils.lerp(7.5, h, smoothstep(9, 26, dCursedShrine));

    // Zone 3: Sky-Shattered Spire — Dramatic layered volcanic ascent -> flat Summit Arena (65, -125, y = 34.0m)
    const dSpireSummit = Math.hypot(x - 65, z + 125);
    const spireSlope = 1.0 - smoothstep(24, 96, dSpireSummit);
    const spireCrags = ridgeNoise(x * 1.1, z * 1.1) * 4.5 * spireSlope * smoothstep(24, 48, dSpireSummit);
    const spireRaw = spireSlope * 30.0 + spireCrags;
    // Volcanic strata: hard basalt ledges off-road, smooth switchback ramp along the road
    h += spireRaw + (terrace(spireRaw, 6.5, 0.8) - spireRaw) * (1.0 - roadKeep);
    h = THREE.MathUtils.lerp(34.0, h, smoothstep(24, 36, dSpireSummit));

    // Gently level the cobblestone road corridor so travel feels smooth and dramatic
    if (road.dist < 8.5) {
      const roadBlend = 1.0 - smoothstep(3.2, 8.5, road.dist);
      // Soften micro-crags along road
      h -= (ridgeNoise(x, z) - 0.45) * 2.2 * roadBlend;
    }

    // Waterfall sheer cliff: flat-topped crag mass whose near-vertical face (lip x~-157, foot x~-153)
    // sits right behind the falling sheet at (-155, 82) — no dome, no pillar.
    const dCliff = Math.hypot(x + 174, z - 84);
    const cliffCore = smoothstep(21.5, 16.5, dCliff);
    h += cliffCore * (22.0 + ridgeNoise(x * 1.4, z * 1.4) * 7.0);
    h += (1.0 - smoothstep(16.5, 44, dCliff)) * ridgeNoise(x * 2.6 + 13.0, z * 2.6 - 7.0) * 4.0 * (1.0 - cliffCore);

    // Carve realistic recessed River Canyon / Gorge (y = -2.2m riverbed, gently sloped pebbled banks)
    const river = distToPolyline(x, z, RIVER_CONTROL_POINTS);
    // Flat-bottomed channel (|d| < 5m at -2.4m) rising through gently sloped pebbled banks to the waterline (~9m)
    const gorgeCarve = (1.0 - smoothstep(5.0, 13.5, river.dist)) * (1.0 - cliffCore);
    h = THREE.MathUtils.lerp(h, -2.4, gorgeCarve);
    // Misty plunge pool at the foot of the waterfall
    const dPool = Math.hypot(x - (WATERFALL_POS.x + 5.0), z - WATERFALL_POS.z);
    h = THREE.MathUtils.lerp(h, -2.6, (1.0 - smoothstep(5.0, 10.5, dPool)) * (1.0 - cliffCore));

    // Layered Jagged Asymmetrical Alpine Mountain Rim framing the entire 420m world (ZERO smooth cones!)
    const radial = Math.max(Math.abs(x), Math.abs(z));
    if (radial > 146) {
      const rimT = smoothstep(146, 206, radial);
      const sharpPeak = ridgeNoise(x * 1.35, z * 1.35);
      const cragDetail = ridgeNoise(x * 2.8 + 41.0, z * 2.8 - 27.0);
      const peaks = 14.0 + sharpPeak * 44.0 + cragDetail * 14.0;
      h += Math.pow(rimT, 1.55) * peaks;
    }

    return this.bridgeAbutments(x, z, h);
  }

  /** Returns walkable ground height (including bridges, floating rocks, citadel deck, and active Cleave gashes). */
  getTerrainHeight(x: number, z: number, currentY = 999): number {
    let h = this.computeBaseHeight(x, z);

    for (let i = 0; i < this.gashes.length; i++) {
      const g = this.gashes[i];
      const dx = g.x2 - g.x1;
      const dz = g.z2 - g.z1;
      const lenSq = Math.max(dx * dx + dz * dz, 0.001);
      const t = Math.min(1, Math.max(0, ((x - g.x1) * dx + (z - g.z1) * dz) / lenSq));
      const d = Math.hypot(x - (g.x1 + dx * t), z - (g.z1 + dz * t));
      if (d < g.width) {
        h -= (1.0 - d / g.width) * g.depth;
      }
    }

    for (let i = 0; i < this.elevatedRects.length; i++) {
      const r = this.elevatedRects[i];
      const lx = x - r.cx;
      const lz = z - r.cz;
      // Inverse of Three.js rotateY(r.rotY): world->local
      const c = Math.cos(r.rotY);
      const s = Math.sin(r.rotY);
      const rx = lx * c - lz * s;
      const rz = lx * s + lz * c;
      const top = r.y + rx * r.slope;
      if (Math.abs(rx) <= r.hx && Math.abs(rz) <= r.hz && currentY >= top - 3.2) {
        h = Math.max(h, top);
      }
    }

    for (let i = 0; i < this.elevatedDisks.length; i++) {
      const d = this.elevatedDisks[i];
      const dist = Math.hypot(x - d.cx, z - d.cz);
      if (dist <= d.radius && currentY >= d.y - 3.8) {
        h = Math.max(h, d.y);
      }
    }

    return h;
  }

  /** Returns approximate surface normal via finite difference (used for tilting clutter/grass). */
  getTerrainNormal(x: number, z: number, out: THREE.Vector3): THREE.Vector3 {
    const eps = 0.6;
    const hL = this.computeBaseHeight(x - eps, z);
    const hR = this.computeBaseHeight(x + eps, z);
    const hD = this.computeBaseHeight(x, z - eps);
    const hU = this.computeBaseHeight(x, z + eps);
    out.set(hL - hR, 2 * eps, hD - hU).normalize();
    return out;
  }

  /** Returns true if point is on the cobblestone road (used to avoid spawning grass directly on road). */
  isOnRoad(x: number, z: number, margin = 4.2): boolean {
    return distToPolyline(x, z, ROAD_CONTROL_POINTS).dist < margin;
  }

  /** Returns true if point is inside the river channel. */
  isInRiver(x: number, z: number, margin = 9.0): boolean {
    return distToPolyline(x, z, RIVER_CONTROL_POINTS).dist < margin;
  }

  carveGash(x1: number, z1: number, x2: number, z2: number, depth = 1.65, width = 2.6): void {
    this.gashes.push({ x1, z1, x2, z2, depth, width });
    if (this.gashes.length > 10) this.gashes.shift();
    this.applyGashesToMesh();
  }

  restoreGashes(): void {
    if (this.gashes.length === 0) return;
    this.gashes.length = 0;
    this.applyGashesToMesh();
  }

  private applyGashesToMesh(): void {
    const pos = this.geometry.attributes.position as THREE.BufferAttribute;
    const surf = this.geometry.attributes.aSurfaceInfo as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      let y = this.baseHeights[i];
      let scorch = 0;
      for (let gIdx = 0; gIdx < this.gashes.length; gIdx++) {
        const g = this.gashes[gIdx];
        const dx = g.x2 - g.x1;
        const dz = g.z2 - g.z1;
        const lenSq = Math.max(dx * dx + dz * dz, 0.001);
        const t = Math.min(1, Math.max(0, ((x - g.x1) * dx + (z - g.z1) * dz) / lenSq));
        const d = Math.hypot(x - (g.x1 + dx * t), z - (g.z1 + dz * t));
        if (d < g.width) {
          const factor = 1.0 - d / g.width;
          y -= factor * g.depth;
          scorch = Math.max(scorch, factor);
        }
      }
      pos.setY(i, y);
      surf.setY(i, scorch);
    }
    pos.needsUpdate = true;
    surf.needsUpdate = true;
    this.geometry.computeVertexNormals();
  }
}
