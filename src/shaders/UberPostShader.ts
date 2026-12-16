import * as THREE from 'three';

/**
 * Single-pass AAA Uber Post-Processing Shader (NaN-proof):
 * - Dimension Cleave Screen-Split (up to 3 screen-space segments displacing UVs 8-18px with RGB chromatic rift)
 * - Time Reverse radial clockwork wave distortion + cyan-gold tint
 * - Water Lens Droplets at viewport edges
 * - ACES Filmic tone mapping + Biome color grade + Vignette
 * - Chrono-Slash Focus indigo-silver contrast grade
 * - Sakuga Impact Frame (uBlackoutDip + uImpactInvert high-contrast B&W where cut lines & bright emissives burn through)
 */
export const UberPostShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uResolution: { value: new THREE.Vector2(1280, 720) },
    uTime: { value: 0.0 },
    uExposure: { value: 1.08 },
    uBiomeTint: { value: new THREE.Color(1.0, 0.97, 0.93) },
    uVignette: { value: 0.34 },
    uBlackoutDip: { value: 0.0 },
    uImpactInvert: { value: 0.0 },
    uSlashFocus: { value: 0.0 },
    uCutLines: {
      value: [
        new THREE.Vector4(0, 0, 0, 0),
        new THREE.Vector4(0, 0, 0, 0),
        new THREE.Vector4(0, 0, 0, 0),
      ],
    },
    uCutCount: { value: 0 },
    uCutSplitAmount: { value: 0.0 },
    uTimeReverse: { value: 0.0 },
    uWaterDrops: { value: 0.0 },
    uDamageFlash: { value: 0.0 },
    uGraceFlash: { value: 0.0 },
  },

  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,

  fragmentShader: /* glsl */ `
    precision highp float;

    uniform sampler2D tDiffuse;
    uniform vec2 uResolution;
    uniform float uTime;
    uniform float uExposure;
    uniform vec3 uBiomeTint;
    uniform float uVignette;
    uniform float uBlackoutDip;
    uniform float uImpactInvert;
    uniform float uSlashFocus;
    uniform vec4 uCutLines[3];
    uniform int uCutCount;
    uniform float uCutSplitAmount;
    uniform float uTimeReverse;
    uniform float uWaterDrops;
    uniform float uDamageFlash;
    uniform float uGraceFlash;

    varying vec2 vUv;

    vec3 acesFilm(vec3 x) {
      x = max(x, vec3(0.0));
      float a = 2.51;
      float b = 0.03;
      float c = 2.43;
      float d = 0.59;
      float e = 0.14;
      return clamp((x * (a * x + b)) / max(x * (c * x + d) + e, vec3(0.0001)), 0.0, 1.0);
    }

    float hash21(vec2 p) {
      p = fract(p * vec2(123.34, 456.21));
      p += dot(p, p + 45.32);
      return fract(p.x * p.y);
    }

    void main() {
      vec2 uv = vUv;
      vec2 res = max(uResolution, vec2(1.0));
      vec2 aspect = vec2(res.x / res.y, 1.0);

      // 1. Time Reverse radial clockwork wave distortion
      if (uTimeReverse > 0.001) {
        vec2 c = (uv - 0.5) * aspect;
        float r = length(c);
        float ang = atan(c.y, c.x);
        float ripple = sin(r * 28.0 + uTime * 16.0) * 0.006 * uTimeReverse;
        float gears = sin(ang * 12.0 - uTime * 5.0) * 0.002 * uTimeReverse;
        vec2 dir = c / max(r, 0.0001);
        uv += (dir * (ripple + gears)) / aspect;
      }

      // 2. Water Lens Droplets at viewport edges
      float dropSpec = 0.0;
      if (uWaterDrops > 0.001) {
        vec2 centered = uv - 0.5;
        float edgeMask = smoothstep(0.24, 0.62, length(centered * aspect));
        vec2 gridUv = uv * vec2(11.0, 6.5);
        gridUv.y += uTime * 0.35;
        vec2 cell = floor(gridUv);
        vec2 local = fract(gridUv) - 0.5;
        float rnd = hash21(cell);
        vec2 offset = vec2((rnd - 0.5) * 0.45, (fract(rnd * 17.3) - 0.5) * 0.45);
        float d = length((local - offset) * vec2(1.0, 1.45));
        float dropR = 0.14 + rnd * 0.14;
        float inside = smoothstep(dropR, dropR * 0.25, d) * step(0.42, rnd) * edgeMask * uWaterDrops;
        uv += (local - offset) * inside * 0.032;
        dropSpec = smoothstep(dropR * 0.65, dropR * 0.15, length((local - offset) - vec2(-0.04, 0.05))) * inside;
      }

      // 3. Dimension Cleave Screen-Split & Prismatic Seam Glow
      vec2 splitOffset = vec2(0.0);
      float cutGlow = 0.0;
      float cutCore = 0.0;
      if (uCutCount > 0 && uCutSplitAmount > 0.001) {
        for (int i = 0; i < 3; i++) {
          if (i >= uCutCount) break;
          vec2 p1 = uCutLines[i].xy;
          vec2 p2 = uCutLines[i].zw;
          vec2 seg = p2 - p1;
          float segLen = max(length(seg), 0.0001);
          vec2 dir = seg / segLen;
          vec2 perp = vec2(-dir.y, dir.x);
          vec2 rel = uv - p1;
          float along = clamp(dot(rel, dir), 0.0, segLen);
          vec2 closest = p1 + dir * along;
          float distSeg = length((uv - closest) * aspect);
          float signedSide = sign(dot(rel, perp) + 0.00001);
          // Physically displace 8-18px perpendicularly on opposite sides of cut line
          float pxShift = (14.0 * uCutSplitAmount) / res.x;
          float falloff = smoothstep(0.45, 0.0, distSeg);
          splitOffset += perp * signedSide * pxShift * (0.4 + 0.6 * falloff);
          cutGlow += exp(-distSeg * 58.0) * uCutSplitAmount;
          cutCore += exp(-distSeg * 240.0) * uCutSplitAmount;
        }
      }

      vec2 sampleUv = clamp(uv + splitOffset, vec2(0.001), vec2(0.999));

      // Chromatic aberration along cleave split or time reverse
      float chroma = length(splitOffset) * 1.45 + uTimeReverse * 0.0035;
      vec3 col;
      if (chroma > 0.0004) {
        vec2 chDir = normalize(splitOffset + vec2(0.0001, 0.0)) * chroma;
        col.r = texture2D(tDiffuse, clamp(sampleUv + chDir, vec2(0.001), vec2(0.999))).r;
        col.g = texture2D(tDiffuse, sampleUv).g;
        col.b = texture2D(tDiffuse, clamp(sampleUv - chDir, vec2(0.001), vec2(0.999))).b;
      } else {
        col = texture2D(tDiffuse, sampleUv).rgb;
      }

      // Guard against any upstream NaN
      col = max(col, vec3(0.0));

      // 4. Exposure + Biome Tint + ACES Filmic
      col *= uExposure * uBiomeTint;
      col = acesFilm(col);

      // 5. Chrono-Slash Focus grade (indigo-silver anime rim contrast)
      if (uSlashFocus > 0.001) {
        float lum = dot(col, vec3(0.299, 0.587, 0.114));
        vec3 indigo = mix(vec3(lum * 0.65, lum * 0.78, lum * 1.15), col, 0.35);
        indigo = pow(max(indigo, vec3(0.0001)), vec3(1.18)) * 1.12;
        col = mix(col, indigo, uSlashFocus);
      }

      // 6. Time Reverse cyan-gold tint
      if (uTimeReverse > 0.001) {
        float lum = dot(col, vec3(0.299, 0.587, 0.114));
        vec3 chronoTint = mix(vec3(0.18, 0.78, 0.95), vec3(1.0, 0.82, 0.38), smoothstep(0.35, 0.85, lum));
        col = mix(col, col * 0.45 + chronoTint * (0.25 + lum * 0.65), uTimeReverse * 0.68);
      }

      // 7. Blazing Dimension Cleave cut-line seam overlay
      if (cutGlow > 0.001) {
        vec3 riftCol = mix(vec3(0.15, 0.94, 1.0), vec3(1.0, 0.16, 0.38), clamp(cutGlow * 0.6, 0.0, 1.0));
        col += riftCol * cutGlow * 1.35 + vec3(1.0, 0.98, 1.0) * cutCore * 2.2;
      }

      // 8. Water droplet specular highlight
      col += vec3(0.75, 0.9, 1.0) * dropSpec * 0.45;

      // 9. Sakuga Impact Frame (B&W inverted high-contrast with blazing cut lines & emissives burning through)
      if (uImpactInvert > 0.001) {
        float lum = dot(col, vec3(0.299, 0.587, 0.114));
        float bw = step(0.42, 1.0 - lum);
        vec3 impactCol = vec3(bw);
        // Preserve blazing emissives and cut lines
        float hot = smoothstep(0.82, 1.15, max(col.r, max(col.g, col.b)));
        impactCol = mix(impactCol, vec3(0.2, 0.95, 1.0) * 1.5, clamp(cutGlow + hot * 0.65, 0.0, 1.0));
        impactCol += vec3(1.0, 0.2, 0.42) * cutCore * 2.0;
        col = mix(col, impactCol, uImpactInvert);
      }

      // 10. Vignette + Damage / Parents' Grace flashes
      vec2 vPos = (vUv - 0.5) * 2.0;
      float vig = clamp(1.0 - dot(vPos, vPos) * uVignette * 0.55, 0.15, 1.0);
      col *= vig;
      if (uDamageFlash > 0.001) {
        float edge = smoothstep(0.25, 1.0, length(vPos));
        col = mix(col, vec3(0.85, 0.06, 0.08), edge * uDamageFlash * 0.72);
      }
      if (uGraceFlash > 0.001) {
        col = mix(col, vec3(1.0, 0.9, 0.55), uGraceFlash * 0.55);
      }

      // 11. Instant Blackout Dip (0..45ms pre-impact sakuga punch)
      col *= (1.0 - clamp(uBlackoutDip, 0.0, 0.98));

      // Gamma encode to sRGB
      col = pow(max(col, vec3(0.0001)), vec3(1.0 / 2.2));
      gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
    }
  `,
};
