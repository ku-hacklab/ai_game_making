import * as THREE from 'three';

/**
 * AAA Custom GLSL Non-Geometric Spell & Combat VFX Shaders (100% NaN-proof, zero runtime FBM loops):
 * - Molten Cooling Cut-Seam Material (MeshSlicer cross-section caps)
 * - UV-Eroded Melee Crescent Slash Ribbon (dissolves organically along texNoiseErode with blazing white-hot edge)
 * - Textured Sacred Rune Circle (samples razor-sharp baked texMagicRuneCircle + pulse)
 * - 3D Space-Time Void Rift Tear (pitch-black singularity core + noise-eroded crackling plasma edges)
 * - Alpha-Eroded Shockwave Ring (ZERO solid flat torus/ring primitives)
 * - Scrolling Fire Tongue / Flame Pillar Shader (orange-white-crimson heat gradient eroded by texNoiseErode)
 * - Refractive Translucent Fresnel Ice Crystal Cluster
 * - Flowing Dragonfire / Phoenix Magma Plasma
 * - Supersonic Mach-Cone Sonic Boom Ring
 */
export function createMoltenSeamMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: {
      uHeat: { value: 1.0 },
      uTime: { value: 0.0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vNormalV;
      void main() {
        vUv = uv;
        vNormalV = normalize(normalMatrix * normal + vec3(0.00001));
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform float uHeat;
      uniform float uTime;
      varying vec2 vUv;
      varying vec3 vNormalV;
      void main() {
        float h = clamp(uHeat, 0.0, 1.0);
        float crust = smoothstep(0.25, 0.85, sin(vUv.x * 16.0 + uTime * 2.0) * cos(vUv.y * 16.0) * 0.5 + 0.5);
        vec3 darkRock = vec3(0.08, 0.07, 0.09);
        vec3 moltenOrange = vec3(2.4, 0.72, 0.14);
        vec3 cyanEdge = vec3(0.35, 1.95, 2.45);
        vec3 hotCol = mix(moltenOrange, cyanEdge, pow(max(h, 0.0001), 2.2) * 0.65);
        vec3 col = mix(darkRock, hotCol, h * (0.55 + 0.45 * crust));
        gl_FragColor = vec4(max(col, vec3(0.0)), 1.0);
      }
    `,
  });
}

export function createSlashRibbonMaterial(
  colorHex = 0xffb366,
  noiseTex?: THREE.Texture,
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uColor: { value: new THREE.Color(colorHex) },
      uNoiseTex: { value: noiseTex ?? null },
      uHasNoise: { value: noiseTex ? 1.0 : 0.0 },
      uProgress: { value: 0.0 },
      uOpacity: { value: 0.0 },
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
      uniform vec3 uColor;
      uniform sampler2D uNoiseTex;
      uniform float uHasNoise;
      uniform float uProgress;
      uniform float uOpacity;
      varying vec2 vUv;
      void main() {
        // vUv.x = along arc (0 tail -> 1 leading blade edge), vUv.y = radial (0 inner -> 1 outer blade rim)
        float nVal = 0.65;
        if (uHasNoise > 0.5) {
          vec2 nUv = vec2(vUv.x * 2.4 - uProgress * 1.6, vUv.y * 1.8);
          nVal = texture2D(uNoiseTex, nUv).r * 0.65 + texture2D(uNoiseTex, nUv * 1.7 + 0.3).g * 0.35;
        }
        float erode = smoothstep(0.18 + (1.0 - vUv.x) * 0.48, 0.85, nVal + vUv.y * 0.38);
        float rim = smoothstep(0.06, 0.72, vUv.y) * smoothstep(1.0, 0.84, vUv.y);
        float hotEdge = smoothstep(0.72, 0.93, vUv.y) * smoothstep(1.0, 0.90, vUv.y);
        float sweepMask = smoothstep(0.0, 0.82, vUv.x) * smoothstep(1.0, 0.92, vUv.x);
        vec3 col = mix(uColor * 2.1, vec3(3.0, 2.95, 2.8), clamp(hotEdge * 0.9 + erode * 0.25, 0.0, 1.0));
        float alpha = clamp((rim * erode * 0.95 + hotEdge * 0.7) * sweepMask * uOpacity, 0.0, 1.0);
        if (alpha < 0.01) discard;
        gl_FragColor = vec4(max(col, vec3(0.0)), alpha);
      }
    `,
  });
}

