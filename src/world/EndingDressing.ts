import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { getPlantMaterial, plantGeometry, potGeometry, tickBotanical } from './Botanical';

/**
 * Finale set-dressing for the restored Village of Home (Outro Beat 7, visible only during the ending).
 * Zero spheres. Keeps the reunion corridor |x| < 7 (z 110–152) clear. Pure visuals, no collision, no lights.
 *
 * Draw calls (11): 3 instanced wildflower clumps (gold / white / sky-blue) · 1 instanced meadow grass ·
 * 1 merged vertex-coloured props (archway, curbs, fences, wall, carts, firewood, benches, stepping stones,
 * planters, lanterns, window frames, oak trunks) · 1 merged botanical foliage (arch vines, ivy, planter
 * blooms, oak canopies, cart flowers) · 1 merged emissive (window panes + lantern glows) · 1 chimney smoke ·
 * 1 horizon backdrop (3 ridges + haze + river glint) · 1 god rays · 1 petals/pollen.
 */

const HOUSES: Array<[number, number, number]> = [
  [-17, 134, 0.45], [17, 134, -0.45], [-21, 150, 1.15], [21, 150, -1.15], [-12, 160, 0.22], [12, 160, -0.22],
];
const OAKS: Array<[number, number]> = [[-13.5, 124.5], [13.5, 124.5], [-12.5, 148.5], [12.8, 147.5]];
const ARCH_Z = 123;

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _v = new THREE.Vector3();
const _s = new THREE.Vector3();
const _c = new THREE.Color();

function mat(x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1, out = new THREE.Matrix4()): THREE.Matrix4 {
  _e.set(rx, ry, rz, 'YXZ');
  return out.compose(_v.set(x, y, z), _q.setFromEuler(_e), _s.set(sx, sy, sz));
}

/** Collects transformed, vertex-coloured copies of unit geometries into one static mesh. */
class ColorMerger {
  private readonly parts: THREE.BufferGeometry[] = [];
  add(geo: THREE.BufferGeometry, m: THREE.Matrix4, hex: number, jitter = 0, rnd?: () => number): void {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    if (g.getAttribute('uv')) g.deleteAttribute('uv');
    g.applyMatrix4(m);
    const n = g.attributes.position.count;
    const col = new Float32Array(n * 3);
    _c.setHex(hex);
    if (jitter && rnd) _c.offsetHSL(0, 0, (rnd() - 0.5) * jitter);
    for (let i = 0; i < n; i++) { col[i * 3] = _c.r; col[i * 3 + 1] = _c.g; col[i * 3 + 2] = _c.b; }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    this.parts.push(g);
  }
  build(): THREE.BufferGeometry {
    const out = mergeGeometries(this.parts)!;
    for (const g of this.parts) g.dispose();
    this.parts.length = 0;
    return out;
  }
}

/** Collects transformed botanical card clusters (position / normal / uv) into one geometry. */
class PlantMerger {
  private readonly parts: THREE.BufferGeometry[] = [];
  add(geo: THREE.BufferGeometry, m: THREE.Matrix4): void {
    geo.applyMatrix4(m);
    this.parts.push(geo);
  }
  build(): THREE.BufferGeometry {
    const out = mergeGeometries(this.parts)!;
    for (const g of this.parts) g.dispose();
    return out;
  }
}

export class EndingDressing {
  readonly group = new THREE.Group();
  private readonly petalMat: THREE.ShaderMaterial;
  private readonly rayMat: THREE.MeshBasicMaterial;
  private readonly smokeMat: THREE.ShaderMaterial;
  private readonly backMat: THREE.ShaderMaterial;
  private readonly grassTime = { value: 0 };

