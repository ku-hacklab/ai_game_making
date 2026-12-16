import * as THREE from 'three';
import type { BakedTextures } from './TextureBaker';
import { WorldMorphUniforms } from './WorldMorphInjector';

/** Shared valley mist uniforms updated smoothly by AtmosphereSystem per biome. */
export const ValleyMistUniforms = {
  uMistColor: { value: new THREE.Color(0xd7c9b8) },
  uMistHeight: { value: 6.5 },
  uMistDensity: { value: 0.42 },
};

/**
 * AAA Anti-Tiling Multi-Layer PBR Terrain Splat Shader (NaN-proof, zero runtime FBM loops):
 * - 512x512 pre-baked Grass, Stratified Dark Cliff Rock, Worn Medieval Cobblestone, Wet River Pebbles
 * - Dual-scale Macro (0.23x) + Micro (1.0x) anti-tiling blending + world-space tint noise (ZERO visible grid!)
 * - Triplanar-style steep cliff rock auto-blending (worldNormal.y < 0.72)
 * - Darkened, glossy low-roughness wet shoreline & riverbed (worldPos.y < waterY + 1.1m)
 * - World-height valley mist pooling softly in river gorge & forest floor
 * - Full Three.js PCFSoftShadowMap receiving + sun normal-map specular response + uRebirthMorph
 */
