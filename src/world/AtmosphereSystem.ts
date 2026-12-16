import * as THREE from 'three';
import { VILLAGE_CHARRED_PALETTE, ZONES, getZoneAtPosition } from './WorldMapConfig';
import type { Engine } from '../core/Engine';
import type { BakedTextures } from '../shaders/TextureBaker';
import { ValleyMistUniforms } from '../shaders/TerrainSplatShader';
import { bus } from '../core/EventBus';

const PARTICLE_COUNT = 220;

const _targetSunCol = new THREE.Color();
const _targetFogCol = new THREE.Color();
// [sun, skyTop, skyHorizon, fog] keyframes for the Beat 6 rewind time-lapse (index 0 unused: zone palette)
const REWIND_KEYS: ReadonlyArray<readonly [number, number, number, number]> = [
  [0, 0, 0, 0],
  [0x9a6bff, 0x24163f, 0x7a4a9a, 0x4a3466], // twilight purple
  [0xffa08c, 0x4f5c9c, 0xffa0a2, 0xc8949a], // rose dawn
  [0xffd890, 0x6aa8e8, 0xffd8a0, 0xe8d0aa], // golden morning
];
const _targetSkyTop = new THREE.Color();
const _targetSkyHor = new THREE.Color();
const _targetGrade = new THREE.Color();
const _targetHemiSky = new THREE.Color();
const _targetHemiGnd = new THREE.Color();
const _targetSunDir = new THREE.Vector3();

const _curGrade = new THREE.Color(0xfff8ee);
const _curSkyTop = new THREE.Color(0x285699);
const _curSkyHor = new THREE.Color(0xf2c591);
const _curSunDir = new THREE.Vector3(0.54, 0.58, 0.42).normalize();
const _cTemp = new THREE.Color();
const _vTemp = new THREE.Vector3();
const _neighbour = { id: 0 };
const BLEND_BAND = 0.22;

/** Weight (0..0.5) of the second-nearest ground zone; 0.5 exactly on the border. */
function neighbourBlend(pos: THREE.Vector3, current: number): number {
  const own = ZONES[current];
  const s1 = Math.hypot(pos.x - own.center.x, pos.z - own.center.z) / own.radius;
  let s2 = Infinity;
  for (let i = 0; i < 4; i++) {
    if (i === current) continue;
    const z = ZONES[i];
    const d = Math.hypot(pos.x - z.center.x, pos.z - z.center.z) / z.radius;
    if (d < s2) { s2 = d; _neighbour.id = i; }
  }
  return 0.5 * (1 - THREE.MathUtils.smoothstep(s2 - s1, 0, BLEND_BAND));
}

interface BiomeAtmoSpec {
  sunColor: number;
  sunIntensity: number;
  sunDir: [number, number, number];
  hemiSky: number;
  hemiGround: number;
  hemiIntensity: number;
  skyTop: number;
  skyHorizon: number;
  fogColor: number;
  fogDensity: number;
  mistHeight: number;
  mistDensity: number;
  cloudTint: number;
  gradeTint: number;
}

