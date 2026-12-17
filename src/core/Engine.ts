import * as THREE from 'three';
import { StableLights } from './StableLights';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { UberPostShader } from '../shaders/UberPostShader';
import { WorldMorphUniforms } from '../shaders/WorldMorphInjector';

export type Quality = 'SMOOTH' | 'HIGH' | 'ULTRA';

const SHADOW_SIZE: Record<Quality, number> = { SMOOTH: 1024, HIGH: 2048, ULTRA: 2048 };
const DPR_STEPS = [1.25, 1.0, 0.85, 0.75];
const SHADOW_EXTENT = 45; // Tight ±45m frustum snapped to exact shadow-texel increments

export interface EngineStats {
  fps: number;
  frameMs: number;
  drawCalls: number;
  triangles: number;
  dpr: number;
  quality: Quality;
}

/**
 * AAA 60 FPS WebGL Engine:
 * - Single shadow-casting Sun DirectionalLight (PCFSoftShadowMap 2048px HIGH/ULTRA, 1024px SMOOTH,
 *   ±48m frustum snapped to world-space shadow-texel increments, bias -0.0004, normalBias 0.045)
 * - ZERO shadow-casting PointLights
 * - Real-time PMREMGenerator baking the Physical Atmospheric Sky Dome into scene.environment
 * - EffectComposer -> RenderPass -> Half-Resolution UnrealBloomPass -> Single-Pass ACES UberPostShader
 * - Rolling 0.5s Dynamic Resolution Scaling (DRS) + Quality presets
 */
export class Engine {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(60, 1, 0.14, 780);
  readonly sun = new THREE.DirectionalLight(0xffe0b0, 3.5);
  readonly hemi = new THREE.HemisphereLight(0x7fa8d8, 0x2a2219, 0.42);
  readonly composer: EffectComposer;
  /** Keeps the scene light count constant (see StableLights). */
  readonly lights: StableLights;
  readonly bloomPass: UnrealBloomPass;
  readonly uberPass: ShaderPass;

  private readonly pmrem: THREE.PMREMGenerator;
  private envRT: THREE.WebGLRenderTarget | null = null;

  private lastFrameMs = 0;
  private running = false;
  private readonly updaters: Array<(dt: number, unscaledDt: number, t: number) => void> = [];
  private readonly sunOffset = new THREE.Vector3(46, 54, 34);
  private readonly focusPos = new THREE.Vector3(0, 4, 140);

  quality: Quality = 'HIGH';
  timeScale = 1.0;
  paused = false;
  debugInfo?: () => string;

  // Post-FX timers
  private impactBlackoutTimer = 0;
  private impactInvertTimer = 0;
  private impactInvertStrength = 1.0;
  private impactBlackoutStrength = 0.95;
  private bloomBoost = 0;
  private cleaveSplitTimer = 0;
  private cleaveSplitMaxDur = 0.45;
  private cleaveSplitPeak = 0;
  private shockTimer = 0;
  private shockMaxDur = 0.45;
  private shockPeak = 0;
  private speedLinesTimer = 0;
  private speedLinesMaxDur = 0.35;
  private speedLinesPeak = 0;
  private damageFlash = 0;
  private graceFlash = 0;
  private waterDrops = 0;
  private dodgeVignettePulse = 0;
  private baseVignette = 0.3;
  private readonly _projShock = new THREE.Vector3();

  // DRS & telemetry
  private dprStep = 0;
  private frames = 0;
  private acc = 0;
  private slowTime = 0;
  private fastTime = 0;
  private elapsed = 0;
  readonly stats: EngineStats = {
    fps: 60,
    frameMs: 16.6,
    drawCalls: 0,
    triangles: 0,
    dpr: 1.0,
    quality: 'HIGH',
  };
  onStatsUpdate?: (stats: EngineStats) => void;

