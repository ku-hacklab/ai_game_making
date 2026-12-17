import * as THREE from 'three';
import { ROAD_CONTROL_POINTS } from '../world/WorldMapConfig';

/** Stable pseudo-random 0..1. */
const noise = (n: number, k: number) => {
  const v = Math.sin(n * 12.9898 + k * 78.233) * 43758.5453;
  return v - Math.floor(v);
};

/**
 * Fairy pathfinder: every few seconds a small light flies from the hero toward the objective,
 * following the cobblestone road, and leaves a short glowing streak on the ground.
 * Cheap by design: the route and ground heights are sampled once per flight (not per frame),
 * two Points draw calls while flying and none in between, no allocations per frame.
 */
const INTERVAL = 10;
const SPEED = 24;
const RANGE = 60; // metres of route shown per flight
const TRAIL = 72; // tiny shards of light, scattered around the route
const SPACING = 0.24;
const SPARKS = 6;

export class PathTrail {
  readonly group = new THREE.Group();
  private readonly trail: THREE.Points;
  private readonly fairy: THREE.Points;
  private readonly route = new Float32Array((RANGE + 2) * 3); // one sample per metre
  private samples = 0;
  private wait = 1.5;
  private head = -1; // metres travelled; -1 while resting

  constructor(map: THREE.Texture, private readonly heightAt: (x: number, z: number, y: number) => number) {
    const points = (count: number, size: number) => {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3).setUsage(THREE.DynamicDrawUsage));
      geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(count * 3), 3).setUsage(THREE.DynamicDrawUsage));
      const p = new THREE.Points(geo, new THREE.PointsMaterial({
        size, map, vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
      }));
      p.frustumCulled = false;
      p.visible = false;
      this.group.add(p);
      return p;
    };
    this.trail = points(TRAIL, 0.16);
    this.fairy = points(1 + SPARKS, 0.2);
  }

  stop(): void {
    this.head = -1;
    this.wait = 1.5;
    this.trail.visible = this.fairy.visible = false;
  }

  update(dt: number, time: number, hero: THREE.Vector3, goal: THREE.Vector3): void {
    if (this.head < 0) {
      this.wait -= dt;
      if (this.wait > 0 || Math.hypot(goal.x - hero.x, goal.z - hero.z) < 10) return;
      this.plan(hero, goal);
      this.head = 0;
      this.wait = INTERVAL;
      this.trail.visible = this.fairy.visible = true;
    }
    this.head += dt * SPEED;
    this.wait -= dt;
    const end = this.samples - 1;
    if (this.head > end + TRAIL * SPACING) {
      this.head = -1;
      this.trail.visible = this.fairy.visible = false;
      return;
    }

    const pos = this.trail.geometry.attributes.position as THREE.BufferAttribute;
    const col = this.trail.geometry.attributes.color as THREE.BufferAttribute;
    for (let i = 0; i < TRAIL; i++) {
      const s = this.head - i * SPACING;
      const fade = s < 0 || s > end ? 0 : (1 - i / TRAIL) ** 1.6 * Math.min(1, s / 3);
      const arr = pos.array as Float32Array;
      // Fixed scatter per metre of route (not per point), so shards stay put and twinkle.
      const grain = Math.floor(s / SPACING);
      this.at(grain * SPACING, arr, i * 3, 0.12 + 0.22 * noise(grain, 3));
      arr[i * 3] += (noise(grain, 1) - 0.5) * 0.45;
      arr[i * 3 + 2] += (noise(grain, 2) - 0.5) * 0.45;
      const lit = fade * (0.6 + 0.4 * Math.sin(time * 11 + grain * 1.7));
      col.setXYZ(i, lit, lit * 0.85, lit * 0.45);
    }
    pos.needsUpdate = col.needsUpdate = true;

    // The fairy bobs above the leading end, ringed by a few orbiting sparks.
    const fp = this.fairy.geometry.attributes.position as THREE.BufferAttribute;
    const fc = this.fairy.geometry.attributes.color as THREE.BufferAttribute;
    const arr = fp.array as Float32Array;
    const glow = Math.max(0, Math.min(1, this.head / 3, (end - this.head) / 4 + 1));
    this.at(Math.min(this.head, end), arr, 0, 1.15 + Math.sin(time * 9) * 0.18);
    fc.setXYZ(0, glow, glow * 0.95, glow * 0.7);
    for (let i = 1; i <= SPARKS; i++) {
      const a = time * 7 + (i * Math.PI * 2) / SPARKS;
      const r = 0.12 + 0.06 * Math.sin(time * 5 + i * 2);
      arr[i * 3] = arr[0] + Math.cos(a) * r;
      arr[i * 3 + 1] = arr[1] + Math.sin(a * 1.3) * 0.2;
      arr[i * 3 + 2] = arr[2] + Math.sin(a) * r;
      const g = glow * 0.45;
      fc.setXYZ(i, g * 0.6, g * 0.95, g);
    }
    fp.needsUpdate = fc.needsUpdate = true;
  }

  private at(s: number, out: Float32Array, offset: number, lift: number): void {
    const t = Math.max(0, Math.min(this.samples - 1.001, s));
    const i = Math.floor(t), k = t - i, a = i * 3, r = this.route;
    out[offset] = r[a] + (r[a + 3] - r[a]) * k;
    out[offset + 1] = r[a + 1] + (r[a + 4] - r[a + 1]) * k + lift;
    out[offset + 2] = r[a + 2] + (r[a + 5] - r[a + 2]) * k;
  }

  /** Route = hero -> along the road -> objective; straight when close or far off the road. */
  private plan(hero: THREE.Vector3, goal: THREE.Vector3): void {
    const nearest = (x: number, z: number) => {
      let best = { seg: 0, x: 0, z: 0, d: Infinity };
      for (let i = 0; i < ROAD_CONTROL_POINTS.length - 1; i++) {
        const a = ROAD_CONTROL_POINTS[i], b = ROAD_CONTROL_POINTS[i + 1];
        const dx = b.x - a.x, dz = b.y - a.y;
        const k = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.y) * dz) / (dx * dx + dz * dz || 1)));
        const px = a.x + dx * k, pz = a.y + dz * k, d = Math.hypot(x - px, z - pz);
        if (d < best.d) best = { seg: i, x: px, z: pz, d };
      }
      return best;
    };
    const way: number[] = [hero.x, hero.z];
    const from = nearest(hero.x, hero.z), to = nearest(goal.x, goal.z);
    if (Math.hypot(goal.x - hero.x, goal.z - hero.z) > 30 && from.d < 30) {
      way.push(from.x, from.z);
      const step = to.seg >= from.seg ? 1 : -1;
      for (let i = from.seg + (step > 0 ? 1 : 0); step > 0 ? i <= to.seg : i > to.seg; i += step) {
        way.push(ROAD_CONTROL_POINTS[i].x, ROAD_CONTROL_POINTS[i].y);
      }
      way.push(to.x, to.z);
    }
    way.push(goal.x, goal.z);

    let n = 0, carry = 0, y = hero.y;
    for (let i = 0; i + 3 < way.length && n < RANGE; i += 2) {
      const ax = way[i], az = way[i + 1], dx = way[i + 2] - ax, dz = way[i + 3] - az;
      const len = Math.hypot(dx, dz);
      let d = carry;
      for (; d < len && n < RANGE; d += 1) {
        const x = ax + (dx * d) / len, z = az + (dz * d) / len;
        y = this.heightAt(x, z, y + 3); // from just above, so the bridge deck wins over the river bed
        this.route.set([x, y, z], n++ * 3);
      }
      carry = d - len;
    }
    this.samples = Math.max(2, n);
  }
}
