import * as THREE from 'three';
import type { BakedTextures } from '../shaders/TextureBaker';
import { bus, type TelegraphColor } from '../core/EventBus';

const _target = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _side = new THREE.Vector3();

/** Camera-facing quad: billboarding is done in the vertex shader so no per-frame CPU work. */
const BILLBOARD_VERT = /* glsl */ `
  uniform float uScale;
  uniform float uAspect;
  varying vec2 vUv;
  void main() {
    vUv = uv;
    vec4 mv = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
    mv.xy += vec2(position.x, position.y * uAspect) * uScale;
    gl_Position = projectionMatrix * mv;
  }
`;

/** Ethereal soul-flame: noise-eroded rising tongues, warm gold core, sky-blue outer wisps. */
const FLAME_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uSeed;
  uniform float uFlare;
  uniform float uIntensity;
  uniform vec3 uCore;
  uniform vec3 uOuter;
  uniform vec3 uFlareCol;
  varying vec2 vUv;
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + 1.0), f.x), f.y);
  }
  float fbm(vec2 p) {
    float v = 0.0, a = 0.5;
    for (int i = 0; i < 4; i++) { v += a * noise(p); p = p * 2.03 + 1.7; a *= 0.5; }
    return v;
  }
  void main() {
    vec2 p = vUv * 2.0 - 1.0;
    float t = uTime + uSeed * 7.0;
    float h = clamp((p.y + 0.55) / 1.55, 0.0, 1.0);
    float n = fbm(vec2(p.x * 2.4 + uSeed, p.y * 1.7 - t * 1.9));
    float n2 = fbm(vec2(p.x * 4.1 - uSeed, p.y * 2.6 - t * 2.7));
    float sway = (n - 0.5) * 0.55 * h + sin(t * 2.1 + p.y * 3.0) * 0.06 * h;
    float width = mix(0.5, 0.03, pow(h, 0.75));
    float dx = abs(p.x + sway);
    float body = smoothstep(width, width * 0.25, dx)
      * (1.0 - smoothstep(0.55, 1.0, p.y + n2 * 0.45))
      * smoothstep(-0.8, -0.45, p.y);
    float tongues = smoothstep(0.2, 0.6, n2 + (1.0 - h) * 0.55);
    float a = body * tongues;
    float core = exp(-(p.x * p.x * 9.0 + (p.y + 0.2) * (p.y + 0.2) * 5.0));
    float halo = exp(-dot(p, p) * 2.6) * 0.18;
    vec3 col = mix(uOuter, uCore, clamp(core * 1.3 + (1.0 - h) * 0.35, 0.0, 1.0));
    vec3 c = col * a * 1.15 + uCore * core * 0.85 + uOuter * halo;
    c = mix(c, uFlareCol * (a + core * 0.9 + halo * 0.7) * 0.92, clamp(uFlare, 0.0, 1.0) * 0.65);
    gl_FragColor = vec4(min(c * uIntensity, vec3(2.2)), 1.0);
  }
`;

/** Crisp 4-point starburst (+ faint diagonal rays) for the Deepwoken-style parry flash. */
const STAR_FRAG = /* glsl */ `
  uniform vec3 uColor;
  uniform float uIntensity;
  varying vec2 vUv;
  void main() {
    vec2 p = vUv * 2.0 - 1.0;
    float r = length(p);
    float ray = exp(-abs(p.x) * 46.0) * exp(-abs(p.y) * 2.6) + exp(-abs(p.y) * 46.0) * exp(-abs(p.x) * 2.6);
    vec2 q = vec2(p.x + p.y, p.x - p.y) * 0.7071;
    float diag = (exp(-abs(q.x) * 60.0) * exp(-abs(q.y) * 6.0) + exp(-abs(q.y) * 60.0) * exp(-abs(q.x) * 6.0)) * 0.45;
    float s = ray + diag + exp(-r * 7.0) * 1.2;
    s *= 1.0 - smoothstep(0.8, 1.0, r);
    gl_FragColor = vec4(min(uColor * s * uIntensity, vec3(2.4)), 1.0);
  }
