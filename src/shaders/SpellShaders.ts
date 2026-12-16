import * as THREE from 'three';

/**
 * AAA Custom GLSL Spell & Combat VFX Shaders (100% NaN-proof, zero runtime FBM loops):
 * - Molten Cooling Cut-Seam Material (MeshSlicer cross-section caps)
 * - Sweeping Melee Crescent Slash Ribbon (hot white core + weapon element plasma edge)
 * - Crisp Geometric Sacred Rune Circle (scales cleanly from 8m to 60m!)
 * - 3D Space-Time Void Rift Tear (pitch-black singularity center + crackling violet-cyan/blazing plasma edge)
 * - Refractive Translucent Fresnel Ice Spire / Crystal Cage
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

export function createSlashRibbonMaterial(colorHex = 0xffb366): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uColor: { value: new THREE.Color(colorHex) },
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
      uniform float uProgress;
      uniform float uOpacity;
      varying vec2 vUv;
      void main() {
        // vUv.x = along arc (0 tail -> 1 leading blade edge), vUv.y = radial (0 inner -> 1 outer blade rim)
        float rim = smoothstep(0.05, 0.78, vUv.y) * smoothstep(1.0, 0.86, vUv.y);
        float hotEdge = smoothstep(0.68, 0.92, vUv.y) * smoothstep(1.0, 0.9, vUv.y);
        float sweepMask = smoothstep(0.0, 0.88, vUv.x) * smoothstep(1.0, 0.92, vUv.x);
        float streak = 0.72 + 0.28 * sin(vUv.x * 26.0 - uProgress * 18.0);
        vec3 col = mix(uColor * 1.9, vec3(2.8, 2.75, 2.6), hotEdge * 0.85) * streak;
        float alpha = clamp((rim * 0.85 + hotEdge * 0.6) * sweepMask * uOpacity, 0.0, 1.0);
        gl_FragColor = vec4(max(col, vec3(0.0)), alpha);
      }
    `,
  });
}

export function createSacredRuneMaterial(colorHex: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uColor: { value: new THREE.Color(colorHex) },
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
      uniform float uTime;
      uniform float uOpacity;
      varying vec2 vUv;

      void main() {
        vec2 p = vUv * 2.0 - 1.0;
        float r = length(p);
        if (r > 1.0) discard;
        float ang = atan(p.y, p.x);

        // Crisp concentric rings
        float ringOuter = exp(-pow(max(abs(r - 0.92) * 34.0, 0.0), 2.0));
        float ringMid = exp(-pow(max(abs(r - 0.72) * 38.0, 0.0), 2.0));
        float ringInner = exp(-pow(max(abs(r - 0.42) * 32.0, 0.0), 2.0));

        // 8-point sacred geometry star polygon
        float a8 = mod(ang + 3.14159, 0.785398) - 0.392699;
        float starR = 0.72 * cos(0.392699) / max(cos(a8), 0.15);
        float starLine = exp(-pow(max(abs(r - starR) * 36.0, 0.0), 2.0));

        // Rotating arcane rune ticks between outer & mid ring
        float tickRing = smoothstep(0.74, 0.78, r) * smoothstep(0.9, 0.86, r);
        float ticks = smoothstep(0.35, 0.85, sin(ang * 24.0 + uTime * 2.0) * 0.5 + 0.5) * tickRing;

        // Core radial glow
        float coreGlow = exp(-r * r * 5.0) * 0.45;
        float pattern = clamp(ringOuter + ringMid + ringInner + starLine * 0.85 + ticks * 0.75 + coreGlow, 0.0, 1.5);
        vec3 col = mix(uColor * 1.85, vec3(2.4, 2.5, 2.6), clamp(pattern - 0.75, 0.0, 1.0));
        float alpha = clamp(pattern * uOpacity * smoothstep(1.0, 0.94, r), 0.0, 1.0);
        gl_FragColor = vec4(max(col, vec3(0.0)), alpha);
      }
    `,
  });
}

export function createVoidRiftTearMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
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
      uniform float uTime;
      uniform float uOpacity;
      uniform float uBlazing;
      varying vec2 vUv;

      void main() {
        vec2 p = vUv * 2.0 - 1.0;
        // Tapered diamond-blade tear silhouette
        float width = max(0.001, (1.0 - p.x * p.x) * 0.65);
        float crackle = sin(p.x * 24.0 + uTime * 22.0) * 0.055 + cos(p.x * 41.0 - uTime * 17.0) * 0.03;
        float dist = abs(p.y + crackle) / width;

        // Pitch-black singularity void core + blazing electric violet-cyan (or crimson-gold!) edge
        float insideVoid = smoothstep(0.55, 0.25, dist);
        float edgeGlow = exp(-pow(max(abs(dist - 0.58) * 5.2, 0.0), 2.0));
        float outerHalo = exp(-pow(max(dist * 1.35, 0.0), 2.0)) * 0.65;

        vec3 riftCol = mix(vec3(0.28, 0.95, 1.45), vec3(0.95, 0.22, 1.35), clamp(abs(p.x), 0.0, 1.0));
        vec3 blazeCol = mix(vec3(2.4, 0.78, 0.14), vec3(1.8, 0.18, 0.08), clamp(abs(p.x), 0.0, 1.0));
        vec3 edgeColor = mix(riftCol, blazeCol, uBlazing);

        vec3 col = edgeColor * (edgeGlow * 2.4 + outerHalo * 1.1);
        col = mix(col, vec3(0.01, 0.005, 0.02), insideVoid * (1.0 - uBlazing * 0.75));

        float alpha = clamp((insideVoid + edgeGlow + outerHalo) * uOpacity * smoothstep(1.0, 0.85, abs(p.x)), 0.0, 1.0);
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

export function createPhoenixFlameMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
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
      uniform float uTime;
      varying vec2 vUv;
      void main() {
        float w1 = sin(vUv.x * 16.0 - uTime * 18.0) * 0.5 + 0.5;
        float w2 = cos(vUv.y * 12.0 + uTime * 14.0) * 0.5 + 0.5;
        float core = smoothstep(0.55, 0.0, abs(vUv.y - 0.5));
        vec3 col = mix(vec3(1.8, 0.25, 0.04), vec3(2.8, 1.65, 0.42), clamp(core * 0.8 + w1 * w2 * 0.45, 0.0, 1.0));
        float alpha = core * smoothstep(1.0, 0.06, vUv.x) * (0.68 + 0.32 * w1);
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
