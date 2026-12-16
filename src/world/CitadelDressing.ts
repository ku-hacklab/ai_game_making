import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { AssetManager } from '../core/AssetManager';
import type { BakedTextures } from '../shaders/TextureBaker';
import { ZONES } from './WorldMapConfig';

/**
 * Zone 4 "Ruined Gothic Sky-Cathedral" set dressing (visual only — no collision changes):
 *  - carved multi-tier floor medallion (baked polar flagstones, gold rune inlay, cracked seams, glowing magma fissures)
 *  - stepped curb ring + jagged broken overhang slabs, shattered rubble & fallen pillar drums
 *  - ring of shattered pointed Gothic arches + flying buttresses, tattered crimson/gold banners (GPU flutter)
 *  - 9 iron braziers with billboard noise flames (no lights)
 *  - sky vista: drifting monoliths, distant broken spires, magma falls
 *  - Chrono Relic Sanctuary: stepped round dais, rune mosaic, fluted broken columns + shattered rose-arch,
 *    golden-cyan light shaft and dust motes
 * ≈ 20 draw calls, static matrices, zero PointLights, NaN-safe GLSL.
 */
export class CitadelDressing {
  readonly group = new THREE.Group();
  private readonly timeU = { value: 0 };
  private readonly C: THREE.Vector3;