export function createTerrainSplatMaterial(textures: BakedTextures): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.88,
    metalness: 0.04,
    normalMap: textures.cobbleNormal,
    normalScale: new THREE.Vector2(0.85, 0.85),
    envMapIntensity: 0.9,
  });

  mat.customProgramCacheKey = () => 'terrain_splat_aaa_v3';
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uNoiseTex = { value: textures.noise };
    shader.uniforms.uGrassTex = { value: textures.grassAlbedo };
    shader.uniforms.uRockTex = { value: textures.rockAlbedo };
    shader.uniforms.uCobbleTex = { value: textures.cobbleAlbedo };
    shader.uniforms.uPebbleTex = { value: textures.pebbleAlbedo };
    shader.uniforms.uGrassNorm = { value: textures.grassNormal };
    shader.uniforms.uRockNorm = { value: textures.rockNormal };
    shader.uniforms.uCobbleNorm = { value: textures.cobbleNormal };
    shader.uniforms.uPebbleNorm = { value: textures.pebbleNormal };
    shader.uniforms.uRebirthMorph = WorldMorphUniforms.uRebirthMorph;
    shader.uniforms.uRebirthOrigin = WorldMorphUniforms.uRebirthOrigin;
    shader.uniforms.uRebirthRadius = WorldMorphUniforms.uRebirthRadius;
    shader.uniforms.uTime = WorldMorphUniforms.uTime;
    shader.uniforms.uMistColor = ValleyMistUniforms.uMistColor;
    shader.uniforms.uMistHeight = ValleyMistUniforms.uMistHeight;
    shader.uniforms.uMistDensity = ValleyMistUniforms.uMistDensity;

    shader.vertexShader = shader.vertexShader.replace(
      '#include <common>',
      `#include <common>
      attribute vec4 aBiomeWeights;
      attribute vec3 aSurfaceInfo;
      varying vec4 vBiomeW;
      varying vec3 vSurfaceInfo;
      varying vec3 vWorldPos;
      varying vec3 vWorldNorm;`,
    );

    shader.vertexShader = shader.vertexShader.replace(
      '#include <worldpos_vertex>',
      `#include <worldpos_vertex>
      vBiomeW = aBiomeWeights;
      vSurfaceInfo = aSurfaceInfo;
      vec4 wpT = modelMatrix * vec4(transformed, 1.0);
      vWorldPos = wpT.xyz;
      vWorldNorm = normalize(mat3(modelMatrix) * objectNormal + vec3(0.00001));`,
    );

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <common>',
      `#include <common>
      uniform sampler2D uNoiseTex;
      uniform sampler2D uGrassTex;
      uniform sampler2D uRockTex;
      uniform sampler2D uCobbleTex;
      uniform sampler2D uPebbleTex;
      uniform sampler2D uGrassNorm;
      uniform sampler2D uRockNorm;
      uniform sampler2D uCobbleNorm;
      uniform sampler2D uPebbleNorm;
      uniform float uRebirthMorph;
      uniform vec3 uRebirthOrigin;
      uniform float uRebirthRadius;
      uniform float uTime;
      uniform vec3 uMistColor;
      uniform float uMistHeight;
      uniform float uMistDensity;
      varying vec4 vBiomeW;
      varying vec3 vSurfaceInfo;
      varying vec3 vWorldPos;
      varying vec3 vWorldNorm;

      vec3 sampleDual(sampler2D tex, vec2 worldXZ, float detailScale) {
        vec3 micro = texture2D(tex, worldXZ * detailScale).rgb;
        vec3 macro = texture2D(tex, worldXZ * (detailScale * 0.23) + vec2(0.37, 0.61)).rgb;
        return mix(micro, macro, 0.36);
      }

      vec3 sampleTriplanarRock(sampler2D tex, vec3 wp, vec3 wn) {
        vec3 blend = abs(wn);
        blend = max(blend - 0.2, vec3(0.0001));
        blend /= max(blend.x + blend.y + blend.z, 0.0001);
        vec3 cx = texture2D(tex, wp.zy * 0.14).rgb;
        vec3 cy = texture2D(tex, wp.xz * 0.14).rgb;
        vec3 cz = texture2D(tex, wp.xy * 0.14).rgb;
        return cx * blend.x + cy * blend.y + cz * blend.z;
      }`,
    );

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <color_fragment>',
      `#include <color_fragment>
      vec3 nSample = texture2D(uNoiseTex, vWorldPos.xz * 0.012).rgb;
      float nMacro = nSample.r;
      float nDetail = texture2D(uNoiseTex, vWorldPos.xz * 0.065).g;
      float tintVar = 0.84 + nMacro * 0.32;

      // Dual-scale anti-tiling PBR albedo samples
      vec3 grassCol = sampleDual(uGrassTex, vWorldPos.xz, 0.16);
      vec3 rockCol = sampleTriplanarRock(uRockTex, vWorldPos, vWorldNorm);
      vec3 cobbleCol = sampleDual(uCobbleTex, vWorldPos.xz, 0.22);
      vec3 pebbleCol = sampleDual(uPebbleTex, vWorldPos.xz, 0.24);

      // Local rebirth morph with expanding spherical rebirth wave
      float localMorph = uRebirthMorph;
      if (uRebirthRadius >= 0.0) {
        float distWave = length(vWorldPos - uRebirthOrigin);
        localMorph *= smoothstep(uRebirthRadius - 12.0, uRebirthRadius + 6.0, distWave);
      }

      // Biome 0: Rich Sunlit Meadow Grass <-> Charred Village Ash
      vec3 villageLush = grassCol * mix(vec3(0.95, 1.06, 0.82), vec3(1.12, 1.02, 0.72), smoothstep(0.35, 0.8, nMacro));
      vec3 villageAsh = mix(vec3(0.14, 0.11, 0.10), rockCol * vec3(0.42, 0.34, 0.30), nDetail);
      vec3 colVillage = mix(villageLush, villageAsh, clamp(localMorph, 0.0, 1.0));

      // Biome 1: Crisp Wind-Swept Snow (directional drift streaks) + Exposed Glacial Slate
      float drift = texture2D(uNoiseTex, vec2(vWorldPos.x * 0.022 + vWorldPos.z * 0.008, vWorldPos.z * 0.05)).b;
      vec3 snowBase = mix(vec3(0.66, 0.75, 0.87), vec3(0.93, 0.96, 1.0), smoothstep(0.28, 0.78, nMacro * 0.7 + drift * 0.5));
      vec3 colFrost = mix(snowBase, rockCol * vec3(0.75, 0.85, 0.95), smoothstep(0.6, 0.95, nDetail) * 0.32);

      // Biome 2: Deep Mossy Ancient Forest Floor & Twilight Violet Undergrowth
      vec3 mossFloor = grassCol * mix(vec3(0.30, 0.46, 0.30), vec3(0.40, 0.30, 0.52), smoothstep(0.35, 0.78, nMacro));
      vec3 leafLitter = pebbleCol * vec3(0.36, 0.28, 0.24);
      vec3 colCursed = mix(mossFloor, leafLitter, smoothstep(0.55, 0.85, nDetail) * 0.55);

      // Biome 3: Volcanic Obsidian Ash & Basalt
      vec3 ashDust = mix(vec3(0.16, 0.14, 0.14), vec3(0.28, 0.25, 0.24), nDetail);
      vec3 colVolcanic = mix(rockCol * mix(vec3(0.30, 0.24, 0.23), vec3(0.46, 0.28, 0.21), nDetail), ashDust, smoothstep(0.35, 0.7, nMacro) * 0.6);

      vec4 bw = vBiomeW / max(vBiomeW.x + vBiomeW.y + vBiomeW.z + vBiomeW.w, 0.0001);
      vec3 biomeCol = colVillage * bw.x + colFrost * bw.y + colCursed * bw.z + colVolcanic * bw.w;
      biomeCol *= tintVar;

      // Automatic Triplanar Stratified Dark Cliff Rock on steep slopes (worldNormal.y < 0.72) + snow crevices
      float cliffMask = smoothstep(0.76, 0.52, vWorldNorm.y);
      vec3 darkCliff = rockCol * mix(vec3(0.56, 0.55, 0.58), vec3(0.42, 0.34, 0.32), bw.w);
      float snowCrevice = smoothstep(12.0, 32.0, vWorldPos.y) * smoothstep(0.35, 0.78, vWorldNorm.y) * smoothstep(0.42, 0.78, nDetail) * (1.0 - bw.w * 0.85);
      darkCliff = mix(darkCliff, vec3(0.86, 0.91, 0.96), snowCrevice * 0.65);
      biomeCol = mix(biomeCol, darkCliff, cliffMask);

      // Worn Medieval Cobblestone Road with noisy feathered edges (ZERO harsh rectangular seams!)
      float roadNoiseFeather = (nDetail - 0.5) * 0.42 + (nMacro - 0.5) * 0.22;
      float roadMask = smoothstep(0.16, 0.82, vSurfaceInfo.x + roadNoiseFeather) * (1.0 - cliffMask * 0.88);
      biomeCol = mix(biomeCol, cobbleCol * vec3(1.02, 0.97, 0.90), clamp(roadMask, 0.0, 1.0) * 0.90);

      // Wet Shoreline & Riverbed Pebbles (worldPos.y < waterY + 1.1m)
      float wetShore = smoothstep(1.25, -0.15, vWorldPos.y) * clamp(vSurfaceInfo.z + 0.35, 0.0, 1.0);
      vec3 wetPebbles = pebbleCol * vec3(0.54, 0.52, 0.48); // Darkened wet albedo
      biomeCol = mix(biomeCol, wetPebbles, clamp(wetShore, 0.0, 1.0));

      // Dimension Cleave scorched ravine gash
      float gash = clamp(vSurfaceInfo.y, 0.0, 1.0);
      biomeCol = mix(biomeCol, vec3(0.05, 0.04, 0.06), gash * 0.92);

      diffuseColor.rgb *= max(biomeCol, vec3(0.01));`,
    );

    // Wet shoreline specular roughness drop (physically glossy wet mud & pebbles!)
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <roughnessmap_fragment>',
      `#include <roughnessmap_fragment>
      float wetRoughMask = smoothstep(0.9, -0.1, vWorldPos.y) * clamp(vSurfaceInfo.z + 0.3, 0.0, 1.0);
      float roadRoughMask = clamp(vSurfaceInfo.x, 0.0, 1.0);
      vec4 bwR = vBiomeW / max(vBiomeW.x + vBiomeW.y + vBiomeW.z + vBiomeW.w, 0.0001);
      roughnessFactor = mix(roughnessFactor, 0.6, bwR.y * (1.0 - smoothstep(0.76, 0.52, vWorldNorm.y)));
      roughnessFactor = mix(roughnessFactor, 0.72, roadRoughMask * 0.6);
      roughnessFactor = mix(roughnessFactor, 0.18, clamp(wetRoughMask, 0.0, 1.0));`,
    );

    // Multi-layer world-space normal perturbation for crisp grass/cobble/cliff relief
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <normal_fragment_maps>',
      `vec3 gN = texture2D(uGrassNorm, vWorldPos.xz * 0.16).xyz * 2.0 - 1.0;
      vec3 cN = texture2D(uCobbleNorm, vWorldPos.xz * 0.22).xyz * 2.0 - 1.0;
      vec3 rN = texture2D(uRockNorm, vWorldPos.xz * 0.14).xyz * 2.0 - 1.0;
      vec3 pN = texture2D(uPebbleNorm, vWorldPos.xz * 0.24).xyz * 2.0 - 1.0;
      float cliffN = smoothstep(0.78, 0.56, vWorldNorm.y);
      float wetN = smoothstep(1.2, -0.1, vWorldPos.y) * clamp(vSurfaceInfo.z + 0.3, 0.0, 1.0);
      vec3 blendN = mix(gN, cN, clamp(vSurfaceInfo.x, 0.0, 1.0));
      blendN = mix(blendN, rN, cliffN);
      blendN = mix(blendN, pN, wetN);
      vec3 mapN = normalize(vec3(blendN.xy * 0.75, max(blendN.z, 0.2)) + vec3(0.00001));
      // World-space detail tilt converted into view space (normal is view-space here)
      normal = normalize(normal + (viewMatrix * vec4(mapN.x, 0.0, mapN.y, 0.0)).xyz * (0.42 + cliffN * 0.35) + vec3(0.00001));`,
    );

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <emissivemap_fragment>',
      `#include <emissivemap_fragment>
      vec4 bwE = vBiomeW / max(vBiomeW.x + vBiomeW.y + vBiomeW.z + vBiomeW.w, 0.0001);
      float flatE = smoothstep(0.62, 0.85, vWorldNorm.y);
      // Glowing magma fissures (Zone 3): ridged noise threshold -> thin branching cracks, slow heat pulse
      float rn = texture2D(uNoiseTex, vWorldPos.xz * 0.021).r;
      float rn2 = texture2D(uNoiseTex, vWorldPos.xz * 0.047 + vec2(0.31, 0.72)).g;
      float ridgeC = 1.0 - abs(rn * 2.0 - 1.0);
      float ridgeC2 = 1.0 - abs(rn2 * 2.0 - 1.0);
      float crack = smoothstep(0.982, 0.997, ridgeC) * smoothstep(0.25, 0.6, rn2) + smoothstep(0.988, 0.998, ridgeC2) * 0.35;
      crack *= (1.0 - clamp(roadMask, 0.0, 1.0));
      float heat = 0.75 + 0.25 * sin(uTime * 1.3 + vWorldPos.x * 0.07 + vWorldPos.z * 0.05);
      float spireNear = 1.0 - smoothstep(70.0, 105.0, length(vWorldPos.xz - vec2(60.0, -115.0)));
      totalEmissiveRadiance += vec3(1.5, 0.38, 0.07) * crack * heat * flatE * smoothstep(0.7, 0.95, bwE.w) * spireNear;
      // Snow sparkle (Zone 1): sparse view-dependent glints
      vec3 vdir = normalize(cameraPosition - vWorldPos);
      float glint = texture2D(uNoiseTex, vWorldPos.xz * 1.9 + vdir.xz * 0.35).g * texture2D(uNoiseTex, vWorldPos.zx * 2.3 - vdir.xz * 0.27).b;
      totalEmissiveRadiance += vec3(0.85, 0.92, 1.0) * smoothstep(0.7, 0.78, glint) * bwE.y * flatE * smoothstep(40.0, 6.0, length(cameraPosition - vWorldPos)) * 0.8;
      float gashE = clamp(vSurfaceInfo.y, 0.0, 1.0);
      float pulseE = 0.7 + 0.3 * sin(uTime * 4.5 + vWorldPos.x * 0.9);
      totalEmissiveRadiance += mix(vec3(0.18, 0.85, 1.15), vec3(1.25, 0.38, 0.08), pulseE * 0.5) * gashE * 1.45;
      if (uRebirthRadius >= 0.0) {
        float distWE = length(vWorldPos - uRebirthOrigin);
        float ringD = (distWE - uRebirthRadius) * 0.14;
        float ring = exp(-(ringD * ringD));
        totalEmissiveRadiance += mix(vec3(0.25, 0.9, 1.3), vec3(1.4, 0.98, 0.35), 0.5) * ring * 2.1;
      }`,
    );

    // Subtle World-Height Valley Mist pooling softly in river gorge & forest floor, clearing on high peaks!
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <fog_fragment>',
      `#include <fog_fragment>
      float camDistM = length(cameraPosition - vWorldPos);
      float heightMask = smoothstep(uMistHeight + 7.0, uMistHeight - 5.5, vWorldPos.y);
      float distMask = smoothstep(18.0, 125.0, camDistM);
      float valleyMist = clamp(heightMask * distMask * uMistDensity, 0.0, 0.65);
      gl_FragColor.rgb = mix(gl_FragColor.rgb, uMistColor, valleyMist);`,
    );
  };

  return mat;
}
