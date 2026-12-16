import * as THREE from 'three';

import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';

export type Quality = 'SMOOTH' | 'HIGH' | 'ULTRA';

const SHADOW_SIZE: Record<Quality, number> = { SMOOTH: 512, HIGH: 1024, ULTRA: 2048 };
const DPR_STEPS = [1.25, 1.0, 0.85, 0.75];

/** Renderer, single sun shadow, resize, main loop, dynamic resolution scaling, F3 overlay. */
export class Engine {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(60, 1, 0.1, 600);
  readonly sun = new THREE.DirectionalLight(0xffd79a, 2.4);
  private readonly clock = new THREE.Timer();
  private readonly composer: EffectComposer;
  readonly impact = { value: 0 };
  private readonly fpsEl: HTMLElement;
  private updaters: Array<(dt: number, t: number) => void> = [];
  private dprStep = 0;
  private frames = 0;
  private acc = 0;
  private slowTime = 0;
  private fastTime = 0;
  private showFps = false;
  private fps = 60;

  constructor(canvas: HTMLCanvasElement, fpsEl: HTMLElement, quality: Quality = 'HIGH') {
    this.fpsEl = fpsEl;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.composer.addPass(new UnrealBloomPass(new THREE.Vector2(1, 1), 0.38, 0.45, 1.1));
    const grade = new ShaderPass({
      uniforms: { tDiffuse: { value: null }, impact: { value: 0 } },
      vertexShader: `varying vec2 vUv;
        void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader: `uniform sampler2D tDiffuse;
        uniform float impact;
        varying vec2 vUv;
        void main(){
          vec2 p=vUv-.5;
          vec3 c=texture2D(tDiffuse,vUv).rgb*vec3(1.04,.97,.94);
          gl_FragColor=vec4(c*(1.-.85*dot(p,p))+impact*.18,1.);
        }`,
    });
    grade.uniforms.impact = this.impact;
    this.composer.addPass(grade);
    this.composer.addPass(new OutputPass());
    this.renderer.info.autoReset = false;

    this.scene.background = new THREE.Color(0x87b8e6);
    this.scene.fog = new THREE.FogExp2(0xbcd4e6, 0.006);
    this.scene.add(new THREE.HemisphereLight(0xbfd8ff, 0x3a2a1a, 0.7));

    this.sun.position.set(30, 50, 20);
    this.sun.castShadow = true; // the ONLY shadow caster (never PointLights)
    this.sun.shadow.camera.left = -35;
    this.sun.shadow.camera.right = 35;
    this.sun.shadow.camera.top = 35;
    this.sun.shadow.camera.bottom = -35;
    this.sun.shadow.camera.near = 1;
    this.sun.shadow.camera.far = 140;
    this.scene.add(this.sun, this.sun.target);
    this.setQuality(quality);

    this.camera.position.set(0, 4, 9);
    this.camera.lookAt(0, 1, 0);

    addEventListener('resize', () => this.resize());
    addEventListener('keydown', (e) => {
      if (e.code === 'F3') {
        e.preventDefault();
        this.showFps = !this.showFps;
        this.fpsEl.style.display = this.showFps ? 'block' : 'none';
      }
    });
    this.resize();
  }

  setQuality(q: Quality): void {
    const s = SHADOW_SIZE[q];
    this.sun.shadow.mapSize.set(s, s);
    this.sun.shadow.map?.dispose();
    this.sun.shadow.map = null;
  }

  /** Register a per-frame callback. */
  onUpdate(fn: (dt: number, t: number) => void): void {
    this.updaters.push(fn);
  }

  private applyDpr(): void {
    const dpr = Math.min(devicePixelRatio, DPR_STEPS[this.dprStep]);
    this.renderer.setPixelRatio(dpr);
    this.composer.setPixelRatio(dpr);
    this.resize();
  }

  private resize(): void {
    const w = innerWidth;
    const h = innerHeight;
    this.renderer.setSize(w, h, false);
    this.composer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  start(): void {
    this.applyDpr();
    const loop = () => {
      requestAnimationFrame(loop);
      this.clock.update();
      const elapsed = this.clock.getDelta();
      const dt = Math.min(elapsed, 0.05);
      const t = this.clock.getElapsed();
      for (const fn of this.updaters) fn(dt, t);
      this.renderer.info.reset();
      this.composer.render(dt);
      this.measure(elapsed);
    };
    loop();
  }

  /** Rolling 0.5 s FPS window drives dynamic resolution scaling. */
  private measure(dt: number): void {
    this.frames++;
    this.acc += dt;
    if (this.acc < 0.5) return;
    this.fps = this.frames / this.acc;
    this.frames = 0;
    this.acc = 0;

    if (this.fps < 50) {
      this.slowTime += 0.5;
      this.fastTime = 0;
      if (this.slowTime >= 0.5 && this.dprStep < DPR_STEPS.length - 1) {
        this.dprStep++;
        this.slowTime = 0;
        this.applyDpr();
      }
    } else if (this.fps > 58) {
      this.fastTime += 0.5;
      this.slowTime = 0;
      if (this.fastTime >= 3 && this.dprStep > 0) {
        this.dprStep--;
        this.fastTime = 0;
        this.applyDpr();
      }
    } else {
      this.slowTime = 0;
      this.fastTime = 0;
    }

    if (this.showFps) {
      const i = this.renderer.info.render;
      this.fpsEl.textContent =
        `FPS ${this.fps.toFixed(0)}\ndraws ${i.calls}\ntris ${i.triangles}\n` +
        `DPR ${this.renderer.getPixelRatio().toFixed(2)}`;
    }
  }
}
