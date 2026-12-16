import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/** Deterministic noise so the cottage looks identical on every load. */
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function canvasTexture(
  w: number,
  h: number,
  draw: (c: CanvasRenderingContext2D, rand: () => number) => void,
  seed: number,
  repeat = true,
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  draw(canvas.getContext('2d')!, rng(seed));
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

/** Wood with the grain along U. `rows` > 1 draws separate boards with dark seams. */
function wood(rows: number, seed: number): THREE.CanvasTexture {
  return canvasTexture(512, 512, (c, rand) => {
    const rh = 512 / rows;
    for (let r = 0; r < rows; r++) {
      const tone = 176 + rand() * 52;
      c.fillStyle = `rgb(${tone},${tone * 0.9},${tone * 0.8})`;
      c.fillRect(0, r * rh, 512, rh);
      for (let i = 0; i < 150 / rows + 22; i++) {
        const y = r * rh + rand() * rh;
        const dark = rand() > 0.4;
        c.strokeStyle = dark ? `rgba(58,34,18,${0.05 + rand() * 0.2})` : `rgba(255,238,206,${0.04 + rand() * 0.12})`;
        c.lineWidth = 0.6 + rand() * 2.2;
        const a = 1 + rand() * 4;
        // Whole periods across the tile keep the grain seamless.
        const k = ((1 + Math.floor(rand() * 2)) * Math.PI * 2) / 512;
        const p = rand() * 6;
        c.beginPath();
        for (let x = 0; x <= 512; x += 16) c.lineTo(x, y + Math.sin(x * k + p) * a);
        c.stroke();
      }
      if (rand() > 0.35) {
        const kx = 60 + rand() * 390;
        const ky = r * rh + rh * (0.3 + rand() * 0.4);
        for (let q = 4; q > 0; q--) {
          c.fillStyle = `rgba(62,36,20,${0.16})`;
          c.beginPath();
          c.ellipse(kx, ky, q * 4.4, q * 2.1, 0, 0, 7);
          c.fill();
        }
      }
      if (rows > 1) {
        c.fillStyle = 'rgba(24,13,7,0.85)';
        c.fillRect(0, r * rh, 512, 3);
        c.fillStyle = 'rgba(255,236,200,0.14)';
        c.fillRect(0, r * rh + 3, 512, 2);
        const joint = rand() * 512;
        c.fillStyle = 'rgba(24,13,7,0.75)';
        c.fillRect(joint, r * rh, 3, rh);
        for (const dx of [-9, 12]) for (const dy of [0.25, 0.75]) {
          c.beginPath();
          c.arc(joint + dx, r * rh + rh * dy, 2.4, 0, 7);
          c.fill();
        }
      }
    }
  }, seed);
}

function plaster(): THREE.CanvasTexture {
  return canvasTexture(512, 512, (c, rand) => {
    c.fillStyle = '#e9dcc0';
    c.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 420; i++) {
      const x = rand() * 512, y = rand() * 512, r = 14 + rand() * 62;
      const g = c.createRadialGradient(x, y, 0, x, y, r);
      const col = rand() > 0.5 ? '255,246,224' : '176,146,104';
      g.addColorStop(0, `rgba(${col},${0.05 + rand() * 0.07})`);
      g.addColorStop(1, `rgba(${col},0)`);
      c.fillStyle = g;
      for (const ox of [-512, 0, 512]) for (const oy of [-512, 0, 512]) {
        if (x + ox + r < 0 || x + ox - r > 512 || y + oy + r < 0 || y + oy - r > 512) continue;
        c.setTransform(1, 0, 0, 1, ox, oy);
        c.fillRect(x - r, y - r, r * 2, r * 2);
      }
      c.setTransform(1, 0, 0, 1, 0, 0);
    }
    // Trowel strokes
    for (let i = 0; i < 160; i++) {
      const x = rand() * 512, y = rand() * 512, a = rand() * 3.2;
      c.strokeStyle = rand() > 0.5 ? 'rgba(255,250,235,0.12)' : 'rgba(130,100,66,0.1)';
      c.lineWidth = 1 + rand() * 2.5;
      c.beginPath();
      c.arc(x, y, 14 + rand() * 34, a, a + 0.7);
      c.stroke();
    }
  }, 7);
}

