import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { ASSET_MANIFEST, ALL_ASSET_KEYS, DISCOVERED_GLB_KEYS, type AssetKey, type AssetSpec } from './AssetManifest';
import type { BakedTextures } from '../shaders/TextureBaker';
import { injectWorldMorph } from '../shaders/WorldMorphInjector';

export interface LoadedAsset {
  key: AssetKey;
  scene: THREE.Group;
  animations: THREE.AnimationClip[];
  fromGlb: boolean;
  height: number;
  radius: number;
}

export interface LoadProgress {
  loaded: number;
  total: number;
  currentKey: string;
  glbLoadedCount: number;
}

/**
 * Loads Tripo .glb assets with Box3 auto-normalization, PMREM IBL, WorldMorph injection,
 * SkeletonUtils cloning, and richly sculpted multi-part procedural dark-fantasy fallbacks
 * (TubeGeometry, LatheGeometry, ExtrudeGeometry, bevels — ZERO raw spheres/cones/boxes).
 */
export class AssetManager {
  private readonly loader: GLTFLoader;
  private readonly assets = new Map<AssetKey, LoadedAsset>();
  private readonly textures: BakedTextures;
  private glbLoadedCount = 0;

  constructor(textures: BakedTextures) {
    this.textures = textures;
    this.loader = new GLTFLoader();
    const draco = new DRACOLoader();
    draco.setDecoderPath('https://www.gstatic.com/draco/versioned/decoders/1.5.7/');
    this.loader.setDRACOLoader(draco);
  }

  get discoveredGlbCount(): number {
    return DISCOVERED_GLB_KEYS.length;
  }

  get loadedGlbCount(): number {
    return this.glbLoadedCount;
  }

  /** Pre-builds all procedural fallbacks immediately and loads priority-1 .glb assets first, then priority-2. */
  async preloadAll(onProgress?: (p: LoadProgress) => void): Promise<void> {
    // 1. Instantly generate all sculpted procedural fallbacks so every key is immediately valid
    for (const key of ALL_ASSET_KEYS) {
      const spec = ASSET_MANIFEST[key];
      if (!spec.glbPath) {
        const built = this.buildProceduralAsset(spec);
        this.assets.set(key, built);
      }
    }

    // 2. Load all discovered .glb models with bounded concurrency (3 parallel) so large Tripo files never spike RAM
    const glbSpecs = DISCOVERED_GLB_KEYS.map((k) => ASSET_MANIFEST[k]).sort((a, b) => a.priority - b.priority);
    const total = glbSpecs.length;
    let loaded = 0;

    onProgress?.({ loaded: 0, total, currentKey: glbSpecs[0]?.key ?? '', glbLoadedCount: 0 });

    const queue = [...glbSpecs];
    const worker = async () => {
      while (queue.length > 0) {
        const spec = queue.shift()!;
        try {
          const gltf = await this.loader.loadAsync(spec.glbPath!);
          const normalized = this.normalizeLoadedScene(spec, gltf.scene, gltf.animations ?? []);
          this.assets.set(spec.key, normalized);
          this.glbLoadedCount++;
        } catch (err) {
          console.warn(`[AssetManager] Failed loading ${spec.glbPath}, using sculpted fallback:`, err);
          this.assets.set(spec.key, this.buildProceduralAsset(spec));
        }
        loaded++;
        onProgress?.({ loaded, total, currentKey: spec.key, glbLoadedCount: this.glbLoadedCount });
      }
    };

    await Promise.all([worker(), worker(), worker()]);
  }

  getAsset(key: AssetKey): LoadedAsset {
    const found = this.assets.get(key);
    if (found) return found;
    const built = this.buildProceduralAsset(ASSET_MANIFEST[key]);
    this.assets.set(key, built);
    return built;
  }

  /** Returns a fresh, properly normalized clone (uses SkeletonUtils for skinned meshes). */
  instantiate(key: AssetKey): { root: THREE.Group; animations: THREE.AnimationClip[]; fromGlb: boolean } {
    const asset = this.getAsset(key);
    let hasSkinned = false;
    asset.scene.traverse((obj) => {
      if ((obj as THREE.SkinnedMesh).isSkinnedMesh) hasSkinned = true;
    });
    const cloned = (hasSkinned ? SkeletonUtils.clone(asset.scene) : asset.scene.clone(true)) as THREE.Group;
    return { root: cloned, animations: asset.animations, fromGlb: asset.fromGlb };
  }

