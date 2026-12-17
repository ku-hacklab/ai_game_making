import type { CutsceneTimeline } from './CutsceneDirector';
import type { PrologueHouse } from './PrologueHouse';

export interface PrologueTimelineSet {
  scene1Wake: CutsceneTimeline;
  scene3Dragon: CutsceneTimeline;
  scene4Ruins: CutsceneTimeline;
}

export interface ParentKey {
  t: number;
  /** House-local position (see PrologueHouse). */
  x: number;
  z: number;
  yaw: number;
  /** Talking gesture until the next key. */
  talk?: boolean;
  /** Seated on a stool until the next key. */
  sit?: boolean;
}

/**
 * Scene 3 blocking: supper -> Father runs out to the training yard -> Mother says goodbye in the
 * doorway and joins him. Every key is chosen so both stay visible through the doorway (shot C)
 * and then through the window (shot D) without popping between shots.
 */
export const PARENT_PATHS: Record<'mother' | 'father', readonly ParentKey[]> = {
  mother: [
    { t: 0.0, x: 1.9, z: 0.38, yaw: -Math.PI * 0.5, sit: true },
    { t: 1.0, x: 1.9, z: 0.38, yaw: -Math.PI * 0.5, talk: true, sit: true },
    { t: 3.8, x: 1.9, z: 0.38, yaw: -Math.PI * 0.5, sit: true },
    { t: 5.6, x: 2.15, z: 0.5, yaw: -Math.PI * 0.75 },
    { t: 6.5, x: 1.95, z: -0.9, yaw: Math.PI },
    { t: 7.8, x: 1.8, z: -2.75, yaw: -0.7 },
    { t: 8.2, x: 1.8, z: -2.75, yaw: -0.7, talk: true },
    { t: 10.4, x: 1.8, z: -2.75, yaw: -0.7 },
    { t: 11.0, x: 1.35, z: -4.6, yaw: Math.PI },
    { t: 12.3, x: 3.2, z: -8.4, yaw: Math.PI },
    { t: 13.2, x: 4.4, z: -10.6, yaw: Math.PI * 0.94 },
    { t: 99, x: 4.4, z: -10.6, yaw: Math.PI * 0.94 },
  ],
  father: [
    { t: 0.0, x: 0.7, z: -0.42, yaw: -0.15, sit: true },
    { t: 5.3, x: 0.7, z: -0.42, yaw: -0.15, talk: true, sit: true },
    { t: 5.9, x: 0.75, z: -0.85, yaw: Math.PI * 0.85 },
    { t: 7.1, x: 1.5, z: -3.1, yaw: Math.PI },
    { t: 8.0, x: 1.8, z: -6.2, yaw: Math.PI },
    { t: 9.2, x: 3.0, z: -11.2, yaw: Math.PI * 1.04 },
    { t: 99, x: 3.0, z: -11.2, yaw: Math.PI * 1.04 },
  ],
};

/**
 * Pure data timelines for the 3 prologue cutscenes (Scene 1 ~13s, Scene 3 ~24s, Scene 4 ~12s).
 * Consumed by CutsceneDirector without hardcoded per-scene playback logic.
 */