  constructor(canvas: HTMLCanvasElement, quality: Quality = 'HIGH') {
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: false,
      powerPreference: 'high-performance',
    });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.NoToneMapping; // ACES Filmic (exposure 1.08) runs cleanly in UberPostShader
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.info.autoReset = false;

    this.scene.background = new THREE.Color(0xc9d7e3);
    this.scene.fog = new THREE.FogExp2(0xd8ccb8, 0.0034);
    // Keep PMREM sky IBL as rich specular + soft fill without washing out sun/shadow contrast
    this.scene.environmentIntensity = 0.62;

    this.pmrem = new THREE.PMREMGenerator(this.renderer);
    this.pmrem.compileEquirectangularShader();

    this.scene.add(this.hemi);

    // Single shadow-casting Sun DirectionalLight (NEVER PointLights)
    this.sun.castShadow = true;
    this.sun.shadow.camera.left = -SHADOW_EXTENT;
    this.sun.shadow.camera.right = SHADOW_EXTENT;
    this.sun.shadow.camera.top = SHADOW_EXTENT;
    this.sun.shadow.camera.bottom = -SHADOW_EXTENT;
    this.sun.shadow.camera.near = 2;
    this.sun.shadow.camera.far = 195;
    this.sun.shadow.bias = -0.00035;
    this.sun.shadow.normalBias = 0.04;
    this.sun.shadow.radius = 1.6; // crisp PCF edge (soft only at the penumbra)
    this.scene.add(this.sun, this.sun.target);

    // Post-processing pipeline: RenderPass -> Half-Res Bloom -> UberPostShader
    this.lights = new StableLights(this.scene, this.camera);
    this.composer = new EffectComposer(this.renderer);
    const renderPass = new RenderPass(this.scene, this.camera);
    this.composer.addPass(renderPass);

    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(Math.max(1, Math.floor(innerWidth * 0.5)), Math.max(1, Math.floor(innerHeight * 0.5))),
      0.45,
      0.45,
      0.9,
    );
    this.composer.addPass(this.bloomPass);

    this.uberPass = new ShaderPass(UberPostShader);
    this.composer.addPass(this.uberPass);

    this.setQuality(quality);
    this.applyDpr();

    window.addEventListener('resize', () => this.resize());
  }

  /** Renders the live Physical Atmospheric Sky Dome into PMREMGenerator -> scene.environment for rich PBR reflections! */
  /**
   * Compile every shader program and upload every texture up front (during the loading screen),
   * including zone-streamed batches that are currently hidden. Otherwise the first frame a biome
   * becomes visible stalls for 0.5-2 s while the GPU compiles and uploads.
   */
  async prewarm(): Promise<void> {
    this.lights.adoptAll();
    const hidden: THREE.Object3D[] = [];
    const culled: THREE.Object3D[] = [];
    this.scene.traverse((o) => {
      if (!o.visible) { hidden.push(o); o.visible = true; }
      if (o.frustumCulled) { culled.push(o); o.frustumCulled = false; }
    });
    try {
      await this.renderer.compileAsync(this.scene, this.camera);
      // The composer draws the scene into a linear render target, which needs its own program
      // variants (output colour space). Without this, anything first seen in-game compiles then.
      this.renderer.setRenderTarget(this.composer.readBuffer);
      await this.renderer.compileAsync(this.scene, this.camera);
      this.renderer.setRenderTarget(null);
      this.scene.traverse((o) => {
        const mat = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
        if (!mat) return;
        for (const m of Array.isArray(mat) ? mat : [mat]) {
          for (const v of Object.values(m)) if (v instanceof THREE.Texture) this.renderer.initTexture(v);
        }
      });
      // One full draw also builds shadow-depth programs and uploads instance buffers.
      this.lights.beforeRender();
      this.renderer.render(this.scene, this.camera);
    } finally {
      for (const o of hidden) o.visible = false;
      for (const o of culled) o.frustumCulled = true;
    }
  }

  bakeEnvironmentFromSky(skyMaterial: THREE.ShaderMaterial): void {
    const envScene = new THREE.Scene();
    const domeGeo = new THREE.SphereGeometry(50, 24, 16);
    const dome = new THREE.Mesh(domeGeo, skyMaterial);
    envScene.add(dome);
    const nextRT = this.pmrem.fromScene(envScene, 0.035);
    domeGeo.dispose();

    const prev = this.envRT;
    this.envRT = nextRT;
    this.scene.environment = nextRT.texture;
    if (prev) prev.dispose();
  }

  setQuality(q: Quality): void {
    this.quality = q;
    this.stats.quality = q;
    const s = SHADOW_SIZE[q];
    this.sun.shadow.mapSize.set(s, s);
    this.sun.shadow.map?.dispose();
    this.sun.shadow.map = null;
    this.bloomPass.enabled = q !== 'SMOOTH' || this.bloomBoost > 0.01;
    if (q === 'SMOOTH' && this.dprStep < 1) {
      this.dprStep = 1;
      this.applyDpr();
    } else if (q === 'ULTRA' && this.dprStep > 0) {
      this.dprStep = 0;
      this.applyDpr();
    }
  }

  setSunDirection(dir: THREE.Vector3): void {
    this.sunOffset.copy(dir).normalize().multiplyScalar(84);
  }

  getSunDirection(out: THREE.Vector3): THREE.Vector3 {
    return out.copy(this.sunOffset).normalize();
  }

  /** Alias kept for compatibility with src/game/TestScene.ts. */
  followSun(target: THREE.Vector3): void {
    this.updateSunFollow(target);
  }

  /** Keeps the single shadow frustum centered on the hero & snapped to exact shadow-texel increments (ZERO shimmer!). */
  updateSunFollow(target: THREE.Vector3): void {
    const mapSize = SHADOW_SIZE[this.quality];
    const texelSize = (SHADOW_EXTENT * 2) / mapSize;
    const sx = Math.round(target.x / texelSize) * texelSize;
    const sy = Math.round(target.y / texelSize) * texelSize;
    const sz = Math.round(target.z / texelSize) * texelSize;
    this.focusPos.set(sx, sy, sz);
    this.sun.target.position.copy(this.focusPos);
    this.sun.position.copy(this.focusPos).add(this.sunOffset);
  }

  triggerImpactFrame(
    blackoutMs: number,
    invertMs: number,
    bloomBoost = 1.4,
    blackoutStrength = 0.95,
    invertStrength = 1.0,
  ): void {
    this.impactBlackoutTimer = Math.max(this.impactBlackoutTimer, blackoutMs * 0.001);
    this.impactInvertTimer = Math.max(this.impactInvertTimer, (blackoutMs + invertMs) * 0.001);
    this.impactBlackoutStrength = Math.max(this.impactBlackoutStrength, blackoutStrength);
    this.impactInvertStrength = Math.max(this.impactInvertStrength, invertStrength);
    this.bloomBoost = Math.max(this.bloomBoost, bloomBoost);
  }

  /** Fires a screen-space radial shockwave distortion ring expanding from a 3D world impact point! */
  triggerRadialShockwave(worldPos: THREE.Vector3, strength = 0.9, duration = 0.42): void {
    this._projShock.copy(worldPos).project(this.camera);
    const sx = THREE.MathUtils.clamp(this._projShock.x * 0.5 + 0.5, 0.1, 0.9);
    const sy = THREE.MathUtils.clamp(this._projShock.y * 0.5 + 0.5, 0.1, 0.9);
    (this.uberPass.uniforms.uShockCenter.value as THREE.Vector2).set(sx, sy);
    this.shockPeak = strength;
    this.shockMaxDur = Math.max(0.08, duration);
    this.shockTimer = this.shockMaxDur;
  }

  /** Flashes radial anime speed-lines at viewport edges (Aerial Dash Surge & detonation bursts). */
  triggerSpeedLines(intensity = 0.9, duration = 0.38): void {
    this.speedLinesPeak = Math.max(this.speedLinesPeak, intensity);
    this.speedLinesMaxDur = Math.max(0.08, duration);
    this.speedLinesTimer = Math.max(this.speedLinesTimer, duration);
  }

  triggerCleaveSplit(lines: Array<[number, number, number, number]>, amount: number, duration: number): void {
    const arr = this.uberPass.uniforms.uCutLines.value as THREE.Vector4[];
    const count = Math.min(3, lines.length);
    for (let i = 0; i < count; i++) {
      arr[i].set(lines[i][0], lines[i][1], lines[i][2], lines[i][3]);
    }
    this.uberPass.uniforms.uCutCount.value = count;
    this.cleaveSplitPeak = amount;
    this.cleaveSplitMaxDur = Math.max(0.05, duration);
    this.cleaveSplitTimer = duration;
  }

  triggerDamageFlash(intensity = 0.85): void {
    this.damageFlash = Math.max(this.damageFlash, intensity);
  }

  triggerGraceFlash(intensity = 0.9): void {
    this.graceFlash = Math.max(this.graceFlash, intensity);
  }

  triggerWaterDrops(intensity = 1.0): void {
    this.waterDrops = Math.max(this.waterDrops, Math.min(1.0, intensity));
  }

  /** Subtle brief bloom accent (e.g. +0.35 on Sekiro Perfect Parry) with zero B&W blackout. */
  pulseBloom(boost = 0.35): void {
    this.bloomBoost = Math.max(this.bloomBoost, boost);
  }

  /** Faint brief dark edge vignette pulse on Perfect Dodge. */
  pulseDodgeVignette(amount = 0.24): void {
    this.dodgeVignettePulse = Math.max(this.dodgeVignettePulse, amount);
  }

  setSlashFocus(amount: number): void {
    this.uberPass.uniforms.uSlashFocus.value = amount;
  }

  setTimeReverseFx(amount: number): void {
    this.uberPass.uniforms.uTimeReverse.value = amount;
  }

  setBiomeGrade(tint: THREE.Color, exposure = 1.08, vignette = 0.3): void {
    (this.uberPass.uniforms.uBiomeTint.value as THREE.Color).copy(tint);
    this.uberPass.uniforms.uExposure.value = exposure;
    this.baseVignette = vignette;
    this.uberPass.uniforms.uVignette.value = vignette + this.dodgeVignettePulse;
  }

  onUpdate(fn: (dt: number, unscaledDt: number, t: number) => void): void {
    this.updaters.push(fn);
  }

  applyDpr(): void {
    const cap = this.quality === 'ULTRA' ? 1.5 : DPR_STEPS[this.dprStep];
    const dpr = this.fixedSize ? 1 : Math.min(window.devicePixelRatio || 1, cap);
    this.renderer.setPixelRatio(dpr);
    this.stats.dpr = dpr;
    this.resize();
  }

  resize(): void {
    const w = Math.max(1, this.fixedSize?.[0] ?? window.innerWidth);
    const h = Math.max(1, this.fixedSize?.[1] ?? window.innerHeight);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.composer.setSize(w, h);
    this.composer.setPixelRatio(this.renderer.getPixelRatio());
    this.bloomPass.setSize(Math.max(1, Math.floor(w * 0.5)), Math.max(1, Math.floor(h * 0.5)));
    (this.uberPass.uniforms.uResolution.value as THREE.Vector2).set(w, h);
  }

  private updatePostFx(unscaledDt: number): void {
    const u = this.uberPass.uniforms;
    u.uTime.value = this.elapsed;

    if (this.impactBlackoutTimer > 0) {
      this.impactBlackoutTimer = Math.max(0, this.impactBlackoutTimer - unscaledDt);
      u.uBlackoutDip.value = this.impactBlackoutStrength;
      u.uImpactInvert.value = 0.0;
    } else if (this.impactInvertTimer > 0) {
      this.impactInvertTimer = Math.max(0, this.impactInvertTimer - unscaledDt);
      u.uBlackoutDip.value = 0.0;
      u.uImpactInvert.value = this.impactInvertStrength;
    } else {
      u.uBlackoutDip.value = 0.0;
      u.uImpactInvert.value = 0.0;
      this.impactBlackoutStrength = 0.95;
      this.impactInvertStrength = 1.0;
    }

    if (this.shockTimer > 0) {
      this.shockTimer = Math.max(0, this.shockTimer - unscaledDt);
      const prog = 1 - this.shockTimer / this.shockMaxDur;
      u.uShockRadius.value = prog * 1.15;
      u.uShockStrength.value = this.shockPeak * (1 - prog);
    } else {
      u.uShockStrength.value = 0.0;
    }

    if (this.speedLinesTimer > 0) {
      this.speedLinesTimer = Math.max(0, this.speedLinesTimer - unscaledDt);
      const ratio = this.speedLinesTimer / this.speedLinesMaxDur;
      u.uSpeedLines.value = this.speedLinesPeak * ratio;
      if (this.speedLinesTimer <= 0) this.speedLinesPeak = 0;
    } else {
      u.uSpeedLines.value = 0.0;
    }

    if (this.cleaveSplitTimer > 0) {
      this.cleaveSplitTimer = Math.max(0, this.cleaveSplitTimer - unscaledDt);
      const ratio = this.cleaveSplitTimer / this.cleaveSplitMaxDur;
      u.uCutSplitAmount.value = this.cleaveSplitPeak * Math.pow(ratio, 0.55);
      if (this.cleaveSplitTimer <= 0) {
        u.uCutCount.value = 0;
        u.uCutSplitAmount.value = 0;
      }
    }

    if (this.bloomBoost > 0) {
      this.bloomBoost = Math.max(0, this.bloomBoost - unscaledDt * 4.8);
    }
    this.bloomPass.strength = 0.45 + this.bloomBoost;
    this.bloomPass.enabled = this.quality !== 'SMOOTH' || this.bloomBoost > 0.05;

    if (this.damageFlash > 0) {
      this.damageFlash = Math.max(0, this.damageFlash - unscaledDt * 2.4);
      u.uDamageFlash.value = this.damageFlash;
    }
    if (this.graceFlash > 0) {
      this.graceFlash = Math.max(0, this.graceFlash - unscaledDt * 1.4);
      u.uGraceFlash.value = this.graceFlash;
    }
    if (this.waterDrops > 0) {
      this.waterDrops = Math.max(0, this.waterDrops - unscaledDt * 0.28);
      u.uWaterDrops.value = this.waterDrops;
    }
    if (this.dodgeVignettePulse > 0) {
      this.dodgeVignettePulse = Math.max(0, this.dodgeVignettePulse - unscaledDt * 1.6);
      u.uVignette.value = this.baseVignette + this.dodgeVignettePulse;
    }
  }

  /** DEV teaser recorder: when true the rAF loop stops advancing and step() drives every frame. */
  manualStep = false;
  /** DEV teaser recorder: runs after the updaters, right before the frame is rendered (camera overrides). */
  beforeRender: (() => void) | null = null;
  /** DEV teaser recorder: render at this exact size instead of the window size. */
  fixedSize: [number, number] | null = null;

  start(): void {
    if (this.running) return;
    this.running = true;
    this.lastFrameMs = performance.now();
    const loop = () => {
      requestAnimationFrame(loop);
      const now = performance.now();
      const rawDt = Math.min((now - this.lastFrameMs) * 0.001, 0.05);
      this.lastFrameMs = now;
      if (this.manualStep) return;
      this.frame(rawDt);
      this.measure(rawDt);
    };
    loop();
  }

  /** Advance and render exactly one frame of rawDt seconds (used by the DEV teaser recorder). */
  step(rawDt: number, render = true): void {
    this.frame(rawDt, render);
  }

  private frame(rawDt: number, render = true): void {
    const unscaledDt = this.paused ? 0 : rawDt;
    const dt = unscaledDt * this.timeScale;
    this.elapsed += dt;
    WorldMorphUniforms.uTime.value = this.elapsed;

    for (let i = 0; i < this.updaters.length; i++) {
      this.updaters[i](dt, unscaledDt, this.elapsed);
    }
    this.updatePostFx(rawDt);
    if (!render) return;
    this.beforeRender?.();

    this.renderer.info.reset();
    this.lights.beforeRender();
    this.composer.render();
  }

  private measure(dt: number): void {
    this.frames++;
    this.acc += dt;
    if (this.acc < 0.5) return;
    const fps = this.frames / this.acc;
    this.stats.fps = fps;
    this.stats.frameMs = (this.acc / this.frames) * 1000;
    this.stats.drawCalls = this.renderer.info.render.calls;
    this.stats.triangles = this.renderer.info.render.triangles;
    this.frames = 0;
    this.acc = 0;

    if (this.quality !== 'ULTRA') {
      if (fps < 50) {
        this.slowTime += 0.5;
        this.fastTime = 0;
        if (this.slowTime >= 0.5 && this.dprStep < DPR_STEPS.length - 1) {
          this.dprStep++;
          this.slowTime = 0;
          this.applyDpr();
        }
      } else if (fps > 58) {
        this.fastTime += 0.5;
        this.slowTime = 0;
        if (this.fastTime >= 3.0 && this.dprStep > 0) {
          this.dprStep--;
          this.fastTime = 0;
          this.applyDpr();
        }
      } else {
        this.slowTime = 0;
        this.fastTime = 0;
      }
    }

    this.onStatsUpdate?.(this.stats);
  }
}
