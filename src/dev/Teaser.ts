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
import { SUBS } from './TeaserSubs';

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
      // no floating enemy HP bars in the trailer
      const em = (window as unknown as { enemyMgr: { enemies: { hpBarBg?: { visible: boolean }; hpBarFill?: { visible: boolean } }[] } }).enemyMgr;
      for (const e of em.enemies) {
        if (e.hpBarBg) e.hpBarBg.visible = false;
        if (e.hpBarFill) e.hpBarFill.visible = false;
      }
      if (this.ctx.exposure > 0) eng.uberPass.uniforms.uExposure.value = this.ctx.exposure;
      eng.bloomPass.strength = Math.min(eng.bloomPass.strength, this.ctx.bloomCap > 0 ? this.ctx.bloomCap : 1.1);
      // tame the game's full-screen hit flashes: on video they read as blank white / black frames
      const u = eng.uberPass.uniforms;
      u.uImpactInvert.value = 0;
      u.uSpeedLines.value *= 0.25;
      u.uShockStrength.value *= 0.4;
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
      // spell bursts at close range wash the frame out: jump past them (reads as a cut)
      if (shot.flashCut) {
        for (let extra = 0; extra < 100 && this.luma(eng.renderer.domElement) > shot.flashCut; extra++) {
          eng.step((1 / FPS) * this.ctx.speed, true);
        }
      }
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
    this.drawSubs(shot.start + t, W, H, bar, s);
  }

  private lumaCv: HTMLCanvasElement | null = null;
  /** mean brightness 0..255 of a canvas, from a 32×18 thumbnail */
  private luma(src: HTMLCanvasElement): number {
    this.lumaCv ??= Object.assign(document.createElement('canvas'), { width: 32, height: 18 });
    const g = this.lumaCv.getContext('2d', { willReadFrequently: true })!;
    g.drawImage(src, 0, 0, 32, 18);
    const d = g.getImageData(0, 0, 32, 18).data;
    let sum = 0;
    for (let i = 0; i < d.length; i += 4) sum += d[i] + d[i + 1] + d[i + 2];
    return sum / (d.length / 4) / 3;
  }

  /** English + Thai subtitles in the lower letterbox bar */
  private drawSubs(T: number, W: number, H: number, bar: number, s: number): void {
    const g = this.g;
    for (let i = 0; i < SUBS.length; i++) {
      const c = SUBS[i];
      const next = SUBS[i + 1]?.a ?? 1e9;
      const b = Math.min(Math.max(c.b, c.a + 1.9), next - 0.05);
      if (T < c.a || T > b) continue;
      const k = Math.min(1, (T - c.a) / 0.18, (b - T) / 0.25);
      g.save();
      g.globalAlpha = Math.max(0, k);
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillStyle = '#f4ead8';
      g.shadowColor = 'rgba(0,0,0,0.9)';
      g.shadowBlur = 6 * s;
      g.font = `italic 400 ${28 * s}px Georgia, "Times New Roman", serif`;
      g.fillText(c.en, W / 2, H - bar + 36 * s);
      g.fillStyle = '#e3c890';
      g.font = `400 ${25 * s}px "Sukhumvit Set", Thonburi, "Noto Sans Thai", sans-serif`;
      g.fillText(c.th, W / 2, H - bar + 72 * s);
      g.restore();
    }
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
  // spell point lights (up to 45 at point blank) wash the whole frame white on video: soften them
  type Fn = (...a: unknown[]) => void;
  const vfx = (window as unknown as { vfx: { flashSpellLight: Fn; spawnStarFlare: Fn; spawnClouds: Fn } }).vfx;
  // the screen-filling star flare and dense spell clouds also read as blank white frames
  const star = vfx.spawnStarFlare.bind(vfx);
  vfx.spawnStarFlare = (o, col, s0 = 1.5, s1 = 9, d = 0.32) => star(o, col, (s0 as number) * 0.4, (s1 as number) * 0.3, d);
  const clouds = vfx.spawnClouds.bind(vfx);
  vfx.spawnClouds = (o, col, count, ...rest) => clouds(o, col, Math.max(1, Math.round((count as number) * 0.3)), ...rest);
  const fx = (vfx as unknown as { fx: { burst: (p: unknown, k: unknown, o?: Record<string, number>) => void } }).fx;
  const burst = fx.burst.bind(fx);
  fx.burst = (p, k, o = {}) =>
    burst(p, k, { ...o, count: Math.round((o.count ?? 60) * 0.5), size: (o.size ?? 1) * 0.55, smoke: Math.round((o.smoke ?? 0) * 0.2) });
  const flash = vfx.flashSpellLight.bind(vfx);
  vfx.flashSpellLight = (pos, color, intensity = 28, distance = 45, duration = 0.65) =>
    flash(pos, color, (intensity as number) * 0.25, (distance as number) * 0.7, duration);
  Object.assign(window, { teaser: rec, teaserQueue: renderQueue });
  void resumeQueue(rec);
  console.log('[teaser] ready: await teaser.record(name) · teaser.list()');
}
