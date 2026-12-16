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

        // Subtle organic surface undulation (zero high-frequency stripe banding)
        wp.y += sin(wp.x * 0.18 + wp.z * 0.14 + uTime * 1.45) * 0.025 + cos(wp.z * 0.22 - uTime * 1.1) * 0.018;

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
        // 1. Smooth dual-scrolling baked tileable Sobel normal ripples along arc-length UVs (ZERO zebra stripes)
        vec2 uv1 = vUv * vec2(1.8, 1.0) + vec2(uTime * 0.02, -uTime * 0.22);
        vec2 uv2 = vUv * vec2(3.4, 2.1) + vec2(-uTime * 0.035, -uTime * 0.34);
        vec3 n1 = texture2D(uWaterNormal, uv1).xyz * 2.0 - 1.0;
        vec3 n2 = texture2D(uWaterNormal, uv2).xyz * 2.0 - 1.0;
        vec3 N = normalize(vec3((n1.x + n2.x) * 0.36, 1.0, (n1.y + n2.y) * 0.36) + vec3(0.00001));

        vec3 V = normalize(cameraPosition - vWorldPos + vec3(0.00001));
        vec3 L = normalize(uSunDir + vec3(0.00001));
        vec3 R = reflect(-V, N);

        // 2. Dark Reflective Glacial Teal-Obsidian (#0b2633 deep -> translucent #245566 shallows) + subtle caustics
        float depth = max(vDepth, 0.0);
        float shallowMask = exp(-depth * 1.35);
        vec3 bedPebbles = texture2D(uPebbleTex, vWorldPos.xz * 0.22 + N.xz * 0.1).rgb * vec3(0.32, 0.44, 0.48);
        float c1 = texture2D(uNoiseTex, vWorldPos.xz * 0.18 + vec2(uTime * 0.05, -uTime * 0.11)).r;
        float c2 = texture2D(uNoiseTex, vWorldPos.xz * 0.29 - vec2(uTime * 0.07, uTime * 0.06)).g;
        float caustic = pow(max(c1 * c2 * 2.1, 0.0001), 2.5) * smoothstep(1.1, 0.08, depth) * 0.45;
        vec3 shallowCol = mix(vec3(0.141, 0.333, 0.400), bedPebbles + vec3(0.22, 0.38, 0.42) * caustic, 0.42);
        vec3 deepCol = vec3(0.043, 0.149, 0.200);
        vec3 waterBody = mix(deepCol, shallowCol, shallowMask);

        // 3. Schlick Fresnel reflecting Physical Sky Dome (horizon <-> zenith)
        float NdotV = max(dot(N, V), 0.0);
        float fresnel = 0.02 + 0.98 * pow(max(1.0 - NdotV, 0.0001), 5.0);
        vec3 skyRefl = mix(uSkyColor, uSkyTopColor, pow(max(clamp(R.y, 0.0, 1.0), 0.0001), 0.65));
        vec3 col = mix(waterBody, skyRefl * 0.95, clamp(fresnel * 0.82, 0.0, 0.90));

        // 4. Crisp GGX Specular Sun Glints
        vec3 H = normalize(L + V + vec3(0.00001));
        float NdotH = max(dot(N, H), 0.0);
        float specSharp = pow(max(NdotH, 0.0001), 180.0) * 2.1;
        float specBroad = pow(max(NdotH, 0.0001), 32.0) * 0.24;
        col += uSunColor * (specSharp + specBroad);

        // 5. Soft Noise-Broken Foam ONLY at banks (aDepth < 0.35) & Bridge Piers + Cleave wall
        float foamNoise = texture2D(uFoamMask, vWorldPos.xz * 0.18 + vec2(0.0, -uTime * 0.16)).r;
        float bankFoam = smoothstep(0.35, 0.04, depth) * smoothstep(0.38, 0.76, foamNoise) * 0.72;
        float pierD = min(length(vWorldPos.xz - vec2(-62.0, 62.5)), length(vWorldPos.xz - vec2(-62.0, 73.5)));
        float pierFoam = smoothstep(2.2, 0.45, pierD) * smoothstep(0.35, 0.75, foamNoise) * 0.75;
        float totalFoam = clamp(bankFoam + pierFoam + vCutWall * (0.65 + 0.35 * foamNoise), 0.0, 1.0);
        col = mix(col, vec3(0.86, 0.93, 0.98), totalFoam * 0.82);

        // 6. Frozen Glacial Sheet Overlay ([1] Glacial Sovereign)
        if (uFreezeStrength > 0.001 && uFreezeRadius > 0.1) {
          float fDist = length(vWorldPos.xz - uFreezeCenter.xz);
          float iceEdge = smoothstep(uFreezeRadius + 1.2, uFreezeRadius - 1.5, fDist) * uFreezeStrength;
          vec3 iceCol = vec3(0.68, 0.9, 1.0) + vec3(0.25, 0.38, 0.45) * fresnel;
          col = mix(col, iceCol, iceEdge * 0.92);
        }

        // 7. Subtle River Gorge Valley Mist
        float camDist = length(cameraPosition - vWorldPos);
        float mist = clamp(smoothstep(28.0, 145.0, camDist) * uMistDensity * 0.65, 0.0, 0.52);
        col = mix(col, uMistColor, mist);

        // Smooth shoreline alpha fade (never cuts harshly into banks)
        float alpha = smoothstep(0.0, 0.25, depth);
        alpha = clamp(max(alpha, totalFoam * 0.85), 0.0, 0.95);

        gl_FragColor = vec4(max(col, vec3(0.0)), alpha);
      }
    `,
  });
}
