import * as THREE from 'three';

/**
 * Finale set-dressing for the restored Village of Home (ENDING_ORBIT only). Keeps a 14m-wide reunion
 * corridor clear around x = 0 and frames both sides with flowerbeds, stone lanterns, sunlit god-ray
 * shafts and hundreds of drifting golden-white petals. 6 draw calls, no lights, built lazily once.
 */
export class EndingDressing {
  readonly group = new THREE.Group();
  private readonly petalMat: THREE.ShaderMaterial;
  private readonly rayMat: THREE.MeshBasicMaterial;

  constructor(scene: THREE.Scene, height: (x: number, z: number) => number, center: THREE.Vector3) {
    const rand = mulberry(7);
    const m4 = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const v = new THREE.Vector3();
    const s = new THREE.Vector3();
    const zMin = center.z - 22, zMax = center.z + 14;

    // Flowerbeds both sides of the lane: stems + heads (marigold gold, sky blue, white)
    const FLOWERS = 720;
    const stems = new THREE.InstancedMesh(new THREE.BoxGeometry(0.035, 1, 0.035),
      new THREE.MeshStandardMaterial({ color: 0x4f8a3a, roughness: 0.9 }), FLOWERS);
    const heads = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.12, 0),
      new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6, emissive: 0x332211 }), FLOWERS);
    const palette = [0xffb21e, 0xffc94a, 0x7ec8ff, 0xa8dcff, 0xfff6e8, 0xffffff, 0xff8a3c];
    const col = new THREE.Color();
    for (let i = 0; i < FLOWERS; i++) {
      const side = i % 2 ? 1 : -1;
      const x = side * (7.2 + rand() * 4.5);
      const z = zMin + rand() * (zMax - zMin);
      const y = height(x, z);
      const h = 0.35 + rand() * 0.45;
      q.setFromEuler(new THREE.Euler((rand() - 0.5) * 0.3, 0, (rand() - 0.5) * 0.3));
      stems.setMatrixAt(i, m4.compose(v.set(x, y + h * 0.5, z), q, s.set(1, h, 1)));
      const hs = 0.8 + rand() * 0.7;
      heads.setMatrixAt(i, m4.compose(v.set(x, y + h, z), q, s.set(hs, hs * 0.6, hs)));
      heads.setColorAt(i, col.setHex(palette[Math.floor(rand() * palette.length)]));
    }
    for (const m of [stems, heads]) { m.castShadow = false; m.receiveShadow = true; this.group.add(m); }

    // Warm stone path lanterns lining both edges of the lane
    const LAMPS = 18;
    const posts = new THREE.InstancedMesh(new THREE.BoxGeometry(0.24, 1.25, 0.24),
      new THREE.MeshStandardMaterial({ color: 0x8a8278, roughness: 0.95 }), LAMPS);
    const glows = new THREE.InstancedMesh(new THREE.BoxGeometry(0.34, 0.36, 0.34),
      new THREE.MeshBasicMaterial({ color: 0xffc469 }), LAMPS);
    q.identity();
    for (let i = 0; i < LAMPS; i++) {
      const side = i % 2 ? 1 : -1;
      const z = zMin + 2 + Math.floor(i / 2) * ((zMax - zMin - 4) / (LAMPS / 2 - 1));
      const x = side * 6.6;
      const y = height(x, z);
      posts.setMatrixAt(i, m4.compose(v.set(x, y + 0.62, z), q, s.set(1, 1, 1)));
      glows.setMatrixAt(i, m4.compose(v.set(x, y + 1.42, z), q, s.set(1, 1, 1)));
    }
    posts.castShadow = true;
    this.group.add(posts, glows);

    // Soft golden god-ray shafts slanting from the low sun onto the reunion spot
    const rayTex = gradientTexture();
    this.rayMat = new THREE.MeshBasicMaterial({ map: rayTex, color: 0xffd38a, transparent: true, opacity: 0.16,
      blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false });
    const RAYS = 7;
    const rays = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), this.rayMat, RAYS);
    for (let i = 0; i < RAYS; i++) {
      const x = center.x + (i - 3) * 2.6 + (rand() - 0.5);
      const z = center.z + 4 + rand() * 6;
      q.setFromEuler(new THREE.Euler(-0.62, (rand() - 0.5) * 0.5, 0.18, 'YXZ'));
      rays.setMatrixAt(i, m4.compose(v.set(x, center.y + 9, z), q, s.set(1.6 + rand() * 2.2, 22, 1)));
    }
    rays.frustumCulled = false;
    this.group.add(rays);

    // Hundreds of drifting sunlit petals + pollen motes (GPU-animated, 1 draw call)
    const PETALS = 520;
    const pos = new Float32Array(PETALS * 3);
    const seed = new Float32Array(PETALS);
    for (let i = 0; i < PETALS; i++) {
      pos[i * 3] = center.x + (rand() - 0.5) * 34;
      pos[i * 3 + 1] = center.y + rand() * 12;
      pos[i * 3 + 2] = zMin + rand() * (zMax - zMin);
      seed[i] = rand();
    }
    const pg = new THREE.BufferGeometry();
    pg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    pg.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
    this.petalMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { uTime: { value: 0 }, uBaseY: { value: center.y } },
      vertexShader: /* glsl */ `
        attribute float aSeed; uniform float uTime; uniform float uBaseY; varying float vSeed;
        void main() {
          vec3 p = position;
          float t = uTime * (0.25 + aSeed * 0.35);
          p.y = uBaseY + mod(p.y - uBaseY - t * 1.2, 12.0);
          p.x += sin(t * 1.7 + aSeed * 40.0) * 0.9 + t * 0.6 - floor((t * 0.6) / 34.0) * 34.0;
          p.z += cos(t * 1.3 + aSeed * 23.0) * 0.7;
          vSeed = aSeed;
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_PointSize = min((aSeed > 0.7 ? 3.0 : 5.5) * (30.0 / max(-mv.z, 0.0001)), 12.0);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        varying float vSeed;
        void main() {
          vec2 d = gl_PointCoord - 0.5;
          float r = max(length(d * vec2(1.0, 1.6)), 0.0001);
          float a = smoothstep(0.5, 0.15, r);
          vec3 c = mix(vec3(1.0, 0.86, 0.55), vec3(1.0, 0.97, 0.9), step(0.45, vSeed));
          gl_FragColor = vec4(c * a * 0.75, a * 0.8);
        }`,
    });
    const petals = new THREE.Points(pg, this.petalMat);
    petals.frustumCulled = false;
    this.group.add(petals);

    this.group.visible = false;
    scene.add(this.group);
  }

  setVisible(on: boolean): void {
    this.group.visible = on;
  }

  update(elapsed: number, fade: number): void {
    this.petalMat.uniforms.uTime.value = elapsed;
    this.rayMat.opacity = 0.16 * fade * (0.85 + 0.15 * Math.sin(elapsed * 0.7));
  }
}

function gradientTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 32; c.height = 128;
  const g = c.getContext('2d')!;
  const h = g.createLinearGradient(0, 0, 0, 128);
  h.addColorStop(0, 'rgba(255,255,255,0)');
  h.addColorStop(0.35, 'rgba(255,255,255,0.9)');
  h.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = h;
  g.fillRect(0, 0, 32, 128);
  const w = g.createLinearGradient(0, 0, 32, 0);
  w.addColorStop(0, 'rgba(0,0,0,1)');
  w.addColorStop(0.5, 'rgba(0,0,0,0)');
  w.addColorStop(1, 'rgba(0,0,0,1)');
  g.globalCompositeOperation = 'destination-out';
  g.fillStyle = w;
  g.fillRect(0, 0, 32, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function mulberry(a: number): () => number {
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