  constructor(scene: THREE.Scene, height: (x: number, z: number) => number, center: THREE.Vector3) {
    const rand = mulberry(7);
    const zMin = center.z - 22, zMax = center.z + 14;
    const BOX = new THREE.BoxGeometry(1, 1, 1);
    const CYL = new THREE.CylinderGeometry(0.5, 0.5, 1, 10);
    const TRUNK = new THREE.CylinderGeometry(0.34, 0.6, 1, 10);
    const STONE = new THREE.CylinderGeometry(0.5, 0.56, 1, 8);
    const props = new ColorMerger();
    const glow = new ColorMerger();
    const plants = new PlantMerger();
    const blockers: Array<[number, number, number]> = []; // x, z, radius — keeps flowers out of props
    let seed = 11;
    const box = (x: number, y: number, z: number, sx: number, sy: number, sz: number, hex: number, ry = 0, rx = 0, rz = 0, j = 0.06) =>
      props.add(BOX, mat(x, y, z, rx, ry, rz, sx, sy, sz), hex, j, rand);
    const plant = (x: number, y: number, z: number, scale: number, opts: Parameters<typeof plantGeometry>[2], rx = 0, ry = rand() * 6.28, rz = 0) =>
      plants.add(plantGeometry(scale, seed++, opts), mat(x, y, z, rx, ry, rz));

    // ---------------- Village entrance archway (z ≈ 123, inner width 14 m, 10 m tall) ----------------
    const gl = height(-7.5, ARCH_Z), gr = height(7.5, ARCH_Z);
    const topY = Math.max(gl, gr) + 7;
    for (const [sx, g] of [[-1, gl], [1, gr]] as const) {
      const x = sx * 7.55;
      box(x, g + 0.35, ARCH_Z, 1.1, 1.3, 1.1, 0x8f877b);           // stone plinth (sunk)
      box(x, g + 1.05, ARCH_Z, 1.2, 0.18, 1.2, 0x9d968a);          // plinth cap
      const ph = topY - (g + 1.1);
      box(x, g + 1.1 + ph / 2, ARCH_Z, 0.82, ph, 0.82, 0x6b4a2e);  // timber post
      box(x, topY - 0.2, ARCH_Z, 1.05, 0.35, 1.05, 0x5a3d26);      // post capital
      blockers.push([x, ARCH_Z, 1.2]);
      // vines climbing the posts
      for (let k = 0; k < 7; k++) {
        const y = g + 1.4 + k * ((ph - 0.6) / 6);
        const a = k * 1.9;
        plant(x + Math.cos(a) * 0.45, y, ARCH_Z + Math.sin(a) * 0.45, 0.9,
          { leaves: 6, blossoms: k % 2 ? 3 : 1, bloom: k % 3 ? 1 : 2 }, Math.PI / 2, -a + Math.PI / 2);
      }
    }
    box(0, topY + 0.15, ARCH_Z, 15.9, 0.5, 0.62, 0x5f4128);         // straight tie lintel at 7 m
    const SEG = 16;
    let px = -7.55, py = topY;
    for (let i = 1; i <= SEG; i++) {
      const x = -7.55 + (15.1 * i) / SEG;
      const y = topY + 3 * Math.cos((x / 7.55) * Math.PI / 2);
      const len = Math.hypot(x - px, y - py) + 0.08;
      box((x + px) / 2, (y + py) / 2, ARCH_Z, len, 0.62, 0.78, 0x6e4c2f, 0, 0, Math.atan2(y - py, x - px), 0.04);
      // golden-white blooming vine cards draped over and hanging beneath the beam
      plant((x + px) / 2, (y + py) / 2 - 0.25, ARCH_Z + (i % 2 ? 0.3 : -0.3), 1.45, { leaves: 7, blossoms: 7, bloom: i % 3 ? 1 : 2 }, Math.PI);
      plant((x + px) / 2, (y + py) / 2 + 0.25, ARCH_Z, 1.0, { leaves: 6, blossoms: 5, bloom: i % 2 ? 2 : 1 });
      px = x; py = y;
    }
    // king posts between lintel and arch crown
    for (const x of [-3.6, 0, 3.6]) {
      const y = topY + 3 * Math.cos((x / 7.55) * Math.PI / 2);
      box(x, (topY + 0.4 + y) / 2, ARCH_Z, 0.32, y - topY - 0.4, 0.4, 0x5a3d26);
    }

    // ---------------- Lane edges (|x| 7–12) ----------------
    for (const s of [-1, 1]) {
      // mossy curb stones
      for (let z = 110.5; z < 152; z += 0.62 + rand() * 0.15) {
        if (Math.abs(z - ARCH_Z) < 0.9) continue;
        const x = s * (7.2 + rand() * 0.08);
        const g = height(x, z);
        box(x, g + 0.06, z, 0.42 + rand() * 0.12, 0.26 + rand() * 0.08, 0.5 + rand() * 0.12,
          rand() < 0.4 ? 0x7e8a64 : 0x8c867a, (rand() - 0.5) * 0.4, 0, 0, 0.1);
      }
      // stone path lanterns
      for (let z = 116; z <= 148; z += 4) {
        if (Math.abs(z - ARCH_Z) < 1.5) continue;
        const x = s * 7.75, g = height(x, z);
        box(x, g + 0.55, z, 0.24, 1.25, 0.24, 0x8a8278);
        box(x, g + 1.62, z, 0.46, 0.1, 0.46, 0x6f675d);
        glow.add(BOX, mat(x, g + 1.4, z, 0, 0, 0, 0.3, 0.32, 0.3), 0xffc469);
        blockers.push([x, z, 0.4]);
      }
      // stone planters filled with blooms
      for (const z of [118, 126, 142, 146]) {
        const x = s * 8.05, g = height(x, z);
        const { pot, soil } = potGeometry(0.45, 0.62);
        props.add(pot, mat(x, g - 0.06, z), 0x9a9286, 0.08, rand);
        props.add(soil, mat(x, g - 0.06, z), 0x3b2a1e);
        plant(x, g + 0.5, z, 0.75, { leaves: 7, blossoms: 7, bloom: (z / 2) % 3 as 0 | 1 | 2 });
        blockers.push([x, z, 0.6]);
      }
      // rustic timber fence runs
      const runs = s < 0 ? [[125, 131.5], [139.5, 147.5]] : [[126, 131], [140, 148.5]];
      for (const [z0, z1] of runs) {
        const x = s * 8.7;
        let lastZ = z0, lastG = height(x, z0);
        for (let z = z0; z <= z1 + 0.01; z += 1.75) {
          const g = height(x, z);
          box(x, g + 0.45, z, 0.15, 1.1, 0.15, 0x6b5038, (rand() - 0.5) * 0.3, (rand() - 0.5) * 0.08, (rand() - 0.5) * 0.08);
          if (z > z0) {
            const dz = z - lastZ, dy = g - lastG, len = Math.hypot(dz, dy) + 0.1;
            for (const h of [0.42, 0.82]) box(x, (g + lastG) / 2 + h, (z + lastZ) / 2, 0.07, 0.12, len, 0x7a5c40, 0, -Math.atan2(dy, dz), 0, 0.08);
          }
          lastZ = z; lastG = g;
        }
      }
      // weathered low stone wall with ivy (outside the arch)
      const wx = s * 10.6;
      for (let z = 108; z < 120.5; z += 0.85) {
        for (let r = 0; r < 3; r++) {
          const zz = z + (r % 2) * 0.4 + (rand() - 0.5) * 0.08, g = height(wx, zz);
          box(wx + (rand() - 0.5) * 0.08, g - 0.05 + r * 0.3, zz, 0.6 - r * 0.05, 0.32, 0.8, rand() < 0.3 ? 0x7f8869 : 0x8e8678,
            (rand() - 0.5) * 0.12, 0, 0, 0.12);
        }
        const g = height(wx, z);
        if (rand() < 0.75) plant(wx + (rand() - 0.5) * 0.3, g + 0.75, z, 0.55, { leaves: 8, blossoms: 0 });
        if (rand() < 0.55) plant(wx - s * 0.34, g + 0.75, z + 0.3, 0.7, { leaves: 6, blossoms: rand() < 0.3 ? 1 : 0, bloom: 1 }, Math.PI * 0.85, Math.PI / 2 * -s);
        blockers.push([wx, z, 0.7]);
      }
      // wooden bench facing the lane
      {
        const bx = s * 8.9, bz = s < 0 ? 135.6 : 137.6, g = height(bx, bz);
        box(bx, g + 0.45, bz, 0.42, 0.08, 1.7, 0x8a6542);
        box(bx + s * 0.22, g + 0.75, bz, 0.06, 0.4, 1.7, 0x7d5a3a);
        for (const dz of [-0.7, 0.7]) for (const dx of [-0.15, 0.15]) box(bx + dx, g + 0.2, bz + dz, 0.07, 0.5, 0.07, 0x5a3d26);
        blockers.push([bx, bz, 1.0]);
      }
      // rustic handcart heaped with flowers
      {
        const cx = s * (s < 0 ? 10.4 : 10.1), cz = s < 0 ? 143.6 : 128.6, g = height(cx, cz), yaw = s * 0.35;
        const cm = new THREE.Matrix4().compose(_v.set(cx, g, cz), _q.setFromEuler(_e.set(0, yaw, 0)), _s.set(1, 1, 1));
        const local = (lx: number, ly: number, lz: number, sx: number, sy: number, sz: number, hex: number, rz = 0, rx = 0) =>
          props.add(BOX, new THREE.Matrix4().multiplyMatrices(cm, mat(lx, ly, lz, rx, 0, rz, sx, sy, sz)), hex, 0.06, rand);
        local(0, 0.72, 0, 1.15, 0.1, 1.8, 0x7a5636);
        for (const sx of [-0.55, 0.55]) local(sx, 0.92, 0, 0.06, 0.32, 1.8, 0x8a6542);
        for (const sz of [-0.88, 0.88]) local(0, 0.92, sz, 1.15, 0.32, 0.06, 0x8a6542);
        for (const sx of [-0.66, 0.66]) {
          props.add(CYL, new THREE.Matrix4().multiplyMatrices(cm, mat(sx, 0.46, 0.15, 0, 0, Math.PI / 2, 0.92, 0.1, 0.92)), 0x5a3d26);
          props.add(CYL, new THREE.Matrix4().multiplyMatrices(cm, mat(sx * 1.02, 0.46, 0.15, 0, 0, Math.PI / 2, 0.22, 0.13, 0.22)), 0x3c2a1c);
          local(sx * 0.6, 0.5, 1.5, 0.07, 0.07, 1.6, 0x6b4a2e, 0, 0.32);
        }
        local(0, 0.62, -0.75, 0.08, 0.62, 0.08, 0x5a3d26);
        for (let k = 0; k < 6; k++) {
          const lp = new THREE.Vector3((k % 3 - 1) * 0.35, 0.8, (k < 3 ? -0.45 : 0.4)).applyMatrix4(cm);
          plant(lp.x, lp.y, lp.z, 0.6, { leaves: 5, blossoms: 6, bloom: (k % 3) as 0 | 1 | 2 });
        }
        blockers.push([cx, cz, 1.7]);
      }
      // stacked firewood
      {
        const fx = s * 10.6, fz = s < 0 ? 128.6 : 142.6, g = height(fx, fz);
        for (let r = 0; r < 3; r++) {
          for (let k = 0; k < 5 - r; k++) {
            const z = fz + (k - (4 - r) / 2) * 0.27;
            props.add(CYL, mat(fx + (rand() - 0.5) * 0.08, g + 0.12 + r * 0.23, z, 0, 0, Math.PI / 2, 0.26, 0.95, 0.26), 0x7b5634, 0.12, rand);
          }
        }
        box(fx, g + 0.03, fz, 1.0, 0.06, 1.5, 0x5a3d26);
        blockers.push([fx, fz, 1.0]);
      }
      // stepping stones from the lane to the near cottage door
      for (let k = 0; k < 6; k++) {
        const x = s * (7.9 + k * 0.95), z = 133.4 + Math.sin(k * 1.3) * 0.25, g = height(x, z), r = 0.62 + rand() * 0.18;
        props.add(STONE, mat(x, g - 0.02, z, 0, rand() * 3, 0, r, 0.14, r * 0.85), 0x9b958a, 0.1, rand);
        blockers.push([x, z, 0.5]);
      }
    }

    // ---------------- Cottages: glowing windows, frames, foundation flowerbeds, chimney smoke ----------------
    const chimneys: THREE.Vector3[] = [];
    const bedSpots: Array<[number, number]> = [];
    for (const [hx, hz, rot] of HOUSES) {
      const hy = height(hx, hz) - 0.12;
      const H = new THREE.Matrix4().compose(_v.set(hx, hy, hz), _q.setFromEuler(_e.set(0, rot, 0)), _s.set(1, 1, 1));
      const wins: Array<[number, number, number]> = [[-2, 3.5, 0], [2, 3.5, 0], [-2, -3.5, Math.PI], [2, -3.5, Math.PI], [4.1, 0, Math.PI / 2], [-4.1, 0, -Math.PI / 2]];
      for (const [lx, lz, ry] of wins) {
        const nx = Math.sin(ry), nz = Math.cos(ry);
        const at = (off: number, y: number, sx: number, sy: number, sz: number) =>
          new THREE.Matrix4().multiplyMatrices(H, mat(lx + nx * off, y, lz + nz * off, 0, ry, 0, sx, sy, sz));
        props.add(BOX, at(0.03, 1.75, 1.08, 1.22, 0.06), 0x4a3220);       // timber frame (shows as mullions)
        props.add(BOX, at(0.1, 1.08, 1.25, 0.09, 0.2), 0x8a6542);         // sill
        for (const [dx, dy] of [[-0.24, -0.27], [0.24, -0.27], [-0.24, 0.27], [0.24, 0.27]]) {
          const pm = new THREE.Matrix4().multiplyMatrices(H, mat(lx + nx * 0.07 + Math.cos(ry) * dx, 1.75 + dy, lz + nz * 0.07 - Math.sin(ry) * dx, 0, ry, 0, 0.42, 0.48, 0.01));
          glow.add(BOX, pm, dy > 0 ? 0xffb85c : 0xffa040);
        }
      }
      chimneys.push(new THREE.Vector3(0, 6.75, 1.6).applyMatrix4(H));
      // foundation bed spots (front + sides), skipping the door at the front centre
      const local: Array<[number, number]> = [];
      for (let x = -3.7; x <= 3.7; x += 0.75) if (Math.abs(x) > 0.9) local.push([x, 4.15]);
      for (let z = -3.0; z <= 3.0; z += 0.8) { local.push([4.75, z]); local.push([-4.75, z]); }
      for (let x = -3.4; x <= 3.4; x += 1.1) local.push([x, -4.15]);
      for (const [lx, lz] of local) {
        const p = new THREE.Vector3(lx + (rand() - 0.5) * 0.25, 0, lz + (rand() - 0.5) * 0.2).applyMatrix4(H);
        bedSpots.push([p.x, p.z]);
      }
      blockers.push([hx, hz, 5.6]);
    }

    // ---------------- Stylised oaks arching over the sides ----------------
    for (const [ox, oz] of OAKS) {
      const s = Math.sign(ox), g = height(ox, oz);
      props.add(TRUNK, mat(ox, g + 0.3, oz, 0, 0, 0, 2.0, 0.9, 2.0), 0x5b4532);        // root flare
      props.add(TRUNK, mat(ox - s * 0.35, g + 2.9, oz, 0, 0, s * 0.13, 1.25, 6.0, 1.25), 0x6a5240, 0.06, rand);
      const crown = new THREE.Vector3(ox - s * 2.4, g + 7.4, oz);
      for (const [ang, yaw, len] of [[0.75, 0, 3.6], [0.55, 1.2, 2.8], [0.6, -1.1, 2.8], [-0.35, 0.3, 2.6]] as const) {
        const bx = ox - s * 0.7, by = g + 5.0;
        const dir = new THREE.Vector3(-s * Math.cos(yaw) * Math.sin(Math.abs(ang) + 0.6), Math.cos(Math.abs(ang) + 0.6), Math.sin(yaw) * 0.8).normalize();
        const q2 = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
        _m.compose(_v.set(bx + dir.x * len / 2, by + dir.y * len / 2, oz + dir.z * len / 2), q2, _s.set(0.42, len, 0.42));
        props.add(TRUNK, _m, 0x66503d);
      }
      for (let k = 0; k < 40; k++) {
        const a = rand() * Math.PI * 2, r = Math.sqrt(rand());
        const cx = crown.x + Math.cos(a) * r * 3.9, cz = crown.z + Math.sin(a) * r * 3.6;
        const cy = crown.y + (rand() - 0.4) * 2.6 - r * r * 1.4;
        const droop = rand() < 0.4;
        plant(cx, cy, cz, 1.5 + rand() * 0.8, { leaves: 9, blossoms: 0 }, droop ? Math.PI * (0.75 + rand() * 0.25) : (rand() - 0.5) * 1.2, rand() * 6.28, (rand() - 0.5) * 0.8);
      }
      blockers.push([ox, oz, 1.6]);
    }

    // ---------------- Wildflower clumps (3 instanced meshes by bloom row) ----------------
    const blocked = (x: number, z: number) => {
      if (Math.abs(x) < 7.35 && z > 108 && z < 154) return true;
      for (const [bx, bz, r] of blockers) if ((x - bx) ** 2 + (z - bz) ** 2 < r * r) return true;
      return false;
    };
    const spots: Array<[number, number, number]> = []; // x, z, scale
    for (const [x, z] of bedSpots) spots.push([x, z, 0.9 + rand() * 0.4]);
    for (const s of [-1, 1]) for (let z = 109; z < 152; z += 0.55) {
      const x = s * (7.45 + rand() * 0.75);
      if (!blocked(x, z) && Math.abs(z - ARCH_Z) > 1.2) spots.push([x, z, 0.7 + rand() * 0.35]);
    }
    for (let i = 0, tries = 0; i < 300 && tries < 3000; tries++) {
      const x = (rand() < 0.5 ? -1 : 1) * (11.2 + rand() * 17), z = 104 + rand() * 66;
      if (blocked(x, z)) continue;
      // clustered patches look more natural than uniform scatter
      for (let k = 0; k < 4 && i < 300; k++, i++) {
        const px = x + (rand() - 0.5) * 1.6, pz = z + (rand() - 0.5) * 1.6;
        if (!blocked(px, pz)) spots.push([px, pz, 0.75 + rand() * 0.5]);
      }
    }
    const byRow: Array<Array<[number, number, number]>> = [[], [], []];
    for (const sp of spots) {
      const r = rand();
      byRow[r < 0.42 ? 2 : r < 0.75 ? 1 : 0].push(sp); // row 2 gold, 1 white, 0 sky-blue
    }
    byRow.forEach((list, row) => {
      const im = new THREE.InstancedMesh(plantGeometry(0.62, 90 + row, { leaves: 6, blossoms: 7, bloom: row as 0 | 1 | 2 }), getPlantMaterial(), list.length);
      list.forEach(([x, z, sc], i) => im.setMatrixAt(i, mat(x, height(x, z) - 0.03, z, (rand() - 0.5) * 0.2, rand() * 6.28, 0, sc, sc * (0.85 + rand() * 0.3), sc, _m)));
      im.instanceMatrix.needsUpdate = true;
      im.receiveShadow = true;
      this.group.add(im);
    });

    // ---------------- Dense wind-swaying meadow grass (crossed alpha cards) ----------------
    {
      const a = new THREE.PlaneGeometry(1, 0.62); a.translate(0, 0.31, 0);
      const b = a.clone(); b.rotateY(Math.PI / 2);
      const c = a.clone(); c.rotateY(Math.PI / 4);
      const geo = mergeGeometries([a, b, c])!;
      const tex = new THREE.CanvasTexture(grassCanvas());
      tex.colorSpace = THREE.SRGBColorSpace;
      const gm = new THREE.MeshStandardMaterial({ map: tex, alphaTest: 0.4, side: THREE.DoubleSide, roughness: 0.85 });
      const uT = this.grassTime;
      gm.onBeforeCompile = (sh) => {
        sh.uniforms.uGrassT = uT;
        sh.vertexShader = 'uniform float uGrassT;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
          float gw = clamp(uv.y, 0.0, 1.0);
          vec4 gp = vec4(transformed, 1.0);
          #ifdef USE_INSTANCING
            gp = instanceMatrix * gp;
          #endif
          float gph = uGrassT * 1.9 + gp.x * 0.45 + gp.z * 0.35;
          transformed.x += (sin(gph) * 0.09 + 0.04) * gw * gw;
          transformed.z += cos(gph * 0.77) * 0.05 * gw * gw;`);
      };
      gm.customProgramCacheKey = () => 'ending-grass';
      const pts: Array<[number, number]> = [];
      for (let t = 0; pts.length < 2600 && t < 12000; t++) {
        const x = (rand() - 0.5) * 70, z = 100 + rand() * 82;
        if (Math.abs(x) < 7.4 && z > 106 && z < 156) continue;
        if (Math.abs(x) < 8.3 && Math.abs(z - ARCH_Z) < 1) continue;
        let inHouse = false;
        for (const [hx, hz] of HOUSES) if ((x - hx) ** 2 + (z - hz) ** 2 < 25) { inHouse = true; break; }
        if (!inHouse) pts.push([x, z]);
      }
      const im = new THREE.InstancedMesh(geo, gm, pts.length);
      const tint = [0xd9e6a0, 0xc8dc86, 0xe8e0a0, 0xb8d07a, 0xf0dc96];
      pts.forEach(([x, z], i) => {
        const sc = 0.7 + rand() * 0.7;
        im.setMatrixAt(i, mat(x, height(x, z) - 0.04, z, 0, rand() * 6.28, 0, sc * 1.1, sc, sc * 1.1, _m));
        im.setColorAt(i, _c.setHex(tint[Math.floor(rand() * tint.length)]));
      });
      im.instanceMatrix.needsUpdate = true;
      im.receiveShadow = true;
      this.group.add(im);
    }

    // ---------------- Build merged meshes ----------------
    const propMesh = new THREE.Mesh(props.build(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0 }));
    propMesh.castShadow = true; propMesh.receiveShadow = true;
    const plantMesh = new THREE.Mesh(plants.build(), getPlantMaterial());
    plantMesh.receiveShadow = true;
    const glowMesh = new THREE.Mesh(glow.build(), new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false }));
    for (const m of [propMesh, plantMesh, glowMesh]) { m.matrixAutoUpdate = false; this.group.add(m); }
    BOX.dispose(); CYL.dispose(); TRUNK.dispose(); STONE.dispose();

    // ---------------- Curling chimney smoke wisps (camera-facing, GPU animated) ----------------
    {
      const PER = 9, n = chimneys.length * PER;
      const pos = new Float32Array(n * 12), cen = new Float32Array(n * 12), sd = new Float32Array(n * 4), idx: number[] = [];
      let p = 0;
      chimneys.forEach((ch) => {
        for (let k = 0; k < PER; k++, p++) {
          const s = k / PER + rand() * 0.05;
          [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]].forEach(([x, y], j) => {
            pos.set([x, y, 0], (p * 4 + j) * 3); cen.set([ch.x, ch.y, ch.z], (p * 4 + j) * 3); sd[p * 4 + j] = s;
          });
          const o = p * 4; idx.push(o, o + 1, o + 2, o, o + 2, o + 3);
        }
      });
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      g.setAttribute('aCenter', new THREE.BufferAttribute(cen, 3));
      g.setAttribute('aSeed', new THREE.BufferAttribute(sd, 1));
      g.setIndex(idx);
      this.smokeMat = new THREE.ShaderMaterial({
        transparent: true, depthWrite: false,
        uniforms: { uTime: { value: 0 }, uFade: { value: 0 } },
        vertexShader: /* glsl */ `
          attribute vec3 aCenter; attribute float aSeed; uniform float uTime;
          varying vec2 vUv; varying float vT; varying float vSeed;
          void main() {
            float t = fract(uTime * 0.06 + aSeed);
            vec3 c = aCenter + vec3(sin(t * 5.0 + aSeed * 31.0) * 0.45 + t * t * 3.2, t * 7.5, cos(t * 4.0 + aSeed * 17.0) * 0.35 + t * 1.1);
            float size = mix(0.55, 3.2, t);
            float ang = aSeed * 6.2831 + uTime * 0.3 * (aSeed - 0.5) + t * 2.0;
            vec2 cr = vec2(position.x * cos(ang) - position.y * sin(ang), position.x * sin(ang) + position.y * cos(ang));
            vec4 mv = modelViewMatrix * vec4(c, 1.0);
            mv.xy += cr * size;
            vUv = position.xy + 0.5; vT = t; vSeed = aSeed;
            gl_Position = projectionMatrix * mv;
          }`,
        fragmentShader: /* glsl */ `
          uniform float uFade; varying vec2 vUv; varying float vT; varying float vSeed;
          void main() {
            vec2 d = vUv - 0.5;
            float r = length(d) * 2.0;
            float ang = atan(d.y, d.x + 0.0001);
            float curl = 0.62 + 0.38 * sin(ang * 3.0 + r * 6.0 - vT * 9.0 + vSeed * 20.0);
            float a = smoothstep(1.0, 0.15, r) * curl;
            a *= smoothstep(0.0, 0.12, vT) * (1.0 - vT) * 0.42 * uFade;
            vec3 col = mix(vec3(0.84, 0.8, 0.78), vec3(1.0, 0.88, 0.68), clamp(vUv.y + 0.2, 0.0, 1.0));
            gl_FragColor = vec4(col, a);
          }`,
      });
      const smoke = new THREE.Mesh(g, this.smokeMat);
      smoke.frustumCulled = false;
      this.group.add(smoke);
    }

    // ---------------- Horizon backdrop: 3 golden ridges + warm haze + river glint (1 draw) ----------------
    {
      const by = center.y;
      const layers: Array<[number, number, number, number, number]> = [ // z, width, height, bottomY, layer
        [330, 980, 150, by - 45, 0], [285, 860, 120, by - 40, 1], [245, 760, 95, by - 35, 2],
        [238, 760, 46, by - 16, 3], [236, 520, 2.6, height(0, 236) + 0.4, 4],
      ];
      const parts = layers.map(([z, w, h, y0, L]) => {
        const pg = new THREE.PlaneGeometry(w, h);
        pg.rotateY(Math.PI); // face the village (-Z)
        pg.translate(center.x, y0 + h / 2, z);
        pg.setAttribute('aLayer', new THREE.BufferAttribute(new Float32Array(pg.attributes.position.count).fill(L), 1));
        return pg;
      });
      const g = mergeGeometries(parts)!;
      for (const pg of parts) pg.dispose();
      this.backMat = new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, fog: false,
        uniforms: { uTime: { value: 0 }, uFade: { value: 0 } },
        vertexShader: /* glsl */ `
          attribute float aLayer; varying vec2 vUv; varying float vL;
          void main() { vUv = uv; vL = aLayer; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
        fragmentShader: /* glsl */ `
          uniform float uTime; uniform float uFade; varying vec2 vUv; varying float vL;
          float ridge(float u, float L) {
            return 0.5 + 0.17 * sin(u * 7.0 + L * 2.3) + 0.08 * sin(u * 17.0 + L * 5.1) + 0.035 * sin(u * 41.0 + L * 1.7) - L * 0.07;
          }
          void main() {
            float edgeFade = smoothstep(0.0, 0.1, vUv.x) * smoothstep(1.0, 0.9, vUv.x);
            vec4 o;
            if (vL < 2.5) {
              float h = ridge(vUv.x, vL);
              float e = h - vUv.y;
              float a = smoothstep(-0.003, 0.006, e);
              vec3 base = vL < 0.5 ? vec3(0.97, 0.8, 0.66) : (vL < 1.5 ? vec3(0.85, 0.64, 0.52) : vec3(0.63, 0.46, 0.4));
              float rim = exp(-max(e, 0.0) * 55.0);
              vec3 col = mix(base, vec3(1.0, 0.84, 0.5), rim * 0.8);
              float foot = 1.0 - clamp(vUv.y / max(h, 0.0001), 0.0, 1.0);
              col = mix(col, vec3(1.0, 0.89, 0.74), foot * 0.45);
              o = vec4(col, a);
            } else if (vL < 3.5) {
              float a = smoothstep(0.0, 0.3, vUv.y) * smoothstep(1.0, 0.35, vUv.y) * 0.5;
              o = vec4(1.0, 0.87, 0.68, a);
            } else {
              float band = smoothstep(0.0, 0.5, vUv.y) * smoothstep(1.0, 0.5, vUv.y);
              float sp = sin(vUv.x * 420.0 + uTime * 3.0) * sin(vUv.x * 173.0 - uTime * 2.1 + vUv.y * 9.0);
              float glint = 0.35 + 0.65 * pow(max(sp, 0.0001), 3.0);
              o = vec4(vec3(1.0, 0.93, 0.76) * (0.8 + glint), band * (0.35 + 0.5 * glint));
            }
            gl_FragColor = vec4(o.rgb, o.a * edgeFade * uFade);
          }`,
      });
      const back = new THREE.Mesh(g, this.backMat);
      back.frustumCulled = false;
      back.renderOrder = -1;
      this.group.add(back);
    }

    // ---------------- Soft golden god-ray shafts (kept) ----------------
    this.rayMat = new THREE.MeshBasicMaterial({ map: gradientTexture(), color: 0xffd38a, transparent: true, opacity: 0.16,
      blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false });
    const RAYS = 7;
    const rays = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), this.rayMat, RAYS);
    for (let i = 0; i < RAYS; i++) {
      const x = center.x + (i - 3) * 2.6 + (rand() - 0.5);
      const z = center.z + 4 + rand() * 6;
      rays.setMatrixAt(i, mat(x, center.y + 9, z, -0.62, (rand() - 0.5) * 0.5, 0.18, 1.6 + rand() * 2.2, 22, 1, _m));
    }
    rays.frustumCulled = false;
    this.group.add(rays);

    // ---------------- Drifting petals + golden pollen motes (kept, 1 draw) ----------------
    const PETALS = 760;
    const pos = new Float32Array(PETALS * 3);
    const sd = new Float32Array(PETALS);
    for (let i = 0; i < PETALS; i++) {
      pos[i * 3] = center.x + (rand() - 0.5) * 34;
      pos[i * 3 + 1] = center.y + rand() * 12;
      pos[i * 3 + 2] = zMin + rand() * (zMax - zMin);
      sd[i] = rand();
    }
    const pg = new THREE.BufferGeometry();
    pg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    pg.setAttribute('aSeed', new THREE.BufferAttribute(sd, 1));
    this.petalMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { uTime: { value: 0 }, uBaseY: { value: center.y } },
      vertexShader: /* glsl */ `
        attribute float aSeed; uniform float uTime; uniform float uBaseY; varying float vSeed;
        void main() {
          vec3 p = position;
          float pollen = step(0.62, aSeed);
          float t = uTime * mix(0.25 + aSeed * 0.35, 0.08, pollen);
          p.y = uBaseY + mod(p.y - uBaseY - t * mix(1.2, -0.6, pollen), 12.0);
          p.x += sin(t * 1.7 + aSeed * 40.0) * 0.9 + t * 0.6 - floor((t * 0.6) / 34.0) * 34.0;
          p.z += cos(t * 1.3 + aSeed * 23.0) * 0.7;
          vSeed = aSeed;
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          float sz = pollen > 0.5 ? 2.2 + 1.2 * sin(uTime * 3.0 + aSeed * 50.0) : 5.5;
          gl_PointSize = min(max(sz, 0.5) * (30.0 / max(-mv.z, 0.0001)), 12.0);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        varying float vSeed;
        void main() {
          vec2 d = gl_PointCoord - 0.5;
          float pollen = step(0.62, vSeed);
          float r = max(length(d * mix(vec2(1.0, 1.6), vec2(1.0), pollen)), 0.0001);
          float a = smoothstep(0.5, 0.15, r);
          vec3 c = pollen > 0.5 ? vec3(1.0, 0.84, 0.42) : mix(vec3(1.0, 0.86, 0.55), vec3(1.0, 0.97, 0.9), step(0.3, vSeed));
          gl_FragColor = vec4(c * a * 0.75, a * 0.8);
        }`,
    });
    const petals = new THREE.Points(pg, this.petalMat);
    petals.frustumCulled = false;
    this.group.add(petals);

    this.group.visible = false;
    scene.add(this.group);
  }

  setVisible(on: boolean): void {
    this.group.visible = on;
  }

  update(elapsed: number, fade: number): void {
    tickBotanical(elapsed);
    this.grassTime.value = elapsed;
    this.petalMat.uniforms.uTime.value = elapsed;
    this.smokeMat.uniforms.uTime.value = elapsed;
    this.smokeMat.uniforms.uFade.value = fade;
    this.backMat.uniforms.uTime.value = elapsed;
    this.backMat.uniforms.uFade.value = fade;
    this.rayMat.opacity = 0.16 * fade * (0.85 + 0.15 * Math.sin(elapsed * 0.7));
  }
}