const BIOME_ATMO: readonly BiomeAtmoSpec[] = [
  // Zone 0: Golden Morning Village of Home (dramatic low-angle sun, crisp shadow contrast!)
  {
    sunColor: 0xffe0b0,
    sunIntensity: 3.5,
    sunDir: [0.64, 0.40, 0.44],
    hemiSky: 0x7fa8d8,
    hemiGround: 0x2a2219,
    hemiIntensity: 0.42,
    skyTop: 0x1f4f96,
    skyHorizon: 0xe8cda6,
    fogColor: 0xd9c2a2,
    fogDensity: 0.0024,
    mistHeight: 4.0,
    mistDensity: 0.28,
    cloudTint: 0xfff0d4,
    gradeTint: 0xfff8f0,
  },
  // Zone 1: Frostfang River Valley (crisp glacial dusk + bold sun shadows across snow!)
  {
    sunColor: 0xc2e0ff,
    sunIntensity: 3.15,
    sunDir: [-0.52, 0.42, 0.56],
    hemiSky: 0x5c92c8,
    hemiGround: 0x1b2633,
    hemiIntensity: 0.42,
    skyTop: 0x0d1e36,
    skyHorizon: 0x6288ab,
    fogColor: 0x4b6a87,
    fogDensity: 0.0032,
    mistHeight: 4.8,
    mistDensity: 0.36,
    cloudTint: 0xd4e8fa,
    gradeTint: 0xedf6ff,
  },
  // Zone 2: Cursed Ancient Forest (twilight emerald-violet + misty floor + sunbeams)
  {
    sunColor: 0xc6b4ff,
    sunIntensity: 2.6,
    sunDir: [-0.36, 0.52, -0.52],
    hemiSky: 0x5b4a96,
    hemiGround: 0x161b17,
    hemiIntensity: 0.42,
    skyTop: 0x0b071a,
    skyHorizon: 0x433060,
    fogColor: 0x241a36,
    fogDensity: 0.0042,
    mistHeight: 11.0,
    mistDensity: 0.44,
    cloudTint: 0x9b86c9,
    gradeTint: 0xede6ff,
  },
  // Zone 3: Sky-Shattered Spire (volcanic amber-crimson dusk)
  {
    sunColor: 0xff8d47,
    sunIntensity: 3.25,
    sunDir: [0.64, 0.34, -0.44],
    hemiSky: 0x8a4835,
    hemiGround: 0x21110e,
    hemiIntensity: 0.40,
    skyTop: 0x1b0a0a,
    skyHorizon: 0x9c4220,
    fogColor: 0x481f14,
    fogDensity: 0.0036,
    mistHeight: 17.0,
    mistDensity: 0.34,
    cloudTint: 0xff9f66,
    gradeTint: 0xffe9dc,
  },
  // Zone 4: Floating Ash Citadel (apocalyptic crimson storm)
  {
    sunColor: 0xff4c29,
    sunIntensity: 3.4,
    sunDir: [0.58, 0.30, -0.58],
    hemiSky: 0x7c2624,
    hemiGround: 0x16090a,
    hemiIntensity: 0.38,
    skyTop: 0x120306,
    skyHorizon: 0x751b1c,
    fogColor: 0x350f12,
    fogDensity: 0.0032,
    mistHeight: 82.0,
    mistDensity: 0.38,
    cloudTint: 0xd9483b,
    gradeTint: 0xffded9,
  },
];

/**
 * Physical Atmospheric Sky Dome (Rayleigh + Mie scattering + drifting clouds) +
 * Real-time PMREM IBL rebaking on biome transitions + World-Height Valley Mist +
 * Low-cost Volumetric Sun God-Ray Shafts + Ambient Biome Particles!
 */
export class AtmosphereSystem {
  readonly skyMesh: THREE.Mesh;
  readonly skyMat: THREE.ShaderMaterial;
  private readonly particles: THREE.Points;
  private readonly particlePos: Float32Array;
  private readonly particleVel: Float32Array;
  private readonly particleMat: THREE.PointsMaterial;
  private readonly godRaysGroup = new THREE.Group();
  private readonly godRayMats: THREE.ShaderMaterial[] = [];

  currentZoneId = 0;
  private lastBakedZone = -1;
  private lastBakedMorphBucket = -1;
  storyMorphOverride: number | null = null;
  /** 0..1 finale golden hour: 16° sun elevation, warm backlight (set by main during the ending). */
  goldenHour = 0;
  /** Beat 6 time-lapse scrub: -1 off, else 0..1 storm red -> twilight purple -> rose dawn -> golden morning. */
  rewindScrub = -1;