function stone(): THREE.CanvasTexture {
  return canvasTexture(512, 512, (c, rand) => {
    c.fillStyle = '#5b5148';
    c.fillRect(0, 0, 512, 512);
    const rows = 5, rh = 512 / rows;
    for (let r = 0; r < rows; r++) {
      const n = 3 + (r % 2), w = 512 / n, off = rand() * w;
      for (let i = 0; i < n; i++) {
        const tone = 128 + rand() * 62, warm = rand() * 14;
        for (const wrap of [0, -512]) {
          const x = off + i * w + wrap + 5, y = r * rh + 5;
          c.fillStyle = `rgb(${tone + warm},${tone},${tone - warm})`;
          c.beginPath();
          c.roundRect(x, y, w - 10, rh - 10, 20);
          c.fill();
          c.fillStyle = 'rgba(255,248,232,0.13)';
          c.beginPath();
          c.roundRect(x + 5, y + 4, w - 22, rh * 0.3, 14);
          c.fill();
          c.fillStyle = 'rgba(30,22,16,0.16)';
          c.beginPath();
          c.roundRect(x + 4, y + rh * 0.66, w - 18, rh * 0.22, 12);
          c.fill();
        }
      }
    }
    for (let i = 0; i < 2600; i++) {
      c.fillStyle = rand() > 0.5 ? 'rgba(20,16,12,0.15)' : 'rgba(255,250,240,0.1)';
      c.fillRect(rand() * 512, rand() * 512, 2, 2);
    }
  }, 21);
}

function cloth(): THREE.CanvasTexture {
  return canvasTexture(128, 128, (c, rand) => {
    c.fillStyle = '#e6e0d6';
    c.fillRect(0, 0, 128, 128);
    for (let i = 0; i < 128; i += 4) {
      c.fillStyle = `rgba(70,50,36,${0.07 + rand() * 0.1})`;
      c.fillRect(i, 0, 1.6, 128);
      c.fillRect(0, i, 128, 1.6);
    }
  }, 3);
}

function quilt(): THREE.CanvasTexture {
  const cols = ['#9c3f2c', '#c98a3c', '#6d2c26', '#b8593a', '#d8b878', '#7d4a2e'];
  return canvasTexture(384, 384, (c, rand) => {
    for (let y = 0; y < 6; y++) for (let x = 0; x < 6; x++) {
      c.fillStyle = cols[Math.floor(rand() * cols.length)];
      c.fillRect(x * 64, y * 64, 64, 64);
      c.fillStyle = 'rgba(255,236,200,0.18)';
      if ((x + y) % 2) {
        c.beginPath();
        c.moveTo(x * 64 + 32, y * 64 + 10);
        c.lineTo(x * 64 + 54, y * 64 + 32);
        c.lineTo(x * 64 + 32, y * 64 + 54);
        c.lineTo(x * 64 + 10, y * 64 + 32);
        c.fill();
      }
      c.setLineDash([5, 4]);
      c.strokeStyle = 'rgba(255,240,214,0.55)';
      c.lineWidth = 1.5;
      c.strokeRect(x * 64 + 4, y * 64 + 4, 56, 56);
    }
  }, 11);
}

function rug(): THREE.CanvasTexture {
  return canvasTexture(512, 512, (c) => {
    const rings = ['#5a2620', '#c79a52', '#8d3b2b', '#e0c48c', '#6f2f27', '#b5763c', '#8d3b2b', '#dcbd82', '#5a2620', '#c79a52'];
    rings.forEach((col, i) => {
      c.fillStyle = col;
      c.beginPath();
      c.arc(256, 256, 254 - i * 25, 0, 7);
      c.fill();
    });
    c.lineWidth = 2;
    for (let r = 6; r < 254; r += 6) {
      c.setLineDash([7, 4]);
      c.strokeStyle = 'rgba(30,14,8,0.28)';
      c.beginPath();
      c.arc(256, 256, r, 0, 7);
      c.stroke();
    }
  }, 5, false);
}

function radial(stops: Array<[number, string]>): THREE.CanvasTexture {
  return canvasTexture(64, 64, (c) => {
    const g = c.createRadialGradient(32, 32, 0, 32, 32, 32);
    for (const [o, s] of stops) g.addColorStop(o, s);
    c.fillStyle = g;
    c.fillRect(0, 0, 64, 64);
  }, 1, false);
}