  constructor(textures: BakedTextures, assets: AssetManager) {
    const arena = ZONES[4].arenaCenter!;
    this.C = arena.clone();
    const C = this.C, Y = arena.y;
    const relic = new THREE.Vector3(C.x, Y, C.z - 26);
    const rnd = mulberry(41);
    const dummy = new THREE.Object3D();
    // Sectors kept clear: the gate approach (+Z) and the relic sanctuary (-Z)
    const clear = (a: number) => Math.abs(angDiff(a, Math.PI / 2)) < 0.42 || Math.abs(angDiff(a, -Math.PI / 2)) < 0.5;

    const stone = new THREE.MeshStandardMaterial({ color: 0x4a4048, map: textures.rockAlbedo, normalMap: textures.rockNormal,
      roughnessMap: textures.rockRoughness, roughness: 0.9, metalness: 0.05 });
    const darkStone = stone.clone();
    darkStone.color.setHex(0x2c252b);

    // ---- 1. Carved floor medallion (1 draw) ----
    const floorTex = new THREE.CanvasTexture(bakeFloor(false));
    floorTex.colorSpace = THREE.SRGBColorSpace;
    floorTex.anisotropy = 8;
    const fissureTex = new THREE.CanvasTexture(bakeFloor(true));
    const floorNormal = textures.cobbleNormal.clone();
    floorNormal.wrapS = floorNormal.wrapT = THREE.RepeatWrapping;
    floorNormal.repeat.set(9, 9);
    floorNormal.needsUpdate = true;
    const floorMat = new THREE.MeshStandardMaterial({ map: floorTex, normalMap: floorNormal, normalScale: new THREE.Vector2(0.9, 0.9),
      emissive: 0xff5a14, emissiveMap: fissureTex, emissiveIntensity: 1.2, roughness: 0.86, metalness: 0.12 });
    floorMat.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = this.timeU;
      sh.fragmentShader = 'uniform float uTime;\n' + sh.fragmentShader.replace('#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
         totalEmissiveRadiance *= 0.65 + 0.35 * sin(uTime * 1.7 + vEmissiveMapUv.x * 23.0 + vEmissiveMapUv.y * 17.0);`);
    };
    // Lathe profile: raised central medallion (+0.04) stepping down to the field (+0.015)
    const prof = [[0.001, 0.04], [12, 0.04], [12.15, 0.025], [31, 0.015], [31.2, 0]].map(([x, y]) => new THREE.Vector2(x, y));
    const floorGeo = upLathe(prof, 96);
    // Planar UVs so the baked medallion maps 1:1 onto the disc
    const fp = floorGeo.attributes.position, fuv = floorGeo.attributes.uv;
    for (let i = 0; i < fp.count; i++) fuv.setXY(i, 0.5 + fp.getX(i) / 62.4, 0.5 - fp.getZ(i) / 62.4);
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.position.set(C.x, Y, C.z);
    floor.receiveShadow = true;
    this.addStatic(floor);

    // ---- 2. Stepped curb ring + broken overhang slabs (1 draw) ----
    const box = new THREE.BoxGeometry(1, 1, 1);
    const curbs: THREE.Matrix4[] = [];
    for (let tier = 0; tier < 2; tier++) {
      const r = tier ? 33.6 : 32, n = tier ? 64 : 60, h = tier ? 0.42 : 0.22;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2;
        if (tier && clear(a)) continue;
        if (rnd() < 0.08) continue; // missing / fallen blocks
        dummy.position.set(C.x + Math.cos(a) * r, Y + h / 2 - rnd() * 0.06, C.z + Math.sin(a) * r);
        dummy.rotation.set((rnd() - 0.5) * 0.06, -a, (rnd() - 0.5) * 0.08);
        dummy.scale.set(1.25 + rnd() * 0.3, h, (2 * Math.PI * r) / n * 0.96);
        dummy.updateMatrix();
        curbs.push(dummy.matrix.clone());
      }
    }
    for (let i = 0; i < 26; i++) {
      const a = rnd() * Math.PI * 2;
      if (clear(a)) continue;
      const r = 34.2 + rnd() * 3;
      dummy.position.set(C.x + Math.cos(a) * r, Y - 0.6 - rnd() * 1.4, C.z + Math.sin(a) * r);
      dummy.rotation.set((rnd() - 0.5) * 0.5, -a + (rnd() - 0.5) * 0.6, (rnd() - 0.5) * 0.7);
      dummy.scale.set(3 + rnd() * 4, 0.8 + rnd() * 1.2, 2 + rnd() * 3);
      dummy.updateMatrix();
      curbs.push(dummy.matrix.clone());
    }
    this.addStatic(instanced(box, stone, curbs, true));

    // ---- 3. Rubble piles + fallen pillar drums (2 draws) ----
    const rubble: THREE.Matrix4[] = [];
    const pile = (x: number, z: number, n: number, spread: number) => {
      for (let i = 0; i < n; i++) {
        const s = 0.25 + rnd() * rnd() * 1.3;
        dummy.position.set(x + (rnd() - 0.5) * spread, Y + s * 0.3, z + (rnd() - 0.5) * spread);
        dummy.rotation.set(rnd() * 3, rnd() * 3, rnd() * 3);
        dummy.scale.set(s * (0.8 + rnd() * 0.6), s * (0.5 + rnd() * 0.5), s * (0.8 + rnd() * 0.6));
        dummy.updateMatrix();
        rubble.push(dummy.matrix.clone());
      }
    };
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2 + rnd() * 0.3;
      if (clear(a)) continue;
      const r = 24 + rnd() * 8;
      pile(C.x + Math.cos(a) * r, C.z + Math.sin(a) * r, 14, 3.5);
    }
    // Fallen masonry flanking the sanctuary steps
    pile(relic.x - 5.5, relic.z + 2, 12, 2.5);
    pile(relic.x + 5.8, relic.z + 1.5, 12, 2.5);
    this.addStatic(instanced(new THREE.DodecahedronGeometry(1, 0), darkStone, rubble, true));
    const drums: THREE.Matrix4[] = [];
    for (let i = 0; i < 22; i++) {
      const a = rnd() * Math.PI * 2;
      if (clear(a)) continue;
      const r = 22 + rnd() * 10, lying = rnd() < 0.7;
      dummy.position.set(C.x + Math.cos(a) * r, Y + (lying ? 0.85 : 0.55), C.z + Math.sin(a) * r);
      dummy.rotation.set(lying ? Math.PI / 2 : (rnd() - 0.5) * 0.2, rnd() * 3, (rnd() - 0.5) * 0.3);
      dummy.scale.setScalar(0.9 + rnd() * 0.3);
      dummy.updateMatrix();
      drums.push(dummy.matrix.clone());
    }
    this.addStatic(instanced(flutedColumn(0.9, 1.1, 20), stone, drums, true));

    // ---- 4. Shattered Gothic arches + flying buttresses (2 draws) ----
    const archGeo = gothicArch(9, 17, 6.2, 13, 1.8);
    const arches: THREE.Matrix4[] = [], buttress: THREE.Matrix4[] = [];
    const archTops: THREE.Vector3[] = [];
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2 + 0.31;
      if (clear(a)) continue;
      const r = 33.2, x = C.x + Math.cos(a) * r, z = C.z + Math.sin(a) * r;
      const ruin = rnd();
      dummy.position.set(x, Y - ruin * 3.5, z);
      dummy.rotation.set((rnd() - 0.5) * 0.05, Math.atan2(Math.cos(a), Math.sin(a)), (rnd() - 0.5) * 0.12 * ruin);
      dummy.scale.set(1, 0.85 + rnd() * 0.25, 1);
      dummy.updateMatrix();
      arches.push(dummy.matrix.clone());
      archTops.push(new THREE.Vector3(x, Y - ruin * 3.5 + 12.5, z));
      // Flying buttress leaning outward from the arch shoulder
      const ox = Math.cos(a), oz = Math.sin(a);
      dummy.position.set(x + ox * 4.5, Y + 6 - ruin * 3, z + oz * 4.5);
      dummy.lookAt(x + ox * 9, Y - 2, z + oz * 9);
      dummy.rotateX(Math.PI / 2);
      dummy.scale.set(1.2, 11, 1.6);
      dummy.updateMatrix();
      buttress.push(dummy.matrix.clone());
    }
    this.addStatic(instanced(archGeo, stone, arches, true));
    this.addStatic(instanced(box, darkStone, buttress, true));

    // ---- 5. Tattered crimson & gold banners rippling in the storm (1 draw) ----
    const bannerMat = new THREE.MeshStandardMaterial({ map: bannerTexture(), alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.85 });
    bannerMat.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = this.timeU;
      sh.vertexShader = 'uniform float uTime;\n' + sh.vertexShader.replace('#include <begin_vertex>',
        `#include <begin_vertex>
         float hang = clamp(1.0 - uv.y, 0.0, 1.0);
         float ph = uTime * 2.6 + position.y * 0.9;
         #ifdef USE_INSTANCING
           ph += instanceMatrix[3].x * 0.37 + instanceMatrix[3].z * 0.21;
         #endif
         transformed.z += (sin(ph) * 0.45 + sin(ph * 2.3 + 1.7) * 0.15) * hang * hang;
         transformed.x += sin(ph * 0.7) * 0.12 * hang;`);
    };
    const bannerGeo = new THREE.PlaneGeometry(2.4, 7.5, 2, 14);
    bannerGeo.translate(0, -3.75, 0);
    const banners: THREE.Matrix4[] = [];
    for (const top of archTops) {
      const a = Math.atan2(top.z - C.z, top.x - C.x);
      for (const side of [-1, 1]) {
        const tx = -Math.sin(a) * side * 2.2, tz = Math.cos(a) * side * 2.2;
        dummy.position.set(top.x + tx - Math.cos(a) * 1.0, top.y - 1.0, top.z + tz - Math.sin(a) * 1.0);
        dummy.rotation.set(0, Math.atan2(Math.cos(a), Math.sin(a)), 0);
        dummy.scale.set(1, 0.75 + rnd() * 0.35, 1);
        dummy.updateMatrix();
        banners.push(dummy.matrix.clone());
      }
    }
    const bannerMesh = instanced(bannerGeo, bannerMat, banners, false);
    bannerMesh.frustumCulled = false;
    this.addStatic(bannerMesh);

    // ---- 6. Iron braziers + billboard noise flames (2 draws) ----
    const iron = new THREE.MeshStandardMaterial({ color: 0x2a2624, roughness: 0.55, metalness: 0.8 });
    const brazier = brazierGeometry();
    const braz: THREE.Matrix4[] = [], flames: THREE.Matrix4[] = [];
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2 + 0.17;
      if (clear(a)) continue;
      const x = C.x + Math.cos(a) * 27.5, z = C.z + Math.sin(a) * 27.5;
      dummy.position.set(x, Y, z); dummy.rotation.set(0, a, 0); dummy.scale.setScalar(1); dummy.updateMatrix();
      braz.push(dummy.matrix.clone());
      dummy.position.set(x, Y + 2.55, z); dummy.rotation.set(0, 0, 0); dummy.scale.set(1.5, 2.4, 1); dummy.updateMatrix();
      flames.push(dummy.matrix.clone());
    }
    // Sanctuary braziers either side of the steps
    for (const sx of [-4.6, 4.6]) {
      dummy.position.set(relic.x + sx, Y, relic.z + 3.6); dummy.rotation.set(0, 0, 0); dummy.scale.setScalar(0.85); dummy.updateMatrix();
      braz.push(dummy.matrix.clone());
      dummy.position.set(relic.x + sx, Y + 2.2, relic.z + 3.6); dummy.scale.set(1.2, 2, 1); dummy.updateMatrix();
      flames.push(dummy.matrix.clone());
    }
    this.addStatic(instanced(brazier, iron, braz, true));
    const flameMesh = instanced(new THREE.PlaneGeometry(1, 1), billboardFlameMaterial(textures.noise, this.timeU), flames, false);
    flameMesh.frustumCulled = false;
    this.addStatic(flameMesh);

    // ---- 7. Sky vista: drifting monoliths, distant broken spires, magma falls (≈4 draws) ----
    const monoliths: THREE.Matrix4[] = [];
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2 + rnd() * 0.3, r = 70 + rnd() * 85;
      dummy.position.set(C.x + Math.cos(a) * r, Y - 18 + rnd() * 40, C.z + Math.sin(a) * r);
      dummy.rotation.set((rnd() - 0.5) * 0.3, rnd() * 6, (rnd() - 0.5) * 0.3);
      dummy.scale.setScalar(1.4 + rnd() * 2.4);
      dummy.updateMatrix();
      monoliths.push(dummy.matrix.clone());
    }
    for (const part of assets.extractInstancedParts('env_floating_rock')) this.addStatic(instanced(part.geometry, part.material, monoliths, false));
    const spireGeo = new THREE.ConeGeometry(1, 1, 6, 4, false);
    jaggedify(spireGeo, rnd, 0.18);
    const spires: THREE.Matrix4[] = [];
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2 + rnd() * 0.4, r = 110 + rnd() * 50;
      dummy.position.set(C.x + Math.cos(a) * r, Y - 40, C.z + Math.sin(a) * r);
      dummy.rotation.set((rnd() - 0.5) * 0.15, rnd() * 6, (rnd() - 0.5) * 0.15);
      const h = 50 + rnd() * 60;
      dummy.scale.set(5 + rnd() * 4, h, 5 + rnd() * 4);
      dummy.position.y += h / 2 - 20;
      dummy.updateMatrix();
      spires.push(dummy.matrix.clone());
    }
    this.addStatic(instanced(spireGeo, darkStone, spires, false));
    const fallGeo = new THREE.PlaneGeometry(1, 1, 1, 8);
    fallGeo.translate(0, -0.5, 0);
    const falls: THREE.Matrix4[] = [];
    for (let i = 0; i < 6; i++) {
      const src = new THREE.Vector3().setFromMatrixPosition(monoliths[i * 2]);
      dummy.position.set(src.x, src.y - 4, src.z);
      dummy.lookAt(C.x, src.y - 4, C.z);
      dummy.scale.set(3 + rnd() * 2, 40 + rnd() * 25, 1);
      dummy.updateMatrix();
      falls.push(dummy.matrix.clone());
    }
    const fallMesh = instanced(fallGeo, magmaFallMaterial(textures.noise, this.timeU), falls, false);
    fallMesh.frustumCulled = false;
    this.addStatic(fallMesh);

    // ---- 8. Chrono Relic Sanctuary (≈4 draws) ----
    const daisProf = [[0.001, 0.36], [3.5, 0.36], [3.6, 0.33], [4.3, 0.33], [4.35, 0.22], [5.1, 0.22], [5.15, 0.11], [5.9, 0.11], [5.95, 0]]
      .map(([x, y]) => new THREE.Vector2(x, y));
    const dais = new THREE.Mesh(upLathe(daisProf, 40), stone);
    dais.position.copy(relic);
    dais.receiveShadow = dais.castShadow = true;
    this.addStatic(dais);
    const mosaicMat = new THREE.MeshStandardMaterial({ map: textures.runeCircle, transparent: true, color: 0x9fdcff,
      emissive: 0x6fd8ff, emissiveMap: textures.runeCircle, emissiveIntensity: 0.6, depthWrite: false, roughness: 0.6 });
    const mosaic = new THREE.Mesh(new THREE.CircleGeometry(3.3, 40).rotateX(-Math.PI / 2), mosaicMat);
    mosaic.position.set(relic.x, Y + 0.375, relic.z);
    this.addStatic(mosaic);
    // Two broken fluted columns + a shattered pointed rose-arch behind the dais
    const behind = relic.z - 4.8;
    const colL = flutedColumn(0.75, 9.5, 20); colL.translate(relic.x - 4.4, Y + 4.75, behind);
    const colR = flutedColumn(0.75, 6.2, 20); colR.translate(relic.x + 4.4, Y + 3.1, behind); // snapped shorter
    const rose = gothicArch(10.4, 15, 7.4, 12.6, 1.2); rose.translate(relic.x, Y, behind - 0.4);
    const window = new THREE.TorusGeometry(2.1, 0.22, 6, 28); window.translate(relic.x, Y + 9.6, behind - 0.4);
    const spokes: THREE.BufferGeometry[] = [];
    for (let i = 0; i < 8; i++) {
      const s = new THREE.BoxGeometry(0.16, 2.0, 0.3);
      s.translate(0, 1.0, 0); s.rotateZ((i / 8) * Math.PI * 2); s.translate(relic.x, Y + 9.6, behind - 0.4);
      spokes.push(s);
    }
    const shrine = mergeGeometries([colL, colR, rose, window, ...spokes].map((g) => (g.index ? g.toNonIndexed() : g)).map(stripTo3));
    const shrineMesh = new THREE.Mesh(shrine!, stone);
    shrineMesh.castShadow = shrineMesh.receiveShadow = true;
    this.addStatic(shrineMesh);
    // Golden-cyan light shaft from the parted clouds + floating dust motes (2 draws)
    const shaftMat = new THREE.MeshBasicMaterial({ map: shaftTexture(), color: 0xbfeaff, transparent: true, opacity: 0.22,
      blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false });
    const shafts: THREE.Matrix4[] = [];
    for (let i = 0; i < 3; i++) {
      dummy.position.set(relic.x, Y + 22, relic.z);
      dummy.rotation.set(0.12, (i / 3) * Math.PI, 0);
      dummy.scale.set(4.2 - i * 0.8, 44, 1);
      dummy.updateMatrix();
      shafts.push(dummy.matrix.clone());
    }
    const shaftMesh = instanced(new THREE.PlaneGeometry(1, 1), shaftMat, shafts, false);
    shaftMesh.frustumCulled = false;
    this.addStatic(shaftMesh);
    this.addStatic(dustMotes(relic, this.timeU));
  }

  update(elapsed: number): void {
    this.timeU.value = elapsed;
  }

  private addStatic(o: THREE.Object3D): void {
    o.updateMatrix();
    o.matrixAutoUpdate = false;
    this.group.add(o);
  }
}

// ---------------------------------------------------------------------------------------------------------------

function instanced(geo: THREE.BufferGeometry, mat: THREE.Material, mats: THREE.Matrix4[], shadow: boolean): THREE.InstancedMesh {
  const im = new THREE.InstancedMesh(geo, mat, Math.max(1, mats.length));
  mats.forEach((m, i) => im.setMatrixAt(i, m));
  im.count = mats.length;
  im.instanceMatrix.needsUpdate = true;
  im.castShadow = shadow;
  im.receiveShadow = true;
  im.computeBoundingSphere();
  return im;
}

/** LatheGeometry whose horizontal faces point UP (flips the profile if three's winding faced down). */
function upLathe(profile: THREE.Vector2[], seg: number): THREE.LatheGeometry {
  let g = new THREE.LatheGeometry(profile, seg);
  if (g.attributes.normal.getY(0) < 0) { g.dispose(); g = new THREE.LatheGeometry([...profile].reverse(), seg); }
  return g;
}

function stripTo3(g: THREE.BufferGeometry): THREE.BufferGeometry {
  for (const n of Object.keys(g.attributes)) if (n !== 'position' && n !== 'normal' && n !== 'uv') g.deleteAttribute(n);
  return g;
}

function angDiff(a: number, b: number): number {
  let d = a - b;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

function mulberry(seed: number): () => number {
  let a = seed;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function jaggedify(g: THREE.BufferGeometry, rnd: () => number, amt: number): void {
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i);
    if (y > 0.49) continue;
    p.setX(i, p.getX(i) * (1 + (rnd() - 0.5) * amt * 2));
    p.setZ(i, p.getZ(i) * (1 + (rnd() - 0.5) * amt * 2));
  }
  g.computeVertexNormals();
}

/** Fluted column (vertical grooves) standing on y = -h/2..h/2. */
function flutedColumn(r: number, h: number, flutes: number): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(r, r * 1.04, h, flutes * 2, 3, false);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i), rr = Math.hypot(x, z);
    if (rr < r * 0.5) continue;
    const a = Math.atan2(z, x);
    const k = 1 - 0.07 * Math.max(0, Math.cos(a * flutes));
    p.setX(i, x * k); p.setZ(i, z * k);
  }
  g.computeVertexNormals();
  return g;
}

/** Pointed (lancet) Gothic arch: outer w×h, inner opening iw×ih, extruded `depth`, base at y = 0. */
function gothicArch(w: number, h: number, iw: number, ih: number, depth: number): THREE.BufferGeometry {
  const pointed = (path: THREE.Path | THREE.Shape, hw: number, sh: number, top: number, reverse: boolean) => {
    // Two circular arcs meeting at the apex
    const steps = 12;
    const pts: THREE.Vector2[] = [new THREE.Vector2(-hw, 0), new THREE.Vector2(-hw, sh)];
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      pts.push(new THREE.Vector2(-hw * (1 - t) * (1 - t) * 0.9 + -hw * 0.1 * (1 - t), sh + (top - sh) * Math.sin(t * Math.PI / 2)));
    }
    for (let i = steps - 1; i >= 0; i--) {
      const t = i / steps;
      pts.push(new THREE.Vector2(hw * (1 - t) * (1 - t) * 0.9 + hw * 0.1 * (1 - t), sh + (top - sh) * Math.sin(t * Math.PI / 2)));
    }
    pts.push(new THREE.Vector2(hw, sh), new THREE.Vector2(hw, 0));
    if (reverse) pts.reverse();
    path.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) path.lineTo(pts[i].x, pts[i].y);
  };
  const shape = new THREE.Shape();
  pointed(shape, w / 2, h * 0.58, h, false);
  shape.closePath();
  const hole = new THREE.Path();
  pointed(hole, iw / 2, ih * 0.6, ih, true);
  hole.closePath();
  shape.holes.push(hole);
  const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelThickness: 0.12, bevelSize: 0.12, bevelSegments: 1, curveSegments: 4 });
  g.translate(0, 0, -depth / 2);
  // Planar UVs scaled for the tiling rock texture
  const p = g.attributes.position, uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) uv.setXY(i, (p.getX(i) + p.getZ(i)) * 0.25, p.getY(i) * 0.25);
  g.computeVertexNormals();
  return g;
}

function brazierGeometry(): THREE.BufferGeometry {
  const bowl = new THREE.LatheGeometry([[0.05, 0], [0.55, 0.05], [0.9, 0.35], [1.05, 0.55], [0.98, 0.6], [0.8, 0.42], [0.05, 0.38]]
    .map(([x, y]) => new THREE.Vector2(x, y)), 14);
  bowl.translate(0, 1.85, 0);
  const parts: THREE.BufferGeometry[] = [bowl];
  for (let i = 0; i < 3; i++) {
    const leg = new THREE.BoxGeometry(0.12, 2.1, 0.12);
    leg.translate(0, 1.0, 0);
    leg.rotateZ(0.22);
    leg.translate(0.55, 0, 0);
    leg.rotateY((i / 3) * Math.PI * 2);
    parts.push(leg);
  }
  const ring = new THREE.TorusGeometry(0.62, 0.05, 5, 16);
  ring.rotateX(Math.PI / 2); ring.translate(0, 1.2, 0);
  parts.push(ring);
  return mergeGeometries(parts.map((g) => (g.index ? g.toNonIndexed() : g)).map(stripTo3))!;
}

function billboardFlameMaterial(noise: THREE.Texture, timeU: { value: number }): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
    uniforms: { uTime: timeU, uNoise: { value: noise } },
    vertexShader: /* glsl */ `
      uniform float uTime; varying vec2 vUv; varying float vSeed;
      void main() {
        vUv = uv;
        vec3 c = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
        float sx = length(instanceMatrix[0].xyz), sy = length(instanceMatrix[1].xyz);
        vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
        vec3 wp = c + right * position.x * sx + vec3(0.0, 1.0, 0.0) * position.y * sy;
        vSeed = fract(c.x * 0.37 + c.z * 0.71);
        gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime; uniform sampler2D uNoise; varying vec2 vUv; varying float vSeed;
      void main() {
        vec2 uv = vUv;
        float n = texture2D(uNoise, vec2(uv.x * 0.8 + vSeed, uv.y * 0.9 - uTime * 1.3)).r;
        float n2 = texture2D(uNoise, vec2(uv.x * 1.7 - vSeed, uv.y * 1.6 - uTime * 2.1)).r;
        float w = 1.0 - abs(uv.x - 0.5) * 2.0;
        float shape = max(w, 0.0001) * (1.0 - uv.y);
        float f = smoothstep(0.25, 0.75, shape * 1.6 + (n * 0.6 + n2 * 0.4) - 0.55);
        vec3 col = mix(vec3(1.0, 0.3, 0.05), vec3(1.0, 0.85, 0.45), pow(max(shape, 0.0001), 0.6));
        gl_FragColor = vec4(col * f * 1.4, f);
      }`,
  });
}

function magmaFallMaterial(noise: THREE.Texture, timeU: { value: number }): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false,
    uniforms: { uTime: timeU, uNoise: { value: noise } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * viewMatrix * modelMatrix * instanceMatrix * vec4(position, 1.0); }',
    fragmentShader: /* glsl */ `
      uniform float uTime; uniform sampler2D uNoise; varying vec2 vUv;
      void main() {
        float n = texture2D(uNoise, vec2(vUv.x * 0.6, vUv.y * 2.0 + uTime * 0.6)).r;
        float edge = 1.0 - abs(vUv.x - 0.5) * 2.0;
        float a = smoothstep(0.0, 0.5, max(edge, 0.0)) * smoothstep(0.0, 0.25, vUv.y) * (0.45 + 0.55 * n);
        vec3 col = mix(vec3(0.9, 0.18, 0.03), vec3(1.0, 0.62, 0.2), n);
        gl_FragColor = vec4(col * a * 0.8, a);
      }`,
  });
}

function dustMotes(center: THREE.Vector3, timeU: { value: number }): THREE.Points {
  const N = 160, pos = new Float32Array(N * 3), seed = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const a = Math.random() * Math.PI * 2, r = Math.random() * 6;
    pos[i * 3] = center.x + Math.cos(a) * r; pos[i * 3 + 1] = center.y + Math.random() * 14; pos[i * 3 + 2] = center.z + Math.sin(a) * r;
    seed[i] = Math.random();
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
  const m = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uTime: timeU, uBase: { value: center.y } },
    vertexShader: /* glsl */ `
      attribute float aSeed; uniform float uTime; uniform float uBase; varying float vS;
      void main() {
        vec3 p = position;
        p.y = uBase + mod(p.y - uBase + uTime * (0.25 + aSeed * 0.4), 14.0);
        p.x += sin(uTime * 0.7 + aSeed * 30.0) * 0.4;
        vS = aSeed;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_PointSize = min(4.0 * (30.0 / max(-mv.z, 0.0001)), 10.0);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      varying float vS;
      void main() {
        float r = max(length(gl_PointCoord - 0.5), 0.0001);
        float a = smoothstep(0.5, 0.0, r);
        vec3 c = mix(vec3(1.0, 0.85, 0.45), vec3(0.55, 0.9, 1.0), step(0.5, vS));
        gl_FragColor = vec4(c * a * 0.8, a * 0.8);
      }`,
  });
  const pts = new THREE.Points(g, m);
  pts.frustumCulled = false;
  return pts;
}

function bannerTexture(): THREE.CanvasTexture {
  const W = 128, H = 400, c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d')!;
  const grad = g.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, '#5c0a10'); grad.addColorStop(1, '#2a0408');
  g.fillStyle = grad; g.fillRect(0, 0, W, H);
  g.fillStyle = '#c99a3a';
  g.fillRect(0, 0, W, 14); g.fillRect(8, 0, 6, H); g.fillRect(W - 14, 0, 6, H);
  // Emblem: gold sun with a dragon-wing chevron
  g.strokeStyle = '#d8aa44'; g.lineWidth = 6;
  g.beginPath(); g.arc(W / 2, 120, 30, 0, Math.PI * 2); g.stroke();
  for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2; g.beginPath(); g.moveTo(W / 2 + Math.cos(a) * 38, 120 + Math.sin(a) * 38); g.lineTo(W / 2 + Math.cos(a) * 50, 120 + Math.sin(a) * 50); g.stroke(); }
  g.beginPath(); g.moveTo(24, 210); g.lineTo(W / 2, 180); g.lineTo(W - 24, 210); g.stroke();
  // Tattered, burnt lower edge (alpha cut)
  g.globalCompositeOperation = 'destination-out';
  g.beginPath(); g.moveTo(0, H);
  for (let x = 0; x <= W; x += 8) g.lineTo(x, H - 30 - Math.abs(Math.sin(x * 0.31) * 50) - Math.random() * 40);
  g.lineTo(W, H); g.closePath(); g.fill();
  for (let i = 0; i < 6; i++) { g.beginPath(); g.arc(20 + Math.random() * 90, 150 + Math.random() * 200, 4 + Math.random() * 7, 0, Math.PI * 2); g.fill(); }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function shaftTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 32; c.height = 128;
  const g = c.getContext('2d')!;
  const v = g.createLinearGradient(0, 0, 0, 128);
  v.addColorStop(0, 'rgba(255,255,255,0.0)'); v.addColorStop(0.3, 'rgba(255,255,255,0.8)'); v.addColorStop(1, 'rgba(255,255,255,0.15)');
  g.fillStyle = v; g.fillRect(0, 0, 32, 128);
  g.globalCompositeOperation = 'destination-in';
  const h = g.createLinearGradient(0, 0, 32, 0);
  h.addColorStop(0, 'rgba(0,0,0,0)'); h.addColorStop(0.5, 'rgba(0,0,0,1)'); h.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = h; g.fillRect(0, 0, 32, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** 2048² polar flagstone medallion (or its fissure emissive mask). */
function bakeFloor(fissures: boolean): HTMLCanvasElement {
  const S = 2048, c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d')!;
  const cx = S / 2, R = S / 2;
  const rnd = mulberry(fissures ? 77 : 77);
  g.fillStyle = fissures ? '#000' : '#3a3238';
  g.fillRect(0, 0, S, S);
  const rings = [0, 0.06, 0.13, 0.2, 0.28, 0.36, 0.385, 0.47, 0.56, 0.64, 0.72, 0.8, 0.88, 0.96, 1.0];
  if (!fissures) {
    // Slabs: ring by ring, random tone per slab, dark mortar seams
    for (let k = 0; k < rings.length - 1; k++) {
      const r0 = rings[k] * R, r1 = rings[k + 1] * R;
      const n = Math.max(6, Math.round((2 * Math.PI * (r0 + r1) / 2) / (R * 0.09)));
      const off = rnd() * Math.PI;
      for (let i = 0; i < n; i++) {
        const a0 = off + (i / n) * Math.PI * 2, a1 = off + ((i + 1) / n) * Math.PI * 2;
        const tone = 44 + Math.floor(rnd() * 26);
        g.fillStyle = `rgb(${tone + 6},${tone - 2},${tone + 4})`;
        g.beginPath(); g.arc(cx, cx, r1, a0, a1); g.arc(cx, cx, Math.max(r0, 0.001), a1, a0, true); g.closePath(); g.fill();
        g.strokeStyle = 'rgba(12,8,10,0.9)'; g.lineWidth = 5; g.stroke();
        // Weathering speckle
        for (let s = 0; s < 6; s++) {
          const a = a0 + rnd() * (a1 - a0), r = r0 + rnd() * (r1 - r0);
          g.fillStyle = `rgba(${rnd() < 0.5 ? '20,16,18' : '110,100,96'},0.25)`;
          g.beginPath(); g.arc(cx + Math.cos(a) * r, cx + Math.sin(a) * r, 3 + rnd() * 10, 0, Math.PI * 2); g.fill();
        }
      }
    }
    // Gold-bronze inlay bands with runes
    for (const rr of [0.2, 0.385, 0.8]) {
      g.strokeStyle = '#a77a32'; g.lineWidth = rr === 0.385 ? 26 : 12;
      g.beginPath(); g.arc(cx, cx, rr * R, 0, Math.PI * 2); g.stroke();
      if (rr === 0.385) {
        g.fillStyle = '#2a2024'; g.font = 'bold 22px serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
        const runes = 'ᚠᚢᚦᚨᚱᚲᚷᚹᚺᚾᛁᛃᛇᛈᛉᛊᛏᛒᛖᛗᛚᛜᛞᛟ';
        for (let i = 0; i < 64; i++) {
          const a = (i / 64) * Math.PI * 2;
          g.save(); g.translate(cx + Math.cos(a) * rr * R, cx + Math.sin(a) * rr * R); g.rotate(a + Math.PI / 2);
          g.fillText(runes[i % runes.length], 0, 0); g.restore();
        }
      }
    }
    // Central sunburst inlay
    g.strokeStyle = '#b8873a'; g.lineWidth = 8;
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      g.beginPath(); g.moveTo(cx + Math.cos(a) * R * 0.03, cx + Math.sin(a) * R * 0.03); g.lineTo(cx + Math.cos(a) * R * (i % 2 ? 0.12 : 0.19), cx + Math.sin(a) * R * (i % 2 ? 0.12 : 0.19)); g.stroke();
    }
  }
  // Cracks (dark on albedo) / glowing magma fissures (on emissive mask) — same seed so they line up
  const crack = mulberry(913);
  for (let k = 0; k < 18; k++) {
    let a = crack() * Math.PI * 2, r = (0.3 + crack() * 0.65) * R;
    const glow = k % 3 === 0;
    g.strokeStyle = fissures ? (glow ? 'rgba(255,140,40,1)' : 'rgba(0,0,0,0)') : 'rgba(10,6,8,0.95)';
    g.lineWidth = fissures ? 7 : 4;
    g.beginPath(); g.moveTo(cx + Math.cos(a) * r, cx + Math.sin(a) * r);
    for (let s = 0; s < 14; s++) {
      a += (crack() - 0.5) * 0.12; r += (crack() - 0.3) * R * 0.035;
      g.lineTo(cx + Math.cos(a) * r, cx + Math.sin(a) * r);
    }
    g.stroke();
    if (fissures && glow) { g.lineWidth = 18; g.strokeStyle = 'rgba(255,90,20,0.25)'; g.stroke(); }
  }
  return c;
}
