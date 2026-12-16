import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { BakedTextures } from '../shaders/TextureBaker';
import type { TerrainSystem } from './TerrainSystem';
import { WorldMorphUniforms } from '../shaders/WorldMorphInjector';
import { GOTHIC_BRIDGE_POS, RIVER_CONTROL_POINTS, WATERFALL_POS, ZONES } from './WorldMapConfig';

function seededRand(seed: number): () => number {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Dense Layered AAA Environment Dressing — strictly < 12 Draw Calls via InstancedMesh:
 * - 8,000 Wind-Swaying Grass Tufts + 2,000 Wildflower Tufts (10,000 total! Distance-culled >75m,
 *   player-proximity bend, sunlit warm tips, zero shadow casting for locked 60 FPS)
 * - Forest Ferns, Mossy River Rocks, Fallen Logs, Wooden Fences, Low Stone Walls
 * - Warm Flickering Iron Lanterns along Village Road, Gothic Bridge & Shrines (non-shadow PointLight pools)
 * - Soft Dark Contact Grounding Shadow Decals beneath all buildings, trees, boulders & statues
 */
export class FoliageAndClutter {
  private readonly scene: THREE.Scene;
  private readonly textures: BakedTextures;
  private readonly lanternLights: Array<{ light: THREE.PointLight; baseIntensity: number; phase: number }> = [];
  private readonly contactShadows: Array<{ x: number; y: number; z: number; radius: number }> = [];
  private contactShadowMesh: THREE.InstancedMesh | null = null;
  private readonly grassMeshes: THREE.InstancedMesh[] = [];

  constructor(scene: THREE.Scene, terrain: TerrainSystem, textures: BakedTextures) {
    this.scene = scene;
    this.textures = textures;

    this.buildGrassAndWildflowers(terrain);
    this.buildFerns(terrain);
    this.buildMossyRiverRocks(terrain);
    this.buildVillageFencesAndWalls(terrain);
    this.buildFallenLogs(terrain);
    this.buildLanternsAndBraziers(terrain);
  }

  registerContactShadow(x: number, y: number, z: number, radius: number): void {
    this.contactShadows.push({ x, y, z, radius });
  }

  /** Finalizes all registered contact-shadow decals into ONE single InstancedMesh draw call! */
  finalizeContactShadows(): void {
    if (this.contactShadows.length === 0) return;
    if (this.contactShadowMesh) {
      this.scene.remove(this.contactShadowMesh);
      this.contactShadowMesh.geometry.dispose();
    }
    const geo = new THREE.PlaneGeometry(2, 2);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({
      map: this.textures.contactShadow,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    const im = new THREE.InstancedMesh(geo, mat, this.contactShadows.length);
    im.matrixAutoUpdate = false;
    im.frustumCulled = false;
    const dummy = new THREE.Object3D();
    for (let i = 0; i < this.contactShadows.length; i++) {
      const c = this.contactShadows[i];
      dummy.position.set(c.x, c.y + 0.06, c.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(c.radius, 1, c.radius);
      dummy.updateMatrix();
      im.setMatrixAt(i, dummy.matrix);
    }
    im.instanceMatrix.needsUpdate = true;
    this.scene.add(im);
    this.contactShadowMesh = im;
  }

  private createCrossedTuftGeometry(width: number, height: number): THREE.BufferGeometry {
    const p1 = new THREE.PlaneGeometry(width, height, 1, 2);
    p1.translate(0, height * 0.48, 0);
    // Slight curved tip arch on upper vertices
    const a1 = p1.attributes.position;
    for (let i = 0; i < a1.count; i++) {
      if (a1.getY(i) > height * 0.7) a1.setZ(i, 0.14);
    }
    const p2 = p1.clone();
    p2.rotateY(Math.PI * 0.5);
    const merged = mergeGeometries([p1, p2], false);
    p1.dispose();
    p2.dispose();
    merged.computeVertexNormals();
    return merged;
  }

  private createWindGrassMaterial(tex: THREE.CanvasTexture, baseTint: number): THREE.MeshStandardMaterial {
    const mat = new THREE.MeshStandardMaterial({
      color: baseTint,
      map: tex,
      alphaTest: 0.34,
      side: THREE.DoubleSide,
      roughness: 0.78,
      metalness: 0.0,
      envMapIntensity: 0.65,
    });
    mat.customProgramCacheKey = () => `wind_grass_75m_v2_${baseTint}`;
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = WorldMorphUniforms.uTime;
      shader.uniforms.uPlayerPos = WorldMorphUniforms.uPlayerPos;
      shader.uniforms.uPlayerVel = WorldMorphUniforms.uPlayerVel;
      shader.uniforms.uRebirthMorph = WorldMorphUniforms.uRebirthMorph;
      shader.uniforms.uRebirthOrigin = WorldMorphUniforms.uRebirthOrigin;
      shader.uniforms.uRebirthRadius = WorldMorphUniforms.uRebirthRadius;

      shader.vertexShader = shader.vertexShader.replace(
        '#include <common>',
        `#include <common>
        uniform float uTime;
        uniform vec3 uPlayerPos;
        uniform vec3 uPlayerVel;
        varying float vTipMask;
        varying vec3 vGrassWp;`,
      );

      // Terrain-matched lighting: every blade uses the ground's up-normal, so cards never go black side-on
      shader.vertexShader = shader.vertexShader.replace(
        '#include <beginnormal_vertex>',
        'vec3 objectNormal = vec3(0.0, 1.0, 0.0);',
      );
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <normal_fragment_begin>',
        `#include <normal_fragment_begin>
        normal = normalize(vNormal);`,
      );

      shader.vertexShader = shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vTipMask = clamp(uv.y, 0.0, 1.0);
        vec4 instOrigin = vec4(0.0, 0.0, 0.0, 1.0);
        #ifdef USE_INSTANCING
          instOrigin = instanceMatrix * instOrigin;
        #endif
        instOrigin = modelMatrix * instOrigin;
        vGrassWp = instOrigin.xyz;

        // Smooth distance cull beyond 75m (60m -> 75m scale-down for locked 60 FPS!)
        float camDist = length(cameraPosition - instOrigin.xyz);
        float distScale = 1.0 - smoothstep(58.0, 76.0, camDist);
        transformed *= distScale;

        // Organic rolling wind waves + player-proximity bend
        float tip = vTipMask * vTipMask;
        float w1 = sin(uTime * 2.4 + instOrigin.x * 0.28 + instOrigin.z * 0.22);
        float w2 = cos(uTime * 3.7 + instOrigin.z * 0.45 - instOrigin.x * 0.19);
        transformed.x += (w1 * 0.16 + w2 * 0.07) * tip * distScale;
        transformed.z += (w2 * 0.12 - w1 * 0.06) * tip * distScale;

        vec3 fromP = instOrigin.xyz - uPlayerPos;
        float pDist = length(fromP.xz);
        float bend = smoothstep(3.2, 0.3, pDist) * smoothstep(4.0, 0.0, abs(fromP.y));
        vec2 push = normalize(fromP.xz + vec2(0.0001));
        transformed.x += push.x * bend * 0.65 * tip;
        transformed.z += push.y * bend * 0.65 * tip;
        transformed.y -= bend * 0.25 * tip;`,
      );

      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <common>',
        `#include <common>
        uniform float uRebirthMorph;
        uniform vec3 uRebirthOrigin;
        uniform float uRebirthRadius;
        varying float vTipMask;
        varying vec3 vGrassWp;`,
      );

      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        // Ground-matched darker base blending into sunlit warm golden tips!
        vec3 baseShade = vec3(0.56, 0.62, 0.48);
        vec3 tipSun = vec3(1.24, 1.18, 0.88);
        diffuseColor.rgb *= mix(baseShade, tipSun, vTipMask);

        float lm = uRebirthMorph;
        if (uRebirthRadius >= 0.0) {
          float dw = length(vGrassWp - uRebirthOrigin);
          lm *= smoothstep(uRebirthRadius - 12.0, uRebirthRadius + 6.0, dw);
        }
        float luma = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(luma * 0.34, luma * 0.28, luma * 0.26), clamp(lm, 0.0, 1.0));`,
      );
    };
    return mat;
  }

  private buildGrassAndWildflowers(terrain: TerrainSystem): void {
    const rand = seededRand(4207);
    const grassMatrices: THREE.Matrix4[] = [];
    const grassColors: THREE.Color[] = [];
    const flowerMatrices: THREE.Matrix4[] = [];

    const dummy = new THREE.Object3D();
    const norm = new THREE.Vector3();
    const col = new THREE.Color();

    // Strict biome filtering:
    // - Zone 0 (Village of Home, z > 98): lush golden meadow + yellow summer wildflowers ONLY here!
    // - Zone 1 (Frostfang Valley): frost-dusted dry winter reeds (ZERO yellow summer flowers on snow!)
    // - Zone 2 (Cursed Ancient Forest): dark emerald-violet undergrowth (no bright yellow summer flowers)
    const regions = [
      { cx: 0, cz: 138, radius: 54, count: 5400, flowerChance: 0.24, onlyZone0Flowers: true, tintA: 0x86a84f, tintB: 0xb0ba62 },
      { cx: -95, cz: 35, radius: 46, count: 1400, flowerChance: 0.0, onlyZone0Flowers: false, tintA: 0xa99a76, tintB: 0xd6dee6 },
      { cx: -80, cz: -82, radius: 54, count: 3200, flowerChance: 0.0, onlyZone0Flowers: false, tintA: 0x4b7054, tintB: 0x6d548a },
    ];

    for (const reg of regions) {
      let placed = 0;
      let attempts = 0;
      while (placed < reg.count && attempts < reg.count * 3) {
        attempts++;
        const a = rand() * Math.PI * 2;
        const r = Math.sqrt(rand()) * reg.radius;
        const x = reg.cx + Math.cos(a) * r;
        const z = reg.cz + Math.sin(a) * r;

        // Skip cobblestone road, river water, and village center well
        if (terrain.isOnRoad(x, z, 4.3)) continue;
        if (terrain.isInRiver(x, z, 9.2)) continue;
        if (Math.hypot(x, z - 125) < 4.5) continue;
        // Keep the hero's home clear, otherwise tufts grow through its floor
        if (Math.abs(x) < 5.2 && Math.abs(z - 152) < 4.6) continue;
        if (Math.abs(x) < 1.1 && z > 143 && z < 148) continue;

        const y = terrain.computeBaseHeight(x, z);
        if (y < 0.45) continue;
        terrain.getTerrainNormal(x, z, norm);
        if (norm.y < 0.78) continue;

        const scaleXZ = 0.65 + rand() * 0.72;
        const scaleY = 0.58 + rand() * 0.85;
        dummy.position.set(x, y - 0.06, z);
        dummy.rotation.set((rand() - 0.5) * 0.14, rand() * Math.PI * 2, (rand() - 0.5) * 0.14);
        dummy.scale.set(scaleXZ, scaleY, scaleXZ);
        dummy.updateMatrix();

        if (reg.onlyZone0Flowers && z > 98 && rand() < reg.flowerChance && flowerMatrices.length < 2200) {
          flowerMatrices.push(dummy.matrix.clone());
        } else if (grassMatrices.length < 8200) {
          grassMatrices.push(dummy.matrix.clone());
          col.setHex(reg.tintA).lerp(new THREE.Color(reg.tintB), rand());
          grassColors.push(col.clone());
        }
        placed++;
      }
    }

    // 1. 8,000+ Wind-Swaying Grass Tufts (1 draw call!)
    const grassGeo = this.createCrossedTuftGeometry(0.95, 0.78);
    const grassMat = this.createWindGrassMaterial(this.textures.grassTuftCard, 0xffffff);
    const grassIM = new THREE.InstancedMesh(grassGeo, grassMat, grassMatrices.length);
    grassIM.castShadow = false;
    grassIM.receiveShadow = true;
    grassIM.matrixAutoUpdate = false;
    grassIM.frustumCulled = false;
    for (let i = 0; i < grassMatrices.length; i++) {
      grassIM.setMatrixAt(i, grassMatrices[i]);
      grassIM.setColorAt(i, grassColors[i]);
    }
    grassIM.instanceMatrix.needsUpdate = true;
    if (grassIM.instanceColor) grassIM.instanceColor.needsUpdate = true;
    this.scene.add(grassIM);
    this.grassMeshes.push(grassIM);

    // 2. ~2,000 Wildflower Tufts (1 draw call!)
    if (flowerMatrices.length > 0) {
      const flowerGeo = this.createCrossedTuftGeometry(0.92, 0.84);
      const flowerMat = this.createWindGrassMaterial(this.textures.wildflowerCard, 0xfff8e6);
      const flowerIM = new THREE.InstancedMesh(flowerGeo, flowerMat, flowerMatrices.length);
      flowerIM.castShadow = false;
      flowerIM.receiveShadow = true;
      flowerIM.matrixAutoUpdate = false;
      flowerIM.frustumCulled = false;
      for (let i = 0; i < flowerMatrices.length; i++) {
        flowerIM.setMatrixAt(i, flowerMatrices[i]);
      }
      flowerIM.instanceMatrix.needsUpdate = true;
      this.scene.add(flowerIM);
      this.grassMeshes.push(flowerIM);
    }
  }

  private buildFerns(terrain: TerrainSystem): void {
    const rand = seededRand(8123);
    const fernGeo = this.createCrossedTuftGeometry(1.45, 0.95);
    const fernMat = this.createWindGrassMaterial(this.textures.fernCard, 0xc8e0b8);
    const mats: THREE.Matrix4[] = [];
    const dummy = new THREE.Object3D();

    for (let i = 0; i < 420; i++) {
      const inForest = i > 140;
      const cx = inForest ? -80 : 0;
      const cz = inForest ? -85 : 138;
      const a = rand() * Math.PI * 2;
      const r = (inForest ? 16 : 20) + rand() * 38;
      const x = cx + Math.cos(a) * r;
      const z = cz + Math.sin(a) * r;
      if (terrain.isOnRoad(x, z, 5) || terrain.isInRiver(x, z, 9)) continue;
      const y = terrain.computeBaseHeight(x, z);
      if (y < 0.8) continue;
      dummy.position.set(x, y - 0.08, z);
      dummy.rotation.set(0, rand() * Math.PI * 2, 0);
      dummy.scale.setScalar(0.75 + rand() * 0.65);
      dummy.updateMatrix();
      mats.push(dummy.matrix.clone());
    }

    const im = new THREE.InstancedMesh(fernGeo, fernMat, mats.length);
    im.castShadow = false;
    im.receiveShadow = true;
    im.matrixAutoUpdate = false;
    im.frustumCulled = false;
    mats.forEach((m, idx) => im.setMatrixAt(idx, m));
    im.instanceMatrix.needsUpdate = true;
    this.scene.add(im);
  }

  private buildMossyRiverRocks(terrain: TerrainSystem): void {
    const rand = seededRand(5501);
    const pts = [
      new THREE.Vector2(0.05, 0),
      new THREE.Vector2(1.15, 0.25),
      new THREE.Vector2(1.22, 0.72),
      new THREE.Vector2(0.85, 1.15),
      new THREE.Vector2(0.05, 1.3),
    ];
    const geo = new THREE.LatheGeometry(pts, 8);
    const p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i);
      const y = p.getY(i);
      const z = p.getZ(i);
      const f = 1 + 0.2 * Math.sin(x * 2.4 + y * 1.9) * Math.cos(z * 2.1);
      p.setXYZ(i, x * f, y, z * f);
    }
    geo.computeVertexNormals();

    const mat = new THREE.MeshStandardMaterial({
      color: 0x7d857e,
      map: this.textures.rockAlbedo,
      normalMap: this.textures.rockNormal,
      roughnessMap: this.textures.rockRoughness,
      roughness: 0.76,
      metalness: 0.05,
      envMapIntensity: 0.9,
    });
    // Frost caps on upward faces in the Frostfang valley (x < -20), mossy tops toward the village
    mat.customProgramCacheKey = () => 'river_rock_frost_v1';
    mat.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vRockWp;\nvarying vec3 vRockWn;')
        .replace(
          '#include <worldpos_vertex>',
          `#include <worldpos_vertex>
          vec4 rwp = vec4(transformed, 1.0);
          #ifdef USE_INSTANCING
            rwp = instanceMatrix * rwp;
          #endif
          vRockWp = (modelMatrix * rwp).xyz;
          vRockWn = normalize(mat3(modelMatrix) * objectNormal);`,
        );
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vRockWp;\nvarying vec3 vRockWn;')
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
          float up = smoothstep(0.35, 0.8, vRockWn.y);
          float frost = smoothstep(-10.0, -30.0, vRockWp.x);
          float aboveWater = smoothstep(0.05, 0.45, vRockWp.y);
          diffuseColor.rgb = mix(diffuseColor.rgb * 1.35, vec3(0.86, 0.91, 0.97), up * frost * aboveWater * 0.9);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.24, 0.34, 0.16), up * (1.0 - frost) * 0.55);
          diffuseColor.rgb *= mix(0.55, 1.0, aboveWater);`,
        );
    };

    const curve = new THREE.CatmullRomCurve3(RIVER_CONTROL_POINTS.map((v) => new THREE.Vector3(v.x, 0, v.y)));
    const mats: THREE.Matrix4[] = [];
    const dummy = new THREE.Object3D();
    const rockNorm = new THREE.Vector3();

    for (let i = 0; i < 68; i++) {
      const t = rand();
      const pt = curve.getPoint(t);
      const side = rand() > 0.5 ? 1 : -1;
      const dist = 6.2 + rand() * 5.2;
      const x = pt.x + (rand() - 0.5) * 3.2;
      const z = pt.z + side * dist;
      if (Math.hypot(x - GOTHIC_BRIDGE_POS.x, z - GOTHIC_BRIDGE_POS.z) < 9.5) continue;
      terrain.getTerrainNormal(x, z, rockNorm);
      if (rockNorm.y < 0.72) continue; // Never float on steep mountain cliff faces!
      const y = terrain.computeBaseHeight(x, z);
      const sc = 0.65 + rand() * 1.25;
      dummy.position.set(x, y - 0.36 * sc, z);
      dummy.rotation.set((rand() - 0.5) * 0.16, rand() * Math.PI * 2, (rand() - 0.5) * 0.16);
      dummy.scale.set(sc * (0.9 + rand() * 0.35), sc * (0.65 + rand() * 0.4), sc * (0.9 + rand() * 0.35));
      dummy.updateMatrix();
      mats.push(dummy.matrix.clone());
      this.registerContactShadow(x, y, z, 1.35 * sc);
    }

    // Extra large boulders framing Waterfall plunge pool (grounded strictly on flat pool rim)
    for (let i = 0; i < 8; i++) {
      const a = -Math.PI * 0.35 + (i / 7) * Math.PI * 0.7;
      const x = WATERFALL_POS.x + Math.cos(a) * (7.5 + rand() * 2.5);
      const z = WATERFALL_POS.z + Math.sin(a) * (7.5 + rand() * 2.5);
      terrain.getTerrainNormal(x, z, rockNorm);
      if (rockNorm.y < 0.65) continue;
      const y = terrain.computeBaseHeight(x, z);
      const sc = 1.4 + rand() * 1.1;
      dummy.position.set(x, y - 0.45 * sc, z);
      dummy.rotation.set(0, rand() * Math.PI * 2, 0);
      dummy.scale.set(sc, sc * 0.85, sc);
      dummy.updateMatrix();
      mats.push(dummy.matrix.clone());
    }

    const im = new THREE.InstancedMesh(geo, mat, mats.length);
    im.castShadow = true;
    im.receiveShadow = true;
    im.matrixAutoUpdate = false;
    mats.forEach((m, idx) => im.setMatrixAt(idx, m));
    im.instanceMatrix.needsUpdate = true;
    this.scene.add(im);
  }

  private buildVillageFencesAndWalls(terrain: TerrainSystem): void {
    // 1. Sculpted wooden fence segment (2 posts + 2 rails merged -> 1 InstancedMesh draw call!)
    const postGeo = new THREE.CylinderGeometry(0.08, 0.1, 1.25, 6);
    const pL = postGeo.clone().translate(-1.35, 0.55, 0);
    const pR = postGeo.clone().translate(1.35, 0.55, 0);
    const railGeo = new THREE.CylinderGeometry(0.055, 0.06, 2.9, 6);
    railGeo.rotateZ(Math.PI / 2);
    const rTop = railGeo.clone().translate(0, 0.92, 0);
    const rBot = railGeo.clone().translate(0, 0.48, 0);
    const fenceGeo = mergeGeometries([pL, pR, rTop, rBot], false);
    postGeo.dispose();
    railGeo.dispose();

    const woodMat = new THREE.MeshStandardMaterial({
      color: 0x6b4d35,
      map: this.textures.barkAlbedo,
      normalMap: this.textures.barkNormal,
      roughness: 0.88,
      metalness: 0.02,
      envMapIntensity: 0.85,
    });

    const fenceSpots: Array<[number, number, number]> = [
      // Lining Village main approach road with >=16m obstacle-free Golden Corridor (x = ±8.2)
      [-8.2, 118, Math.PI / 2],
      [-8.2, 114, Math.PI / 2],
      [-8.2, 110, Math.PI / 2],
      [8.2, 118, Math.PI / 2],
      [8.2, 114, Math.PI / 2],
      [8.2, 110, Math.PI / 2],
      // Framing Village garden perimeters
      [-11.5, 128, 0.18],
      [-15.5, 127, 0.18],
      [11.5, 128, -0.18],
      [15.5, 127, -0.18],
      [-23, 140, Math.PI / 2],
      [-23, 144, Math.PI / 2],
      [23, 140, Math.PI / 2],
      [23, 144, Math.PI / 2],
    ];

    const fenceIM = new THREE.InstancedMesh(fenceGeo, woodMat, fenceSpots.length);
    fenceIM.castShadow = true;
    fenceIM.receiveShadow = true;
    fenceIM.matrixAutoUpdate = false;
    const dummy = new THREE.Object3D();
    fenceSpots.forEach(([x, z, rot], i) => {
      const y = terrain.computeBaseHeight(x, z);
      dummy.position.set(x, y - 0.1, z);
      dummy.rotation.set(0, rot, 0);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      fenceIM.setMatrixAt(i, dummy.matrix);
    });
    fenceIM.instanceMatrix.needsUpdate = true;
    this.scene.add(fenceIM);

    // 2. Low Beveled Stone Wall segments flanking Village Gate Shrine
    const wallShape = new THREE.Shape();
    wallShape.moveTo(-2.1, 0);
    wallShape.lineTo(2.1, 0);
    wallShape.lineTo(1.95, 1.05);
    wallShape.lineTo(-1.95, 1.05);
    wallShape.closePath();
    const wallGeo = new THREE.ExtrudeGeometry(wallShape, {
      depth: 0.65,
      bevelEnabled: true,
      bevelSize: 0.06,
      bevelThickness: 0.06,
      bevelSegments: 2,
    });
    wallGeo.translate(0, 0, -0.325);
    const stoneMat = new THREE.MeshStandardMaterial({
      color: 0x86817a,
      map: this.textures.rockAlbedo,
      normalMap: this.textures.rockNormal,
      roughness: 0.86,
      metalness: 0.04,
      envMapIntensity: 0.9,
    });
    const wallSpots: Array<[number, number, number]> = [
      [-8.5, 102, 0.08],
      [-13.0, 103, 0.22],
      [8.5, 102, -0.08],
      [13.0, 103, -0.22],
    ];
    const wallIM = new THREE.InstancedMesh(wallGeo, stoneMat, wallSpots.length);
    wallIM.castShadow = true;
    wallIM.receiveShadow = true;
    wallIM.matrixAutoUpdate = false;
    wallSpots.forEach(([x, z, rot], i) => {
      const y = terrain.computeBaseHeight(x, z);
      dummy.position.set(x, y - 0.14, z);
      dummy.rotation.set(0, rot, 0);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      wallIM.setMatrixAt(i, dummy.matrix);
      this.registerContactShadow(x, y, z, 2.4);
    });
    wallIM.instanceMatrix.needsUpdate = true;
    this.scene.add(wallIM);
  }

  private buildFallenLogs(terrain: TerrainSystem): void {
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-2.1, 0.26, 0),
      new THREE.Vector3(-0.4, 0.34, 0.18),
      new THREE.Vector3(1.2, 0.28, -0.1),
      new THREE.Vector3(2.3, 0.2, 0.08),
    ]);
    const geo = new THREE.TubeGeometry(curve, 8, 0.32, 7, false);
    const mat = new THREE.MeshStandardMaterial({
      color: 0x5c4734,
      map: this.textures.barkAlbedo,
      normalMap: this.textures.barkNormal,
      roughness: 0.92,
      metalness: 0.0,
    });

    const spots: Array<[number, number, number]> = [
      [-24, 116, 0.6],
      [25, 130, -0.8],
      [-92, -62, 1.1],
      [-64, -76, -0.5],
      [-104, -98, 0.3],
      [-60, 42, -1.2],
    ];
    const im = new THREE.InstancedMesh(geo, mat, spots.length);
    im.castShadow = true;
    im.receiveShadow = true;
    im.matrixAutoUpdate = false;
    const dummy = new THREE.Object3D();
    spots.forEach(([x, z, rot], i) => {
      const y = terrain.computeBaseHeight(x, z);
      dummy.position.set(x, y - 0.12, z);
      dummy.rotation.set(0, rot, 0);
      dummy.scale.setScalar(1.0);
      dummy.updateMatrix();
      im.setMatrixAt(i, dummy.matrix);
      this.registerContactShadow(x, y, z, 1.8);
    });
    im.instanceMatrix.needsUpdate = true;
    this.scene.add(im);
  }

  private buildLanternsAndBraziers(terrain: TerrainSystem): void {
    // Sculpted iron lantern post (1 draw call) + glowing warm flame cores (1 draw call)
    const poleCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0, 2.4, 0),
      new THREE.Vector3(0.2, 2.95, 0),
      new THREE.Vector3(0.62, 2.88, 0),
    ]);
    const poleGeo = new THREE.TubeGeometry(poleCurve, 8, 0.075, 6, false);
    const capGeo = new THREE.ConeGeometry(0.28, 0.24, 6);
    capGeo.translate(0.62, 2.75, 0);
    const lanternGeo = mergeGeometries([poleGeo, capGeo], false);
    poleGeo.dispose();
    capGeo.dispose();

    const ironMat = new THREE.MeshStandardMaterial({
      color: 0x26242a,
      roughness: 0.45,
      metalness: 0.72,
      envMapIntensity: 1.2,
    });

    const coreGeo = new THREE.OctahedronGeometry(0.16, 1);
    coreGeo.translate(0.62, 2.52, 0);
    const glowMat = new THREE.MeshBasicMaterial({ color: 0xffc66d });

    const lanternSpots: Array<{ x: number; y?: number; z: number; rot: number; addLight?: boolean }> = [
      // Village Road & Plaza (flanking the >=16m clear central Golden Corridor cleanly)
      { x: -8.0, z: 128, rot: 0, addLight: true },
      { x: 8.0, z: 128, rot: Math.PI },
      { x: -8.0, z: 108, rot: 0 },
      { x: 8.0, z: 108, rot: Math.PI, addLight: true },
      // Gothic Bridge North & South bank stone abutments (grounded firmly on terrain, never floating!)
      { x: GOTHIC_BRIDGE_POS.x - 3.0, z: GOTHIC_BRIDGE_POS.z + 9.2, rot: 0, addLight: true },
      { x: GOTHIC_BRIDGE_POS.x + 3.0, z: GOTHIC_BRIDGE_POS.z - 9.2, rot: Math.PI },
      // Shrines
      { x: ZONES[1].shrinePos.x - 3.2, z: ZONES[1].shrinePos.z + 1.5, rot: 0 },
      { x: ZONES[2].shrinePos.x + 3.2, z: ZONES[2].shrinePos.z + 1.5, rot: Math.PI, addLight: true },
      { x: ZONES[3].shrinePos.x - 3.2, z: ZONES[3].shrinePos.z + 1.5, rot: 0 },
    ];

    const postIM = new THREE.InstancedMesh(lanternGeo, ironMat, lanternSpots.length);
    postIM.castShadow = true;
    postIM.receiveShadow = true;
    postIM.matrixAutoUpdate = false;

    const coreIM = new THREE.InstancedMesh(coreGeo, glowMat, lanternSpots.length);
    coreIM.matrixAutoUpdate = false;

    const dummy = new THREE.Object3D();
    lanternSpots.forEach((l, i) => {
      const y = l.y ?? terrain.computeBaseHeight(l.x, l.z);
      dummy.position.set(l.x, y - 0.18, l.z);
      dummy.rotation.set(0, l.rot, 0);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      postIM.setMatrixAt(i, dummy.matrix);
      coreIM.setMatrixAt(i, dummy.matrix);

      if (l.addLight) {
        // Non-shadow warm lantern glow pool (castShadow STRICTLY false!)
        const pl = new THREE.PointLight(0xffa44a, 2.4, 15, 1.7);
        pl.castShadow = false;
        pl.position.set(l.x + Math.cos(l.rot) * 0.6, y + 2.45, l.z - Math.sin(l.rot) * 0.6);
        this.scene.add(pl);
        this.lanternLights.push({ light: pl, baseIntensity: 2.4, phase: i * 1.9 });
      }
    });

    postIM.instanceMatrix.needsUpdate = true;
    coreIM.instanceMatrix.needsUpdate = true;
    this.scene.add(postIM, coreIM);
  }

  update(elapsed: number): void {
    // Gentle organic candle/brazier flicker on non-shadow PointLights
    for (let i = 0; i < this.lanternLights.length; i++) {
      const l = this.lanternLights[i];
      l.light.intensity = l.baseIntensity + Math.sin(elapsed * 9.5 + l.phase) * 0.35 + Math.cos(elapsed * 15.2 + l.phase) * 0.18;
    }
  }
}