function flame(): THREE.CanvasTexture {
  return canvasTexture(128, 192, (c) => {
    const tongue = (x: number, w: number, h: number, col: string) => {
      c.fillStyle = col;
      c.beginPath();
      c.moveTo(x - w, 178);
      c.bezierCurveTo(x - w * 1.5, 178 - h * 0.5, x - w * 0.1, 178 - h * 0.55, x, 178 - h);
      c.bezierCurveTo(x + w * 0.3, 178 - h * 0.55, x + w * 1.5, 178 - h * 0.5, x + w, 178);
      c.quadraticCurveTo(x, 192, x - w, 178);
      c.fill();
    };
    c.filter = 'blur(7px)';
    tongue(64, 34, 150, 'rgba(255,84,18,0.75)');
    tongue(40, 20, 96, 'rgba(255,96,22,0.7)');
    tongue(90, 20, 108, 'rgba(255,96,22,0.7)');
    c.filter = 'blur(4px)';
    tongue(64, 22, 104, 'rgba(255,176,56,0.9)');
    tongue(44, 11, 62, 'rgba(255,176,56,0.8)');
    tongue(86, 11, 70, 'rgba(255,176,56,0.8)');
    tongue(64, 12, 58, 'rgba(255,244,196,0.95)');
  }, 1, false);
}

function beam(): THREE.CanvasTexture {
  return canvasTexture(128, 256, (c) => {
    const g = c.createLinearGradient(0, 0, 0, 256);
    g.addColorStop(0, 'rgba(255,255,255,0.95)');
    g.addColorStop(0.5, 'rgba(255,255,255,0.4)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = g;
    c.filter = 'blur(9px)';
    for (const [x, w] of [[18, 22], [46, 14], [68, 26], [102, 12]]) c.fillRect(x, 0, w, 236);
  }, 1, false);
}

export function cottageTextures() {
  return {
    boards: wood(5, 31),
    grain: wood(1, 47),
    plaster: plaster(),
    stone: stone(),
    cloth: cloth(),
    quilt: quilt(),
    rug: rug(),
    flame: flame(),
    beam: beam(),
    glow: radial([[0, 'rgba(255,255,255,1)'], [0.3, 'rgba(255,255,255,0.55)'], [1, 'rgba(255,255,255,0)']]),
    puff: radial([[0, 'rgba(255,255,255,0.75)'], [0.55, 'rgba(255,255,255,0.35)'], [1, 'rgba(255,255,255,0)']]),
  };
}

type V3 = readonly [number, number, number];

/**
 * A flat colour drawn through the batch's shared vertex-colour material, so any number of
 * small untextured props (pottery, iron, food, flowers) cost one draw call together.
 */
export class Paint {
  readonly color: THREE.Color;
  constructor(hex: number) {
    this.color = new THREE.Color(hex);
  }
}
export type Surface = THREE.Material | Paint;

/** Shared material for every Paint, tinted as a whole for the ruined house. */
export function paintMaterial(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, metalness: 0, envMapIntensity: 0.42 });
}
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3(1, 1, 1);

/** Collects shapes and merges them into one mesh per material, so a whole furnished room costs a few draw calls. */
export class ShapeBatch {
  private readonly parts = new Map<THREE.Material, THREE.BufferGeometry[]>();

  /** `painted` is required only if Paint surfaces are used. */
  constructor(private readonly painted: THREE.Material | null = null) {}

