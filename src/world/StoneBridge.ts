import * as THREE from 'three';
import { GOTHIC_BRIDGE_POS, GOTHIC_BRIDGE_ROT_Y } from './WorldMapConfig';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/**
 * Great stone bridge over the Frostfang river, built in code (4 draw calls).
 * Local +x runs along the road; y is world height. Profile: a flat deck at 2.62 and a ramp
 * down to the low south bank. TerrainSystem registers the matching walkable surface.
 */
export const BRIDGE = {
  halfWidth: 5.2,
  deck: 2.64,
  rampStart: -20.5, // south end, down on the bank
  rampTop: -9,
  end: 13.2, // north end meets the rising road
  rampBase: 0.98,
} as const;

const ARCHES = [-6.2, 0.2, 6.6];
const RADIUS = 2.5;
const BED = -3;

function stoneTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = '#6d675f';
  g.fillRect(0, 0, 256, 256);
  for (let row = 0; row < 8; row++) {
    for (let col = -1; col < 4; col++) {
      const v = 168 + Math.floor(Math.random() * 60);
      g.fillStyle = `rgb(${v},${v - 5},${v - 14})`;
      g.fillRect(col * 64 + (row % 2) * 32 + 2, row * 32 + 2, 60, 28);
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** Box with UVs in metres, so the stone blocks keep one size on every face. */
function block(w: number, h: number, d: number, x: number, y: number, z: number, tilt = 0): THREE.BufferGeometry {
  const geo = new THREE.BoxGeometry(w, h, d).toNonIndexed();
  const uv = geo.attributes.uv, n = geo.attributes.normal;
  for (let i = 0; i < uv.count; i++) {
    const nx = Math.abs(n.getX(i)), ny = Math.abs(n.getY(i));
    uv.setXY(i, uv.getX(i) * (nx > 0.5 ? d : w), uv.getY(i) * (ny > 0.5 ? d : h));
  }
  if (tilt) geo.rotateZ(tilt);
  geo.translate(x, y, z);
  return geo;
}

export function buildStoneBridge(): THREE.Group {
  const { halfWidth: hw, deck, rampStart, rampTop, end, rampBase } = BRIDGE;
  const top = deck - 0.02;
  const low = rampBase - 0.02;
  const stone: THREE.BufferGeometry[] = [];
  const trim: THREE.BufferGeometry[] = [];
  const dark: THREE.BufferGeometry[] = [];
  const glow: THREE.BufferGeometry[] = [];

  // Solid body with three arches cut up from the river bed.
  const shape = new THREE.Shape();
  shape.moveTo(rampStart, BED);
  shape.lineTo(rampStart, low - 0.2);
  shape.lineTo(rampTop, top - 0.2);
  shape.lineTo(end, top - 0.2);
  shape.lineTo(end, BED);
  for (const cx of [...ARCHES].reverse()) {
    shape.lineTo(cx + RADIUS, BED);
    shape.lineTo(cx + RADIUS, -1);
    shape.absarc(cx, -1, RADIUS, 0, Math.PI, false);
    shape.lineTo(cx - RADIUS, BED);
  }
  const body = new THREE.ExtrudeGeometry(shape, { depth: hw * 2, bevelEnabled: false, curveSegments: 10 });
  body.translate(0, 0, -hw);
  stone.push(body);

  // Road surface
  const rampLen = Math.hypot(rampTop - rampStart, top - low);
  const angle = Math.atan2(top - low, rampTop - rampStart);
  const rampX = (rampStart + rampTop) / 2, rampY = (low + top) / 2;
  stone.push(block(end - rampTop, 0.2, hw * 2, (end + rampTop) / 2, top - 0.1, 0));
  stone.push(block(rampLen, 0.2, hw * 2, rampX, rampY - 0.1, 0, angle));

  for (const side of [-1, 1]) {
    const z = side * (hw + 0.05);
    // Parapet with coping stones, following the deck and the ramp
    stone.push(block(end - rampTop, 0.95, 0.5, (end + rampTop) / 2, top + 0.45, z));
    stone.push(block(rampLen, 0.95, 0.5, rampX, rampY + 0.45, z, angle));
    trim.push(block(end - rampTop, 0.18, 0.72, (end + rampTop) / 2, top + 1.0, z));
    trim.push(block(rampLen, 0.18, 0.72, rampX, rampY + 1.0, z, angle));
    trim.push(block(end - rampTop, 0.28, 0.3, (end + rampTop) / 2, top - 0.3, side * (hw + 0.12)));

    for (const cx of ARCHES) {
      const ring = new THREE.TorusGeometry(RADIUS + 0.12, 0.24, 4, 14, Math.PI);
      ring.translate(cx, -1, side * hw);
      trim.push(ring.toNonIndexed());
    }
    // Pointed cutwaters on the piers
    for (const px of [ARCHES[0] - 3.2, (ARCHES[0] + ARCHES[1]) / 2, (ARCHES[1] + ARCHES[2]) / 2, ARCHES[2] + 3.2]) {
      const pier = new THREE.CylinderGeometry(1.0, 1.25, 4.4, 4).toNonIndexed();
      pier.translate(px, -0.9, side * hw);
      stone.push(pier);
      const cap = new THREE.ConeGeometry(1.1, 0.9, 4).toNonIndexed();
      cap.translate(px, 1.72, side * hw);
      trim.push(cap);
    }
    // Lamp posts along the parapet
    for (const px of [-4.4, 4.4]) {
      stone.push(block(0.75, 1.55, 0.75, px, top + 0.75, z));
      trim.push(block(0.92, 0.16, 0.92, px, top + 1.6, z));
      dark.push(block(0.14, 0.9, 0.14, px, top + 2.1, z));
      glow.push(block(0.34, 0.42, 0.34, px, top + 2.72, z));
      dark.push(block(0.52, 0.12, 0.52, px, top + 3.0, z));
    }
    // Gate towers at both ends
    for (const [px, base] of [[rampStart + 0.8, low], [end - 0.6, top]] as const) {
      const tz = side * (hw + 0.35);
      stone.push(block(1.7, base + 4.2 - BED, 1.7, px, (base + 4.2 + BED) / 2, tz));
      trim.push(block(2.0, 0.3, 2.0, px, base + 4.3, tz));
      trim.push(block(2.0, 0.3, 2.0, px, base + 0.35, tz));
      const roof = new THREE.ConeGeometry(1.45, 1.8, 4).toNonIndexed();
      roof.rotateY(Math.PI / 4);
      roof.translate(px, base + 5.35, tz);
      dark.push(roof);
      glow.push(block(0.5, 0.7, 0.2, px, base + 3.2, tz - side * 0.86));
    }
  }

  const map = stoneTexture();
  map.repeat.set(0.25, 0.25); // UVs are metres: one texture per 4 m
  const group = new THREE.Group();
  const add = (parts: THREE.BufferGeometry[], material: THREE.Material) => {
    const mesh = new THREE.Mesh(mergeGeometries(parts.map((p) => (p.index ? p.toNonIndexed() : p)))!, material);
    mesh.castShadow = mesh.receiveShadow = true;
    group.add(mesh);
  };
  add(stone, new THREE.MeshStandardMaterial({ map, color: 0xb4ada2, roughness: 0.93 }));
  add(trim, new THREE.MeshStandardMaterial({ map, color: 0xe6dcc6, roughness: 0.85 }));
  add(dark, new THREE.MeshStandardMaterial({ color: 0x35363d, roughness: 0.7, metalness: 0.2 }));
  add(glow, new THREE.MeshStandardMaterial({ color: 0x3a2a12, emissive: 0xffb45a, emissiveIntensity: 2.2 }));
  return group;
}

/** World -> bridge space (x along the road, z across it). */
const toLocal = (p: THREE.Vector3) => {
  const c = Math.cos(GOTHIC_BRIDGE_ROT_Y), s = Math.sin(GOTHIC_BRIDGE_ROT_Y);
  const x = p.x - GOTHIC_BRIDGE_POS.x, z = p.z - GOTHIC_BRIDGE_POS.z;
  return { x: x * c - z * s, z: x * s + z * c, c, s };
};
const WALK_HALF = BRIDGE.halfWidth - 0.55;

/** True while standing between the two parapets, up on the road surface (not under an arch). */
export function onBridge(p: THREE.Vector3): boolean {
  const l = toLocal(p);
  if (l.x < BRIDGE.rampStart || l.x > BRIDGE.end || Math.abs(l.z) > WALK_HALF) return false;
  const k = Math.min(1, (l.x - BRIDGE.rampStart) / (BRIDGE.rampTop - BRIDGE.rampStart));
  return p.y >= BRIDGE.rampBase + (BRIDGE.deck - BRIDGE.rampBase) * k - 0.6;
}

/** The parapets are solid: someone who was on the bridge cannot walk, dodge or jump over the sides. */
export function keepOnBridge(p: THREE.Vector3): void {
  const l = toLocal(p);
  if (Math.abs(l.z) <= WALK_HALF) return;
  const push = Math.sign(l.z) * WALK_HALF - l.z;
  p.x += push * l.s;
  p.z += push * l.c;
}