export function createSacredRuneMaterial(
  colorHex: number,
  runeTex?: THREE.Texture,
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uColor: { value: new THREE.Color(colorHex) },
      uRuneTex: { value: runeTex ?? null },
      uHasTex: { value: runeTex ? 1.0 : 0.0 },
      uTime: { value: 0.0 },
      uOpacity: { value: 0.95 },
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
      uniform vec3 uColor;
      uniform sampler2D uRuneTex;
      uniform float uHasTex;
      uniform float uTime;
      uniform float uOpacity;
      varying vec2 vUv;

      void main() {
        vec2 p = vUv * 2.0 - 1.0;
        float r = length(p);
        if (r > 1.0) discard;
        float pulse = 0.86 + 0.14 * sin(uTime * 6.5 - r * 8.0);
        float pattern = 0.0;
        if (uHasTex > 0.5) {
          float texA = texture2D(uRuneTex, vUv).a;
          float coreGlow = exp(-r * r * 5.2) * 0.42;
          pattern = clamp(texA * 1.25 + coreGlow, 0.0, 1.5);
        } else {
          float ringOuter = exp(-pow(max(abs(r - 0.92) * 34.0, 0.0), 2.0));
          float ringMid = exp(-pow(max(abs(r - 0.72) * 38.0, 0.0), 2.0));
          pattern = clamp(ringOuter + ringMid + exp(-r * r * 5.0) * 0.4, 0.0, 1.4);
        }
        vec3 col = mix(uColor * 1.95, vec3(2.6, 2.65, 2.75), clamp(pattern - 0.72, 0.0, 1.0)) * pulse;
        float alpha = clamp(pattern * uOpacity * smoothstep(1.0, 0.93, r), 0.0, 1.0);
        if (alpha < 0.01) discard;
        gl_FragColor = vec4(max(col, vec3(0.0)), alpha);
      }
    `,
  });
}

export function createShockwaveErodeMaterial(
  colorHex: number,
  noiseTex: THREE.Texture,
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uColor: { value: new THREE.Color(colorHex) },
      uNoiseTex: { value: noiseTex },
      uProgress: { value: 0.0 },
      uOpacity: { value: 0.0 },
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
      uniform vec3 uColor;
      uniform sampler2D uNoiseTex;
      uniform float uProgress;
      uniform float uOpacity;
      varying vec2 vUv;
      void main() {
        vec2 p = vUv * 2.0 - 1.0;
        float r = length(p);
        if (r > 1.0 || r < 0.25) discard;
        float ang = atan(p.y, p.x) / 6.28318 + 0.5;
        float n = texture2D(uNoiseTex, vec2(ang * 3.0, r * 1.8 - uProgress * 1.4)).r;
        float front = exp(-pow(max((r - 0.86) * 14.0, 0.0), 2.0));
        float trail = smoothstep(0.32, 0.88, r) * smoothstep(1.0, 0.86, r) * smoothstep(0.22, 0.82, n);
        float intensity = clamp(front * 1.35 + trail * 0.9, 0.0, 1.6);
        vec3 col = mix(uColor * 2.0, vec3(2.8, 2.8, 2.7), front * 0.8);
        float alpha = clamp(intensity * uOpacity, 0.0, 1.0);
        if (alpha < 0.01) discard;
        gl_FragColor = vec4(max(col, vec3(0.0)), alpha);
      }
    `,
  });
}