  add(surface: Surface, geo: THREE.BufferGeometry, pos: V3, rot: V3 = [0, 0, 0], scale?: V3): this {
    const g = geo.index ? geo.toNonIndexed() : geo;
    for (const name of Object.keys(g.attributes)) {
      if (name !== 'position' && name !== 'normal' && name !== 'uv') g.deleteAttribute(name);
    }
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    let mat: THREE.Material;
    if (surface instanceof Paint) {
      if (!this.painted) throw new Error('ShapeBatch: Paint needs a painted material');
      mat = this.painted;
      const n = g.attributes.position.count, c = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) {
        c[i * 3] = surface.color.r;
        c[i * 3 + 1] = surface.color.g;
        c[i * 3 + 2] = surface.color.b;
      }
      g.setAttribute('color', new THREE.BufferAttribute(c, 3));
    } else {
      mat = surface;
    }
    g.clearGroups();
    if (scale) _s.set(scale[0], scale[1], scale[2]);
    else _s.set(1, 1, 1);
    g.applyMatrix4(_m.compose(_p.set(...pos), _q.setFromEuler(_e.set(...rot)), _s));
    const list = this.parts.get(mat);
    if (list) list.push(g);
    else this.parts.set(mat, [g]);
    return this;
  }

  /** Box with softened edges and metre-scale UVs; wood grain follows the longest side. */
  box(mat: Surface, size: V3, pos: V3, rot: V3 = [0, 0, 0], round = 0.02, uv = 0.5): this {
    const r = Math.min(round, Math.min(...size) * 0.45);
    const geo = r > 0.001 ? new RoundedBoxGeometry(size[0], size[1], size[2], 2, r) : new THREE.BoxGeometry(...size).toNonIndexed();
    const p = geo.attributes.position, n = geo.attributes.normal;
    const t = geo.attributes.uv as THREE.BufferAttribute;
    const shift = pos[0] * 0.37 + pos[1] * 0.71 + pos[2] * 0.53;
    for (let i = 0; i < p.count; i += 3) {
      // One projection per triangle avoids stretched seams on the rounded corners.
      const a = [0, 0, 0];
      for (let j = 0; j < 3; j++) {
        a[0] += n.getX(i + j);
        a[1] += n.getY(i + j);
        a[2] += n.getZ(i + j);
      }
      const ax = Math.abs(a[0]) > Math.abs(a[1]) ? (Math.abs(a[0]) > Math.abs(a[2]) ? 0 : 2) : Math.abs(a[1]) > Math.abs(a[2]) ? 1 : 2;
      let u = ax === 0 ? 2 : 0;
      let v = ax === 1 ? 2 : 1;
      if (size[v] > size[u] * 1.05 && uv > 0) [u, v] = [v, u];
      for (let j = 0; j < 3; j++) {
        t.setXY(i + j, p.getComponent(i + j, u) * Math.abs(uv) + shift, p.getComponent(i + j, v) * Math.abs(uv) + shift * 0.6);
      }
    }
    return this.add(mat, geo, pos, rot);
  }

  cyl(mat: Surface, top: number, bottom: number, h: number, pos: V3, rot: V3 = [0, 0, 0], seg = 14): this {
    return this.add(mat, new THREE.CylinderGeometry(top, bottom, h, seg), pos, rot);
  }

  ball(mat: Surface, r: number, pos: V3, scale: V3 = [1, 1, 1], rot: V3 = [0, 0, 0]): this {
    return this.add(mat, new THREE.SphereGeometry(r, 14, 10), pos, rot, scale);
  }

  /** Turned pottery from a radius/height profile. */
  lathe(mat: Surface, profile: Array<[number, number]>, pos: V3): this {
    return this.add(mat, new THREE.LatheGeometry(profile.map(([x, y]) => new THREE.Vector2(x, y)), 18), pos);
  }

  /** Hanging cloth with soft folds. */
  curtain(mat: Surface, w: number, h: number, pos: V3, pinch: number): this {
    const geo = new THREE.PlaneGeometry(w, h, 22, 10);
    const p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const v = 0.5 - p.getY(i) / h;
      const gather = 1 - 0.34 * Math.sin(Math.min(1, v * 1.35) * Math.PI) ** 2;
      const u = p.getX(i) / w;
      p.setX(i, (u + pinch) * w * gather - pinch * w);
      p.setZ(i, Math.sin(u * 21) * 0.045 * (0.6 + v * 0.6));
    }
    geo.computeVertexNormals();
    return this.add(mat, geo, pos);
  }

  build(parent: THREE.Object3D, castShadow: boolean): THREE.Mesh[] {
    const out: THREE.Mesh[] = [];
    for (const [mat, list] of this.parts) {
      const m = new THREE.Mesh(mergeGeometries(list), mat);
      m.castShadow = castShadow;
      m.receiveShadow = true;
      parent.add(m);
      out.push(m);
      for (const g of list) g.dispose();
    }
    this.parts.clear();
    return out;
  }
}