  constructor(scene: THREE.Scene, textures: BakedTextures) {
    // 1. Physical Rayleigh + Mie Scattering Sky Dome with Drifting Layered Clouds (NaN-proof, zero runtime FBM!)
    const skyGeo = new THREE.SphereGeometry(560, 32, 20);
    this.skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        uTime: { value: 0 },
        uNoiseTex: { value: textures.noise },
        uTopColor: { value: _curSkyTop.clone() },
        uHorizonColor: { value: _curSkyHor.clone() },
        uSunDir: { value: _curSunDir.clone() },
        uSunColor: { value: new THREE.Color(0xffe1b5) },
        uCloudTint: { value: new THREE.Color(0xfff0d4) },
      },
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = position;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        precision highp float;
        uniform float uTime;
        uniform sampler2D uNoiseTex;
        uniform vec3 uTopColor;
        uniform vec3 uHorizonColor;
        uniform vec3 uSunDir;
        uniform vec3 uSunColor;
        uniform vec3 uCloudTint;
        varying vec3 vDir;

        void main() {
          vec3 d = normalize(vDir + vec3(0.00001));
          vec3 sunD = normalize(uSunDir + vec3(0.00001));

          // Rayleigh vertical atmospheric gradient
          float elev = clamp(d.y, 0.0, 1.0);
          float rayleighT = pow(max(elev, 0.0001), 0.54);
          vec3 sky = mix(uHorizonColor, uTopColor, rayleighT);

          // Warm horizon glow band near ground-sky interface
          float horizonBand = exp(-abs(d.y) * 7.5);
          sky += uSunColor * horizonBand * 0.26;

          // Mie forward-scattering golden-hour corona halo + crisp solar disc
          float cosTheta = max(dot(d, sunD), 0.0);
          float mieHalo = pow(max(cosTheta, 0.0001), 8.0) * 0.34 + pow(max(cosTheta, 0.0001), 42.0) * 0.65;
          float sunDisc = smoothstep(0.9982, 0.9994, cosTheta) * 3.8;
          sky += uSunColor * (mieHalo + sunDisc);

          // Slow-drifting layered procedural cloud wisps projected onto sky dome (zero FBM loops!)
          if (d.y > 0.03) {
            vec2 cloudUv = d.xz / max(d.y + 0.18, 0.18);
            float c1 = texture2D(uNoiseTex, cloudUv * 0.22 + vec2(uTime * 0.0045, uTime * 0.002)).b;
            float c2 = texture2D(uNoiseTex, cloudUv * 0.48 - vec2(uTime * 0.007, -uTime * 0.003)).r;
            float cloudDensity = smoothstep(0.46, 0.84, c1 * 0.68 + c2 * 0.38);
            float horizonFade = smoothstep(0.03, 0.26, d.y);
            float sunEdge = pow(max(cosTheta, 0.0001), 6.0) * 0.75 + 0.25;
            vec3 litCloud = mix(uCloudTint * 0.75, uSunColor * 1.25, clamp(sunEdge, 0.0, 1.0));
            sky = mix(sky, litCloud, cloudDensity * horizonFade * 0.58);
          }

          // Smooth lower hemisphere ground-bounce tint (important for PMREM IBL!)
          if (d.y < 0.0) {
            vec3 groundBounce = mix(uHorizonColor * 0.55, vec3(0.14, 0.12, 0.11), clamp(-d.y * 2.5, 0.0, 1.0));
            sky = mix(sky, groundBounce, smoothstep(0.0, -0.18, d.y));
          }

          gl_FragColor = vec4(max(sky, vec3(0.0)), 1.0);
        }
      `,
    });
    this.skyMesh = new THREE.Mesh(skyGeo, this.skyMat);
    this.skyMesh.renderOrder = -1;
    scene.add(this.skyMesh);

    // 2. Single-draw-call Ambient Biome Particles centered around hero
    this.particlePos = new Float32Array(PARTICLE_COUNT * 3);
    this.particleVel = new Float32Array(PARTICLE_COUNT * 3);
    for (let i = 0; i < PARTICLE_COUNT; i++) {
      this.particlePos[i * 3] = (Math.random() - 0.5) * 48;
      this.particlePos[i * 3 + 1] = Math.random() * 18;
      this.particlePos[i * 3 + 2] = (Math.random() - 0.5) * 48;
      this.particleVel[i * 3] = (Math.random() - 0.5) * 0.8;
      this.particleVel[i * 3 + 1] = -0.6 - Math.random() * 0.7;
      this.particleVel[i * 3 + 2] = (Math.random() - 0.5) * 0.8;
    }
    const pGeo = new THREE.BufferGeometry();
    pGeo.setAttribute('position', new THREE.BufferAttribute(this.particlePos, 3));
    this.particleMat = new THREE.PointsMaterial({
      map: textures.softParticle,
      color: 0xffe49e,
      size: 0.36,
      transparent: true,
      opacity: 0.64,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.particles = new THREE.Points(pGeo, this.particleMat);
    this.particles.frustumCulled = false;
    scene.add(this.particles);

    // 3. Soft Depth-Faded Volumetric Sun God-Ray Shafts in Village Grove & Zone 2 Ruins (2 draw calls total via merged/few cones!)
    this.buildGodRays();
    scene.add(this.godRaysGroup);
  }

  private buildGodRays(): void {
    const makeRayMat = (colorHex: number, opacity: number) => {
      const m = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        uniforms: {
          uColor: { value: new THREE.Color(colorHex) },
          uOpacity: { value: opacity },
        },
        vertexShader: `
          varying vec2 vUv;
          varying vec3 vNormalV;
          varying vec3 vViewDir;
          void main() {
            vUv = uv;
            vec4 mv = modelViewMatrix * vec4(position, 1.0);
            vNormalV = normalize(normalMatrix * normal + vec3(0.00001));
            vViewDir = normalize(-mv.xyz + vec3(0.00001));
            gl_Position = projectionMatrix * mv;
          }
        `,
        fragmentShader: `
          precision highp float;
          uniform vec3 uColor;
          uniform float uOpacity;
          varying vec2 vUv;
          varying vec3 vNormalV;
          varying vec3 vViewDir;
          void main() {
            float edge = pow(max(abs(dot(vNormalV, vViewDir)), 0.0001), 1.8);
            float vertFade = smoothstep(0.0, 0.35, vUv.y) * smoothstep(1.0, 0.25, vUv.y);
            float alpha = edge * vertFade * uOpacity;
            gl_FragColor = vec4(uColor, clamp(alpha, 0.0, 0.35));
          }
        `,
      });
      this.godRayMats.push(m);
      return m;
    };

    const rayGeo = new THREE.CylinderGeometry(1.6, 7.2, 32, 12, 1, true);
    const warmMat = makeRayMat(0xffdca0, 0.11);
    const violetMat = makeRayMat(0xa488ff, 0.12);
    const emberMat = makeRayMat(0xff8a5c, 0.1);

    const spots: Array<{ x: number; y: number; z: number; mat: THREE.ShaderMaterial; zone: number }> = [
      // Village golden-morning rays
      { x: -12, y: 18, z: 128, mat: warmMat, zone: 0 },
      { x: 14, y: 18, z: 146, mat: warmMat, zone: 0 },
      { x: 0, y: 19, z: 108, mat: warmMat, zone: 0 },
      // Zone 2 Cursed Forest cathedral clearing rays
      { x: -80, y: 21, z: -70, mat: violetMat, zone: 2 },
      { x: -75, y: 22, z: -105, mat: violetMat, zone: 2 },
      { x: -90, y: 20, z: -92, mat: violetMat, zone: 2 },
      // Zone 4 Ash Citadel cathedral-arch rays (ember-crimson)
      { x: 65, y: 106, z: -96, mat: emberMat, zone: 4 },
      { x: 56, y: 106, z: -114, mat: emberMat, zone: 4 },
      { x: 74, y: 106, z: -128, mat: emberMat, zone: 4 },
    ];

    for (const s of spots) {
      const cone = new THREE.Mesh(rayGeo, s.mat);
      cone.position.set(s.x, s.y, s.z);
      cone.rotation.set(-0.22, 0, 0.34);
      cone.userData.zone = s.zone;
      this.godRaysGroup.add(cone);
    }
  }

  getSkyHorizonColor(): THREE.Color {
    return _curSkyHor;
  }

  getSunDirection(out: THREE.Vector3): THREE.Vector3 {
    return out.copy(_curSunDir);
  }

  update(dt: number, elapsed: number, engine: Engine, heroPos: THREE.Vector3, rebirthMorph: number): void {
    const zone = getZoneAtPosition(heroPos);
    if (zone.id !== this.currentZoneId) {
      this.currentZoneId = zone.id;
      bus.emit('story:zoneChanged', { zoneId: zone.id, name: zone.name });
    }

    const effectiveMorph = this.storyMorphOverride ?? rebirthMorph;
    const spec = BIOME_ATMO[zone.id] ?? BIOME_ATMO[0];
    const isVillage = zone.id === 0;

    _targetSunCol.setHex(spec.sunColor);
    _targetFogCol.setHex(spec.fogColor);
    _targetSkyTop.setHex(spec.skyTop);
    _targetSkyHor.setHex(spec.skyHorizon);
    _targetGrade.setHex(spec.gradeTint);
    _targetHemiSky.setHex(spec.hemiSky);
    _targetHemiGnd.setHex(spec.hemiGround);
    _targetSunDir.set(spec.sunDir[0], spec.sunDir[1], spec.sunDir[2]).normalize();

    let targetSunInt = spec.sunIntensity;
    let targetFogDens = spec.fogDensity;
    let targetMistH = spec.mistHeight;
    let targetMistD = spec.mistDensity;

    // Zone transition: cross-blend toward the nearest neighbouring biome across a boundary band,
    // so walking between zones fades sky, fog, sun and mist instead of switching at the border.
    const w = zone.id === 4 ? 0 : neighbourBlend(heroPos, zone.id);
    if (w > 0.001) {
      const n = BIOME_ATMO[_neighbour.id] ?? spec;
      _targetSunCol.lerp(_cTemp.setHex(n.sunColor), w);
      _targetFogCol.lerp(_cTemp.setHex(n.fogColor), w);
      _targetSkyTop.lerp(_cTemp.setHex(n.skyTop), w);
      _targetSkyHor.lerp(_cTemp.setHex(n.skyHorizon), w);
      _targetGrade.lerp(_cTemp.setHex(n.gradeTint), w);
      _targetHemiSky.lerp(_cTemp.setHex(n.hemiSky), w);
      _targetHemiGnd.lerp(_cTemp.setHex(n.hemiGround), w);
      _targetSunDir.lerp(_vTemp.set(n.sunDir[0], n.sunDir[1], n.sunDir[2]).normalize(), w).normalize();
      targetSunInt = THREE.MathUtils.lerp(targetSunInt, n.sunIntensity, w);
      targetFogDens = THREE.MathUtils.lerp(targetFogDens, n.fogDensity, w);
      targetMistH = THREE.MathUtils.lerp(targetMistH, n.mistHeight, w);
      targetMistD = THREE.MathUtils.lerp(targetMistD, n.mistDensity, w);
    }

    if (this.rewindScrub >= 0) {
      const k = Math.min(1, this.rewindScrub);
      // Sun scrubs BACKWARD across the sky toward a low sunrise
      const az = 0.6 - k * 2.4, el = THREE.MathUtils.lerp(0.95, 0.2, k);
      _targetSunDir.set(Math.cos(az) * Math.cos(el), Math.sin(el), Math.sin(az) * Math.cos(el)).normalize();
      const seg = Math.min(2, Math.floor(k * 3)), f = k * 3 - seg;
      const a = REWIND_KEYS[seg], b = REWIND_KEYS[seg + 1];
      const w = seg === 0 ? f : 1; // stop 0 = the zone's own storm palette
      if (seg === 0) {
        _targetSunCol.lerp(_cTemp.setHex(b[0]), w); _targetSkyTop.lerp(_cTemp.setHex(b[1]), w);
        _targetSkyHor.lerp(_cTemp.setHex(b[2]), w); _targetFogCol.lerp(_cTemp.setHex(b[3]), w);
      } else {
        _targetSunCol.setHex(a[0]).lerp(_cTemp.setHex(b[0]), f); _targetSkyTop.setHex(a[1]).lerp(_cTemp.setHex(b[1]), f);
        _targetSkyHor.setHex(a[2]).lerp(_cTemp.setHex(b[2]), f); _targetFogCol.setHex(a[3]).lerp(_cTemp.setHex(b[3]), f);
      }
      targetSunInt = THREE.MathUtils.lerp(targetSunInt, 3.6, k);
    }

    if (this.goldenHour > 0.001) {
      const g = this.goldenHour;
      // 16° elevation, low behind the parents so the family is warmly backlit
      _targetSunDir.lerp(_vTemp.set(0.33 * 0.961, 0.276, 0.944 * 0.961).normalize(), g).normalize();
      _targetSunCol.lerp(_cTemp.setHex(0xffad5c), g);
      _targetSkyHor.lerp(_cTemp.setHex(0xffb878), g);
      _targetGrade.lerp(_cTemp.setHex(0xffe2b8), g * 0.6);
      targetSunInt = THREE.MathUtils.lerp(targetSunInt, 3.9, g);
    }

    if (isVillage && effectiveMorph > 0.001) {
      _targetSunCol.lerp(_cTemp.setHex(VILLAGE_CHARRED_PALETTE.sunColor), effectiveMorph);
      _targetFogCol.lerp(_cTemp.setHex(VILLAGE_CHARRED_PALETTE.fogColor), effectiveMorph);
      _targetSkyTop.lerp(_cTemp.setHex(VILLAGE_CHARRED_PALETTE.skyTop), effectiveMorph);
      _targetSkyHor.lerp(_cTemp.setHex(VILLAGE_CHARRED_PALETTE.skyHorizon), effectiveMorph);
      _targetGrade.lerp(_cTemp.setHex(VILLAGE_CHARRED_PALETTE.gradeTint), effectiveMorph);
      _targetHemiSky.lerp(_cTemp.setHex(0x523438), effectiveMorph);
      _targetHemiGnd.lerp(_cTemp.setHex(0x1c1414), effectiveMorph);
      targetSunInt = THREE.MathUtils.lerp(spec.sunIntensity, 2.3, effectiveMorph);
      targetFogDens = THREE.MathUtils.lerp(spec.fogDensity, 0.0058, effectiveMorph);
    }

    const k = this.lastBakedZone === -1 ? 1.0 : Math.min(1, dt * 2.2);
    engine.sun.color.lerp(_targetSunCol, k);
    engine.sun.intensity += (targetSunInt - engine.sun.intensity) * k;
    engine.hemi.color.lerp(_targetHemiSky, k);
    engine.hemi.groundColor.lerp(_targetHemiGnd, k);
    engine.hemi.intensity += (spec.hemiIntensity - engine.hemi.intensity) * k;

    _curSunDir.lerp(_targetSunDir, k).normalize();
    engine.setSunDirection(_curSunDir);

    const fog = engine.scene.fog as THREE.FogExp2;
    // Fog hue locked to the sky horizon (slightly pulled toward zenith) so distance never turns muddy grey
    _targetFogCol.lerp(_targetSkyHor, 0.7).lerp(_targetSkyTop, 0.12);
    fog.color.lerp(_targetFogCol, k);
    fog.density += (targetFogDens - fog.density) * k;
    (engine.scene.background as THREE.Color).copy(fog.color);

    _curSkyTop.lerp(_targetSkyTop, k);
    _curSkyHor.lerp(_targetSkyHor, k);
    _curGrade.lerp(_targetGrade, k);

    this.skyMesh.position.copy(engine.camera.position);
    this.skyMat.uniforms.uTime.value = elapsed;
    (this.skyMat.uniforms.uTopColor.value as THREE.Color).copy(_curSkyTop);
    (this.skyMat.uniforms.uHorizonColor.value as THREE.Color).copy(_curSkyHor);
    (this.skyMat.uniforms.uSunDir.value as THREE.Vector3).copy(_curSunDir);
    (this.skyMat.uniforms.uSunColor.value as THREE.Color).copy(engine.sun.color);
    (this.skyMat.uniforms.uCloudTint.value as THREE.Color).lerp(_cTemp.setHex(spec.cloudTint), k);

    // Sync world-height valley mist color with sky horizon so distant mountains blend seamlessly!
    ValleyMistUniforms.uMistColor.value.copy(fog.color).lerp(_curSkyHor, 0.45);
    ValleyMistUniforms.uMistHeight.value += (targetMistH - ValleyMistUniforms.uMistHeight.value) * k;
    ValleyMistUniforms.uMistDensity.value += (targetMistD - ValleyMistUniforms.uMistDensity.value) * k;

    engine.setBiomeGrade(_curGrade, 1.1, zone.id === 0 && effectiveMorph < 0.3 ? 0.24 : 0.34);

    // Re-bake Physical Sky Dome into PMREMGenerator on startup and biome/morph transitions!
    const morphBucket = effectiveMorph > 0.5 ? 1 : 0;
    if (this.lastBakedZone !== zone.id || (isVillage && this.lastBakedMorphBucket !== morphBucket)) {
      this.lastBakedZone = zone.id;
      this.lastBakedMorphBucket = morphBucket;
      engine.bakeEnvironmentFromSky(this.skyMat);
    }

    // Stream god-rays per zone
    for (let i = 0; i < this.godRaysGroup.children.length; i++) {
      const ray = this.godRaysGroup.children[i];
      const rZone = ray.userData.zone as number;
      ray.visible = rZone === zone.id && !(rZone === 0 && effectiveMorph > 0.65);
    }

    // Ambient biome particles
    const pColor =
      zone.id === 0
        ? effectiveMorph > 0.5
          ? 0xff7b42
          : 0xffe999
        : zone.id === 1
          ? 0xdff4ff
          : zone.id === 2
            ? 0x9b7cff
            : 0xff6229;
    this.particleMat.color.lerp(_cTemp.setHex(pColor), k);

    const rise = zone.id >= 3 || (zone.id === 0 && effectiveMorph > 0.5);
    const fallSpeed = zone.id === 1 ? -2.2 : rise ? 2.1 : -0.32;
    const pos = this.particlePos;
    const vel = this.particleVel;
    for (let i = 0; i < PARTICLE_COUNT; i++) {
      const i3 = i * 3;
      pos[i3] += vel[i3] * dt;
      pos[i3 + 1] += (fallSpeed + vel[i3 + 1] * 0.25) * dt;
      pos[i3 + 2] += vel[i3 + 2] * dt;

      if (pos[i3] - heroPos.x > 24) pos[i3] -= 48;
      else if (pos[i3] - heroPos.x < -24) pos[i3] += 48;
      if (pos[i3 + 2] - heroPos.z > 24) pos[i3 + 2] -= 48;
      else if (pos[i3 + 2] - heroPos.z < -24) pos[i3 + 2] += 48;
      if (pos[i3 + 1] - heroPos.y > 16) pos[i3 + 1] -= 19;
      else if (pos[i3 + 1] - heroPos.y < -3) pos[i3 + 1] += 19;
    }
    (this.particles.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
  }
}