function grassCanvas(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = 128; c.height = 96;
  const g = c.getContext('2d')!;
  const r = mulberry(3);
  for (let i = 0; i < 26; i++) {
    const x0 = 6 + r() * 116, lean = (r() - 0.5) * 34, h = 40 + r() * 54, w = 2 + r() * 3;
    const gr = g.createLinearGradient(0, 96, 0, 96 - h);
    gr.addColorStop(0, '#2f5a22'); gr.addColorStop(0.55, '#6f9a3a'); gr.addColorStop(1, r() < 0.4 ? '#e4cf7a' : '#b9d264');
    g.fillStyle = gr;
    g.beginPath();
    g.moveTo(x0 - w, 96);
    g.quadraticCurveTo(x0 - w * 0.5 + lean * 0.4, 96 - h * 0.55, x0 + lean, 96 - h);
    g.quadraticCurveTo(x0 + w * 0.5 + lean * 0.4, 96 - h * 0.55, x0 + w, 96);
    g.fill();
  }
  return c;
}

function gradientTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 32; c.height = 128;
  const g = c.getContext('2d')!;
  const h = g.createLinearGradient(0, 0, 0, 128);
  h.addColorStop(0, 'rgba(255,255,255,0)');
  h.addColorStop(0.35, 'rgba(255,255,255,0.9)');
  h.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = h;
  g.fillRect(0, 0, 32, 128);
  const w = g.createLinearGradient(0, 0, 32, 0);
  w.addColorStop(0, 'rgba(0,0,0,1)');
  w.addColorStop(0.5, 'rgba(0,0,0,0)');
  w.addColorStop(1, 'rgba(0,0,0,1)');
  g.globalCompositeOperation = 'destination-out';
  g.fillStyle = w;
  g.fillRect(0, 0, 32, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function mulberry(a: number): () => number {
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