export function createFireTongueMaterial(
  colorHex: number,
  noiseTex: THREE.Texture,
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uColor: { value: new THREE.Color(colorHex) },
      uNoiseTex: { value: noiseTex },
      uTime: { value: 0.0 },
      uOpacity: { value: 0.0 },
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
      uniform vec3 uColor;
      uniform sampler2D uNoiseTex;
      uniform float uTime;
      uniform float uOpacity;
      varying vec2 vUv;
      void main() {
        vec2 nUv1 = vec2(vUv.x * 1.8, vUv.y * 2.2 - uTime * 2.4);
        vec2 nUv2 = vec2(vUv.x * 3.1 + 0.37, vUv.y * 3.6 - uTime * 3.7);
        float n1 = texture2D(uNoiseTex, nUv1).r;
        float n2 = texture2D(uNoiseTex, nUv2).g;
        float flameNoise = n1 * 0.62 + n2 * 0.38;

        // Tapered flickering flame tongue silhouette (wider at base, pointed licking tips at top)
        float xDist = abs(vUv.x - 0.5) * 2.0;
        float taper = mix(0.95, 0.22, pow(max(vUv.y, 0.0001), 0.75));
        float shape = smoothstep(taper, taper * 0.15, xDist) * smoothstep(0.0, 0.12, vUv.y) * smoothstep(1.0, 0.25, vUv.y);
        float eroded = smoothstep(0.24 + vUv.y * 0.36, 0.82, flameNoise + shape * 0.55) * shape;

        // White-hot core -> molten orange -> deep crimson tip heat gradient
        vec3 hotCore = vec3(3.0, 2.55, 1.6);
        vec3 midCol = uColor * 2.2;
        vec3 tipCol = uColor * vec3(1.1, 0.28, 0.12);
        vec3 col = mix(tipCol, midCol, smoothstep(0.15, 0.65, eroded));
        col = mix(col, hotCore, smoothstep(0.62, 0.94, eroded) * (1.0 - vUv.y * 0.65));

        float alpha = clamp(eroded * uOpacity, 0.0, 0.96);
        if (alpha < 0.01) discard;
        gl_FragColor = vec4(max(col, vec3(0.0)), alpha);
      }
    `,
  });
}

export function createVoidRiftTearMaterial(noiseTex?: THREE.Texture): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      uNoiseTex: { value: noiseTex ?? null },
      uHasNoise: { value: noiseTex ? 1.0 : 0.0 },
      uTime: { value: 0.0 },
      uOpacity: { value: 1.0 },
      uBlazing: { value: 0.0 },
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
      uniform sampler2D uNoiseTex;
      uniform float uHasNoise;
      uniform float uTime;
      uniform float uOpacity;
      uniform float uBlazing;
      varying vec2 vUv;

      void main() {
        vec2 p = vUv * 2.0 - 1.0;
        float n = 0.5;
        if (uHasNoise > 0.5) {
          n = texture2D(uNoiseTex, vec2(vUv.x * 2.8 - uTime * 1.4, vUv.y * 2.0 + uTime * 0.9)).g;
        }
        float width = max(0.001, (1.0 - p.x * p.x) * (0.55 + n * 0.35));
        float crackle = (n - 0.5) * 0.16 + sin(p.x * 22.0 + uTime * 20.0) * 0.04;
        float dist = abs(p.y + crackle) / width;

        // Pitch-black singularity void core + noise-eroded plasma edges
        float insideVoid = smoothstep(0.55, 0.24, dist);
        float edgeGlow = exp(-pow(max(abs(dist - 0.58) * 4.8, 0.0), 2.0)) * (0.7 + n * 0.8);
        float outerHalo = exp(-pow(max(dist * 1.35, 0.0), 2.0)) * (0.45 + n * 0.55);

        vec3 riftCol = mix(vec3(0.28, 0.95, 1.55), vec3(0.95, 0.22, 1.45), clamp(abs(p.x), 0.0, 1.0));
        vec3 blazeCol = mix(vec3(2.4, 0.78, 0.14), vec3(1.8, 0.18, 0.08), clamp(abs(p.x), 0.0, 1.0));
        vec3 edgeColor = mix(riftCol, blazeCol, uBlazing);

        vec3 col = edgeColor * (edgeGlow * 2.6 + outerHalo * 1.15);
        col = mix(col, vec3(0.01, 0.005, 0.02), insideVoid * (1.0 - uBlazing * 0.75));

        float alpha = clamp((insideVoid + edgeGlow + outerHalo) * uOpacity * smoothstep(1.0, 0.84, abs(p.x)), 0.0, 1.0);
        if (alpha < 0.02) discard;
        gl_FragColor = vec4(max(col, vec3(0.0)), alpha);
      }
    `,
  });
}

