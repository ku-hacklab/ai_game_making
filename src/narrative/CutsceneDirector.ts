import * as THREE from 'three';
import { bus, type EventMap } from '../core/EventBus';
import type { StoryPlayer } from '../game/PlayerLike';
import type { CameraController } from '../combat/CameraController';
import type { HeroCutscenePose } from '../game/HeroRig';
import { WorldMorphUniforms } from '../shaders/WorldMorphInjector';

export type Vec3Tuple = readonly [number, number, number];

export interface CameraKey {
  t: number;
  pos: Vec3Tuple;
  lookAt: Vec3Tuple;
  fov?: number;
  roll?: number;
  snap?: boolean;
  ease?: 'linear' | 'smooth';
}

export interface FadeKey {
  t: number;
  opacity: number;
  color?: string;
}

export interface BlurKey {
  t: number;
  px: number;
}

export interface MorphKey {
  t: number;
  value: number;
}

export interface HeroPoseKey {
  t: number;
  pose: HeroCutscenePose;
  progress?: number;
}

export interface HeroMoveKey {
  t: number;
  pos: Vec3Tuple;
  yaw: number;
  walkSpeed?: number;
}

export type CutsceneEvent =
  | { t: number; kind: 'subtitle'; speaker?: string; text: string; duration: number; color?: string }
  | { t: number; kind: 'sfx'; name: EventMap['audio:sfx']['name']; intensity?: number; pitch?: number }
  | { t: number; kind: 'music'; state: EventMap['audio:music']['state']; zoneId?: number; track?: string }
  | { t: number; kind: 'voice'; ids: string[] }
  | { t: number; kind: 'muffle'; active: boolean; cutoffHz?: number }
  | { t: number; kind: 'trauma'; amount: number }
  | { t: number; kind: 'action'; name: string; skipSafe?: boolean };

export interface CutsceneTimeline {
  id: string;
  duration: number;
  cameraKeys: readonly CameraKey[];
  fadeKeys?: readonly FadeKey[];
  blurKeys?: readonly BlurKey[];
  morphKeys?: readonly MorphKey[];
  heroPoseKeys?: readonly HeroPoseKey[];
  heroMoveKeys?: readonly HeroMoveKey[];
  events?: readonly CutsceneEvent[];
}

export interface CutscenePlayOptions {
  onAction?: (name: string, isSkipping: boolean) => void;
  onMorph?: (value: number) => void;
  onComplete?: () => void;
  keepLetterboxOnEnd?: boolean;
}

// Pre-allocated scratch vectors (ZERO frame-loop allocations!)
const _camPos = new THREE.Vector3();
const _camLook = new THREE.Vector3();
const _aPos = new THREE.Vector3();
const _bPos = new THREE.Vector3();
const _aLook = new THREE.Vector3();
const _bLook = new THREE.Vector3();

function smoothstep01(x: number): number {
  const c = Math.max(0, Math.min(1, x));
  return c * c * (3 - 2 * c);
}

function lerpAngle(a: number, b: number, t: number): number {
  let diff = b - a;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return a + diff * t;
}

/**
 * Data-driven CutsceneDirector:
 * - Reads CutsceneTimeline data (camera, fade, blur, morph, hero pose/move, timed events)
 * - Locks player controls, displays letterbox bars, and supports Hold [Space] to skip
 * - Skipping fast-forwards all state-critical events & final track values so game state is 100% consistent
 * - Strictly zero Vector3 / Quaternion allocations per frame
 */
export class CutsceneDirector {
  private readonly player: StoryPlayer;
  private readonly camera: CameraController;
  private readonly screenFadeEl: HTMLElement | null;
  private readonly canvasEl: HTMLElement | null;

  private timeline: CutsceneTimeline | null = null;
  private opts: CutscenePlayOptions = {};
  private elapsed = 0;
  private firedMask: boolean[] = [];
  private lastCamKeyIdx = -1;
  private skipHold = 0;
  private readonly skipDuration = 0.85;

  constructor(player: StoryPlayer, camera: CameraController) {
    this.player = player;
    this.camera = camera;
    this.screenFadeEl = document.getElementById('screen-fade');
    this.canvasEl = document.getElementById('game');
  }

  get active(): boolean {
    return this.timeline !== null;
  }

  get currentId(): string | null {
    return this.timeline?.id ?? null;
  }

  get time(): number {
    return this.elapsed;
  }

