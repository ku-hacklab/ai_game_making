import * as THREE from 'three';
import { RIVER_CONTROL_POINTS, WATERFALL_POS, WATER_Y } from './WorldMapConfig';
import type { TerrainSystem } from './TerrainSystem';
import type { BakedTextures } from '../shaders/TextureBaker';
import { createRiverWaterMaterial } from '../shaders/RiverWaterShader';

/**
 * Winding Photorealistic River & Waterfall System:
 * - Subdivided ribbon mesh following Zone 1 spline with precomputed per-vertex aDepth
 * - Animated Waterfall sheet at (-155, 82) descending 22m -> 0m with misty base spray
 * - Dimension Cleave water-parting trough (1.8s) + [1] Ice surface freezing sheet
 */
export class RiverWater {
  readonly group = new THREE.Group();
  readonly waterMesh: THREE.Mesh;
  readonly material: THREE.ShaderMaterial;
  private readonly waterfallMesh: THREE.Mesh;
  private readonly waterfallMat: THREE.ShaderMaterial;

  private cutTimer = 0;
  private freezeTimer = 0;

  constructor(scene: THREE.Scene, terrain: TerrainSystem, textures: BakedTextures) {
    const curve = new THREE.CatmullRomCurve3(
      RIVER_CONTROL_POINTS.map((p) => new THREE.Vector3(p.x, WATER_Y, p.y)),
    );

    const lenSegs = 96;
    const widSegs = 12;
    const halfWidth = 10.5;
    const verts: number[] = [];
    const uvs: number[] = [];
    const depths: number[] = [];
    const indices: number[] = [];

    const pt = new THREE.Vector3();
    const prevPt = new THREE.Vector3();
    const tan = new THREE.Vector3();
    const side = new THREE.Vector3();
    let arcLen = 0;

    for (let i = 0; i <= lenSegs; i++) {
      const t = i / lenSegs;
      curve.getPoint(t, pt);
      if (i > 0) arcLen += pt.distanceTo(prevPt);
      prevPt.copy(pt);
      curve.getTangent(t, tan);
      side.set(-tan.z, 0, tan.x).normalize();

      const vCoord = arcLen / 12.0; // Smooth world arc-length UVs (1 tile = 12 meters)
      for (let j = 0; j <= widSegs; j++) {
        const u = j / widSegs;
        const offset = (u - 0.5) * 2 * halfWidth;
        const wx = pt.x + side.x * offset;
        const wz = pt.z + side.z * offset;
        const bedY = terrain.computeBaseHeight(wx, wz);
        const depth = Math.max(0, WATER_Y - bedY);

        verts.push(wx, WATER_Y, wz);
        uvs.push(u, vCoord);
        depths.push(depth);
      }
    }

    const row = widSegs + 1;
    for (let i = 0; i < lenSegs; i++) {
      for (let j = 0; j < widSegs; j++) {
        const a = i * row + j;
        const b = a + 1;
        const c = a + row;
        const d = c + 1;
        indices.push(a, c, b, b, c, d);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setAttribute('aDepth', new THREE.Float32BufferAttribute(depths, 1));
    geo.setIndex(indices);
    geo.computeVertexNormals();

    this.material = createRiverWaterMaterial(textures);
    this.waterMesh = new THREE.Mesh(geo, this.material);
    this.waterMesh.renderOrder = 2;
    this.group.add(this.waterMesh);

    // Waterfall cascading sheet (22m -> 0m)
    const wfGeo = new THREE.PlaneGeometry(11, 23, 8, 18);
    // Curve waterfall forward gracefully as it falls
    const wfPos = wfGeo.attributes.position;
    for (let i = 0; i < wfPos.count; i++) {
      const y = wfPos.getY(i);
      const frac = 1 - (y + 11.5) / 23;
      wfPos.setZ(i, Math.pow(frac, 1.8) * 3.8);
    }
    wfGeo.computeVertexNormals();

    this.waterfallMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: {
        uTime: { value: 0 },
        uFoamMask: { value: textures.foamMask },
      },
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        precision highp float;
        uniform float uTime;
        uniform sampler2D uFoamMask;
        varying vec2 vUv;
        void main() {
          // Long vertical ribbons (stretched in y) falling fast, broken into translucent sheets
          float f1 = texture2D(uFoamMask, vec2(vUv.x * 3.2, vUv.y * 0.9 + uTime * 1.25)).r;
          float f2 = texture2D(uFoamMask, vec2(vUv.x * 6.5 + 0.3, vUv.y * 1.6 + uTime * 1.9)).r;
          float streak = smoothstep(0.38, 0.88, f1 * 0.62 + f2 * 0.48);
          float edgeNoise = texture2D(uFoamMask, vec2(vUv.y * 2.0 + uTime * 0.6, 0.37)).r * 0.08;
          float edgeFade = smoothstep(0.0 + edgeNoise, 0.2, vUv.x) * smoothstep(1.0 - edgeNoise, 0.8, vUv.x);
          float lipFade = smoothstep(1.0, 0.95, vUv.y);
          float splashBottom = smoothstep(0.28, 0.0, vUv.y);
          vec3 body = vec3(0.09, 0.24, 0.30);
          vec3 col = mix(body, vec3(0.9, 0.95, 1.0), clamp(streak * 0.9 + splashBottom * 0.65, 0.0, 1.0));
          float alpha = clamp((0.22 + streak * 0.62 + splashBottom * 0.4) * edgeFade * lipFade, 0.0, 0.9);
          gl_FragColor = vec4(col, alpha);
        }
      `,
    });

    this.waterfallMesh = new THREE.Mesh(wfGeo, this.waterfallMat);
    this.waterfallMesh.position.set(WATERFALL_POS.x, 11.2, WATERFALL_POS.z);
    this.waterfallMesh.rotation.y = Math.PI * 0.42;
    this.group.add(this.waterfallMesh);

    scene.add(this.group);
  }

  /** Parts the river shader into a V-shaped trough with twin foam/mist walls for 1.8s when Dimension Cleave slices it! */
  partRiver(x1: number, z1: number, x2: number, z2: number): void {
    (this.material.uniforms.uRiverCutLine.value as THREE.Vector4).set(x1, z1, x2, z2);
    this.cutTimer = 1.8;
  }

  /** Freezes a section of the river surface into gleaming walkable/sliceable ice when [1] Glacial Sovereign hits! */
  freezeSurface(center: THREE.Vector3, radius: number): void {
    (this.material.uniforms.uFreezeCenter.value as THREE.Vector3).copy(center);
    this.material.uniforms.uFreezeRadius.value = radius;
    this.freezeTimer = 10.0;
  }

  update(
    dt: number,
    elapsed: number,
    sunDir: THREE.Vector3,
    sunCol: THREE.Color,
    skyHorizonCol: THREE.Color,
    skyTopCol?: THREE.Color,
  ): void {
    this.material.uniforms.uTime.value = elapsed;
    this.waterfallMat.uniforms.uTime.value = elapsed;
    (this.material.uniforms.uSunDir.value as THREE.Vector3).copy(sunDir).normalize();
    (this.material.uniforms.uSunColor.value as THREE.Color).copy(sunCol);
    (this.material.uniforms.uSkyColor.value as THREE.Color).copy(skyHorizonCol);
    if (skyTopCol) {
      (this.material.uniforms.uSkyTopColor.value as THREE.Color).copy(skyTopCol);
    }

    if (this.cutTimer > 0) {
      this.cutTimer = Math.max(0, this.cutTimer - dt);
      const t = this.cutTimer / 1.8;
      this.material.uniforms.uRiverCutAmount.value = Math.sin(t * Math.PI);
    } else {
      this.material.uniforms.uRiverCutAmount.value = 0;
    }

    if (this.freezeTimer > 0) {
      this.freezeTimer = Math.max(0, this.freezeTimer - dt);
      this.material.uniforms.uFreezeStrength.value = Math.min(1, this.freezeTimer * 0.5);
    } else {
      this.material.uniforms.uFreezeStrength.value = 0;
    }
  }
}
