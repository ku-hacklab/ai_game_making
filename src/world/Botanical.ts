import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/**
 * Sculpted botanical kit (zero spheres): turned LatheGeometry pots and layered, outward-arching
 * alpha-cutout leaf / fern / blossom cards. One shared material (baked canvas atlas, alphaTest 0.4,
 * double-sided) with a gentle GPU breeze sway driven by `tickBotanical(elapsed)`.
 *
 * Atlas (512×256): u 0–0.5 = leaf (deep emerald base -> warm sunlit tip), 0.5–0.75 = fern frond,
 * 0.75–1 = blossom (gold / white / sky-blue rows by v).
 */

const swayUniform = { value: 0 };
let plantMat: THREE.MeshStandardMaterial | null = null;

export function tickBotanical(elapsed: number): void {
  swayUniform.value = elapsed;
}

export function getPlantMaterial(): THREE.MeshStandardMaterial {
  if (plantMat) return plantMat;
  const tex = new THREE.CanvasTexture(bakeAtlas());
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  plantMat = new THREE.MeshStandardMaterial({ map: tex, alphaTest: 0.4, side: THREE.DoubleSide, roughness: 0.72, metalness: 0 });
  plantMat.onBeforeCompile = (shader) => {
    shader.uniforms.uSway = swayUniform;
    shader.vertexShader = 'uniform float uSway;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
       // Breeze: tips (high uv.y within a card) sway, bases stay rooted
       float tipW = fract(uv.y * 0.999);
       vec4 wp = vec4(transformed, 1.0);
       #ifdef USE_INSTANCING
         wp = instanceMatrix * wp;
       #endif
       float ph = uSway * 1.6 + wp.x * 1.7 + wp.z * 1.3;
       transformed.x += sin(ph) * 0.018 * tipW;
       transformed.z += cos(ph * 0.83) * 0.014 * tipW;`,
    );
  };
  plantMat.customProgramCacheKey = () => 'botanical-sway';
  return plantMat;
}

/** Turned terracotta / stone vessel: flared lip, beveled rim, foot ring. Returns pot + dark soil disc. */
export function potGeometry(radius: number, height: number): { pot: THREE.BufferGeometry; soil: THREE.BufferGeometry } {
  const r = radius, h = height;
  const profile: Array<[number, number]> = [
    [0.001, 0], [r * 0.62, 0], [r * 0.66, h * 0.04], [r * 0.6, h * 0.08], // foot ring
    [r * 0.7, h * 0.3], [r * 0.86, h * 0.72], [r * 0.92, h * 0.84], // body swelling
    [r * 1.05, h * 0.9], [r * 1.08, h * 0.97], [r * 1.0, h], // flared beveled lip
    [r * 0.9, h * 0.98], [r * 0.86, h * 0.9], // inner rim
  ];
  const pot = new THREE.LatheGeometry(profile.map(([x, y]) => new THREE.Vector2(x, y)), 20);
  const soil = new THREE.CircleGeometry(r * 0.87, 16);
  soil.rotateX(-Math.PI / 2);
  soil.translate(0, h * 0.9, 0);
  return { pot, soil };
}

const _m = new THREE.Matrix4();
const _e = new THREE.Euler();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();
const _t = new THREE.Vector3();

/** One curved card: base at origin, length along +Y, arched forward (+Z), UV mapped into an atlas slot. */
function card(w: number, len: number, arch: number, u0: number, u1: number, v0 = 0, v1 = 1): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(w, len, 1, 5);
  g.translate(0, len / 2, 0);
  const p = g.attributes.position, uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    const t = p.getY(i) / len;
    p.setZ(i, arch * t * t * len);
    p.setY(i, p.getY(i) * (1 - 0.25 * arch * t));
    uv.setXY(i, u0 + uv.getX(i) * (u1 - u0), v0 + uv.getY(i) * (v1 - v0));
  }
  g.computeVertexNormals();
  return g;
}

/**
 * Plant cluster (origin = soil centre): `leaves` arching leaf cards around 3–5 stems, optional fern
 * fronds and blossom cards at the stem tips. `scale` ≈ plant height in metres. Merged into one geometry.
 */
export function plantGeometry(scale: number, seed: number, opts: { leaves?: number; ferns?: number; blossoms?: number; bloom?: 0 | 1 | 2 } = {}): THREE.BufferGeometry {
  let a = (seed * 9301 + 49297) % 233280;
  const rnd = () => { a = (a * 9301 + 49297) % 233280; return a / 233280; };
  const parts: THREE.BufferGeometry[] = [];
  const add = (g: THREE.BufferGeometry, x: number, y: number, z: number, pitch: number, yaw: number, roll = 0) => {
    _e.set(pitch, yaw, roll, 'YXZ');
    _m.compose(_t.set(x, y, z), _q.setFromEuler(_e), _s.set(1, 1, 1));
    g.applyMatrix4(_m);
    parts.push(g);
  };
  const leaves = opts.leaves ?? 7;
  for (let i = 0; i < leaves; i++) {
    const yaw = (i / leaves) * Math.PI * 2 + rnd() * 0.6;
    const len = scale * (0.55 + rnd() * 0.45);
    add(card(scale * (0.2 + rnd() * 0.08), len, 0.55 + rnd() * 0.35, 0, 0.5), 0, 0, 0, 0.35 + rnd() * 0.5, yaw);
  }
  for (let i = 0; i < (opts.ferns ?? 0); i++) {
    const yaw = rnd() * Math.PI * 2;
    add(card(scale * 0.28, scale * (0.7 + rnd() * 0.4), 0.8, 0.5, 0.75), 0, 0, 0, 0.6 + rnd() * 0.4, yaw);
  }
  const bloomRow = opts.bloom ?? 0;
  const v0 = bloomRow / 3, v1 = (bloomRow + 1) / 3;
  const blossoms = opts.blossoms ?? 3;
  for (let i = 0; i < blossoms; i++) {
    const yaw = rnd() * Math.PI * 2, r = scale * (0.08 + rnd() * 0.18), hgt = scale * (0.75 + rnd() * 0.35);
    // Slender stem card then a blossom card facing up-and-out
    add(card(scale * 0.03, hgt, 0.15, 0.24, 0.26), Math.cos(yaw) * r * 0.3, 0, Math.sin(yaw) * r * 0.3, 0.12, yaw);
    const bs = scale * (0.16 + rnd() * 0.08);
    const b = new THREE.PlaneGeometry(bs, bs);
    const uv = b.attributes.uv;
    for (let k = 0; k < uv.count; k++) uv.setXY(k, 0.75 + uv.getX(k) * 0.25, v0 + uv.getY(k) * (v1 - v0));
    add(b, Math.cos(yaw) * r, hgt, Math.sin(yaw) * r, -1.1 + rnd() * 0.4, yaw);
  }
  const merged = mergeGeometries(parts.map((g) => (g.index ? g.toNonIndexed() : g)));
  for (const g of parts) g.dispose();
  return merged!;
}

function bakeAtlas(): HTMLCanvasElement {
  const W = 512, H = 256, c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d')!;
  // Leaf: lanceolate blade, deep emerald base -> warm sunlit tip, midrib + veins
  const lg = g.createLinearGradient(0, H, 0, 0);
  lg.addColorStop(0, '#1f4a22'); lg.addColorStop(0.55, '#3f7a2e'); lg.addColorStop(1, '#a9c757');
  g.fillStyle = lg;
  g.beginPath();
  g.moveTo(128, H - 4);
  g.bezierCurveTo(30, H * 0.65, 50, H * 0.2, 128, 6);
  g.bezierCurveTo(206, H * 0.2, 226, H * 0.65, 128, H - 4);
  g.fill();
  g.strokeStyle = 'rgba(214,232,150,0.8)'; g.lineWidth = 3;
  g.beginPath(); g.moveTo(128, H - 4); g.lineTo(128, 10); g.stroke();
  g.lineWidth = 1.4; g.strokeStyle = 'rgba(200,225,140,0.45)';
  for (let i = 1; i < 9; i++) {
    const y = H - i * 26;
    for (const s of [-1, 1]) { g.beginPath(); g.moveTo(128, y); g.quadraticCurveTo(128 + s * 40, y - 10, 128 + s * 70 * (1 - i / 11), y - 26); g.stroke(); }
  }
  // Stem strip (u ≈ 0.24–0.26 is inside the midrib) — fine as-is.
  // Fern frond: central rachis with alternating pinnae
  g.strokeStyle = '#2f6a2a'; g.lineWidth = 3;
  g.beginPath(); g.moveTo(320, H - 2); g.lineTo(320, 6); g.stroke();
  for (let i = 0; i < 22; i++) {
    const y = H - 10 - i * 11, len = 52 * (1 - i / 26);
    const fg = g.createLinearGradient(0, y, 0, y - 10);
    fg.addColorStop(0, '#2d6328'); fg.addColorStop(1, '#8fbf4a');
    g.fillStyle = fg;
    for (const s of [-1, 1]) {
      g.beginPath(); g.moveTo(320, y); g.quadraticCurveTo(320 + s * len * 0.6, y - 12, 320 + s * len, y - 4);
      g.quadraticCurveTo(320 + s * len * 0.5, y + 2, 320, y); g.fill();
    }
  }
  // Blossoms: 3 rows (gold marigold, white daisy, sky-blue)
  const rows: Array<[string, string]> = [['#ffb21e', '#ff7a1a'], ['#fffaf0', '#ffd34a'], ['#8cc8ff', '#fff1a8']];
  rows.forEach(([petal, center], r) => {
    const cx = 448, cy = r * (H / 3) + H / 6, R = 30;
    g.fillStyle = petal;
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2;
      g.beginPath(); g.ellipse(cx + Math.cos(a) * R * 0.55, cy + Math.sin(a) * R * 0.55, R * 0.5, R * 0.2, a, 0, Math.PI * 2); g.fill();
    }
    g.fillStyle = center;
    g.beginPath(); g.arc(cx, cy, R * 0.26, 0, Math.PI * 2); g.fill();
  });
  return c;
}
