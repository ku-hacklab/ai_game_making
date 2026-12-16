import * as THREE from 'three';

/** Shared global uniforms injected into world materials via onBeforeCompile. */
export const WorldMorphUniforms = {
  uRebirthMorph: { value: 0.0 }, // 0.0 Golden Paradise <-> 1.0 Charred Ashes
  uRebirthOrigin: { value: new THREE.Vector3(65, 92, -135) },
  uRebirthRadius: { value: -10.0 }, // < 0 means disabled; >= 0 sweeps 0.0 paradise behind the spherical wavefront
  uTime: { value: 0.0 },
  uPlayerPos: { value: new THREE.Vector3(0, 4, 140) },
  uPlayerVel: { value: new THREE.Vector3(0, 0, 0) },
};

export interface MorphInjectOptions {
  enableWindWake?: boolean;
  windStrength?: number;
  charEmberGlow?: number;
}

/**
 * Injects uRebirthMorph (0.0 Golden Paradise <-> 1.0 Charred Ashes) + optional GPU foliage wind-wake
 * into any MeshStandardMaterial / MeshPhysicalMaterial without breaking Three.js PBR lighting or shadows.
 */
export function injectWorldMorph(
  material: THREE.Material,
  options: MorphInjectOptions = {},
): void {
  if (!(material instanceof THREE.MeshStandardMaterial)) return;
  const userData = material.userData as Record<string, unknown>;
  if (userData.__worldMorphInjected) return;
  userData.__worldMorphInjected = true;

  const enableWind = options.enableWindWake === true;
  const windStrength = options.windStrength ?? 0.38;
  const charEmber = options.charEmberGlow ?? 0.22;

  const prevCompile = material.onBeforeCompile;
  material.customProgramCacheKey = () =>
    `worldMorph_${enableWind ? 'w1' : 'w0'}_${Math.round(charEmber * 100)}`;

  material.onBeforeCompile = (shader, renderer) => {
    if (prevCompile) prevCompile(shader, renderer);

    shader.uniforms.uRebirthMorph = WorldMorphUniforms.uRebirthMorph;
    shader.uniforms.uRebirthOrigin = WorldMorphUniforms.uRebirthOrigin;
    shader.uniforms.uRebirthRadius = WorldMorphUniforms.uRebirthRadius;
    shader.uniforms.uTime = WorldMorphUniforms.uTime;
    shader.uniforms.uPlayerPos = WorldMorphUniforms.uPlayerPos;
    shader.uniforms.uPlayerVel = WorldMorphUniforms.uPlayerVel;

    shader.vertexShader = shader.vertexShader.replace(
      '#include <common>',
      `#include <common>
      uniform float uTime;
      uniform vec3 uPlayerPos;
      uniform vec3 uPlayerVel;
      varying vec3 vMorphWorldPos;`,
    );

    if (enableWind) {
      shader.vertexShader = shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vec4 morphWp0 = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          morphWp0 = instanceMatrix * morphWp0;
        #endif
        morphWp0 = modelMatrix * morphWp0;
        float hMask = clamp(position.y * 0.22, 0.0, 1.0);
        float sway = sin(uTime * 1.9 + morphWp0.x * 0.35 + morphWp0.z * 0.27) * ${windStrength.toFixed(3)} * hMask;
        transformed.x += sway;
        transformed.z += cos(uTime * 1.45 + morphWp0.z * 0.4) * ${(windStrength * 0.65).toFixed(3)} * hMask;
        vec3 fromPlayer = morphWp0.xyz - uPlayerPos;
        float pDist = length(fromPlayer.xz);
        float wake = smoothstep(8.5, 0.5, pDist) * smoothstep(9.0, 0.0, abs(fromPlayer.y));
        float spd = clamp(length(uPlayerVel) * 0.14, 0.0, 1.8);
        vec2 pushDir = normalize(fromPlayer.xz + vec2(0.0001));
        transformed.x += pushDir.x * wake * (0.45 + spd) * hMask;
        transformed.z += pushDir.y * wake * (0.45 + spd) * hMask;`,
      );
    }

    shader.vertexShader = shader.vertexShader.replace(
      '#include <worldpos_vertex>',
      `#include <worldpos_vertex>
      vec4 wmPos = vec4(transformed, 1.0);
      #ifdef USE_INSTANCING
        wmPos = instanceMatrix * wmPos;
      #endif
      wmPos = modelMatrix * wmPos;
      vMorphWorldPos = wmPos.xyz;`,
    );

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <common>',
      `#include <common>
      uniform float uRebirthMorph;
      uniform vec3 uRebirthOrigin;
      uniform float uRebirthRadius;
      uniform float uTime;
      varying vec3 vMorphWorldPos;`,
    );

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <color_fragment>',
      `#include <color_fragment>
      float localMorph = uRebirthMorph;
      float waveBand = 0.0;
      if (uRebirthRadius >= 0.0) {
        float distFromWave = length(vMorphWorldPos - uRebirthOrigin);
        float restoredMask = smoothstep(uRebirthRadius - 12.0, uRebirthRadius + 6.0, distFromWave);
        localMorph = uRebirthMorph * restoredMask;
        float wbD = (distFromWave - uRebirthRadius) * 0.16;
        waveBand = exp(-(wbD * wbD));
      }
      float luma = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
      vec3 charred = mix(vec3(luma * 0.42, luma * 0.36, luma * 0.34), vec3(0.11, 0.08, 0.08), 0.52);
      diffuseColor.rgb = mix(diffuseColor.rgb, charred, clamp(localMorph, 0.0, 1.0));`,
    );

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <emissivemap_fragment>',
      `#include <emissivemap_fragment>
      float localMorphE = uRebirthMorph;
      float waveGlowE = 0.0;
      if (uRebirthRadius >= 0.0) {
        float distFromWaveE = length(vMorphWorldPos - uRebirthOrigin);
        float restoredMaskE = smoothstep(uRebirthRadius - 12.0, uRebirthRadius + 6.0, distFromWaveE);
        localMorphE = uRebirthMorph * restoredMaskE;
        float wgD = (distFromWaveE - uRebirthRadius) * 0.14;
        waveGlowE = exp(-(wgD * wgD));
      }
      float emberPulse = 0.5 + 0.5 * sin(uTime * 3.1 + vMorphWorldPos.x * 1.4 + vMorphWorldPos.z * 1.1);
      float emberCrack = smoothstep(0.68, 0.96, sin(vMorphWorldPos.x * 2.1) * cos(vMorphWorldPos.z * 2.3) * 0.5 + 0.5);
      totalEmissiveRadiance += vec3(1.15, 0.32, 0.06) * emberCrack * emberPulse * localMorphE * ${charEmber.toFixed(3)};
      totalEmissiveRadiance += mix(vec3(0.25, 0.88, 1.25), vec3(1.35, 0.96, 0.35), 0.5) * waveGlowE * 1.8;`,
    );
  };
  material.needsUpdate = true;
}