`;

function billboard(frag: string, uniforms: Record<string, THREE.IUniform>): THREE.Mesh {
  const mat = new THREE.ShaderMaterial({
    uniforms: { uScale: { value: 1 }, uAspect: { value: 1 }, ...uniforms },
    vertexShader: BILLBOARD_VERT,
    fragmentShader: frag,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat);
  m.frustumCulled = false;
  return m;
}

const FLARE_HEX: Record<TelegraphColor, number> = { GOLD: 0xfff4c8, CRIMSON: 0xff1a2a, CYAN: 0x4ff6ff };

/**
 * The Parents' Spirit Flame — ONE soulful companion flame that trails beside the hero's shoulder on a
 * damped spring (never a mechanical orbit), and flares as the diegetic combat telegraph:
 *   GOLD = parry now (white-gold starburst + SHING), CRIMSON = dodge/jump (deep red pulse + horn),
 *   CYAN = sliceable construct (prism glint + chime). Also hosts the Parents' Grace dome and the
 *   Outro sacrifice barrier (crack + shatter).
 */
export class DualWispGuide {
  readonly group = new THREE.Group();
  private readonly flame: THREE.Mesh;
  private readonly wisp: THREE.Mesh;
  private readonly star: THREE.Mesh;
  private readonly motes: THREE.Points;
  private readonly moteData: Float32Array;
  private readonly guideRibbon: THREE.Mesh;
  private readonly graceDome: THREE.Mesh;
  private readonly crackDome: THREE.Mesh;
  private readonly pointLight: THREE.PointLight; // Non-shadow warm fill only!
  visible = false;
  climaxMode = false;
  private time = 0;
  private graceTimer = 0;
  private flareTimer = 0;
  private flareKind: TelegraphColor = 'GOLD';
  private readonly objectivePos = new THREE.Vector3(-88, 3, 52);
  private readonly pos = new THREE.Vector3(0, 6, 140);
  private readonly vel = new THREE.Vector3();
  private readonly climaxPos = new THREE.Vector3();
  private readonly lastHero = new THREE.Vector3();
  private readonly shoulderSide = 1;

  constructor(scene: THREE.Scene, textures: BakedTextures) {
    const flameUniforms = (seed: number, core: number, outer: number) => ({
      uTime: { value: 0 }, uSeed: { value: seed }, uFlare: { value: 0 }, uIntensity: { value: 1 },
      uCore: { value: new THREE.Color(core) }, uOuter: { value: new THREE.Color(outer) },
      uFlareCol: { value: new THREE.Color(0xfff4c8) },
    });
    this.flame = billboard(FLAME_FRAG, flameUniforms(0.0, 0xffd36a, 0xff9a3a));
    this.wisp = billboard(FLAME_FRAG, flameUniforms(3.7, 0xbff6ff, 0x3fb8ff));
    this.setScale(this.flame, 0.62, 1.45);
    this.setScale(this.wisp, 0.95, 1.35);
    (this.wisp.material as THREE.ShaderMaterial).uniforms.uIntensity.value = 0.55;
    this.star = billboard(STAR_FRAG, { uColor: { value: new THREE.Color(0xfff4c8) }, uIntensity: { value: 0 } });
    this.star.visible = false;

    // Rising spark motes (one Points draw call, CPU-advanced, 24 particles)
    const MOTES = 24;
    const mp = new Float32Array(MOTES * 3);
    this.moteData = new Float32Array(MOTES * 4); // ox, oz, life, speed
    for (let i = 0; i < MOTES; i++) {
      this.moteData[i * 4 + 2] = Math.random();
      this.moteData[i * 4 + 3] = 0.6 + Math.random() * 0.8;
    }
    const mg = new THREE.BufferGeometry();
    mg.setAttribute('position', new THREE.BufferAttribute(mp, 3).setUsage(THREE.DynamicDrawUsage));
    this.motes = new THREE.Points(mg, new THREE.PointsMaterial({
      color: 0xffe6a0, size: 0.07, map: textures.softParticle, transparent: true, opacity: 0.9,
      blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    this.motes.frustumCulled = false;

    this.pointLight = new THREE.PointLight(0xffdca0, 1.2, 12, 1.8);
    this.pointLight.castShadow = false;

    const ribbonGeo = new THREE.PlaneGeometry(0.32, 6.5, 1, 8);
    ribbonGeo.rotateX(-Math.PI / 2);
    ribbonGeo.translate(0, 0, 3.25);
    this.guideRibbon = new THREE.Mesh(ribbonGeo, new THREE.MeshBasicMaterial({
      color: 0xffe29a, map: textures.softParticle, transparent: true, opacity: 0.42,
      blending: THREE.AdditiveBlending, side: THREE.DoubleSide, depthWrite: false,
    }));

    const domeGeo = new THREE.SphereGeometry(3.2, 32, 20);
    this.graceDome = new THREE.Mesh(domeGeo, new THREE.MeshBasicMaterial({
      color: 0xffe08a, transparent: true, opacity: 0, blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide, depthWrite: false,
    }));
    this.graceDome.visible = false;
    this.crackDome = new THREE.Mesh(domeGeo, new THREE.MeshBasicMaterial({
      color: 0xfff6d8, map: this.bakeCrackTexture(), transparent: true, opacity: 0,
      blending: THREE.AdditiveBlending, side: THREE.DoubleSide, depthWrite: false,
    }));
    this.crackDome.visible = false;

    this.group.add(this.wisp, this.flame, this.star, this.motes, this.pointLight, this.guideRibbon, this.graceDome, this.crackDome);
    this.group.visible = false;
    scene.add(this.group);

    // Diegetic telegraph: every attacker already announces its windup with a telegraph cue.
    bus.on('audio:sfx', ({ name }) => {
      if (name === 'telegraph_gold') this.flare('GOLD');
      else if (name === 'telegraph_crimson') this.flare('CRIMSON');
      else if (name === 'telegraph_cyan') this.flare('CYAN');
    });
    bus.on('combat:perfectParry', () => this.flare('GOLD', 0.25));
  }

  private setScale(m: THREE.Mesh, size: number, aspect: number): void {
    const u = (m.material as THREE.ShaderMaterial).uniforms;
    u.uScale.value = size;
    u.uAspect.value = aspect;
  }

  private bakeCrackTexture(): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = c.height = 256;
    const g = c.getContext('2d')!;
    g.fillStyle = '#000';
    g.fillRect(0, 0, 256, 256);
    g.strokeStyle = '#fff';
    g.lineCap = 'round';
    const branch = (x: number, y: number, a: number, len: number, w: number, depth: number): void => {
      if (depth <= 0 || len < 4) return;
      let cx = x, cy = y;
      g.lineWidth = w;
      g.beginPath();
      g.moveTo(cx, cy);
      for (let i = 0; i < 4; i++) {
        a += (Math.random() - 0.5) * 0.7;
        cx += Math.cos(a) * len / 4;
        cy += Math.sin(a) * len / 4;
        g.lineTo(cx, cy);
      }
      g.stroke();
      branch(cx, cy, a + 0.6, len * 0.65, w * 0.7, depth - 1);
      branch(cx, cy, a - 0.5, len * 0.6, w * 0.7, depth - 1);
    };
    for (let i = 0; i < 7; i++) branch(128, 128, (i / 7) * Math.PI * 2, 70, 3, 4);
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(3, 2);
    return tex;
  }

  /** Telegraph flare on the companion flame (also callable directly by any attacker). */
  flare(kind: TelegraphColor, duration = 0.45): void {
    if (!this.visible || this.climaxMode) return;
    this.flareKind = kind;
    this.flareTimer = duration;
    const hex = FLARE_HEX[kind];
    for (const m of [this.flame, this.wisp]) (m.material as THREE.ShaderMaterial).uniforms.uFlareCol.value.setHex(hex);
    (this.star.material as THREE.ShaderMaterial).uniforms.uColor.value.setHex(kind === 'CRIMSON' ? 0xff3a2a : hex);
    this.star.visible = kind !== 'CRIMSON';
  }

  setVisible(v: boolean): void {
    this.visible = v;
    this.group.visible = v;
  }

  setObjective(pos: THREE.Vector3): void {
    this.objectivePos.copy(pos);
  }

  triggerParentsGraceDome(heroPos: THREE.Vector3): void {
    this.graceTimer = 1.6;
    this.graceDome.position.copy(heroPos);
    this.graceDome.position.y += 1.2;
    this.graceDome.visible = true;
    this.graceDome.scale.setScalar(0.3);
  }

  /** Outro Beat 2: the flame streaks to `pos` and becomes the barrier between hero and beam. */
  enterClimaxShield(pos: THREE.Vector3, _lookAtPos: THREE.Vector3): void {
    this.climaxMode = true;
    this.setVisible(true);
    this.climaxPos.copy(pos);
    this.graceDome.visible = false;
    this.crackDome.visible = false;
    this.guideRibbon.visible = false;
    this.star.visible = false;
  }

  /** 0..1 barrier strength; `crack` 0..1 spiderweb fracture. */
  setClimaxBarrier(strength: number, crack: number): void {
    this.graceDome.visible = strength > 0.01;
    this.crackDome.visible = crack > 0.01 && strength > 0.01;
    this.graceDome.position.copy(this.climaxPos);
    this.crackDome.position.copy(this.climaxPos);
    const s = 0.4 + strength * 0.85;
    this.graceDome.scale.set(s, s * 0.82, s);
    this.crackDome.scale.copy(this.graceDome.scale).multiplyScalar(1.01);
    const flick = 0.85 + 0.15 * Math.sin(this.time * 31);
    (this.graceDome.material as THREE.MeshBasicMaterial).opacity = strength * 0.16 * flick;
    (this.graceDome.material as THREE.MeshBasicMaterial).color.setHex(Math.sin(this.time * 4) > 0 ? 0xffe08a : 0x8fe8ff);
    (this.crackDome.material as THREE.MeshBasicMaterial).opacity = crack * strength * (0.6 + 0.4 * flick);
  }

  exitClimaxShield(): void {
    this.climaxMode = false;
    this.graceDome.visible = false;
    this.crackDome.visible = false;
    this.guideRibbon.visible = true;
  }

  update(dt: number, heroPos: THREE.Vector3, heroYaw = 0, heroVel?: THREE.Vector3): void {
    if (!this.visible) return;
    this.time += dt;
    const fu = (this.flame.material as THREE.ShaderMaterial).uniforms;
    const wu = (this.wisp.material as THREE.ShaderMaterial).uniforms;
    fu.uTime.value = wu.uTime.value = this.time;

    if (this.climaxMode) {
      // Flame streaks forward and hangs blazing at the barrier's heart.
      _target.copy(this.climaxPos);
      _target.y += 2.6;
      this.pos.lerp(_target, Math.min(1, dt * 5));
      this.placeFlame(1.6 + Math.sin(this.time * 9) * 0.1, 0);
      this.pointLight.intensity = 3.0 + Math.sin(this.time * 7) * 0.5;
      this.updateMotes(dt, 1.8);
      return;
    }

    // Spring-follow a point just behind and above one shoulder; swap shoulders only after
    // the hero turns hard for a while (keeps it out of the camera line, never orbits).
    const sx = Math.cos(heroYaw), sz = -Math.sin(heroYaw);
    _side.set(sx, 0, sz);
    const fx = Math.sin(heroYaw), fz = Math.cos(heroYaw);
    const speed = heroVel ? Math.hypot(heroVel.x, heroVel.z) : 0;
    const lag = Math.min(1.6, speed * 0.06); // curve further behind when sprinting/flying
    _target.set(
      heroPos.x - _side.x * 0.75 * this.shoulderSide - fx * (0.35 + lag),
      heroPos.y + 1.95 + Math.sin(this.time * 1.7) * 0.12 + (heroVel ? THREE.MathUtils.clamp(-heroVel.y * 0.03, -0.4, 0.4) : 0),
      heroPos.z - _side.z * 0.75 * this.shoulderSide - fz * (0.35 + lag),
    );
    if (this.lastHero.distanceToSquared(heroPos) > 400) this.pos.copy(_target); // teleports
    this.lastHero.copy(heroPos);
    // Critically-damped-ish spring
    const k = 38, c = 11;
    _dir.subVectors(_target, this.pos).multiplyScalar(k);
    _dir.addScaledVector(this.vel, -c);
    this.vel.addScaledVector(_dir, dt);
    this.pos.addScaledVector(this.vel, dt);

    // Telegraph flare envelope
    let flare = 0;
    if (this.flareTimer > 0) {
      this.flareTimer = Math.max(0, this.flareTimer - dt);
      flare = Math.min(1, this.flareTimer / 0.12) * (this.flareKind === 'CRIMSON' ? 0.6 + 0.4 * Math.sin(this.time * 40) : 1);
    }
    fu.uFlare.value = wu.uFlare.value = flare;
    const pulse = this.flareKind === 'CRIMSON' ? 0.16 : 0.24;
    this.placeFlame(1 + flare * pulse, flare);
    const su = (this.star.material as THREE.ShaderMaterial).uniforms;
    if (this.star.visible) {
      const p = 1 - this.flareTimer / 0.45;
      su.uIntensity.value = flare * 0.68;
      su.uScale.value = 0.32 + Math.min(1, p * 4) * 0.65;
      if (this.flareTimer <= 0) this.star.visible = false;
    }
    this.pointLight.intensity = 0.65 + flare * 0.95;
    this.pointLight.color.setHex(flare > 0.05 ? FLARE_HEX[this.flareKind] : 0xffdca0);
    this.updateMotes(dt, 1);

    // Pathfinding light ribbon toward the next objective
    _dir.subVectors(this.objectivePos, heroPos);
    const dist = _dir.length();
    if (dist > 8) {
      this.guideRibbon.visible = true;
      this.guideRibbon.position.set(heroPos.x, heroPos.y + 1.4, heroPos.z);
      const yaw = Math.atan2(_dir.x, _dir.z);
      const pitch = -Math.asin(THREE.MathUtils.clamp(_dir.y / Math.max(dist, 0.01), -0.8, 0.8));
      this.guideRibbon.rotation.set(pitch, yaw, 0, 'YXZ');
      (this.guideRibbon.material as THREE.MeshBasicMaterial).opacity = 0.16 + 0.18 * (0.5 + 0.5 * Math.sin(this.time * 3.1));
    } else {
      this.guideRibbon.visible = false;
    }

    if (this.graceTimer > 0) {
      this.graceTimer = Math.max(0, this.graceTimer - dt);
      const t = 1 - this.graceTimer / 1.6;
      this.graceDome.scale.setScalar(0.5 + t * 2.2);
      (this.graceDome.material as THREE.MeshBasicMaterial).opacity = (1 - t) * 0.55;
      if (this.graceTimer <= 0) this.graceDome.visible = false;
    }
  }

  private placeFlame(scale: number, flare: number): void {
    this.flame.position.copy(this.pos);
    this.wisp.position.copy(this.pos);
    this.wisp.position.y += 0.08;
    this.star.position.copy(this.pos);
    this.pointLight.position.copy(this.pos);
    this.setScale(this.flame, 0.62 * scale, 1.45);
    this.setScale(this.wisp, 0.95 * scale * (1 + flare * 0.25), 1.35);
  }

  private updateMotes(dt: number, spread: number): void {
    const arr = this.motes.geometry.attributes.position.array as Float32Array;
    const d = this.moteData;
    for (let i = 0; i < d.length / 4; i++) {
      d[i * 4 + 2] += dt * d[i * 4 + 3] * 0.9;
      if (d[i * 4 + 2] >= 1) {
        d[i * 4 + 2] = 0;
        d[i * 4] = (Math.random() - 0.5) * 0.35 * spread;
        d[i * 4 + 1] = (Math.random() - 0.5) * 0.35 * spread;
      }
      const life = d[i * 4 + 2];
      arr[i * 3] = this.pos.x + d[i * 4] * (1 + life) + Math.sin(this.time * 3 + i) * 0.04;
      arr[i * 3 + 1] = this.pos.y - 0.15 + life * 0.9 * spread;
      arr[i * 3 + 2] = this.pos.z + d[i * 4 + 1] * (1 + life);
    }
    this.motes.geometry.attributes.position.needsUpdate = true;
    (this.motes.material as THREE.PointsMaterial).opacity = 0.9;
  }
}
