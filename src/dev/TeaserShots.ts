/**
 * DEV ONLY: the teaser's shots (docs/teaser.md). start/end are teaser seconds and
 * line up with media/teaser/teaser_audio_preview.mp3; update() gets the time since
 * the shot started. c.w is window (the DEV globals: story, player, allBosses ...).
 */
import * as THREE from 'three';
import { drawMural } from './TeaserMural';

export interface ShotCtx {
  camPos: THREE.Vector3;
  camLook: THREE.Vector3;
  sunAt: THREE.Vector3;
  fov: number;
  roll: number;
  /** game-time multiplier for the next frame (slow motion < 1) */
  speed: number;
  /** false: the game's own camera (cutscene or gameplay) is used, optionally nudged by camMod */
  camOverride: boolean;
  camMod: ((cam: THREE.PerspectiveCamera) => void) | null;
  /** game seconds to advance invisibly before the next frame (a cut) */
  skip: number;
  skipUntil: (() => boolean) | null;
  /** > 0: override the post-process exposure (the game default is 1.08) */
  exposure: number;
  /** > 0: cap the bloom strength (the game runs 0.45 + impact boosts) */
  bloomCap: number;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  w: any;
}

export interface Shot {
  name: string;
  start: number;
  end: number;
  warm?: number;
  setup(c: ShotCtx): void | Promise<void>;
  update(c: ShotCtx, t: number, dt: number): void;
  teardown?(c: ShotCtx): void;
  fade?(t: number): number;
  fadeColor?(t: number): string;
  overlay?(g: CanvasRenderingContext2D, t: number, W: number, H: number, s: number): void;
  /** skip frames brighter than this mean luma (0..255) */
  flashCut?: number;
  overlayTop?(g: CanvasRenderingContext2D, t: number, W: number, H: number, s: number): void;
}

export function createCtx(): ShotCtx {
  return {
    camPos: new THREE.Vector3(),
    camLook: new THREE.Vector3(),
    sunAt: new THREE.Vector3(),
    fov: 50,
    roll: 0,
    speed: 1,
    camOverride: true,
    camMod: null,
    skip: 0,
    skipUntil: null,
    exposure: 0,
    bloomCap: 0,
    w: window,
  };
}

// ───────────────────────── helpers ─────────────────────────

type V3 = readonly [number, number, number];
const _d = new THREE.Vector3();
const _m = new THREE.Vector3();
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();

const clamp01 = (x: number): number => Math.min(1, Math.max(0, x));
const smooth = (x: number): number => {
  const k = clamp01(x);
  return k * k * (3 - 2 * k);
};
const easeInOut = (x: number): number => 0.5 - 0.5 * Math.cos(Math.PI * clamp01(x));
const easeOut = (x: number): number => 1 - (1 - clamp01(x)) ** 3;
/** 0 → 1 over [a, b] */
const ramp = (t: number, a: number, b: number): number => clamp01((t - a) / (b - a));
/** in over [a, a+i], out over [b-o, b] */
const window01 = (t: number, a: number, b: number, i: number, o: number): number =>
  Math.min(ramp(t, a, a + i), 1 - ramp(t, b - o, b));
const at = (t: number, x: number): boolean => Math.abs(t - x) < 1 / 120;

function path(c: ShotCtx, k: number, p0: V3, p1: V3, l0: V3, l1: V3, f0: number, f1: number): void {
  c.camPos.set(p0[0] + (p1[0] - p0[0]) * k, p0[1] + (p1[1] - p0[1]) * k, p0[2] + (p1[2] - p0[2]) * k);
  c.camLook.set(l0[0] + (l1[0] - l0[0]) * k, l0[1] + (l1[1] - l0[1]) * k, l0[2] + (l1[2] - l0[2]) * k);
  c.fov = f0 + (f1 - f0) * k;
}

function shake(v: THREE.Vector3, t: number, amp: number): void {
  v.x += (Math.sin(t * 41.3) + Math.sin(t * 23.7 + 1.3)) * 0.5 * amp;
  v.y += (Math.sin(t * 37.1 + 0.7) + Math.sin(t * 19.3 + 2.1)) * 0.5 * amp;
  v.z += (Math.sin(t * 29.9 + 2.9) + Math.sin(t * 17.1 + 0.4)) * 0.5 * amp;
}

/** deterministic 0..1 noise */
const rnd = (i: number, k: number): number => {
  const x = Math.sin(i * 127.1 + k * 311.7) * 43758.5453;
  return x - Math.floor(x);
};

interface EmberOpts {
  count: number;
  alpha: number;
  /** 0: free rising embers, 1: all gathered at the centre */
  gather?: number;
  /** > 0: burst outward from the centre, seconds since the burst */
  burst?: number;
  seed?: number;
  size?: number;
}

