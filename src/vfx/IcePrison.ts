import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/**
 * Crystalline ice prison: a cluster of jagged, faceted hexagonal ice shards erupting around an enemy
 * (instead of one flat octahedron), with a dedicated ice shader — Fresnel rim glow, inner frost
 * cracks, glacial depth gradient, frosted base and twinkling sparkles. Grows in on freeze, cracks
 * apart and melts out on thaw (`uGrow`, `uMelt`). 1 draw call per frozen enemy, NaN-safe GLSL.
 */

const ICE_VERT = /* glsl */ `
  uniform float uGrow;
  uniform float uMelt;
  attribute vec3 aBase;   // shard root (for growth from the ground up)
  attribute float aSeed;
  varying vec3 vN;
  varying vec3 vView;
  varying vec3 vLocal;
  varying float vSeed;
  varying float vH;
  void main() {
    vec3 p = position;
    // Shards shoot out of their roots, staggered by seed; on melt they slump and slide outward
    float g = clamp((uGrow - aSeed * 0.35) / 0.65, 0.0, 1.0);
    g = 1.0 - pow(1.0 - g, 3.0);
    p = aBase + (p - aBase) * max(g, 0.0001);
    vec3 outDir = vec3(aBase.x, 0.0, aBase.z);
    float ol = max(length(outDir), 0.0001);
    p += (outDir / ol) * uMelt * (0.25 + aSeed * 0.5);
    p.y -= uMelt * uMelt * (0.4 + aSeed * 0.6);
    vLocal = p;
    vSeed = aSeed;
    vH = position.y;
    vec4 wp = modelMatrix * vec4(p, 1.0);
    vN = normalize(mat3(modelMatrix) * normal);
    vView = cameraPosition - wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }`;

const ICE_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uMelt;
  uniform float uHeight;
  varying vec3 vN;
  varying vec3 vView;
  varying vec3 vLocal;
  varying float vSeed;
  varying float vH;
  float hash(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
  void main() {
    vec3 n = normalize(vN);
    vec3 v = normalize(vView + vec3(0.0, 0.0001, 0.0));
    float ndv = clamp(abs(dot(n, v)), 0.0, 1.0);
    float fres = pow(max(1.0 - ndv, 0.0001), 2.6);
    float h = clamp(vH / max(uHeight, 0.0001), 0.0, 1.0);
    // Glacial depth: deep blue core -> pale cyan tips
    vec3 deep = vec3(0.04, 0.22, 0.42), pale = vec3(0.55, 0.9, 1.0);
    vec3 col = mix(deep, pale, h * 0.7 + fres * 0.5);
    // Inner frost cracks (procedural planes slicing the crystal)
    vec3 q = vLocal * 3.2 + vSeed * 7.0;
    float c1 = abs(sin(q.x * 2.1 + sin(q.y * 1.7) * 1.4 + q.z * 0.9));
    float c2 = abs(sin(q.z * 2.6 + sin(q.x * 1.3) * 1.2 - q.y * 0.7));
    float cracks = smoothstep(0.965, 1.0, max(c1, c2));
    col += vec3(0.7, 0.93, 1.0) * cracks * 0.5;
    // Facet glints that twinkle as the camera moves
    float spec = pow(max(dot(reflect(-v, n), normalize(vec3(0.3, 1.0, 0.2))), 0.0001), 48.0);
    col += vec3(1.0) * spec * 1.4;
    vec3 cell = floor(vLocal * 22.0);
    float tw = step(0.985, hash(cell)) * (0.5 + 0.5 * sin(uTime * 6.0 + hash(cell + 3.1) * 40.0));
    col += vec3(0.9, 1.0, 1.0) * tw * 1.6;
    // Frosted, opaque-ish base where the ice grips the ground
    float frost = 1.0 - smoothstep(0.0, 0.22, h);
    col = mix(col, vec3(0.85, 0.95, 1.0), frost * 0.6);
    float alpha = clamp(0.22 + fres * 0.55 + cracks * 0.18 + frost * 0.3, 0.0, 0.9) * (1.0 - uMelt);
    gl_FragColor = vec4(col, alpha);
  }`;

/** Build a shard cluster sized for an enemy of `radius` × `height` (origin = feet). */
export function createIcePrison(radius: number, height: number, seed = 1): { mesh: THREE.Mesh; mat: THREE.ShaderMaterial } {
  let s = seed * 9301 + 49297;
  const rnd = () => { s = (s * 9301 + 49297) % 233280; return s / 233280; };
  const parts: THREE.BufferGeometry[] = [];
  const R = Math.max(radius, height * 0.42);
  const shardCount = 13;
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), sc = new THREE.Vector3(), t = new THREE.Vector3();
  for (let i = 0; i < shardCount; i++) {
    const inner = i < 4; // tall central spires encasing the body
    const a = (i / shardCount) * Math.PI * 2 + rnd() * 0.5;
    const r = inner ? R * (0.15 + rnd() * 0.25) : R * (0.55 + rnd() * 0.5);
    const len = inner ? height * (0.95 + rnd() * 0.35) : height * (0.35 + rnd() * 0.5);
    const w = inner ? R * (0.32 + rnd() * 0.12) : R * (0.16 + rnd() * 0.12);
    // Hexagonal prism with a faceted pointed tip, base at y = 0
    const g = new THREE.CylinderGeometry(w * 0.18, w, len, 6, 2, false);
    g.translate(0, len / 2, 0);
    const p = g.attributes.position;
    for (let k = 0; k < p.count; k++) {
      if (p.getY(k) > len * 0.9) { p.setX(k, p.getX(k) * 0.15); p.setZ(k, p.getZ(k) * 0.15); p.setY(k, p.getY(k) + len * 0.12); }
      p.setX(k, p.getX(k) * (0.85 + rnd() * 0.3));
      p.setZ(k, p.getZ(k) * (0.85 + rnd() * 0.3));
    }
    const tilt = inner ? 0.12 + rnd() * 0.15 : 0.35 + rnd() * 0.45;
    e.set(Math.sin(a) * tilt, rnd() * 3, -Math.cos(a) * tilt, 'YXZ');
    const base = new THREE.Vector3(Math.cos(a) * r, -0.05, Math.sin(a) * r);
    m.compose(t.copy(base), q.setFromEuler(e), sc.set(1, 1, 1));
    const ng = g.toNonIndexed();
    g.dispose();
    ng.applyMatrix4(m);
    ng.computeVertexNormals(); // non-indexed => crisp flat facets
    const n = ng.attributes.position.count;
    const baseArr = new Float32Array(n * 3), seedArr = new Float32Array(n);
    const sd = rnd();
    for (let k = 0; k < n; k++) { baseArr[k * 3] = base.x; baseArr[k * 3 + 1] = base.y; baseArr[k * 3 + 2] = base.z; seedArr[k] = sd; }
    ng.setAttribute('aBase', new THREE.BufferAttribute(baseArr, 3));
    ng.setAttribute('aSeed', new THREE.BufferAttribute(seedArr, 1));
    ng.deleteAttribute('uv');
    parts.push(ng);
  }
  const geo = mergeGeometries(parts)!;
  for (const g of parts) g.dispose();
  const mat = new THREE.ShaderMaterial({
    vertexShader: ICE_VERT,
    fragmentShader: ICE_FRAG,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: { uTime: { value: 0 }, uGrow: { value: 1 }, uMelt: { value: 0 }, uHeight: { value: height * 1.3 } },
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 2;
  return { mesh, mat };
}
