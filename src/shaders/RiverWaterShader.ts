import * as THREE from 'three';
import type { BakedTextures } from './TextureBaker';
import { ValleyMistUniforms } from './TerrainSplatShader';

/**
 * Photorealistic Flowing River GLSL Shader (NaN-proof, zero runtime FBM loops):
 * - Dual Sobel tangent-space normal maps scrolling at 1.0x and 2.3x along river flow UV
 * - Beer-Lambert depth absorption revealing refracted riverbed pebbles + animated caustics in clear shallows
 *   blending into deep reflective obsidian-teal channel
 * - Schlick Fresnel reflecting Physical Atmospheric Sky (zenith + horizon + sun corona)
 * - Crisp GGX sun specular shimmer + noise-broken shoreline/bridge-pier foam + Valley Height Mist
 * - Dimension Cleave V-shaped water-parting trough + [1] Glacial Sovereign frozen ice sheet
 */
export function createRiverWaterMaterial(textures: BakedTextures): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uWaterNormal: { value: textures.waterNormal },
      uFoamMask: { value: textures.foamMask },
      uNoiseTex: { value: textures.noise },
      uPebbleTex: { value: textures.pebbleAlbedo },
      uSunDir: { value: new THREE.Vector3(0.45, 0.72, 0.35).normalize() },
      uSunColor: { value: new THREE.Color(0xd8ecff) },
      uSkyColor: { value: new THREE.Color(0x7398b8) },
      uSkyTopColor: { value: new THREE.Color(0x1e3c66) },
      uRiverCutLine: { value: new THREE.Vector4(0, 0, 0, 0) },
      uRiverCutAmount: { value: 0.0 },
      uFreezeCenter: { value: new THREE.Vector3(-90, 0, 68) },
      uFreezeRadius: { value: 0.0 },
      uFreezeStrength: { value: 0.0 },
      uMistColor: ValleyMistUniforms.uMistColor,
      uMistDensity: ValleyMistUniforms.uMistDensity,
    },
    vertexShader: /* glsl */ `
      attribute float aDepth;
      uniform float uTime;
      uniform vec4 uRiverCutLine;
      uniform float uRiverCutAmount;

      varying vec2 vUv;
      varying float vDepth;
      varying vec3 vWorldPos;
      varying float vCutWall;

      void main() {
        vUv = uv;
        vDepth = aDepth;
        vec3 pos = position;
        vec4 wp = modelMatrix * vec4(pos, 1.0);

        wp.y += sin(wp.x * 0.45 + uTime * 2.4) * 0.04 + cos(wp.z * 0.55 - uTime * 1.9) * 0.032;

        vCutWall = 0.0;
        if (uRiverCutAmount > 0.001) {
          vec2 p1 = uRiverCutLine.xy;
          vec2 p2 = uRiverCutLine.zw;
          vec2 seg = p2 - p1;
          float lenSq = max(dot(seg, seg), 0.001);
          float t = clamp(dot(wp.xz - p1, seg) / lenSq, 0.0, 1.0);
          vec2 closest = p1 + seg * t;
          float d = length(wp.xz - closest);
          float trough = smoothstep(3.8, 0.0, d) * uRiverCutAmount;
          float wallD = (d - 3.6) * 0.65;
          float wall = exp(-(wallD * wallD)) * uRiverCutAmount;
          wp.y -= trough * 2.1;
          wp.y += wall * 1.35;
          vCutWall = clamp(trough + wall * 1.3, 0.0, 1.0);
        }

        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;

      uniform float uTime;
      uniform sampler2D uWaterNormal;
      uniform sampler2D uFoamMask;
      uniform sampler2D uNoiseTex;
      uniform sampler2D uPebbleTex;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform vec3 uSkyColor;
      uniform vec3 uSkyTopColor;
      uniform vec3 uFreezeCenter;
      uniform float uFreezeRadius;
      uniform float uFreezeStrength;
      uniform vec3 uMistColor;
      uniform float uMistDensity;

      varying vec2 vUv;
      varying float vDepth;
      varying vec3 vWorldPos;
      varying float vCutWall;

      void main() {
        // 1. Dual scrolling Sobel normal maps along flow UV
        vec2 uv1 = vUv * vec2(2.4, 18.0) + vec2(uTime * 0.03, -uTime * 0.36);
        vec2 uv2 = vUv * vec2(5.5, 41.4) + vec2(-uTime * 0.06, -uTime * 0.56);
        vec3 n1 = texture2D(uWaterNormal, uv1).xyz * 2.0 - 1.0;
        vec3 n2 = texture2D(uWaterNormal, uv2).xyz * 2.0 - 1.0;
        vec3 N = normalize(vec3((n1.x + n2.x) * 0.42, 1.0, (n1.y + n2.y) * 0.42) + vec3(0.00001));

        vec3 V = normalize(cameraPosition - vWorldPos + vec3(0.00001));
        vec3 L = normalize(uSunDir + vec3(0.00001));
        vec3 R = reflect(-V, N);

        // 2. Beer-Lambert Depth Absorption + Refracted Riverbed Pebbles & Caustics in Shallows
        float depth = max(vDepth, 0.0);
        float shallowMask = exp(-depth * 1.55);
        vec3 bedPebbles = texture2D(uPebbleTex, vWorldPos.xz * 0.25 + N.xz * 0.14).rgb * vec3(0.55, 0.62, 0.56);
        float c1 = texture2D(uNoiseTex, vWorldPos.xz * 0.24 + vec2(uTime * 0.08, -uTime * 0.15)).r;
        float c2 = texture2D(uNoiseTex, vWorldPos.xz * 0.38 - vec2(uTime * 0.11, uTime * 0.09)).g;
        float caustic = pow(max(c1 * c2 * 2.4, 0.0001), 2.3) * smoothstep(1.35, 0.08, depth);
        vec3 shallowCol = mix(vec3(0.14, 0.38, 0.36), bedPebbles + vec3(0.32, 0.48, 0.42) * caustic, 0.65);
        vec3 deepCol = vec3(0.02, 0.075, 0.12);
        vec3 waterBody = mix(deepCol, shallowCol, shallowMask);

        // 3. Schlick Fresnel reflecting Physical Sky Dome (horizon <-> zenith + sun reflection)
        float NdotV = max(dot(N, V), 0.0);
        float fresnel = 0.02 + 0.98 * pow(max(1.0 - NdotV, 0.0001), 5.0);
        vec3 skyRefl = mix(uSkyColor, uSkyTopColor, pow(max(clamp(R.y, 0.0, 1.0), 0.0001), 0.65));
        vec3 col = mix(waterBody, skyRefl * 1.15, clamp(fresnel * 0.88, 0.0, 0.94));

        // 4. Crisp GGX Specular Sun Glints
        vec3 H = normalize(L + V + vec3(0.00001));
        float NdotH = max(dot(N, H), 0.0);
        float specSharp = pow(max(NdotH, 0.0001), 160.0) * 2.6;
        float specBroad = pow(max(NdotH, 0.0001), 28.0) * 0.35;
        col += uSunColor * (specSharp + specBroad);

        // 5. Organic Shoreline, Bridge-Pier & Cleave Foam
        float foamNoise = texture2D(uFoamMask, vWorldPos.xz * 0.2 + vec2(0.0, -uTime * 0.22)).r;
        float bankFoam = smoothstep(0.54, 0.05, depth) * smoothstep(0.3, 0.72, foamNoise);
        // Subtle turbulence foam around Gothic Bridge piers at (-62, 68)
        float pierD = min(length(vWorldPos.xz - vec2(-68.0, 68.5)), length(vWorldPos.xz - vec2(-56.0, 67.5)));
        float pierFoam = smoothstep(2.4, 0.5, pierD) * foamNoise;
        float totalFoam = clamp(bankFoam + pierFoam + vCutWall * (0.65 + 0.35 * foamNoise), 0.0, 1.0);
        col = mix(col, vec3(0.92, 0.96, 1.0), totalFoam * 0.88);

        // 6. Frozen Glacial Sheet Overlay ([1] Glacial Sovereign)
        if (uFreezeStrength > 0.001 && uFreezeRadius > 0.1) {
          float fDist = length(vWorldPos.xz - uFreezeCenter.xz);
          float iceEdge = smoothstep(uFreezeRadius + 1.2, uFreezeRadius - 1.5, fDist) * uFreezeStrength;
          vec3 iceCol = vec3(0.68, 0.9, 1.0) + vec3(0.25, 0.38, 0.45) * fresnel;
          col = mix(col, iceCol, iceEdge * 0.92);
        }

        // 7. Subtle River Gorge Valley Mist
        float camDist = length(cameraPosition - vWorldPos);
        float mist = clamp(smoothstep(22.0, 130.0, camDist) * uMistDensity * 0.85, 0.0, 0.62);
        col = mix(col, uMistColor, mist);

        float alpha = smoothstep(0.02, 0.18, depth);
        alpha = clamp(max(alpha, totalFoam * 0.92), 0.0, 0.96);

        gl_FragColor = vec4(max(col, vec3(0.0)), alpha);
      }
    `,
  });
}