function embers(g: CanvasRenderingContext2D, t: number, W: number, H: number, s: number, o: EmberOpts): void {
  if (o.alpha <= 0.001) return;
  g.save();
  g.globalCompositeOperation = 'lighter';
  const cx = W / 2;
  const cy = H / 2;
  const span = H * 1.3;
  for (let i = 0; i < o.count; i++) {
    const seed = (o.seed ?? 0) * 1000 + i;
    const v = (26 + rnd(seed, 1) * 70) * s;
    let x = rnd(seed, 2) * W + Math.sin(t * (0.4 + rnd(seed, 3) * 0.6) + rnd(seed, 4) * 6.28) * 34 * s;
    let y = H + 30 * s - ((rnd(seed, 5) * span + v * t) % span);
    const gk = o.gather ?? 0;
    if (gk > 0) {
      const delay = rnd(seed, 6) * 0.35;
      const k = easeInOut(clamp01((gk - delay) / (1 - delay)));
      const sw = (1 - k) * 0.9;
      const ang = Math.atan2(y - cy, x - cx) + sw * 1.6;
      const r = Math.hypot(x - cx, y - cy) * (1 - k);
      x = cx + Math.cos(ang) * r;
      y = cy + Math.sin(ang) * r;
    }
    if ((o.burst ?? 0) > 0) {
      const b = o.burst ?? 0;
      const ang = rnd(seed, 7) * Math.PI * 2;
      const sp = (220 + rnd(seed, 8) * 900) * s;
      const d = (sp * (1 - Math.exp(-b * 1.8))) / 1.8;
      x = cx + Math.cos(ang) * d * 1.6;
      y = cy + Math.sin(ang) * d * 0.8 - b * 40 * s;
    }
    const flick = 0.55 + 0.45 * Math.sin(t * (5 + rnd(seed, 9) * 7) + seed);
    const r = (1.2 + rnd(seed, 10) * 3.2) * s * (o.size ?? 1);
    const a = o.alpha * flick * (0.5 + rnd(seed, 11) * 0.5);
    const grd = g.createRadialGradient(x, y, 0, x, y, r * 4);
    const hot = rnd(seed, 12) > 0.7;
    grd.addColorStop(0, hot ? `rgba(255,236,190,${a})` : `rgba(255,190,110,${a})`);
    grd.addColorStop(0.25, `rgba(255,120,40,${a * 0.55})`);
    grd.addColorStop(1, 'rgba(255,60,10,0)');
    g.fillStyle = grd;
    g.fillRect(x - r * 4, y - r * 4, r * 8, r * 8);
  }
  g.restore();
}

function glow(g: CanvasRenderingContext2D, x: number, y: number, r: number, a: number, rgb = '255,170,80'): void {
  if (a <= 0.001) return;
  g.save();
  g.globalCompositeOperation = 'lighter';
  const grd = g.createRadialGradient(x, y, 0, x, y, r);
  grd.addColorStop(0, `rgba(${rgb},${a})`);
  grd.addColorStop(1, `rgba(${rgb},0)`);
  g.fillStyle = grd;
  g.fillRect(x - r, y - r, r * 2, r * 2);
  g.restore();
}