  play(timeline: CutsceneTimeline, opts: CutscenePlayOptions = {}): void {
    this.timeline = timeline;
    this.opts = opts;
    this.elapsed = 0;
    this.skipHold = 0;
    this.lastCamKeyIdx = -1;
    const evLen = timeline.events?.length ?? 0;
    this.firedMask.length = evLen;
    for (let i = 0; i < evLen; i++) this.firedMask[i] = false;

    this.player.controlsLocked = true;
    this.player.velocity.set(0, 0, 0);
    bus.emit('story:letterbox', { active: true });
    bus.emit('story:prompt', { visible: false });
    bus.emit('story:skipProgress', { visible: true, progress: 0 });

    if (this.screenFadeEl) {
      this.screenFadeEl.style.transition = 'none';
    }

    // Evaluate t = 0 immediately so frame 0 has exact camera, fade, pose, and t=0 events
    this.fireEventsUpTo(0, false);
    this.evaluateTracks(0, true);
  }

  update(unscaledDt: number, spaceHeld: boolean): void {
    if (!this.timeline) return;

    // Hold Space to skip
    if (spaceHeld) {
      this.skipHold = Math.min(1, this.skipHold + unscaledDt / this.skipDuration);
      bus.emit('story:skipProgress', { visible: true, progress: this.skipHold });
      if (this.skipHold >= 1) {
        this.skip();
        return;
      }
    } else if (this.skipHold > 0) {
      this.skipHold = Math.max(0, this.skipHold - unscaledDt * 2.5);
      bus.emit('story:skipProgress', { visible: true, progress: this.skipHold });
    }

    this.elapsed += unscaledDt;
    const dur = this.timeline.duration;
    const t = Math.min(this.elapsed, dur);

    this.fireEventsUpTo(t, false);
    this.evaluateTracks(t, false);

    if (this.elapsed >= dur) {
      this.finish();
    }
  }

  /** Fast-forwards all remaining state-critical events and final keyframe states, then finishes cleanly. */
  skip(): void {
    if (!this.timeline) return;
    const tl = this.timeline;
    this.fireEventsUpTo(tl.duration + 0.001, true);
    bus.emit('story:subtitle', { text: '', duration: 0 }); // don't leave the last line over gameplay
    this.evaluateTracks(tl.duration, true);
    this.finish();
  }

  /** Hard-aborts any running cutscene (used for Restart / Return to Title / Warp). */
  stop(): void {
    this.timeline = null;
    this.opts = {};
    this.elapsed = 0;
    this.skipHold = 0;
    this.lastCamKeyIdx = -1;
    this.player.cutscenePose = 'none';
    this.player.cutscenePoseProgress = 0;
    this.player.cutsceneWalkSpeed = 0;
    this.setCanvasBlur(0);
    this.setScreenFade(0, '#09070a');
    if (this.screenFadeEl) {
      this.screenFadeEl.style.transition = 'opacity 0.6s ease, background-color 0.4s ease';
    }
    bus.emit('audio:muffle', { active: false });
    bus.emit('story:letterbox', { active: false });
    bus.emit('story:skipProgress', { visible: false, progress: 0 });
  }

  private finish(): void {
    const onComplete = this.opts.onComplete;
    const keepLetterbox = this.opts.keepLetterboxOnEnd ?? false;
    this.timeline = null;
    this.opts = {};
    this.skipHold = 0;
    this.lastCamKeyIdx = -1;
    this.player.cutsceneWalkSpeed = 0;
    bus.emit('story:skipProgress', { visible: false, progress: 0 });
    if (!keepLetterbox) {
      bus.emit('story:letterbox', { active: false });
    }
    onComplete?.();
  }

  private fireEventsUpTo(t: number, isSkipping: boolean): void {
    const events = this.timeline?.events;
    if (!events) return;
    for (let i = 0; i < events.length; i++) {
      if (this.firedMask[i]) continue;
      const ev = events[i];
      if (ev.t > t) continue;
      this.firedMask[i] = true;

      switch (ev.kind) {
        case 'subtitle':
          if (!isSkipping) {
            bus.emit('story:subtitle', {
              speaker: ev.speaker,
              text: ev.text,
              duration: ev.duration,
              color: ev.color,
            });
          }
          break;
        case 'sfx':
          if (!isSkipping) {
            bus.emit('audio:sfx', { name: ev.name, intensity: ev.intensity, pitch: ev.pitch });
          }
          break;
        case 'trauma':
          if (!isSkipping) {
            bus.emit('camera:trauma', { amount: ev.amount });
          }
          break;
        case 'music':
          bus.emit('audio:music', { state: ev.state, zoneId: ev.zoneId, track: ev.track });
          break;
        case 'voice':
          if (!isSkipping) bus.emit('audio:voice', { ids: ev.ids });
          break;
        case 'muffle':
          bus.emit('audio:muffle', { active: ev.active, cutoffHz: ev.cutoffHz });
          break;
        case 'action':
          if (!isSkipping || ev.skipSafe !== false) {
            this.opts.onAction?.(ev.name, isSkipping);
          }
          break;
      }
    }
  }

