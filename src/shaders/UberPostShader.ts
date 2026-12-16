import * as THREE from 'three';

/**
 * Single-pass AAA Uber Post-Processing Shader (100% NaN-proof even at Bloom 2.4):
 * - Radial Screen-Space Shockwave Distortion Ring (uShockCenter, uShockRadius, uShockStrength)
 * - Anime Radial Speed-Lines at viewport edges (uSpeedLines) for Aerial Dash Surge & Heavy Charges
 * - Dimension Cleave Reality Split (up to 3 segments displacing screen UVs 12-20px perpendicularly + prismatic RGB rift)
 * - Time Reverse radial clockwork wave distortion + cyan-gold tint
 * - Water Lens Droplets at viewport edges
 * - ACES Filmic tone mapping + Biome color grade + Vignette
 * - Chrono-Slash Focus indigo-silver contrast grade
 * - Sakuga Impact Frame (uBlackoutDip + uImpactInvert high-contrast B&W where blazing spell cores & cut lines burn through)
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
    uShockCenter: { value: new THREE.Vector2(0.5, 0.5) },
    uShockRadius: { value: 0.0 },
    uShockStrength: { value: 0.0 },
    uSpeedLines: { value: 0.0 },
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
    uniform vec2 uShockCenter;
    uniform float uShockRadius;
    uniform float uShockStrength;
    uniform float uSpeedLines;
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

      // 1. Radial Screen-Space Shockwave Distortion Ring (Visceral Impact Director)
      vec2 shockOffset = vec2(0.0);
      float shockBand = 0.0;
      if (uShockStrength > 0.001) {
        vec2 sc = (uv - uShockCenter) * aspect;
        float distS = length(sc);
        float delta = (distS - uShockRadius) * 14.0;
        shockBand = exp(-(delta * delta)) * uShockStrength;
        vec2 dirS = sc / max(distS, 0.0001);
        shockOffset = (dirS * shockBand * 0.048) / aspect;
        uv -= shockOffset;
      }

      // 2. Time Reverse radial clockwork wave distortion
      if (uTimeReverse > 0.001) {
        vec2 c = (uv - 0.5) * aspect;
        float r = length(c);
        float ang = atan(c.y, c.x);
        float ripple = sin(r * 28.0 + uTime * 16.0) * 0.007 * uTimeReverse;
        float gears = sin(ang * 12.0 - uTime * 5.0) * 0.0025 * uTimeReverse;
        vec2 dir = c / max(r, 0.0001);
        uv += (dir * (ripple + gears)) / aspect;
      }

      // 3. Water Lens Droplets at viewport edges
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

      // 4. Dimension Cleave Viewport Reality Split (12-20px perpendicular UV shift + blazing rift seams)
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
          float pxShift = (18.0 * uCutSplitAmount) / res.x;
          float falloff = smoothstep(0.55, 0.0, distSeg);
          splitOffset += perp * signedSide * pxShift * (0.45 + 0.55 * falloff);
          cutGlow += exp(-distSeg * 48.0) * uCutSplitAmount;
          cutCore += exp(-distSeg * 220.0) * uCutSplitAmount;
        }
      }

      vec2 sampleUv = clamp(uv + splitOffset, vec2(0.001), vec2(0.999));

      // Prismatic RGB Chromatic Aberration along cleave split, shockwave ring, speed-lines, or time reverse
      float chroma = length(splitOffset) * 1.85 + shockBand * 0.014 + uSpeedLines * 0.004 + uTimeReverse * 0.0038;
      vec3 col;
      if (chroma > 0.0004) {
        vec2 baseDir = length(splitOffset) > 0.0001 ? splitOffset : (uv - uShockCenter + vec2(0.0001, 0.0));
        vec2 chDir = normalize(baseDir + vec2(0.00001, 0.0)) * chroma;
        col.r = texture2D(tDiffuse, clamp(sampleUv + chDir, vec2(0.001), vec2(0.999))).r;
        col.g = texture2D(tDiffuse, sampleUv).g;
        col.b = texture2D(tDiffuse, clamp(sampleUv - chDir, vec2(0.001), vec2(0.999))).b;
      } else {
        col = texture2D(tDiffuse, sampleUv).rgb;
      }

      col = max(col, vec3(0.0));

      // 5. Exposure + Biome Tint + ACES Filmic
      col *= uExposure * uBiomeTint;
      col = acesFilm(col);

      // 5b. Filmic split-tone: warm highlights / cool shadows (biome tint biases the warm side) + gentle S-curve
      float gLum = dot(col, vec3(0.2126, 0.7152, 0.0722));
      vec3 warmHi = mix(vec3(1.0, 0.93, 0.82), uBiomeTint, 0.5);
      vec3 coolLo = vec3(0.86, 0.94, 1.08);
      col *= mix(coolLo, warmHi, smoothstep(0.08, 0.72, gLum));
      col = mix(col, col * col * (3.0 - 2.0 * col), 0.18);
      // NaN / Inf guard (bloom & HDR spells can never black out the frame)
      if (!(col.r == col.r) || !(col.g == col.g) || !(col.b == col.b)) col = vec3(0.0);
      col = clamp(col, vec3(0.0), vec3(1.0));

      // 6. Chrono-Slash Focus grade (dramatic indigo-silver sakuga rim contrast)
      if (uSlashFocus > 0.001) {
        float lum = dot(col, vec3(0.299, 0.587, 0.114));
        vec3 indigo = mix(vec3(lum * 0.58, lum * 0.72, lum * 1.18), col, 0.3);
        indigo = pow(max(indigo, vec3(0.0001)), vec3(1.22)) * 1.14;
        col = mix(col, indigo, uSlashFocus);
      }

      // 7. Time Reverse cyan-gold tint
      if (uTimeReverse > 0.001) {
        float lum = dot(col, vec3(0.299, 0.587, 0.114));
        vec3 chronoTint = mix(vec3(0.18, 0.78, 0.95), vec3(1.0, 0.82, 0.38), smoothstep(0.35, 0.85, lum));
        // Tint eases off near 100% so the golden sunrise reads through
        col = mix(col, col * 0.42 + chronoTint * (0.28 + lum * 0.68), uTimeReverse * 0.72 * (1.0 - 0.6 * smoothstep(0.75, 1.0, uTimeReverse)));
        // Radial inward time-streaks
        vec2 tc = (vUv - 0.5) * aspect;
        float tr = max(length(tc), 0.0001);
        float tang = atan(tc.y, tc.x);
        float rays = pow(max(sin(tang * 46.0) * 0.5 + 0.5, 0.0001), 18.0);
        float flow = pow(max(fract(tr * 3.0 + uTime * 1.8), 0.0001), 6.0);
        col += vec3(1.0, 0.86, 0.55) * rays * flow * smoothstep(0.12, 0.6, tr) * 0.14 * uTimeReverse;
      }

      // 8. Radial shockwave bright luminous edge rim
      if (shockBand > 0.001) {
        col += vec3(0.65, 0.9, 1.15) * shockBand * 0.32;
      }

      // 9. Blazing Dimension Cleave cut-line plasma seam overlay
      if (cutGlow > 0.001) {
        vec3 riftCol = mix(vec3(0.15, 0.95, 1.0), vec3(1.0, 0.14, 0.4), clamp(cutGlow * 0.65, 0.0, 1.0));
        col += riftCol * cutGlow * 1.65 + vec3(1.0, 0.98, 1.0) * cutCore * 2.6;
      }

      // 10. Anime Radial Speed-Lines at viewport edges (Aerial Dash Surge & heavy impact bursts!)
      if (uSpeedLines > 0.001) {
        vec2 sc = (vUv - 0.5) * aspect;
        float r = length(sc);
        float ang = atan(sc.y, sc.x);
        float rayA = sin(ang * 46.0 + uTime * 22.0) * sin(ang * 23.0 - uTime * 14.0);
        float streak = smoothstep(0.58, 0.96, rayA * 0.5 + 0.5);
        float edge = smoothstep(0.28, 0.68, r);
        col += vec3(0.75, 0.94, 1.0) * streak * edge * uSpeedLines * 0.78;
      }

      // 11. Water droplet specular highlight
      col += vec3(0.75, 0.9, 1.0) * dropSpec * 0.45;

      // 12. High-Contrast Anime Sakuga Impact Frame (B&W ink contrast where ONLY blazing spell cores & cut lines burn through!)
      if (uImpactInvert > 0.001) {
        float lum = dot(col, vec3(0.299, 0.587, 0.114));
        float ink = smoothstep(0.32, 0.58, 1.0 - lum);
        vec3 impactCol = vec3(ink);
        float maxCh = max(col.r, max(col.g, col.b));
        float hotSpellCore = smoothstep(0.76, 1.05, maxCh);
        impactCol = mix(impactCol, col * 1.65, clamp(hotSpellCore * 0.85, 0.0, 1.0));
        impactCol += vec3(0.2, 0.95, 1.0) * cutGlow * 1.7 + vec3(1.0, 0.2, 0.45) * cutCore * 2.4;
        col = mix(col, impactCol, uImpactInvert);
      }

      // 13. Vignette + Damage / Parents' Grace flashes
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

      // 14. Instant Millisecond Blackout Dip (0..40ms pre-impact sakuga punch)
      col *= (1.0 - clamp(uBlackoutDip, 0.0, 0.98));

      // Gamma encode to sRGB
      col = pow(max(col, vec3(0.0001)), vec3(1.0 / 2.2));
      gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
    }
  `,
};