export function createIceFresnelMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0.0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vNormalW;
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vNormalW = normalize(mat3(modelMatrix) * normal + vec3(0.00001));
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform float uTime;
      varying vec3 vNormalW;
      varying vec3 vWorldPos;
      void main() {
        vec3 V = normalize(cameraPosition - vWorldPos + vec3(0.00001));
        float fres = pow(max(1.0 - abs(dot(vNormalW, V)), 0.0001), 2.1);
        float shimmer = 0.88 + 0.12 * sin(uTime * 7.0 + vWorldPos.y * 3.5);
        vec3 col = mix(vec3(0.28, 0.78, 1.25), vec3(1.4, 2.0, 2.4), fres) * shimmer;
        gl_FragColor = vec4(max(col, vec3(0.0)), clamp(0.42 + fres * 0.56, 0.0, 0.96));
      }
    `,
  });
}

export function createPhoenixFlameMaterial(noiseTex?: THREE.Texture): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uNoiseTex: { value: noiseTex ?? null },
      uHasNoise: { value: noiseTex ? 1.0 : 0.0 },
      uTime: { value: 0.0 },
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      varying vec2 vUv;
      void main() {
        vUv = uv;
        vec3 pos = position;
        pos.y += sin(pos.x * 2.2 + uTime * 13.0) * 0.35 * (1.0 - uv.x);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform sampler2D uNoiseTex;
      uniform float uHasNoise;
      uniform float uTime;
      varying vec2 vUv;
      void main() {
        float n = 0.6;
        if (uHasNoise > 0.5) {
          n = texture2D(uNoiseTex, vec2(vUv.x * 2.5 - uTime * 2.8, vUv.y * 2.0)).r;
        }
        float core = smoothstep(0.55, 0.0, abs(vUv.y - 0.5));
        vec3 col = mix(vec3(1.8, 0.25, 0.04), vec3(2.9, 1.85, 0.52), clamp(core * 0.75 + n * 0.55, 0.0, 1.0));
        float alpha = core * smoothstep(1.0, 0.06, vUv.x) * (0.52 + 0.48 * n);
        gl_FragColor = vec4(max(col, vec3(0.0)), clamp(alpha, 0.0, 0.96));
      }
    `,
  });
}

export function createMachConeMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uOpacity: { value: 0.9 },
      uColor: { value: new THREE.Color(0x88f4ff) },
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
      uniform float uOpacity;
      uniform vec3 uColor;
      varying vec2 vUv;
      void main() {
        float rim = smoothstep(0.0, 0.28, vUv.y) * smoothstep(1.0, 0.15, vUv.y);
        float hot = smoothstep(0.65, 0.15, vUv.y);
        vec3 col = mix(uColor * 1.9, vec3(2.5, 2.35, 1.85), hot * 0.65);
        gl_FragColor = vec4(max(col, vec3(0.0)), clamp(rim * uOpacity, 0.0, 0.95));
      }
    `,
  });
}