function text(
  g: CanvasRenderingContext2D,
  str: string,
  x: number,
  y: number,
  px: number,
  alpha: number,
  opts: { spacing?: string; color?: string; glow?: number; weight?: number } = {},
): void {
  if (alpha <= 0.001) return;
  g.save();
  g.globalAlpha = clamp01(alpha);
  g.font = `${opts.weight ?? 400} ${px}px Cinzel, Georgia, serif`;
  (g as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = opts.spacing ?? '0.2em';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.shadowColor = 'rgba(255,170,70,0.75)';
  g.shadowBlur = opts.glow ?? 0;
  g.fillStyle = opts.color ?? '#ffe2a4';
  g.fillText(str, x, y);
  g.restore();
}

function line(g: CanvasRenderingContext2D, cx: number, y: number, half: number, alpha: number, s: number): void {
  if (alpha <= 0.001) return;
  g.save();
  const grd = g.createLinearGradient(cx - half, 0, cx + half, 0);
  grd.addColorStop(0, 'rgba(230,190,120,0)');
  grd.addColorStop(0.5, `rgba(230,190,120,${alpha * 0.9})`);
  grd.addColorStop(1, 'rgba(230,190,120,0)');
  g.fillStyle = grd;
  g.fillRect(cx - half, y, half * 2, Math.max(1, 1.5 * s));
  g.restore();
}

/** Boss name card in the lower third */
function bossCard(
  g: CanvasRenderingContext2D,
  t: number,
  W: number,
  H: number,
  s: number,
  name: string,
  epithet: string,
  a: number,
  b: number,
): void {
  const k = window01(t, a, b, 0.5, 0.6);
  if (k <= 0) return;
  const y = H * 0.71;
  text(g, epithet.toUpperCase(), W / 2, y - 44 * s, 20 * s, k * 0.85, { spacing: '0.45em', color: '#d9c39a' });
  line(g, W / 2, y - 22 * s, 360 * s, k, s);
  text(g, name, W / 2, y + 16 * s, 58 * s, k, { spacing: '0.22em', glow: 18 * s, color: '#ffe7b6' });
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const story = (c: ShotCtx): any => c.w.story;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const player = (c: ShotCtx): any => c.w.player;

function godMode(c: ShotCtx): void {
  const p = player(c);
  p.hp = p.maxHp;
  p.stamina = p.maxStamina;
  p.iFrameTimer = 1; // no hits taken, so no red hurt flash in the teaser
  if ('mana' in p && 'maxMana' in p) p.mana = p.maxMana;
}

function press(c: ShotCtx, action: string): void {
  c.w.input.pushBuffer(action);
}

/** Put the hero in front of a boss, armed and with every spell. */
function stageBoss(c: ShotCtx, zone: number, bossIdx: number, dist: number, side = 0): void {
  const w = c.w;
  story(c).enterJourneyAtZone(zone);
  const p = player(c);
  p.unlockedIce = p.unlockedCleave = p.unlockedPhoenix = p.unlockedFlight = true;
  const b = w.allBosses[bossIdx];
  const px = b.position.x + Math.sin(side) * dist;
  const pz = b.position.z + Math.cos(side) * dist;
  const py = zone === 4 ? b.position.y : w.terrain.getTerrainHeight(px, pz);
  p.position.set(px, py, pz);
  p.yaw = Math.atan2(b.position.x - px, b.position.z - pz);
  p.controlsLocked = false;
  w.input.enabled = true;
}



// the map graphic: stylised positions (the real XZ layout stacks the spire and the citadel)
const MAP_NODES: { x: number; y: number; name: string; num: string; rgb: string }[] = [
  { x: 0.5, y: 0.74, name: 'VILLAGE OF HOME', num: '', rgb: '255,214,140' },
  { x: 0.27, y: 0.56, name: 'FROSTFANG RIVER VALLEY', num: 'I', rgb: '150,220,255' },
  { x: 0.36, y: 0.32, name: 'CURSED ANCIENT FOREST', num: 'II', rgb: '190,150,255' },
  { x: 0.67, y: 0.5, name: 'SKY-SHATTERED SPIRE', num: 'III', rgb: '255,170,90' },
  { x: 0.72, y: 0.27, name: 'FLOATING ASH CITADEL', num: 'IV', rgb: '255,90,60' },
];

function drawMap(g: CanvasRenderingContext2D, t: number, W: number, H: number, s: number): void {
  const out = 1 - ramp(t, 7.6, 8);
  const zoom = 1 + 0.08 * easeInOut(t / 8);
  g.save();
  g.translate(W / 2, H / 2);
  g.scale(zoom, zoom);
  g.translate(-W / 2, -H / 2);
  // parchment-dark ground
  const bg = g.createRadialGradient(W / 2, H / 2, H * 0.1, W / 2, H / 2, H * 0.9);
  bg.addColorStop(0, `rgba(58,40,26,${out})`);
  bg.addColorStop(1, `rgba(12,8,6,${out})`);
  g.fillStyle = bg;
  g.fillRect(0, 0, W, H);
  // faint contour rings + compass
  g.strokeStyle = `rgba(210,170,110,${0.07 * out})`;
  g.lineWidth = 1.2 * s;
  for (let i = 0; i < 9; i++) {
    g.beginPath();
    g.ellipse(W * (0.3 + (i % 3) * 0.2), H * (0.35 + (i % 2) * 0.25), (90 + i * 40) * s, (50 + i * 22) * s, i * 0.4, 0, Math.PI * 2);
    g.stroke();
  }
  g.strokeStyle = `rgba(230,190,120,${0.25 * out})`;
  g.beginPath();
  const cx = W * 0.88;
  const cy = H * 0.66;
  g.arc(cx, cy, 46 * s, 0, Math.PI * 2);
  g.moveTo(cx, cy - 62 * s);
  g.lineTo(cx, cy + 62 * s);
  g.moveTo(cx - 62 * s, cy);
  g.lineTo(cx + 62 * s, cy);
  g.stroke();
  text(g, 'N', cx, cy - 78 * s, 18 * s, 0.5 * out, { spacing: '0' });
  // ember trail: one leg per 2 s beat, drawn over the first 0.8 s of the beat
  const pts = MAP_NODES.map((n) => [n.x * W, n.y * H] as const);
  for (let i = 1; i < pts.length; i++) {
    const k = easeOut(ramp(t, (i - 1) * 2 - 0.1, (i - 1) * 2 + 0.7));
    if (k <= 0) continue;
    const [x0, y0] = pts[i - 1];
    const [x1, y1] = pts[i];
    const mx = (x0 + x1) / 2 + (y1 - y0) * 0.25;
    const my = (y0 + y1) / 2 - (x1 - x0) * 0.25;
    g.save();
    g.setLineDash([10 * s, 9 * s]);
    g.lineWidth = 3 * s;
    g.strokeStyle = `rgba(255,190,100,${0.85 * out})`;
    g.shadowColor = 'rgba(255,140,50,0.9)';
    g.shadowBlur = 12 * s;
    g.beginPath();
    const N = 40;
    for (let j = 0; j <= N * k; j++) {
      const u = j / N;
      const x = (1 - u) * (1 - u) * x0 + 2 * (1 - u) * u * mx + u * u * x1;
      const y = (1 - u) * (1 - u) * y0 + 2 * (1 - u) * u * my + u * u * y1;
      if (j === 0) g.moveTo(x, y);
      else g.lineTo(x, y);
    }
    g.stroke();
    g.restore();
    if (k < 1) {
      const u = k;
      const x = (1 - u) * (1 - u) * x0 + 2 * (1 - u) * u * mx + u * u * x1;
      const y = (1 - u) * (1 - u) * y0 + 2 * (1 - u) * u * my + u * u * y1;
      glow(g, x, y, 40 * s, 0.9 * out);
    }
  }
  // nodes
  MAP_NODES.forEach((n, i) => {
    const t0 = i === 0 ? -1 : (i - 1) * 2 + 0.6;
    const k = ramp(t, t0, t0 + 0.4);
    if (k <= 0) return;
    const x = n.x * W;
    const y = n.y * H;
    const pulse = i > 0 ? Math.exp(-(t - t0) * 3) : 0;
    glow(g, x, y, (70 + 160 * pulse) * s, (0.5 + 0.5 * pulse) * k * out, n.rgb);
    g.save();
    g.globalAlpha = k * out;
    g.strokeStyle = `rgb(${n.rgb})`;
    g.lineWidth = 2.5 * s;
    g.beginPath();
    g.arc(x, y, 13 * s, 0, Math.PI * 2);
    g.stroke();
    g.fillStyle = `rgba(${n.rgb},0.9)`;
    g.beginPath();
    g.arc(x, y, 5 * s, 0, Math.PI * 2);
    g.fill();
    g.restore();
    const big = i > 0 && t >= t0 && t < t0 + 1.6 ? 1 : 0.55;
    if (n.num) text(g, n.num, x, y - 40 * s, 22 * s, k * out, { spacing: '0.1em', color: `rgb(${n.rgb})` });
    text(g, n.name, x, y + 40 * s, (big === 1 ? 26 : 18) * s, k * out * big + 0.001, { spacing: '0.3em', glow: 10 * s });
  });
  g.restore();
  embers(g, t, W, H, s, { count: 60, alpha: 0.5 * out, seed: 7 });
}


const aimState = { init: false };
/** Ease the camera toward pos/look; snap on a cut. */
function aim(c: ShotCtx, dt: number, snap: boolean, rate = 3.5): void {
  const k = snap || !aimState.init ? 1 : 1 - Math.exp(-dt * rate);
  aimState.init = true;
  c.camPos.lerp(_a, k);
  c.camLook.lerp(_b, k);
}

/** Cast a spell with cooldowns cleared and full aether. Slot 2 (Dimension Cleave) draws its cut lines itself. */
function cast(c: ShotCtx, slot: 1 | 2 | 3): void {
  const sp = c.w.spells;
  const p = player(c);
  sp.iceCd = sp.cleaveCd = sp.phoenixCd = 0;
  p.aether = p.maxAether;
  press(c, 'spell' + slot);
}

/** Two diagonal cuts plus a horizontal one, executed after a short focus. */
function cleaveCuts(c: ShotCtx): void {
  const pend = c.w.input.pendingSlices as { x1: number; y1: number; x2: number; y2: number }[];
  pend.push({ x1: 0.18, y1: 0.25, x2: 0.82, y2: 0.78 }, { x1: 0.82, y1: 0.22, x2: 0.2, y2: 0.8 }, { x1: 0.1, y1: 0.52, x2: 0.9, y2: 0.48 });
  c.w.spells.cleaveFocusTimer = 0.45;
}

/** over-the-shoulder: behind the hero, looking at a target point */
function ots(c: ShotCtx, target: THREE.Vector3, back: number, side: number, up: number, lookUp: number): void {
  const p = player(c).position;
  _d.set(target.x - p.x, 0, target.z - p.z).normalize();
  _m.set(-_d.z, 0, _d.x);
  _a.set(p.x - _d.x * back + _m.x * side, p.y + up, p.z - _d.z * back + _m.z * side);
  _b.set(target.x, target.y + lookUp, target.z);
}

/** side view: perpendicular to hero→target, at the midpoint */
function sideView(c: ShotCtx, target: THREE.Vector3, dist: number, up: number, lookUp: number, slide: number): void {
  const p = player(c).position;
  _d.set(target.x - p.x, 0, target.z - p.z).normalize();
  _m.set(-_d.z, 0, _d.x);
  const mx = (p.x + target.x) / 2 + _d.x * slide;
  const mz = (p.z + target.z) / 2 + _d.z * slide;
  _a.set(mx + _m.x * dist, p.y + up, mz + _m.z * dist);
  _b.set(mx, p.y + lookUp, mz);
}

/** low front view of the target (the boss facing camera), hero in the foreground */
function frontView(c: ShotCtx, target: THREE.Vector3, dist: number, side: number, up: number, lookUp: number): void {
  const p = player(c).position;
  _d.set(target.x - p.x, 0, target.z - p.z).normalize();
  _m.set(-_d.z, 0, _d.x);
  _a.set(p.x - _d.x * dist * 0.15 + _m.x * side, p.y + up, p.z - _d.z * dist * 0.15 + _m.z * side);
  _b.set(target.x, target.y + lookUp, target.z);
}
const _tgt = new THREE.Vector3();

// ───────────────────────── shots ─────────────────────────

const PRO = 24; // the prologue recording starts at 0:24
const END = 114;

export const SHOTS: Shot[] = [
  // 0:00–0:08 · the legend painted on an old stone wall, torch-lit
  {
    name: 's01_mural',
    start: 0,
    end: 8,
    warm: 2,
    setup(c) {
      story(c).enterTitleMode();
    },
    update() {},
    fade: (t) => Math.max(1 - ramp(t, 0, 1.4), ramp(t, 7.2, 8)),
    overlay(g, t, W, H, s) {
      drawMural(g, t, W, H);
      embers(g, t + 3, W, H, s, { count: 60, alpha: 0.6, seed: 1, size: 1.2 });
    },
  },

  // 0:08–0:16 · the golden village from the air
  {
    name: 's02_village',
    start: 8,
    end: 16,
    setup(c) {
      story(c).enterTitleMode();
    },
    update(c, t) {
      path(c, easeInOut(t / 8), [-46, 30, 92], [-18, 14, 128], [-4, 5, 120], [0, 6, 150], 52, 46);
      c.sunAt.set(0, 5, 140);
    },
    fade: (t) => 1 - smooth(t / 1.6),
    overlay(g, t, W, H, s) {
      embers(g, t + 11, W, H, s, { count: 40, alpha: 0.5 * (1 - ramp(t, 0, 3)), seed: 1 });
    },
  },

  // 0:16–0:24 · the Ember Stone (the Chronos Signet on its altar in the Ash Citadel)
  {
    name: 's03_stone',
    start: 16,
    end: 24,
    warm: 20,
    setup(c) {
      const st = story(c);
      st.enterJourneyAtZone(4);
      st.ensureRelic();
      st.relicGroup.visible = true;
      st.relicGroup.position.copy(st.relicPos);
      player(c).position.set(st.relicPos.x, st.relicPos.y, st.relicPos.z + 40);
    },
    update(c, t, dt) {
      const st = story(c);
      st.animateRelic(dt, 0.35 + 0.2 * Math.sin(t * 1.3), 0);
      const r = st.relicPos;
      const k = easeInOut(t / 8);
      const a = -0.6 * Math.PI + k * Math.PI;
      const rad = 3.6 - 1.3 * k;
      c.camPos.set(r.x + Math.sin(a) * rad, r.y + 2.2 + k * 0.9, r.z + Math.cos(a) * rad);
      c.camLook.set(r.x, r.y + 2.75, r.z);
      c.fov = 38;
      c.sunAt.copy(r);
      c.exposure = 0.8;
      c.bloomCap = 0.6;
    },
    fade: (t) => 1 - ramp(t, 0, 0.8),
    overlay(g, t, W, H, s) {
      embers(g, t + 20, W, H, s, { count: 40, alpha: 0.45, seed: 2, size: 0.9 });
    },
  },

  // 0:24–1:00 · one continuous run of the prologue (Scene 3 + Scene 4) with time remapping
  {
    name: 's04_prologue',
    start: PRO,
    end: 60,
    warm: 1,
    setup(c) {
      const st = story(c);
      st.startAct0Morning();
      st.startScene3Dragon();
      c.camOverride = false;
    },
    update(c, t) {
      const T = PRO + t;
      const st = story(c);
      c.camMod = null;
      if (T < 31) c.speed = 0.714;
      else if (T < 36) c.speed = 0.7;
      else if (T < 40) c.speed = 0.5;
      else if (T < 44.5) c.speed = 0.444;
      else if (T < 49.2) c.speed = 0.34;
      else if (T < 50) c.speed = 0.875;
      else c.speed = 0.85;
      if (at(T, 31)) c.skip = 3.0; // cut: Father walks out → Mother at the door
      if (at(T, 36)) c.skip = 0.1;
      if (at(T, 50)) c.skipUntil = () => st.stage === 'PROLOGUE_RUINS_CS';

      if (T >= 44.5 && T < 49.25) {
        const k = ramp(T, 44.5, 49.2);
        c.camMod = (cam) => {
          cam.getWorldDirection(_d);
          cam.position.addScaledVector(_d, easeOut(k) * 0.9);
          shake(cam.position, T, 0.012 + k * k * 0.05);
        };
      } else if (T >= 49.25 && T < 50) {
        c.camMod = (cam) => shake(cam.position, T, 0.08 * (1 - ramp(T, 49.25, 50)));
      }
      if (T >= 50) {
        // the boy alone in the ruins: Scene 4's own camera, lifted slowly and brightened
        c.camOverride = false;
        const k = easeInOut((T - 50) / 10);
        c.camMod = (cam) => {
          cam.position.y += k * 2.2;
        };
        c.exposure = 1.7;
      } else {
        c.camOverride = false;
      }
    },
    fade(t) {
      const T = PRO + t;
      if (T < 25) return 1 - ramp(T, PRO, 25);
      if (T >= 49.1 && T < 50) return 0.95 * (1 - ramp(T, 49.25, 49.95)) * ramp(T, 49.1, 49.22);
      if (T >= 50 && T < 51) return 1 - ramp(T, 50, 50.9);
      if (T > 58.5) return ramp(T, 58.5, 60);
      return 0;
    },
    fadeColor: (t) => (PRO + t >= 49 && PRO + t < 50 ? '#fff3dc' : '#000'),
    overlay(g, t, W, H, s) {
      const T = PRO + t;
      if (T >= 36 && T < 50) embers(g, t, W, H, s, { count: 40, alpha: 0.35 * ramp(T, 36, 40), seed: 3, size: 0.8 });
      if (T >= 50) embers(g, t, W, H, s, { count: 70, alpha: 0.7, seed: 4 });
    },
  },

  // 1:00–1:10 · title card
  {
    name: 's10_title',
    start: 60,
    end: 70,
    warm: 1,
    setup() {},
    update() {},
    fade: () => 1,
    overlayTop(g, t, W, H, s) {
      const T = 60 + t;
      const out = 1 - ramp(T, 69, 70);
      const slam = 64;
      if (T < slam) {
        const k = ramp(T, 60.2, slam);
        embers(g, t, W, H, s, { count: 140, alpha: ramp(T, 60, 61) * out, gather: k, seed: 5 });
        glow(g, W / 2, H / 2, (60 + 220 * k * k) * s, 0.15 + 0.6 * k * k);
      } else {
        const b = T - slam;
        embers(g, t, W, H, s, { count: 140, alpha: (1 - ramp(b, 1.5, 5)) * out, burst: b + 0.02, seed: 5 });
        glow(g, W / 2, H / 2, 700 * s, 0.35 * Math.exp(-b * 1.2) * out);
        const sc = 1 + 0.12 * Math.exp(-b * 9);
        const jx = b < 0.4 ? Math.sin(b * 90) * 6 * s * (1 - b / 0.4) : 0;
        g.save();
        g.translate(W / 2 + jx, H / 2 - 18 * s);
        g.scale(sc, sc);
        text(g, 'EMBERBOUND', 0, 0, 132 * s, out, { spacing: '0.2em', glow: 40 * s, color: '#ffe3a8', weight: 700 });
        g.restore();
        line(g, W / 2, H / 2 + 52 * s, 420 * s, ramp(b, 0.6, 1.6) * out, s);
        text(g, 'REWIND THE WORLD', W / 2, H / 2 + 92 * s, 30 * s, ramp(b, 0.9, 2.0) * out, {
          spacing: '0.55em',
          color: '#e5c38a',
        });
        // white hit flash
        const f = Math.exp(-b * 7);
        if (f > 0.01) {
          g.fillStyle = `rgba(255,240,215,${f * 0.85})`;
          g.fillRect(0, 0, W, H);
        }
      }
    },
  },

  // 1:10–1:18 · the journey drawn on a map: an ember trail lights the four zones on the beat
  {
    name: 's12_map',
    start: 70,
    end: 78,
    warm: 1,
    setup() {},
    update() {},
    fade: () => 1,
    overlayTop(g, t, W, H, s) {
      drawMap(g, t, W, H, s);
    },
  },

  // 1:18–1:26 · skill showcase against the Ash Citadel guards: ice, dimension cleave, phoenix, combo
  {
    name: 's13_combat',
    flashCut: 135,
    start: 78,
    end: 86,
    warm: 40,
    setup(c) {
      const w = c.w;
      story(c).enterJourneyAtZone(2);
      w.enemyMgr.respawnAllInZone(2);
      const p = player(c);
      p.unlockedIce = p.unlockedCleave = p.unlockedPhoenix = true;
      w.input.enabled = true;
      p.position.set(-88, w.terrain.getTerrainHeight(-88, -20), -20);
      p.yaw = Math.atan2(-89 + 88, -31 + 20);
      aimState.init = false;
    },
    update(c, t, dt) {
      godMode(c);
      const pack = _tgt.set(-89, player(c).position.y, -31);
      c.speed = 1;
      c.exposure = 1.25;
      c.bloomCap = 0.6;
      // A · ice
      if (at(t, 0.15)) cast(c, 1);
      // B · dimension cleave
      if (at(t, 2.05)) cast(c, 2);
      if (at(t, 2.4)) cleaveCuts(c);
      // C · phoenix inferno
      if (at(t, 4.7)) cast(c, 3);
      // D · combo, dodge, combo
      if ([6.45, 6.8, 7.15, 7.75].some((x) => at(t, x))) press(c, 'attack');
      if (at(t, 7.45)) press(c, 'dodge');
      if (t < 2.0) {
        sideView(c, pack, 14 - t * 0.8, 2.2, 1.4, 1);
        aim(c, dt, at(t, 0) || t < 0, 2.5);
      } else if (t < 4.6) {
        ots(c, pack, 7.5, 2.0, 2.8, 1.0);
        aim(c, dt, at(t, 2.0));
      } else if (t < 6.4) {
        sideView(c, pack, -13, 1.6, 1.8, -1);
        _a.y += (t - 4.6) * 0.5;
        aim(c, dt, at(t, 4.6));
      } else {
        sideView(c, pack, 8, 1.8, 1.3, -2);
        aim(c, dt, at(t, 6.4), 4);
      }
      c.fov = 48;
      c.sunAt.copy(pack);
    },
    fade: (t) => 1 - ramp(t, 0, 0.2),
    overlayTop(g, t, W, H, s) {
      const cards: [number, number, string][] = [[0.2, 1.9, 'GLACIAL SOVEREIGN'], [2.1, 4.5, 'DIMENSION CLEAVE'], [4.7, 6.3, 'PHOENIX INFERNO']];
      for (const [a, b, n] of cards) {
        const k = window01(t, a, b, 0.25, 0.3);
        text(g, n, W * 0.12, H * 0.76, 26 * s, k, { spacing: '0.35em', glow: 10 * s });
        if (k > 0) line(g, W * 0.12, H * 0.76 + 22 * s, 150 * s, k, s);
      }
    },
  },

  // 1:26–1:32 · Frostfang: low reveal over the shoulder, then the ice skill from the side
  {
    name: 's14_frostfang',
    flashCut: 135,
    start: 86,
    end: 92,
    warm: 75,
    setup(c) {
      stageBoss(c, 1, 0, 10, 0.4);
      aimState.init = false;
    },
    update(c, t, dt) {
      godMode(c);
      const b = c.w.allBosses[0].position;
      c.bloomCap = 0.7;
      c.speed = t > 3.3 && t < 4.2 ? 0.45 : 1;
      if ([0.3, 0.7, 1.1].some((x) => at(t, x))) press(c, 'attack');
      if (at(t, 3.0)) cast(c, 1);
      if ([4.6, 5.0].some((x) => at(t, x))) press(c, 'attack');
      if (t < 2.9) {
        ots(c, b, 3.6 - t * 0.25, 1.3, 1.2, 2.6);
        aim(c, dt, t <= 0);
        c.fov = 40;
      } else {
        sideView(c, b, 13, 2.2, 2.0, 0);
        _a.y += (t - 2.9) * 0.4;
        aim(c, dt, at(t, 2.9));
        c.fov = 46;
      }
      c.sunAt.copy(b);
    },
    overlayTop(g, t, W, H, s) {
      bossCard(g, t, W, H, s, 'FROSTFANG DRAKE', 'Scourge of the Frozen Vale', 0.5, 5.6);
    },
  },

  // 1:32–1:38 · Astral Mantis: looming low front view, then the cleave over the shoulder
  {
    name: 's15_mantis',
    flashCut: 135,
    start: 92,
    end: 98,
    warm: 75,
    setup(c) {
      stageBoss(c, 2, 1, 8, -0.5);
      aimState.init = false;
    },
    update(c, t, dt) {
      godMode(c);
      const b = c.w.allBosses[1].position;
      c.exposure = 1.35;
      c.bloomCap = 0.7;
      if ([0.4, 0.8, 1.2, 1.9].some((x) => at(t, x))) press(c, 'attack');
      if (at(t, 2.7)) cast(c, 2);
      if (at(t, 3.05)) cleaveCuts(c);
      if ([4.9, 5.3].some((x) => at(t, x))) press(c, 'attack');
      if (t < 2.6) {
        frontView(c, b, 8, 2.2, 0.6, 3.2);
        aim(c, dt, t <= 0);
        c.fov = 42;
      } else {
        ots(c, b, 4.2, 1.6, 1.8, 2.2);
        aim(c, dt, at(t, 2.6));
        c.fov = 50;
      }
      c.sunAt.copy(b);
    },
    overlayTop(g, t, W, H, s) {
      bossCard(g, t, W, H, s, 'ASTRAL MANTIS', 'Severer of Horizons', 0.5, 5.6);
    },
  },

  // 1:38–1:44 · Ashen Phoenix: fly alongside, then the phoenix inferno over the shoulder
  {
    name: 's16_phoenix',
    flashCut: 135,
    start: 98,
    end: 104,
    warm: 90,
    setup(c) {
      stageBoss(c, 3, 2, 10, 0);
      const z = c.w.allBosses[2].position;
      const p = player(c);
      p.position.set(65, c.w.terrain.getTerrainHeight(65, -115), -115);
      p.yaw = Math.atan2(z.x - p.position.x, z.z - p.position.z);
      aimState.init = false;
    },
    update(c, t, dt) {
      godMode(c);
      const b = c.w.allBosses[2].position;
      c.exposure = 1.15;
      c.bloomCap = 0.6;
      if ([0.6, 1.0, 1.4].some((x) => at(t, x))) press(c, 'attack');
      if (at(t, 3.1)) cast(c, 3);
      if (t < 3.0) {
        const a = 2.4 + easeInOut(t / 3) * 0.6;
        _a.set(b.x + Math.sin(a) * 14, b.y + 1.5, b.z + Math.cos(a) * 14);
        _b.set(b.x, b.y + 1, b.z);
        aim(c, dt, t <= 0, 5);
        c.fov = 46;
      } else {
        ots(c, b, 4.5, 1.8, 1.6, 0.5);
        aim(c, dt, at(t, 3.0), 3);
        c.fov = 52;
      }
      c.sunAt.copy(b);
    },
    overlayTop(g, t, W, H, s) {
      bossCard(g, t, W, H, s, 'ASHEN PHOENIX', 'Keeper of the Dying Sun', 0.5, 5.6);
    },
  },

  // 1:44–1:54 · Ignis Rex: the roaring head, then every skill thrown at it, hard cut to black
  {
    name: 's17_ignis',
    flashCut: 135,
    start: 104,
    end: END,
    warm: 160,
    setup(c) {
      stageBoss(c, 4, 3, 16, 0);
      aimState.init = false;
    },
    update(c, t, dt) {
      godMode(c);
      const b = c.w.allBosses[3].position;
      c.exposure = 1.4;
      c.bloomCap = 0.7;
      c.speed = t > 6.9 && t < 7.8 ? 0.4 : 1;
      if (at(t, 3.6)) cast(c, 1);
      if (at(t, 5.0)) cast(c, 2);
      if (at(t, 5.35)) cleaveCuts(c);
      if (at(t, 7.0)) cast(c, 3);
      if ([8.3, 8.65, 9.0].some((x) => at(t, x))) press(c, 'attack');
      if (t < 3.4) {
        const k = easeOut(t / 3.4);
        _a.set(b.x + 5 - k * 1.5, b.y + 3.0 + k * 0.8, b.z + 15 - k * 4);
        _b.set(b.x, b.y + 5.5, b.z);
        aim(c, dt, t <= 0, 8);
        c.fov = 42 - k * 6;
      } else if (t < 6.8) {
        ots(c, b, 5.5, 2.0, 2.2, 4.5);
        aim(c, dt, at(t, 3.4));
        c.fov = 50;
      } else {
        sideView(c, b, 20, 4.0, 4.0, 2);
        aim(c, dt, at(t, 6.8), 2);
        c.fov = 52;
      }
      c.sunAt.copy(b);
    },
    fade: (t) => (t > 9.55 ? 1 : 0),
    overlayTop(g, t, W, H, s) {
      bossCard(g, t, W, H, s, 'IGNIS REX', "Sovereign of the World's End", 3.6, 9.4);
    },
  },

  // 1:54–2:15 · the parents' sacrifice, the rewind, the golden morning
  {
    name: 's18_ending',
    start: END,
    end: 135,
    warm: 1,
    setup(c) {
      const w = c.w;
      w.story.enterJourneyAtZone(4);
      const ig = w.allBosses[3];
      player(c).position.set(ig.position.x, ig.position.y, ig.position.z + 8);
      ig.hp = 0;
      w.story.triggerParentsSacrificeClimax(ig.position.clone());
      c.camOverride = false;
      c.skip = 2.0;
    },
    update(c, t) {
      const T = END + t;
      const w = c.w;
      const st = w.story;
      c.speed = T < 123 ? 0.667 : 1;
      // the beam clash and the rewind flash wash out to white with the game's bloom
      c.bloomCap = T < 123 ? 0.55 : T < 129 ? 0.8 : 0;
      c.exposure = T < 123 ? 0.92 : 0;
      const relicStep = (): void => {
        if (st.stage === 'OUTRO_JUDGMENT_READY') st.judgmentPressed = true;
        if (st.stage === 'OUTRO_RELIC') {
          const r = st.relicPos;
          w.player.position.set(r.x, r.y, r.z + 3);
          w.input.enabled = true;
          w.input.keys.add('KeyT');
        }
      };
      if (at(T, 123)) c.skipUntil = () => (relicStep(), st.stage === 'CLIMAX_TWIST');
      if (T >= 123) relicStep();
      if (st.stage === 'ENDING_ORBIT') w.input.keys.delete('KeyT');
      if (at(T, 129)) c.skip = 3.4;
    },
    fade(t) {
      const T = END + t;
      if (T < 115) return 1 - ramp(T, END, 115);
      if (T > 122.6 && T < 123) return ramp(T, 122.6, 123);
      if (T >= 123 && T < 123.5) return 1 - ramp(T, 123, 123.5);
      if (T > 134.2) return ramp(T, 134.2, 135);
      return 0;
    },
    overlayTop(g, t, W, H, s) {
      const T = END + t;
      const out = 1 - ramp(T, 134.2, 135);
      text(g, 'EMBERBOUND', W / 2, H * 0.36, 84 * s, ramp(T, 131.2, 132.6) * out, { spacing: '0.22em', glow: 30 * s, weight: 700 });
      line(g, W / 2, H * 0.36 + 40 * s, 300 * s, ramp(T, 131.8, 133) * out, s);
      text(g, 'REWIND THE WORLD', W / 2, H * 0.36 + 72 * s, 24 * s, ramp(T, 132.2, 133.4) * out, {
        spacing: '0.55em',
        color: '#f1d9a8',
      });
    },
  },
];
