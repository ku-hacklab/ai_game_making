/**
 * DEV ONLY: teaser recorder.
 *
 * Steps the engine at a fixed 60 fps, lets each shot drive the camera and the
 * game state, composites letterbox / fades / text / embers on a 2D canvas, and
 * POSTs every frame to the dev server (vite.config.ts teaserSink), which writes
 * recordings/teaser/<shot>/NNNNN.jpg. scripts/teaser_video.py assembles the
 * frames with the teaser audio.
 *
 * Console: await teaser.record('s04_table')  ·  await teaser.recordAll()
 *          teaser.preview = true  (640x360, every 6th frame) for quick looks.
 */
import * as THREE from 'three';
import { bus } from '../core/EventBus';
import { SHOTS, type Shot, type ShotCtx } from './TeaserShots';

export const FPS = 60;

interface TeaserGlobals {
  engine: {
    manualStep: boolean;
    fixedSize: [number, number] | null;
    beforeRender: (() => void) | null;
    applyDpr(): void;
    step(dt: number, render?: boolean): void;
    renderer: THREE.WebGLRenderer;
    camera: THREE.PerspectiveCamera;
    updateSunFollow(p: THREE.Vector3): void;
    uberPass: { uniforms: Record<string, { value: number }> };
    bloomPass: { strength: number };
  };
}

export class TeaserRecorder {
  preview = false;
  private readonly out = document.createElement('canvas');
  private readonly g = this.out.getContext('2d')!;
  private readonly sfxLog: { t: number; name: string; intensity: number; pitch: number }[] = [];
  private shotTime = 0;
  private logging = false;

  constructor(private readonly ctx: ShotCtx) {
    bus.on('audio:sfx', (e) => {
      if (!this.logging) return;
      this.sfxLog.push({ t: +this.shotTime.toFixed(3), name: e.name, intensity: e.intensity ?? 1, pitch: e.pitch ?? 1 });
    });
  }

  list(): string[] {
    return SHOTS.map((s) => `${s.name} ${s.start}-${s.end}`);
  }

  async recordAll(from = ''): Promise<void> {
    let on = from === '';
    for (const s of SHOTS) {
      if (s.name === from) on = true;
      if (on) await this.record(s.name);
    }
  }

  async record(name: string): Promise<void> {
    const shot = SHOTS.find((s) => s.name === name);
    if (!shot) throw new Error('no shot ' + name);
    const eng = (window as unknown as TeaserGlobals).engine;
    const [W, H] = this.preview ? [640, 360] : [1920, 1080];
    eng.fixedSize = [W, H];
    eng.applyDpr();
    this.out.width = W;
    this.out.height = H;
    eng.manualStep = true;

    const frames = Math.round((shot.end - shot.start) * FPS);
    const every = this.preview ? 6 : 1;
    const cam = eng.camera;
    this.ctx.camOverride = true;
    eng.beforeRender = () => {
      if (this.ctx.exposure > 0) eng.uberPass.uniforms.uExposure.value = this.ctx.exposure;
      eng.bloomPass.strength = Math.min(eng.bloomPass.strength, this.ctx.bloomCap > 0 ? this.ctx.bloomCap : 1.1);
      // tame the game's full-screen hit flashes: on video they read as blank white / black frames
      const u = eng.uberPass.uniforms;
      u.uImpactInvert.value *= 0.2;
      u.uBlackoutDip.value = 0;
      u.uDamageFlash.value = 0;
      u.uGraceFlash.value = Math.min(u.uGraceFlash.value, 0.3);
      if (!this.ctx.camOverride) {
        this.ctx.camMod?.(cam);
        return;
      }
      cam.position.copy(this.ctx.camPos);
      cam.up.set(0, 1, 0);
      cam.lookAt(this.ctx.camLook);
      if (this.ctx.roll !== 0) cam.rotateZ(this.ctx.roll);
      if (cam.fov !== this.ctx.fov) {
        cam.fov = this.ctx.fov;
        cam.updateProjectionMatrix();
      }
      eng.updateSunFollow(this.ctx.sunAt);
    };

    this.ctx.camMod = null;
    this.ctx.skip = 0;
    this.ctx.skipUntil = null;
    this.ctx.roll = 0;
    this.ctx.exposure = 0;
    this.ctx.bloomCap = 0;
    const st = (window as unknown as { story: { relicGroup: THREE.Group | null } }).story;
    if (st.relicGroup) st.relicGroup.visible = false;
    await shot.setup(this.ctx);
    this.runSkips(eng);
    // warm-up frames so cameras, shadows and animation blends settle (not saved)
    const warm = Math.round((shot.warm ?? 6) * (FPS / 30)); // warm is given in 30 fps frames
    for (let i = 0; i < warm; i++) {
      shot.update(this.ctx, -((warm - i) / FPS), 1 / FPS);
      eng.step((1 / FPS) * this.ctx.speed, i === warm - 1);
    }

    this.sfxLog.length = 0;
    this.logging = true;
    const t0 = performance.now();
    for (let f = 0; f < frames; f++) {
      const t = f / FPS;
      this.shotTime = shot.start + t;
      shot.update(this.ctx, t, 1 / FPS);
      this.runSkips(eng);
      const save = f % every === 0;
      eng.step((1 / FPS) * this.ctx.speed, save);
      if (!save) continue;
      this.g.drawImage(eng.renderer.domElement, 0, 0, W, H);
      this.composite(shot, t, W, H);
      const blob = await new Promise<Blob>((res) => this.out.toBlob((b) => res(b!), 'image/jpeg', 0.92));
      await fetch(`/__teaser/frame?shot=${shot.name}&n=${f}`, { method: 'POST', body: blob });
    }
    this.logging = false;
    await fetch(`/__teaser/frame?shot=${shot.name}_sfx&n=0`, {
      method: 'POST',
      body: JSON.stringify(this.sfxLog),
    });
    shot.teardown?.(this.ctx);
    console.log(`[teaser] ${shot.name}: ${frames} frames in ${((performance.now() - t0) / 1000).toFixed(1)}s`);
  }

