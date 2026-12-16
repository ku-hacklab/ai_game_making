import * as THREE from 'three';

/**
 * Custom NaN-proof GLSL Spell & Slicer Shaders:
 * - Molten Cooling Cut-Seam Material (for MeshSlicer cross-section caps, uHeat 1.0 -> 0.0 over 3.5s)
 * - Refractive Ice Prison Fresnel Shader
 * - Dragonfire / Phoenix Volumetric Magma Shader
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
        vec3 moltenOrange = vec3(2.2, 0.65, 0.12);
        vec3 cyanEdge = vec3(0.35, 1.85, 2.35);
        vec3 hotCol = mix(moltenOrange, cyanEdge, pow(max(h, 0.0001), 2.2) * 0.65);
        vec3 col = mix(darkRock, hotCol, h * (0.55 + 0.45 * crust));
        gl_FragColor = vec4(max(col, vec3(0.0)), 1.0);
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
        float fres = pow(max(1.0 - abs(dot(vNormalW, V)), 0.0001), 2.5);
        float shimmer = 0.85 + 0.15 * sin(uTime * 6.0 + vWorldPos.y * 4.0);
        vec3 col = mix(vec3(0.22, 0.62, 0.92), vec3(0.88, 0.98, 1.0), fres) * shimmer;
        gl_FragColor = vec4(max(col, vec3(0.0)), clamp(0.32 + fres * 0.62, 0.0, 0.95));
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
        pos.y += sin(pos.x * 2.4 + uTime * 11.0) * 0.25 * (1.0 - uv.x);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform float uTime;
      varying vec2 vUv;
      void main() {
        float wave = sin(vUv.x * 14.0 - uTime * 16.0) * 0.5 + 0.5;
        float core = smoothstep(0.55, 0.0, abs(vUv.y - 0.5));
        vec3 col = mix(vec3(1.4, 0.22, 0.04), vec3(2.2, 1.35, 0.35), clamp(core * 0.8 + wave * 0.3, 0.0, 1.0));
        float alpha = core * smoothstep(1.0, 0.1, vUv.x) * (0.65 + 0.35 * wave);
        gl_FragColor = vec4(max(col, vec3(0.0)), clamp(alpha, 0.0, 0.95));
      }
    `,
  });
}
