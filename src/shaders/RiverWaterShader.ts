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
        // 1. Dual counter-angled Sobel ripple normals flowing downstream (u across width, v = arc-length / 12m)
        //    Width ~21m -> u * 1.75 keeps texels square; no procedural sine stripes anywhere.
        vec2 flowUv = vec2(vUv.x * 1.75, vUv.y);
        vec2 uv1 = flowUv + vec2(uTime * 0.012, -uTime * 0.16);
        const float ca = 0.8253; const float sa = 0.5646; // ~34deg counter-angle
        vec2 rot = vec2(flowUv.x * ca - flowUv.y * sa, flowUv.x * sa + flowUv.y * ca) * 2.1;
        vec2 uv2 = rot + vec2(-uTime * 0.02, -uTime * 0.27);
        vec3 n1 = texture2D(uWaterNormal, uv1).xyz * 2.0 - 1.0;
        vec3 n2 = texture2D(uWaterNormal, uv2).xyz * 2.0 - 1.0;
        vec2 slope = n1.xy * 0.55 + n2.xy * 0.4;
        vec3 N = normalize(vec3(slope.x * 0.42, 1.0, slope.y * 0.42) + vec3(0.00001));

        vec3 V = normalize(cameraPosition - vWorldPos + vec3(0.00001));
        vec3 L = normalize(uSunDir + vec3(0.00001));
        vec3 R = reflect(-V, N);

        // 2. Beer-Lambert absorption: crystal shallows over wet pebbles -> deep glacial teal (#071e2b)
        float depth = max(vDepth, 0.0);
        vec3 T = exp(-depth * vec3(1.45, 0.62, 0.48));
        vec2 refr = N.xz * 0.12;
        vec3 bedPebbles = texture2D(uPebbleTex, vWorldPos.xz * 0.24 + refr).rgb * vec3(0.42, 0.44, 0.42);
        float cA = texture2D(uNoiseTex, vWorldPos.xz * 0.11 + vec2(uTime * 0.035, -uTime * 0.07)).r;
        float cB = texture2D(uNoiseTex, vWorldPos.xz * 0.17 - vec2(uTime * 0.05, uTime * 0.04)).g;
        float caustic = smoothstep(0.42, 0.62, 1.0 - abs(cA - cB) * 2.6) * smoothstep(0.8, 0.1, depth) * 0.55;
        vec3 bedLit = bedPebbles * (1.0 + caustic * 1.6) * uSunColor * 0.55;
        vec3 deepCol = vec3(0.027, 0.118, 0.169);
        vec3 waterBody = bedLit * T + deepCol * (1.0 - T);

        // 3. Schlick Fresnel (F0 = 0.02) reflecting the physical sky dome (horizon <-> zenith)
        float NdotV = max(dot(N, V), 0.0);
        float fresnel = 0.02 + 0.98 * pow(max(1.0 - NdotV, 0.0001), 5.0);
        vec3 skyRefl = mix(uSkyColor, uSkyTopColor, pow(max(clamp(R.y, 0.0, 1.0), 0.0001), 0.6));
        vec3 col = mix(waterBody, skyRefl, clamp(fresnel, 0.0, 0.92));

        // 4. GGX sun specular (alpha ~0.08) + broad sheen
        vec3 H = normalize(L + V + vec3(0.00001));
        float NdotH = max(dot(N, H), 0.0);
        float a2 = 0.0064;
        float dd = NdotH * NdotH * (a2 - 1.0) + 1.0;
        float ggx = a2 / max(3.14159 * dd * dd, 0.00001);
        col += uSunColor * min(ggx * fresnel * 0.9, 6.0) * max(dot(N, L), 0.0);

        // 5. Organic noise-broken foam ONLY at very shallow banks (< 0.32m), bridge piers, and the Cleave walls
        float fA = texture2D(uNoiseTex, vWorldPos.xz * 0.09 + vec2(0.0, -uTime * 0.05)).b;
        float fB = texture2D(uNoiseTex, vWorldPos.xz * 0.31 + vec2(uTime * 0.03, -uTime * 0.12)).r;
        float foamNoise = fA * 0.6 + fB * 0.55;
        float bankFoam = smoothstep(0.32, 0.05, depth) * smoothstep(0.55, 0.85, foamNoise);
        float pierD = min(length(vWorldPos.xz - vec2(-62.0, 62.5)), length(vWorldPos.xz - vec2(-62.0, 73.5)));
        float pierFoam = smoothstep(2.4, 0.5, pierD) * smoothstep(0.45, 0.8, foamNoise);
        float poolD = length(vWorldPos.xz - vec2(-151.5, 82.0));
        float poolFoam = smoothstep(6.5, 1.0, poolD) * smoothstep(0.3, 0.7, foamNoise);
        float totalFoam = clamp(bankFoam + pierFoam + poolFoam + vCutWall * (0.65 + 0.35 * foamNoise), 0.0, 1.0);
        col = mix(col, vec3(0.86, 0.92, 0.96) * (0.6 + 0.4 * uSunColor), totalFoam * 0.8);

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
        // Translucent shallows (terrain's wet pebbles show through), opaque deep channel
        float opacity = mix(0.38, 0.97, 1.0 - exp(-depth * 1.1));
        float alpha = smoothstep(0.0, 0.25, depth) * max(opacity, fresnel);
        alpha = clamp(max(alpha, totalFoam * 0.85), 0.0, 0.97);

        gl_FragColor = vec4(max(col, vec3(0.0)), alpha);
      }
    `,
  });
}