  /** Advance game time invisibly (a cut inside one continuous recording). */
  private runSkips(eng: TeaserGlobals['engine']): void {
    const c = this.ctx;
    let n = 0;
    while (c.skip > 0 && n < 3600) {
      eng.step(Math.min(1 / FPS, c.skip), false);
      c.skip -= 1 / FPS;
      n++;
    }
    c.skip = 0;
    while (c.skipUntil && !c.skipUntil() && n < 3600) {
      eng.step(1 / FPS, false);
      n++;
    }
    c.skipUntil = null;
  }

  /** Stop recording mode and give the game back. */
  release(): void {
    const eng = (window as unknown as TeaserGlobals).engine;
    eng.manualStep = false;
    eng.beforeRender = null;
    eng.fixedSize = null;
    eng.applyDpr();
  }

  private composite(shot: Shot, t: number, W: number, H: number): void {
    const g = this.g;
    const s = W / 1920;
    shot.overlay?.(g, t, W, H, s);
    // fade (black or white)
    const fade = shot.fade?.(t) ?? 0;
    if (fade > 0.001) {
      g.globalAlpha = Math.min(1, fade);
      g.fillStyle = shot.fadeColor?.(t) ?? '#000';
      g.fillRect(0, 0, W, H);
      g.globalAlpha = 1;
    }
    // light grade: vignette
    const vg = g.createRadialGradient(W / 2, H / 2, H * 0.35, W / 2, H / 2, H * 0.95);
    vg.addColorStop(0, 'rgba(0,0,0,0)');
    vg.addColorStop(1, 'rgba(0,0,0,0.45)');
    g.fillStyle = vg;
    g.fillRect(0, 0, W, H);
    shot.overlayTop?.(g, t, W, H, s);
    // 2.2:1 letterbox
    const bar = Math.round((H - W / 2.2) / 2);
    g.fillStyle = '#000';
    g.fillRect(0, 0, W, bar);
    g.fillRect(0, H - bar, W, bar);
  }
}

const QUEUE_KEY = 'ember.dev.teaserQueue';

/** Render groups of shots, each in a freshly loaded page (no state leaks between bosses). */
export function renderQueue(groups: string[][]): void {
  sessionStorage.setItem(QUEUE_KEY, JSON.stringify(groups));
  location.reload();
}

async function resumeQueue(rec: TeaserRecorder): Promise<void> {
  const raw = sessionStorage.getItem(QUEUE_KEY);
  if (!raw) return;
  const groups = JSON.parse(raw) as string[][];
  if (groups.length === 0) {
    sessionStorage.removeItem(QUEUE_KEY);
    console.log('[teaser] queue done');
    return;
  }
  await document.fonts.load('700 80px Cinzel');
  await new Promise((r) => setTimeout(r, 4000));
  const [group, ...rest] = groups;
  for (const name of group) await rec.record(name);
  sessionStorage.setItem(QUEUE_KEY, JSON.stringify(rest));
  location.reload();
}

export function installTeaser(ctx: ShotCtx): void {
  const rec = new TeaserRecorder(ctx);
  Object.assign(window, { teaser: rec, teaserQueue: renderQueue });
  void resumeQueue(rec);
  console.log('[teaser] ready: await teaser.record(name) · teaser.list()');
}