  private evaluateTracks(t: number, forceSnap: boolean): void {
    const tl = this.timeline;
    if (!tl) return;

    // 1. Camera track
    if (tl.cameraKeys.length > 0) {
      this.evalCamera(tl.cameraKeys, t, forceSnap);
    }

    // 2. Fade track
    if (tl.fadeKeys && tl.fadeKeys.length > 0) {
      this.evalFade(tl.fadeKeys, t);
    }

    // 3. Blur track
    if (tl.blurKeys && tl.blurKeys.length > 0) {
      this.evalBlur(tl.blurKeys, t);
    }

    // 4. WorldMorph track
    if (tl.morphKeys && tl.morphKeys.length > 0) {
      const m = this.evalScalar(tl.morphKeys, t);
      WorldMorphUniforms.uRebirthMorph.value = m;
      this.opts.onMorph?.(m);
    }

    // 5. Hero Pose track
    if (tl.heroPoseKeys && tl.heroPoseKeys.length > 0) {
      this.evalHeroPose(tl.heroPoseKeys, t);
    }

    // 6. Hero Move track
    if (tl.heroMoveKeys && tl.heroMoveKeys.length > 0) {
      this.evalHeroMove(tl.heroMoveKeys, t);
    }
  }

  private evalCamera(keys: readonly CameraKey[], t: number, forceSnap: boolean): void {
    let idx = 0;
    for (let i = 0; i < keys.length; i++) {
      if (keys[i].t <= t) idx = i;
      else break;
    }
    const k0 = keys[idx];
    const k1 = keys[Math.min(keys.length - 1, idx + 1)];
    const enteredNewKey = idx !== this.lastCamKeyIdx;
    this.lastCamKeyIdx = idx;

    let alpha = 0;
    if (k1 !== k0 && k1.t > k0.t && !k1.snap) {
      alpha = (t - k0.t) / (k1.t - k0.t);
      if ((k1.ease ?? 'smooth') === 'smooth') alpha = smoothstep01(alpha);
      else alpha = Math.max(0, Math.min(1, alpha));
    }

    _aPos.set(k0.pos[0], k0.pos[1], k0.pos[2]);
    _bPos.set(k1.pos[0], k1.pos[1], k1.pos[2]);
    _camPos.lerpVectors(_aPos, _bPos, alpha);

    _aLook.set(k0.lookAt[0], k0.lookAt[1], k0.lookAt[2]);
    _bLook.set(k1.lookAt[0], k1.lookAt[1], k1.lookAt[2]);
    _camLook.lerpVectors(_aLook, _bLook, alpha);

    const roll0 = k0.roll ?? 0;
    const roll1 = k1.roll ?? roll0;
    const roll = roll0 + (roll1 - roll0) * alpha;

    const fov0 = k0.fov ?? 62;
    const fov1 = k1.fov ?? fov0;
    const fov = fov0 + (fov1 - fov0) * alpha;

    const shouldSnap = forceSnap || (enteredNewKey && Boolean(k0.snap));
    this.camera.setCutscenePose(_camPos, _camLook, shouldSnap, roll, fov, true);
  }

  private evalFade(keys: readonly FadeKey[], t: number): void {
    let idx = 0;
    for (let i = 0; i < keys.length; i++) {
      if (keys[i].t <= t) idx = i;
      else break;
    }
    const k0 = keys[idx];
    const k1 = keys[Math.min(keys.length - 1, idx + 1)];
    let opacity = k0.opacity;
    if (k1 !== k0 && k1.t > k0.t) {
      const a = Math.max(0, Math.min(1, (t - k0.t) / (k1.t - k0.t)));
      opacity = k0.opacity + (k1.opacity - k0.opacity) * a;
    }
    this.setScreenFade(opacity, k0.color ?? '#07060a');
  }