export function buildPrologueTimelines(house: PrologueHouse): PrologueTimelineSet {
  const ox = house.origin.x;
  const oy = house.floorY;
  const oz = house.origin.z;

  const bz = house.bedPos.z;

  const sx = house.bedStandPos.x;
  const sy = house.bedStandPos.y;
  const sz = house.bedStandPos.z;
  // Bed-edge spot the boy sits on and stands up from
  const rx = house.origin.x - 1.45;
  const ry = house.floorY;
  const rz = bz - 0.05;

  const wx = house.windowLookPos.x;
  const wy = house.windowLookPos.y;
  const wz = house.windowLookPos.z;

  const tx = house.tablePos.x;
  const ty = house.tablePos.y;
  const tz = house.tablePos.z;

  const dxOut = house.doorOutsidePos.x;
  const dyOut = house.doorOutsidePos.y;
  const dzOut = house.doorOutsidePos.z;

  // =========================================================================
  // SCENE 1: MORNING (~13s) — the cottage from outside, then waking up inside
  // =========================================================================
  const w = 4.6; // seconds of exterior before the cut indoors
  // House-local helpers: room space (floor = 0) and yard space (ground under the point)
  const R = (x: number, y: number, z: number): [number, number, number] => [ox + x, oy + y, oz + z];
  const Y = (x: number, y: number, z: number): [number, number, number] => [ox + x, oy + house.groundLocal(x, z) + y, oz + z];
  const scene1Wake: CutsceneTimeline = {
    id: 'scene1_wake',
    duration: w + 8.2,
    cameraKeys: [
      // Establishing shot from the sunny side of the yard: house, sky, smoke and Mother at work
      { t: 0.0, pos: Y(10.8, 1.25, -12.6), lookAt: Y(-0.4, 3.9, -1.2), fov: 52, snap: true },
      { t: w - 0.01, pos: Y(8.4, 1.45, -11.4), lookAt: Y(-0.6, 3.6, -0.8), fov: 49 },
      // Inside: the boy asleep, held until he is on his feet
      { t: w, pos: R(-0.05, 1.5, -0.8), lookAt: R(-1.95, 0.72, 1.65), fov: 54, snap: true },
      { t: w + 5.15, pos: R(-0.3, 1.45, -0.55), lookAt: R(-1.6, 0.98, 1.5), fov: 54 },
      // Cut: standing, Father calls from the yard
      { t: w + 5.16, pos: R(1.05, 1.62, -1.85), lookAt: R(-1.15, 1.22, 1.35), fov: 52, snap: true },
      { t: w + 8.2, pos: R(0.75, 1.58, -1.45), lookAt: R(-1.15, 1.25, 1.35), fov: 50 },
    ],
    fadeKeys: [
      { t: 0.0, opacity: 1.0, color: '#060508' },
      { t: 1.1, opacity: 0.0, color: '#060508' },
      { t: w - 0.8, opacity: 0.0, color: '#060508' },
      { t: w - 0.05, opacity: 1.0, color: '#060508' },
      { t: w + 0.5, opacity: 1.0, color: '#060508' },
      { t: w + 1.2, opacity: 0.2, color: '#060508' },
      { t: w + 1.5, opacity: 0.6, color: '#060508' }, // subtle blink
      { t: w + 2.4, opacity: 0.0, color: '#060508' },
    ],
    blurKeys: [
      { t: w - 0.06, px: 0.0 },
      { t: w, px: 7.0 },
      { t: w + 1.2, px: 2.8 },
      { t: w + 2.4, px: 0.0 },
    ],
    morphKeys: [
      { t: 0.0, value: 0.0 },
    ],
    heroPoseKeys: [
      { t: 0.0, pose: 'bed_rise', progress: 0 },
      { t: w + 1.9, pose: 'bed_rise', progress: 0 },
      { t: w + 5.7, pose: 'bed_rise', progress: 1 },
      { t: w + 5.75, pose: 'standing', progress: 1 },
    ],
    // The root stays on the floor at the bed's edge; bed_rise moves the body from the mattress onto it
    heroMoveKeys: [
      { t: 0.0, pos: [rx, ry, rz], yaw: Math.PI * 0.5 },
      { t: w + 5.75, pos: [rx, ry, rz], yaw: Math.PI * 0.5 },
      { t: w + 6.7, pos: [sx, sy, sz], yaw: Math.PI * 0.8, walkSpeed: 0.7 },
      { t: w + 8.2, pos: [sx, sy, sz], yaw: Math.PI * 0.8 },
    ],
    events: [
      { t: 0.0, kind: 'action', name: 'showVillageMorning' },
      { t: w, kind: 'action', name: 'porchFillOff' },
      { t: 0.0, kind: 'muffle', active: false },
      { t: 0.1, kind: 'sfx', name: 'bird_chirp', intensity: 0.9, pitch: 1.0 },
      { t: 0.4, kind: 'music', state: 'PEACEFUL' },
      { t: 1.9, kind: 'sfx', name: 'bird_chirp', intensity: 0.75, pitch: 1.15 },
      { t: 3.2, kind: 'sfx', name: 'bird_chirp', intensity: 0.65, pitch: 0.92 },
      { t: w, kind: 'action', name: 'setupMorningInterior' },
      { t: w + 1.6, kind: 'sfx', name: 'bird_chirp', intensity: 0.4, pitch: 1.05 },
      {
        t: w + 5.3,
        kind: 'subtitle',
        speaker: 'Father',
        text: 'Wake up, son! Today I will teach you how to wield a weapon.',
        duration: 3.4,
        color: '#ffe09e',
      },
    ],
  };

  // =========================================================================
  // SCENE 3: DRAGON ATTACK (~24s) — see PARENT_PATHS for the parents' blocking
  // =========================================================================
  const hx = tx - 1.5; // boy's place at the left end of the table
  const scene3Dragon: CutsceneTimeline = {
    id: 'scene3_dragon',
    duration: 24.4,
    cameraKeys: [
      // A: supper, slow push-in across the table with the hearth behind Mother
      { t: 0.0, pos: R(-2.5, 1.95, 2.75), lookAt: [tx + 0.5, oy + 1.0, tz - 0.4], fov: 54, snap: true },
      { t: 5.59, pos: R(-1.85, 1.75, 2.4), lookAt: [tx + 0.6, oy + 1.08, tz - 0.5], fov: 50 },
      // B: Father bolts for the door
      { t: 5.6, pos: R(-1.75, 1.65, 1.5), lookAt: R(1.3, 1.2, -2.4), fov: 56, snap: true },
      { t: 7.99, pos: R(-1.55, 1.6, 1.1), lookAt: R(1.4, 1.25, -2.8), fov: 54 },
      // C: behind the boy; Mother in the doorway, Father beyond her in the yard
      { t: 8.0, pos: R(-0.3, 1.72, 1.95), lookAt: R(0.85, 1.25, -3.0), fov: 50, snap: true },
      { t: 11.59, pos: R(-0.25, 1.68, 1.65), lookAt: R(0.9, 1.2, -3.2), fov: 48 },
      // D: from behind the boy at the window; parents in the yard, Ignis Rex over the village
      { t: 11.6, pos: R(-2.95, 1.55, -0.1), lookAt: R(4.6, 2.4, -16.0), fov: 52, snap: true },
      { t: 17.25, pos: R(-2.85, 1.5, -0.5), lookAt: R(4.9, 2.8, -16.0), fov: 50 },
      // E: blast, thrown to the floor under the window
      { t: 17.9, pos: R(-0.55, 0.95, -0.45), lookAt: R(-2.0, 1.35, -3.3), fov: 66, roll: 0.16 },
      { t: 20.4, pos: R(-0.5, 0.44, -0.6), lookAt: R(-1.95, 1.3, -3.35), fov: 62, roll: 0.42 },
      { t: 24.4, pos: R(-0.5, 0.42, -0.62), lookAt: R(-1.95, 1.28, -3.4), fov: 60, roll: 0.48 },
    ],
    fadeKeys: [
      { t: 0.0, opacity: 1.0, color: '#07060a' },
      { t: 0.8, opacity: 0.0, color: '#07060a' },
      { t: 17.3, opacity: 0.0, color: '#ff9044' },
      { t: 17.5, opacity: 0.85, color: '#ffe2b4' }, // blast flash
      { t: 18.2, opacity: 0.15, color: '#140606' },
      { t: 20.8, opacity: 0.28, color: '#060508' },
      { t: 23.7, opacity: 1.0, color: '#060508' }, // unconscious black
      { t: 24.4, opacity: 1.0, color: '#060508' },
    ],
    blurKeys: [
      { t: 0.0, px: 0.0 },
      { t: 17.3, px: 0.0 },
      { t: 18.0, px: 3.0 },
      { t: 20.4, px: 6.0 },
      { t: 23.9, px: 16.0 },
    ],
    morphKeys: [
      { t: 0.0, value: 0.0 },
      { t: 4.6, value: 0.0 },
      { t: 9.0, value: 0.3 },
      { t: 13.0, value: 0.65 },
      { t: 18.4, value: 0.92 },
      { t: 24.4, value: 1.0 },
    ],
    heroPoseKeys: [
      { t: 0.0, pose: 'standing', progress: 1 },
      { t: 17.5, pose: 'falling', progress: 0 },
      { t: 20.0, pose: 'falling', progress: 1 },
      { t: 20.05, pose: 'fallen', progress: 1 },
    ],
    heroMoveKeys: [
      { t: 0.0, pos: [hx, ty, tz], yaw: Math.PI * 0.5 },
      { t: 5.2, pos: [hx, ty, tz], yaw: Math.PI * 0.5 },
      { t: 5.9, pos: [hx, ty, tz], yaw: Math.PI * 0.78 },
      { t: 11.2, pos: [hx, ty, tz], yaw: Math.PI * 1.12 },
      // First steps towards the window while still in shot C, then cut on the action:
      // shot D picks him up for the last strides into place.
      { t: 11.59, pos: [hx - 0.12, ty, tz - 0.2], yaw: Math.PI * 1.12, walkSpeed: 2.4 },
      { t: 11.6, pos: [wx + 0.25, wy, wz + 0.95], yaw: Math.PI * 1.05, walkSpeed: 2.4 },
      { t: 12.25, pos: [wx, wy, wz], yaw: Math.PI * 0.96 },
      { t: 17.4, pos: [wx, wy, wz], yaw: Math.PI * 0.96 },
      { t: 20.0, pos: [wx + 0.15, wy, wz + 0.7], yaw: Math.PI * 0.82 },
    ],
    events: [
      { t: 0.0, kind: 'action', name: 'setupDinnerInterior' },
      { t: 0.0, kind: 'music', state: 'PEACEFUL' },
      {
        t: 1.0,
        kind: 'subtitle',
        speaker: 'Mother',
        text: 'Supper is warm and ready. Come and eat, sweetheart.',
        duration: 2.8,
        color: '#a8e6ff',
      },
      // Music stops abruptly!
      { t: 4.0, kind: 'music', state: 'SILENCE' },
      // Ground tremor + crimson light shift
      { t: 4.6, kind: 'sfx', name: 'rumble', intensity: 1.0 },
      { t: 4.6, kind: 'trauma', amount: 0.5 },
      { t: 4.6, kind: 'action', name: 'tremor' },
      { t: 4.6, kind: 'action', name: 'windowRedShift' },
      { t: 5.3, kind: 'sfx', name: 'boss_roar', intensity: 1.1 },
      { t: 5.3, kind: 'trauma', amount: 0.6 },
      {
        t: 5.6,
        kind: 'subtitle',
        speaker: 'Father',
        text: 'What was that roar?! Stay inside—do not come out!',
        duration: 2.3,
        color: '#ffe09e',
      },
      // Parents rush outside to block the house front; Mother calls out before Ignis Rex swoops past
      { t: 6.2, kind: 'action', name: 'showParentsAtDoor' },
      { t: 8.2, kind: 'voice', ids: ['vo_mother_hide'] },
      {
        t: 8.2,
        kind: 'subtitle',
        speaker: 'Mother',
        text: 'Stay hidden inside! Your father and I will hold it back!',
        duration: 3.0,
        color: '#a8e6ff',
      },
      // Ignis Rex swoops past & the village burns
      { t: 11.6, kind: 'action', name: 'dragonPass' },
      { t: 12.4, kind: 'sfx', name: 'boss_roar', intensity: 1.2 },
      { t: 12.6, kind: 'trauma', amount: 0.62 },
      { t: 13.0, kind: 'action', name: 'igniteVillage' },
      // Explosion shockwave knocks boy down!
      { t: 17.4, kind: 'sfx', name: 'explosion', intensity: 1.2 },
      { t: 17.4, kind: 'trauma', amount: 1.0 },
      { t: 17.4, kind: 'action', name: 'tremor' },
      { t: 17.4, kind: 'action', name: 'shockwaveBlast', skipSafe: false },
      // Audio muffles as boy loses consciousness
      { t: 19.6, kind: 'muffle', active: true, cutoffHz: 260 },
    ],
  };

  // =========================================================================
  // SCENE 4: RUINED VILLAGE (~12s)
  // =========================================================================
  const scene4Ruins: CutsceneTimeline = {
    id: 'scene4_ruins',
    duration: 12.0,
    cameraKeys: [
      // Low floor shot inside the half-ruined house, aimed at where the boy lies (by the window)
      { t: 0.0, pos: R(-0.85, 0.45, -0.55), lookAt: R(-2.35, 0.3, -2.2), fov: 58, roll: 0.12, snap: true },
      { t: 2.2, pos: R(-0.85, 0.45, -0.55), lookAt: R(-2.3, 0.35, -2.15), fov: 58, roll: 0.1 },
      // Rise with him as he gets up
      { t: 4.8, pos: R(-0.35, 1.65, -0.15), lookAt: R(-2.0, 1.2, -2.3), fov: 60, roll: 0 },
      // Turn to follow him across the room to the broken doorway
      { t: 6.2, pos: R(-0.9, 1.75, 0.6), lookAt: R(1.4, 1.2, -3.0), fov: 60, roll: 0 },
      // Out in front of the house: he steps into the ruined yard, the village beyond
      // (stays in front of the facade so the roof never comes between camera and boy)
      { t: 6.25, pos: Y(6.0, 2.6, -7.5), lookAt: Y(0.8, 1.1, -5.5), fov: 60, roll: 0, snap: true },
      { t: 8.6, pos: Y(5.2, 4.4, -4.2), lookAt: Y(-1.2, 0.7, -12), fov: 62, roll: 0 },
      // Gently arc as the wisps rise and lead toward Zone 1 (West)
      { t: 12.0, pos: Y(2.6, 4.4, -3.9), lookAt: Y(-3.6, 0.3, -12.5), fov: 62, roll: 0 },
    ],
    fadeKeys: [
      // Hold pitch black for 2 full seconds
      { t: 0.0, opacity: 1.0, color: '#060508' },
      { t: 2.0, opacity: 1.0, color: '#060508' },
      { t: 3.1, opacity: 0.28, color: '#060508' },
      { t: 3.45, opacity: 0.52, color: '#060508' }, // weak blink
      { t: 4.3, opacity: 0.0, color: '#060508' },
    ],
    blurKeys: [
      { t: 0.0, px: 12.0 },
      { t: 2.0, px: 11.0 },
      { t: 3.4, px: 4.5 },
      { t: 4.8, px: 0.0 },
    ],
    morphKeys: [
      { t: 0.0, value: 1.0 },
    ],
    heroPoseKeys: [
      { t: 0.0, pose: 'fallen', progress: 1 },
      { t: 2.3, pose: 'getting_up', progress: 0 },
      { t: 4.7, pose: 'getting_up', progress: 1 },
      { t: 4.75, pose: 'standing', progress: 1 },
    ],
    heroMoveKeys: [
      { t: 0.0, pos: [wx + 0.15, wy, wz + 0.7], yaw: Math.PI },
      { t: 4.9, pos: [wx + 0.15, wy, wz + 0.7], yaw: Math.PI * 0.82 },
      { t: 6.2, pos: [house.doorInsidePos.x, house.doorInsidePos.y, house.doorInsidePos.z], yaw: Math.PI, walkSpeed: 2.4 },
      { t: 8.2, pos: [dxOut, dyOut, dzOut - 2.5], yaw: Math.PI, walkSpeed: 2.6 },
      { t: 12.0, pos: [dxOut, dyOut, dzOut - 2.5], yaw: -Math.PI * 0.72 },
    ],
    events: [
      { t: 0.0, kind: 'action', name: 'ruinHouse' },
      { t: 0.0, kind: 'muffle', active: true, cutoffHz: 320 },
      { t: 2.0, kind: 'muffle', active: false },
      { t: 2.2, kind: 'music', state: 'EXPLORATION', zoneId: 0 },
      {
        t: 4.0,
        kind: 'subtitle',
        speaker: 'Boy',
        text: 'Father... Mother... Is anyone still here?',
        duration: 3.2,
        color: '#e5d9c8',
      },
      { t: 6.2, kind: 'action', name: 'showExteriorHouse' },
      { t: 8.4, kind: 'action', name: 'spawnWisps' },
      { t: 8.4, kind: 'sfx', name: 'wisp_chime', intensity: 1.0 },
      { t: 9.0, kind: 'voice', ids: ['vo_mother_slip', 'vo_father_light'] },
      { t: 10.2, kind: 'action', name: 'wispsLeadToZone1' },
    ],
  };

  return { scene1Wake, scene3Dragon, scene4Ruins };
}