  /** Extracts and merges mesh parts by material for ultra-fast InstancedMesh batching (1-2 draw calls per species!). */
  extractInstancedParts(key: AssetKey): Array<{ geometry: THREE.BufferGeometry; material: THREE.Material }> {
    const asset = this.getAsset(key);
    asset.scene.updateMatrixWorld(true);
    const invRoot = new THREE.Matrix4().copy(asset.scene.matrixWorld).invert();
    const rel = new THREE.Matrix4();
    const byMat = new Map<THREE.Material, THREE.BufferGeometry[]>();

    asset.scene.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return;
      let geo = obj.geometry.clone();
      if (geo.index) {
        const nonIdx = geo.toNonIndexed();
        geo.dispose();
        geo = nonIdx;
      }
      if (geo.hasAttribute('tangent')) geo.deleteAttribute('tangent');
      if (!geo.hasAttribute('normal')) geo.computeVertexNormals();
      if (!geo.hasAttribute('uv')) {
        const count = geo.attributes.position.count;
        geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
      }
      // Keep only position, normal, uv so mergeGeometries always succeeds cleanly
      for (const attrName of Object.keys(geo.attributes)) {
        if (attrName !== 'position' && attrName !== 'normal' && attrName !== 'uv') {
          geo.deleteAttribute(attrName);
        }
      }
      rel.multiplyMatrices(invRoot, obj.matrixWorld);
      geo.applyMatrix4(rel);
      const mat = Array.isArray(obj.material) ? obj.material[0] : obj.material;
      let list = byMat.get(mat);
      if (!list) {
        list = [];
        byMat.set(mat, list);
      }
      list.push(geo);
    });

    const parts: Array<{ geometry: THREE.BufferGeometry; material: THREE.Material }> = [];
    for (const [material, geos] of byMat) {
      if (geos.length === 1) {
        parts.push({ geometry: geos[0], material });
      } else {
        const merged = mergeGeometries(geos, false);
        for (const g of geos) g.dispose();
        if (merged) {
          parts.push({ geometry: merged, material });
        }
      }
    }
    return parts;
  }

  private normalizeLoadedScene(
    spec: AssetSpec,
    rawScene: THREE.Group,
    animations: THREE.AnimationClip[],
  ): LoadedAsset {
    const wrapper = new THREE.Group();
    wrapper.name = `asset_${spec.key}`;

    const isMetallicAsset =
      spec.key === 'wpn_2_rift_blade' ||
      spec.key === 'wpn_3_solar_greatsword' ||
      spec.key === 'mob_obsidian_knight';

    // Configure PBR materials: strip corrupted Tripo tangents, kill plastic sheen on organic/wood/stone/fabric,
    // enforce SRGB albedo, boost normal relief, and apply Physical Sky PMREM IBL
    rawScene.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        if (obj.geometry.hasAttribute('tangent')) {
          obj.geometry.deleteAttribute('tangent');
        }
        if (!obj.geometry.hasAttribute('normal')) {
          obj.geometry.computeVertexNormals();
        }
        obj.castShadow = spec.castShadow;
        obj.receiveShadow = spec.receiveShadow;
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of mats) {
          if (m instanceof THREE.MeshStandardMaterial) {
            if (m.map) m.map.colorSpace = THREE.SRGBColorSpace;
            if (m.emissiveMap) m.emissiveMap.colorSpace = THREE.SRGBColorSpace;
            if (!isMetallicAsset) {
              // Kill plastic sheen on wood, stone, skin, cloth, and scales
              m.roughness = Math.max(m.roughness, 0.62);
              m.metalness = Math.min(m.metalness, 0.14);
            } else {
              m.roughness = Math.max(m.roughness, 0.28);
              m.metalness = Math.min(m.metalness, 0.78);
            }
            if (m.normalMap) {
              m.normalScale.set(1.25, 1.25);
            }
            m.envMapIntensity = 1.05;
            if (spec.applyWorldMorph) {
              injectWorldMorph(m, { enableWindWake: false, charEmberGlow: 0.24 });
            }
            m.needsUpdate = true;
          }
        }
      }
    });

    rawScene.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(rawScene);
    const size = new THREE.Vector3();
    const center = new THREE.Vector3();
    box.getSize(size);
    box.getCenter(center);

    const axisDim =
      spec.normalizeAxis === 'x' ? Math.max(size.x, 0.001) : spec.normalizeAxis === 'z' ? Math.max(size.z, 0.001) : Math.max(size.y, 0.001);
    const scale = spec.targetSize / axisDim;

    rawScene.scale.multiplyScalar(scale);
    // Both wpn_2_rift_blade.glb and wpn_3_solar_greatsword.glb are exported tip-down (handle near top);
    // flip them upright BEFORE computing Box3 & grip pivot so blade always extends along +Y!
    if (spec.key === 'wpn_2_rift_blade' || spec.key === 'wpn_3_solar_greatsword') {
      rawScene.rotation.z = Math.PI;
    }
    rawScene.updateMatrixWorld(true);

    const scaledBox = new THREE.Box3().setFromObject(rawScene);
    const scaledCenter = new THREE.Vector3();
    const scaledSize = new THREE.Vector3();
    scaledBox.getCenter(scaledCenter);
    scaledBox.getSize(scaledSize);

    if (spec.category === 'weapon') {
      // Exact calibrated handle grip at local (0, 0, 0), blade/head extending along +Y
      const gripFrac: Record<string, number> = {
        wpn_0_club: 0.17,
        wpn_1_frost_club: 0.14,
        wpn_2_rift_blade: 0.14,       // flipped from 0.86 -> 1 - 0.86 = 0.14
        wpn_3_solar_greatsword: 0.12, // flipped from 0.88 (handle between 80%-96%) -> 1 - 0.88 = 0.12
      };
      const pivotFrac = gripFrac[spec.key] ?? 0.16;
      rawScene.position.x -= scaledCenter.x;
      rawScene.position.z -= scaledCenter.z;
      rawScene.position.y -= scaledBox.min.y + scaledSize.y * pivotFrac;
    } else {
      // Bottom-center at y = 0, centered on X/Z
      rawScene.position.x -= scaledCenter.x;
      rawScene.position.z -= scaledCenter.z;
      rawScene.position.y -= scaledBox.min.y;
    }

    wrapper.add(rawScene);
    wrapper.updateMatrixWorld(true);

    return {
      key: spec.key,
      scene: wrapper,
      animations,
      fromGlb: true,
      height: scaledSize.y,
      radius: Math.max(scaledSize.x, scaledSize.z) * 0.5,
    };
  }

  /** Richly sculpted multi-part dark-fantasy procedural models (TubeGeometry, LatheGeometry, ExtrudeGeometry — ZERO raw primitives). */
  private buildProceduralAsset(spec: AssetSpec): LoadedAsset {
    const g = new THREE.Group();
    g.name = `proc_${spec.key}`;

    const barkMat = new THREE.MeshStandardMaterial({
      color: 0x6b523e,
      map: this.textures.barkAlbedo,
      normalMap: this.textures.barkNormal,
      roughness: 0.92,
      envMapIntensity: 0.85,
    });
    const stoneMat = new THREE.MeshStandardMaterial({
      color: 0x7b7874,
      map: this.textures.rockAlbedo,
      normalMap: this.textures.rockNormal,
      roughnessMap: this.textures.rockRoughness,
      roughness: 0.85,
      envMapIntensity: 1.0,
    });
    const darkObsidianMat = new THREE.MeshStandardMaterial({
      color: 0x26222c,
      map: this.textures.rockAlbedo,
      normalMap: this.textures.rockNormal,
      roughness: 0.45,
      metalness: 0.42,
      envMapIntensity: 1.25,
    });
    const leafMat = (tint: number, wind = true) => {
      const m = new THREE.MeshStandardMaterial({
        color: tint,
        map: this.textures.foliageCard,
        alphaTest: 0.35,
        side: THREE.DoubleSide,
        roughness: 0.72,
        envMapIntensity: 0.9,
      });
      if (spec.applyWorldMorph) injectWorldMorph(m, { enableWindWake: wind, windStrength: 0.34, charEmberGlow: 0.28 });
      return m;
    };

    if (spec.applyWorldMorph) {
      injectWorldMorph(barkMat, { enableWindWake: spec.key.includes('tree'), windStrength: 0.16, charEmberGlow: 0.25 });
      injectWorldMorph(stoneMat, { enableWindWake: false, charEmberGlow: 0.18 });
      injectWorldMorph(darkObsidianMat, { enableWindWake: false, charEmberGlow: 0.3 });
    }

    switch (spec.key) {
      case 'env_tree_oak':
        this.buildSculptedTree(g, barkMat, leafMat(0x5d8d3b), 11.0, 0.52, 5, 0.28);
        break;
      case 'env_tree_snow_pine':
        this.buildSculptedPine(g, barkMat, leafMat(0xcde6f5), 12.0);
        break;
      case 'env_tree_cursed':
        this.buildSculptedTree(g, darkObsidianMat, leafMat(0x6c42b8), 13.0, 0.58, 6, 0.55);
        break;
      case 'env_tree_deadwood':
        this.buildSculptedTree(g, barkMat, null, 10.0, 0.46, 5, 0.62);
        break;
      case 'env_village_well':
        this.buildVillageWell(g, stoneMat, barkMat);
        break;
      case 'env_gothic_bridge':
        this.buildGothicBridge(g, stoneMat);
        break;
      case 'env_ice_pillar':
        this.buildIcePillar(g);
        break;
      case 'env_ruin_arch':
        this.buildRuinArch(g, stoneMat);
        break;
      case 'env_forest_boulder':
        this.buildSculptedBoulder(g, stoneMat);
        break;
      case 'env_watchtower':
        this.buildWatchtower(g, stoneMat, darkObsidianMat);
        break;
      case 'env_solar_obelisk':
        this.buildSolarObelisk(g, darkObsidianMat);
        break;
      case 'env_citadel_gate':
        this.buildCitadelGate(g, darkObsidianMat);
        break;
      case 'env_knight_statue':
        this.buildKnightStatue(g, stoneMat);
        break;
      case 'env_floating_rock':
        this.buildFloatingRock(g, darkObsidianMat);
        break;
      default:
        // Fallback safety for any GLB that failed to load
        this.buildSculptedFallbackFigure(g, spec, darkObsidianMat);
        break;
    }

    g.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.castShadow = spec.castShadow;
        obj.receiveShadow = spec.receiveShadow;
      }
    });

    // Normalize exact scale & bottom-center pivot
    g.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(g);
    const size = new THREE.Vector3();
    const center = new THREE.Vector3();
    box.getSize(size);
    box.getCenter(center);
    const dim =
      spec.normalizeAxis === 'x' ? Math.max(size.x, 0.01) : spec.normalizeAxis === 'z' ? Math.max(size.z, 0.01) : Math.max(size.y, 0.01);
    const s = spec.targetSize / dim;
    g.scale.multiplyScalar(s);
    g.updateMatrixWorld(true);
    const b2 = new THREE.Box3().setFromObject(g);
    const c2 = new THREE.Vector3();
    const s2 = new THREE.Vector3();
    b2.getCenter(c2);
    b2.getSize(s2);
    g.position.set(-c2.x, -b2.min.y, -c2.z);

    const root = new THREE.Group();
    root.add(g);
    return {
      key: spec.key,
      scene: root,
      animations: [],
      fromGlb: false,
      height: s2.y,
      radius: Math.max(s2.x, s2.z) * 0.5,
    };
  }

  private buildSculptedTree(
    g: THREE.Group,
    trunkMat: THREE.Material,
    canopyMat: THREE.Material | null,
    height: number,
    baseRadius: number,
    branches: number,
    twist: number,
  ): void {
    // Curved organic trunk via TubeGeometry + flared root buttresses via LatheGeometry
    const trunkPts = [
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(twist * 0.5, height * 0.28, twist * 0.3),
      new THREE.Vector3(-twist * 0.35, height * 0.56, twist * 0.45),
      new THREE.Vector3(twist * 0.2, height * 0.82, -twist * 0.2),
    ];
    const trunkCurve = new THREE.CatmullRomCurve3(trunkPts);
    const trunkGeo = new THREE.TubeGeometry(trunkCurve, 10, baseRadius * 0.65, 8, false);
    // Taper trunk vertices smoothly along Y
    const pos = trunkGeo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i);
      const t = Math.min(1, Math.max(0, y / (height * 0.85)));
      const flare = t < 0.18 ? 1.0 + (0.18 - t) * 2.6 : 1.0 - t * 0.62;
      const c = trunkCurve.getPoint(Math.min(1, Math.max(0, t)));
      pos.setX(i, c.x + (pos.getX(i) - c.x) * flare);
      pos.setZ(i, c.z + (pos.getZ(i) - c.z) * flare);
    }
    trunkGeo.computeVertexNormals();
    g.add(new THREE.Mesh(trunkGeo, trunkMat));

    // Curved radiating boughs + crossed foliage branch cards
    const cardGeo = new THREE.PlaneGeometry(height * 0.38, height * 0.38, 2, 2);
    // Slight dome curvature on foliage cards
    const cp = cardGeo.attributes.position;
    for (let i = 0; i < cp.count; i++) {
      const x = cp.getX(i);
      const y = cp.getY(i);
      cp.setZ(i, -0.22 * (x * x + y * y) / Math.max(height * 0.25, 1));
    }
    cardGeo.computeVertexNormals();

    for (let b = 0; b < branches; b++) {
      const ang = (b / branches) * Math.PI * 2 + 0.4;
      const startH = height * (0.46 + (b % 3) * 0.11);
      const reach = height * (0.28 + (b % 2) * 0.08);
      const bCurve = new THREE.CatmullRomCurve3([
        trunkCurve.getPoint(Math.min(0.95, startH / (height * 0.85))),
        new THREE.Vector3(Math.cos(ang) * reach * 0.55, startH + height * 0.14, Math.sin(ang) * reach * 0.55),
        new THREE.Vector3(Math.cos(ang + twist * 0.2) * reach, startH + height * 0.22, Math.sin(ang + twist * 0.2) * reach),
      ]);
      const bGeo = new THREE.TubeGeometry(bCurve, 6, baseRadius * 0.24, 6, false);
      g.add(new THREE.Mesh(bGeo, trunkMat));

      if (canopyMat) {
        const tip = bCurve.getPoint(0.85);
        for (let c = 0; c < 3; c++) {
          const card = new THREE.Mesh(cardGeo, canopyMat);
          card.position.copy(tip).add(new THREE.Vector3((c - 1) * 0.7, 0.5 + c * 0.3, (c % 2 - 0.5) * 0.7));
          card.rotation.set(0.35 + c * 0.25, ang + c * 1.05, (c - 1) * 0.28);
          g.add(card);
        }
      }
    }

    if (canopyMat) {
      const crown = trunkCurve.getPoint(1);
      for (let c = 0; c < 4; c++) {
        const card = new THREE.Mesh(cardGeo, canopyMat);
        card.position.copy(crown).add(new THREE.Vector3(Math.cos(c * 1.57) * 0.9, 1.0, Math.sin(c * 1.57) * 0.9));
        card.rotation.set(0.28, c * 0.78, 0.12);
        g.add(card);
      }
    }
  }

  private buildSculptedPine(g: THREE.Group, trunkMat: THREE.Material, needleMat: THREE.Material, height: number): void {
    const lathePts = [
      new THREE.Vector2(0.52, 0),
      new THREE.Vector2(0.34, height * 0.15),
      new THREE.Vector2(0.22, height * 0.55),
      new THREE.Vector2(0.06, height * 0.96),
      new THREE.Vector2(0.01, height),
    ];
    g.add(new THREE.Mesh(new THREE.LatheGeometry(lathePts, 9), trunkMat));

    const frondGeo = new THREE.PlaneGeometry(3.2, 3.4);
    for (let tier = 0; tier < 5; tier++) {
      const y = height * (0.24 + tier * 0.16);
      const r = (1 - tier * 0.17) * 2.1;
      const count = 6 - Math.floor(tier * 0.6);
      for (let i = 0; i < count; i++) {
        const ang = (i / count) * Math.PI * 2 + tier * 0.6;
        const frond = new THREE.Mesh(frondGeo, needleMat);
        frond.position.set(Math.cos(ang) * r * 0.6, y, Math.sin(ang) * r * 0.6);
        frond.rotation.set(0.72, -ang + Math.PI * 0.5, 0);
        frond.scale.setScalar(1.0 - tier * 0.14);
        g.add(frond);
      }
    }
  }

  private buildVillageWell(g: THREE.Group, stoneMat: THREE.Material, woodMat: THREE.Material): void {
    // Beveled stone well ring via LatheGeometry
    const ringPts = [
      new THREE.Vector2(0.75, 0),
      new THREE.Vector2(1.05, 0),
      new THREE.Vector2(1.02, 0.95),
      new THREE.Vector2(1.12, 1.05),
      new THREE.Vector2(1.12, 1.15),
      new THREE.Vector2(0.72, 1.15),
      new THREE.Vector2(0.72, 0.1),
    ];
    g.add(new THREE.Mesh(new THREE.LatheGeometry(ringPts, 14), stoneMat));

    // Twin carved support posts + arched gable roof via ExtrudeGeometry
    for (const side of [-0.9, 0.9]) {
      const postCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(side, 0.95, 0),
        new THREE.Vector3(side * 0.98, 1.75, 0),
        new THREE.Vector3(side * 0.94, 2.35, 0),
      ]);
      g.add(new THREE.Mesh(new THREE.TubeGeometry(postCurve, 6, 0.09, 6, false), woodMat));
    }

    const roofShape = new THREE.Shape();
    roofShape.moveTo(-1.35, 0);
    roofShape.lineTo(0, 0.85);
    roofShape.lineTo(1.35, 0);
    roofShape.lineTo(1.15, -0.14);
    roofShape.lineTo(0, 0.6);
    roofShape.lineTo(-1.15, -0.14);
    roofShape.closePath();
    const roofGeo = new THREE.ExtrudeGeometry(roofShape, { depth: 1.9, bevelEnabled: true, bevelThickness: 0.05, bevelSize: 0.04, bevelSegments: 2 });
    roofGeo.translate(0, 2.15, -0.95);
    const roofMat = new THREE.MeshStandardMaterial({ color: 0x693524, roughness: 0.85, envMapIntensity: 0.9 });
    injectWorldMorph(roofMat, { charEmberGlow: 0.35 });
    g.add(new THREE.Mesh(roofGeo, roofMat));
  }

  private buildGothicBridge(g: THREE.Group, stoneMat: THREE.Material): void {
    // Arched gothic stone deck via ExtrudeGeometry with pointed-arch underpass
    const bridgeShape = new THREE.Shape();
    bridgeShape.moveTo(-9, 0);
    bridgeShape.lineTo(-9, 2.2);
    bridgeShape.quadraticCurveTo(0, 3.6, 9, 2.2);
    bridgeShape.lineTo(9, 0);
    bridgeShape.lineTo(6.5, 0);
    bridgeShape.quadraticCurveTo(4.5, 2.2, 0, 2.55);
    bridgeShape.quadraticCurveTo(-4.5, 2.2, -6.5, 0);
    bridgeShape.closePath();

    const deckGeo = new THREE.ExtrudeGeometry(bridgeShape, {
      depth: 5.6,
      bevelEnabled: true,
      bevelThickness: 0.14,
      bevelSize: 0.1,
      bevelSegments: 2,
    });
    deckGeo.translate(0, 0, -2.8);
    g.add(new THREE.Mesh(deckGeo, stoneMat));

    // Gothic parapet crenellations along both sides
    const railShape = new THREE.Shape();
    railShape.moveTo(-8.8, 2.2);
    railShape.quadraticCurveTo(0, 3.6, 8.8, 2.2);
    railShape.lineTo(8.8, 3.25);
    railShape.quadraticCurveTo(0, 4.65, -8.8, 3.25);
    railShape.closePath();
    const railGeo = new THREE.ExtrudeGeometry(railShape, { depth: 0.38, bevelEnabled: true, bevelSize: 0.05, bevelThickness: 0.05, bevelSegments: 1 });
    for (const z of [-2.85, 2.47]) {
      const rail = new THREE.Mesh(railGeo, stoneMat);
      rail.position.z = z;
      g.add(rail);
    }
  }

  private buildIcePillar(g: THREE.Group): void {
    const iceMat = new THREE.MeshPhysicalMaterial({
      color: 0x8be2ff,
      emissive: 0x185c82,
      emissiveIntensity: 0.45,
      roughness: 0.12,
      metalness: 0.05,
      transmission: 0.38,
      transparent: true,
      opacity: 0.9,
      envMapIntensity: 1.5,
    });
    // Jagged hexagonal crystal spire sculpted via LatheGeometry + skewed secondary shards
    const mainPts = [
      new THREE.Vector2(1.25, 0),
      new THREE.Vector2(1.05, 1.8),
      new THREE.Vector2(0.92, 4.4),
      new THREE.Vector2(0.65, 6.2),
      new THREE.Vector2(0.02, 7.5),
    ];
    const mainGeo = new THREE.LatheGeometry(mainPts, 6);
    g.add(new THREE.Mesh(mainGeo, iceMat));

    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + 0.3;
      const subPts = [
        new THREE.Vector2(0.55, 0),
        new THREE.Vector2(0.45, 2.1),
        new THREE.Vector2(0.02, 3.6 + (i % 2) * 1.1),
      ];
      const shard = new THREE.Mesh(new THREE.LatheGeometry(subPts, 5), iceMat);
      shard.position.set(Math.cos(a) * 0.72, 0, Math.sin(a) * 0.72);
      shard.rotation.set(Math.sin(a) * 0.22, a, -Math.cos(a) * 0.22);
      g.add(shard);
    }
  }

  private buildRuinArch(g: THREE.Group, stoneMat: THREE.Material): void {
    const arch = new THREE.Shape();
    arch.moveTo(-4.6, 0);
    arch.lineTo(-4.6, 6.2);
    arch.quadraticCurveTo(-4.2, 9.4, 0, 9.6);
    arch.quadraticCurveTo(4.2, 9.4, 4.6, 6.2);
    arch.lineTo(4.6, 0);
    arch.lineTo(2.9, 0);
    arch.lineTo(2.9, 5.8);
    arch.quadraticCurveTo(2.5, 7.8, 0, 8.0);
    arch.quadraticCurveTo(-2.5, 7.8, -2.9, 5.8);
    arch.lineTo(-2.9, 0);
    arch.closePath();

    const geo = new THREE.ExtrudeGeometry(arch, {
      depth: 1.8,
      bevelEnabled: true,
      bevelThickness: 0.16,
      bevelSize: 0.14,
      bevelSegments: 2,
    });
    geo.translate(0, 0, -0.9);
    g.add(new THREE.Mesh(geo, stoneMat));
  }

  private buildSculptedBoulder(g: THREE.Group, stoneMat: THREE.Material): void {
    // Displaced faceted boulder sculpted from LatheGeometry with deterministic angular crags
    const pts: THREE.Vector2[] = [];
    for (let i = 0; i <= 10; i++) {
      const t = i / 10;
      const y = t * 3.5;
      const r = Math.sin(t * Math.PI) * 2.3 + (i === 0 ? 1.4 : 0);
      pts.push(new THREE.Vector2(Math.max(0.05, r), y));
    }
    const geo = new THREE.LatheGeometry(pts, 9);
    const p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i);
      const y = p.getY(i);
      const z = p.getZ(i);
      const crag = 1 + 0.22 * Math.sin(x * 1.9 + y * 1.3) * Math.cos(z * 1.7 - y * 0.9);
      p.setXYZ(i, x * crag, y, z * crag);
    }
    geo.computeVertexNormals();
    g.add(new THREE.Mesh(geo, stoneMat));
  }

  private buildWatchtower(g: THREE.Group, stoneMat: THREE.Material, darkMat: THREE.Material): void {
    const towerPts = [
      new THREE.Vector2(3.1, 0),
      new THREE.Vector2(2.6, 2.2),
      new THREE.Vector2(2.3, 11.2),
      new THREE.Vector2(2.9, 12.2),
      new THREE.Vector2(2.9, 13.8),
      new THREE.Vector2(2.1, 13.8),
      new THREE.Vector2(2.1, 12.6),
    ];
    g.add(new THREE.Mesh(new THREE.LatheGeometry(towerPts, 8), stoneMat));

    const spirePts = [
      new THREE.Vector2(2.65, 13.5),
      new THREE.Vector2(1.4, 15.0),
      new THREE.Vector2(0.06, 16.4),
    ];
    g.add(new THREE.Mesh(new THREE.LatheGeometry(spirePts, 8), darkMat));

    // Glowing volcanic brazier ring at parapet
    const brazierMat = new THREE.MeshStandardMaterial({
      color: 0xff9233,
      emissive: 0xff5a18,
      emissiveIntensity: 2.2,
      roughness: 0.3,
    });
    const ringGeo = new THREE.TorusGeometry(2.4, 0.14, 6, 16);
    ringGeo.rotateX(Math.PI / 2);
    const ring = new THREE.Mesh(ringGeo, brazierMat);
    ring.position.y = 13.7;
    g.add(ring);
  }

  private buildSolarObelisk(g: THREE.Group, darkMat: THREE.Material): void {
    const obPts = [
      new THREE.Vector2(1.35, 0),
      new THREE.Vector2(1.15, 0.8),
      new THREE.Vector2(0.82, 6.8),
      new THREE.Vector2(0.04, 8.5),
    ];
    g.add(new THREE.Mesh(new THREE.LatheGeometry(obPts, 4), darkMat));

    const solarMat = new THREE.MeshStandardMaterial({
      color: 0xffe484,
      emissive: 0xff8c1a,
      emissiveIntensity: 2.6,
      roughness: 0.2,
    });
    const bandGeo = new THREE.TorusGeometry(1.05, 0.1, 6, 16);
    bandGeo.rotateX(Math.PI / 2);
    for (const y of [2.6, 5.1]) {
      const b = new THREE.Mesh(bandGeo, solarMat);
      b.position.y = y;
      g.add(b);
    }
  }

  private buildCitadelGate(g: THREE.Group, darkMat: THREE.Material): void {
    const gate = new THREE.Shape();
    gate.moveTo(-11, 0);
    gate.lineTo(-11, 16);
    gate.lineTo(-8, 22);
    gate.lineTo(-4.5, 17);
    gate.lineTo(0, 21.5);
    gate.lineTo(4.5, 17);
    gate.lineTo(8, 22);
    gate.lineTo(11, 16);
    gate.lineTo(11, 0);
    gate.lineTo(5.8, 0);
    gate.lineTo(5.8, 10.5);
    gate.quadraticCurveTo(5.2, 15.2, 0, 16.0);
    gate.quadraticCurveTo(-5.2, 15.2, -5.8, 10.5);
    gate.lineTo(-5.8, 0);
    gate.closePath();

    const geo = new THREE.ExtrudeGeometry(gate, {
      depth: 3.4,
      bevelEnabled: true,
      bevelThickness: 0.32,
      bevelSize: 0.28,
      bevelSegments: 2,
    });
    geo.translate(0, 0, -1.7);
    g.add(new THREE.Mesh(geo, darkMat));

    const runeMat = new THREE.MeshStandardMaterial({
      color: 0xff4b26,
      emissive: 0xff2b14,
      emissiveIntensity: 2.4,
      roughness: 0.25,
    });
    const crest = new THREE.Mesh(new THREE.TorusGeometry(2.2, 0.18, 8, 20), runeMat);
    crest.position.set(0, 17.8, 1.85);
    g.add(crest);
  }

  private buildKnightStatue(g: THREE.Group, stoneMat: THREE.Material): void {
    // Pedestal + sculpted armored torso + plumed helm + greatsword via Lathe & Extrude
    const pedPts = [
      new THREE.Vector2(1.4, 0),
      new THREE.Vector2(1.3, 1.1),
      new THREE.Vector2(1.05, 1.4),
      new THREE.Vector2(0.85, 2.2),
      new THREE.Vector2(1.08, 3.7),
      new THREE.Vector2(0.55, 4.4),
      new THREE.Vector2(0.42, 5.4),
      new THREE.Vector2(0.08, 6.0),
    ];
    g.add(new THREE.Mesh(new THREE.LatheGeometry(pedPts, 8), stoneMat));

    // Greatsword planted in front
    const bladeShape = new THREE.Shape();
    bladeShape.moveTo(-0.18, 0.8);
    bladeShape.lineTo(0.18, 0.8);
    bladeShape.lineTo(0.14, 3.9);
    bladeShape.lineTo(0.75, 3.9);
    bladeShape.lineTo(0.75, 4.18);
    bladeShape.lineTo(0.12, 4.18);
    bladeShape.lineTo(0.12, 4.85);
    bladeShape.lineTo(-0.12, 4.85);
    bladeShape.lineTo(-0.12, 4.18);
    bladeShape.lineTo(-0.75, 4.18);
    bladeShape.lineTo(-0.75, 3.9);
    bladeShape.lineTo(-0.14, 3.9);
    bladeShape.closePath();
    const swordGeo = new THREE.ExtrudeGeometry(bladeShape, { depth: 0.12, bevelEnabled: true, bevelSize: 0.03, bevelThickness: 0.03, bevelSegments: 1 });
    swordGeo.translate(0, 0, 0.92);
    g.add(new THREE.Mesh(swordGeo, stoneMat));
  }

  private buildFloatingRock(g: THREE.Group, darkMat: THREE.Material): void {
    // Flat walkable mesa top + jagged inverted craggy spire underneath
    const rockPts = [
      new THREE.Vector2(0.12, 0),
      new THREE.Vector2(2.4, 2.4),
      new THREE.Vector2(5.2, 4.4),
      new THREE.Vector2(7.0, 5.4),
      new THREE.Vector2(6.8, 5.85),
      new THREE.Vector2(0.01, 5.85),
    ];
    const geo = new THREE.LatheGeometry(rockPts, 10);
    const p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i);
      if (y < 5.65) {
        const x = p.getX(i);
        const z = p.getZ(i);
        const n = 1 + 0.18 * Math.sin(x * 0.9 + y) * Math.cos(z * 0.8);
        p.setXYZ(i, x * n, y, z * n);
      }
    }
    geo.computeVertexNormals();
    g.add(new THREE.Mesh(geo, darkMat));

    // Glowing magma veins underneath
    const veinMat = new THREE.MeshStandardMaterial({
      color: 0xff6229,
      emissive: 0xff3b12,
      emissiveIntensity: 2.0,
      roughness: 0.35,
    });
    const veinRing = new THREE.Mesh(new THREE.TorusGeometry(4.2, 0.16, 6, 14), veinMat);
    veinRing.rotation.x = Math.PI / 2;
    veinRing.position.y = 3.8;
    g.add(veinRing);
  }

  private buildSculptedFallbackFigure(g: THREE.Group, spec: AssetSpec, mat: THREE.Material): void {
    const pts = [
      new THREE.Vector2(0.35, 0),
      new THREE.Vector2(0.28, 0.55),
      new THREE.Vector2(0.42, 1.15),
      new THREE.Vector2(0.26, 1.48),
      new THREE.Vector2(0.22, 1.75),
      new THREE.Vector2(0.02, 1.9),
    ];
    const body = new THREE.Mesh(new THREE.LatheGeometry(pts, 10), mat);
    g.add(body);
    if (spec.category === 'weapon') {
      const bladeShape = new THREE.Shape();
      bladeShape.moveTo(-0.07, 0);
      bladeShape.lineTo(0.07, 0);
      bladeShape.lineTo(0.09, 1.1);
      bladeShape.lineTo(0, 1.35);
      bladeShape.lineTo(-0.09, 1.1);
      bladeShape.closePath();
      g.clear();
      g.add(new THREE.Mesh(new THREE.ExtrudeGeometry(bladeShape, { depth: 0.05, bevelEnabled: true, bevelSize: 0.02, bevelThickness: 0.02 }), mat));
    }
  }
}