  private evalBlur(keys: readonly BlurKey[], t: number): void {
    let idx = 0;
    for (let i = 0; i < keys.length; i++) {
      if (keys[i].t <= t) idx = i;
      else break;
    }
    const k0 = keys[idx];
    const k1 = keys[Math.min(keys.length - 1, idx + 1)];
    let px = k0.px;
    if (k1 !== k0 && k1.t > k0.t) {
      const a = Math.max(0, Math.min(1, (t - k0.t) / (k1.t - k0.t)));
      px = k0.px + (k1.px - k0.px) * a;
    }
    this.setCanvasBlur(px);
  }

  private evalScalar(keys: readonly MorphKey[], t: number): number {
    let idx = 0;
    for (let i = 0; i < keys.length; i++) {
      if (keys[i].t <= t) idx = i;
      else break;
    }
    const k0 = keys[idx];
    const k1 = keys[Math.min(keys.length - 1, idx + 1)];
    if (k1 !== k0 && k1.t > k0.t) {
      const a = Math.max(0, Math.min(1, (t - k0.t) / (k1.t - k0.t)));
      return k0.value + (k1.value - k0.value) * a;
    }
    return k0.value;
  }

  private evalHeroPose(keys: readonly HeroPoseKey[], t: number): void {
    let idx = 0;
    for (let i = 0; i < keys.length; i++) {
      if (keys[i].t <= t) idx = i;
      else break;
    }
    const k0 = keys[idx];
    const k1 = keys[Math.min(keys.length - 1, idx + 1)];
    this.player.cutscenePose = k0.pose;
    if (k0.pose === 'getting_up' || k0.pose === 'falling' || k0.pose === 'bed_rise') {
      if (k0.progress !== undefined && k1 !== k0 && k1.pose === k0.pose && k1.progress !== undefined && k1.t > k0.t) {
        const a = Math.max(0, Math.min(1, (t - k0.t) / (k1.t - k0.t)));
        this.player.cutscenePoseProgress = k0.progress + (k1.progress - k0.progress) * a;
      } else if (k1 !== k0 && k1.t > k0.t) {
        this.player.cutscenePoseProgress = Math.max(0, Math.min(1, (t - k0.t) / (k1.t - k0.t)));
      } else {
        this.player.cutscenePoseProgress = k0.progress ?? 1;
      }
    } else {
      this.player.cutscenePoseProgress = k0.progress ?? 1;
    }
  }

  private evalHeroMove(keys: readonly HeroMoveKey[], t: number): void {
    let idx = 0;
    for (let i = 0; i < keys.length; i++) {
      if (keys[i].t <= t) idx = i;
      else break;
    }
    const k0 = keys[idx];
    const k1 = keys[Math.min(keys.length - 1, idx + 1)];
    let a = 0;
    if (k1 !== k0 && k1.t > k0.t) {
      a = Math.max(0, Math.min(1, (t - k0.t) / (k1.t - k0.t)));
    }
    this.player.position.set(
      k0.pos[0] + (k1.pos[0] - k0.pos[0]) * a,
      k0.pos[1] + (k1.pos[1] - k0.pos[1]) * a,
      k0.pos[2] + (k1.pos[2] - k0.pos[2]) * a,
    );
    this.player.yaw = lerpAngle(k0.yaw, k1.yaw, a);
    // Gait speed follows the distance actually covered in this segment, so feet never slide or
    // march on the spot. Near-instant segments are camera-cut teleports: keep the authored speed.
    const span = k1.t - k0.t;
    const dist = Math.hypot(k1.pos[0] - k0.pos[0], k1.pos[2] - k0.pos[2]);
    this.player.cutsceneWalkSpeed =
      a >= 0.999 || dist < 0.05 ? 0 : span < 0.05 ? (k0.walkSpeed ?? 0) : Math.min(6, dist / span);
  }

  private setScreenFade(opacity: number, color: string): void {
    if (!this.screenFadeEl) return;
    this.screenFadeEl.style.backgroundColor = color;
    this.screenFadeEl.style.opacity = String(Math.min(1, Math.max(0, opacity)));
  }

  private setCanvasBlur(px: number): void {
    if (!this.canvasEl) return;
    if (px <= 0.05) {
      if (this.canvasEl.style.filter !== '') this.canvasEl.style.filter = '';
    } else {
      this.canvasEl.style.filter = `blur(${px.toFixed(1)}px)`;
    }
  }
}
