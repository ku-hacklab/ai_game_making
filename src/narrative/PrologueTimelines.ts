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
}

/** Scene 3 blocking: supper -> Father runs out -> Mother says goodbye in the doorway -> both face the dragon. */
export const PARENT_PATHS: Record<'mother' | 'father', readonly ParentKey[]> = {
  mother: [
    { t: 0.0, x: 2.15, z: 0.5, yaw: -Math.PI * 0.5 },
    { t: 1.0, x: 2.15, z: 0.5, yaw: -Math.PI * 0.5, talk: true },
    { t: 3.8, x: 2.15, z: 0.5, yaw: -Math.PI * 0.5 },
    { t: 5.6, x: 2.15, z: 0.5, yaw: -Math.PI * 0.75 },
    { t: 6.5, x: 1.95, z: -0.9, yaw: Math.PI },
    { t: 7.8, x: 1.45, z: -2.75, yaw: -0.75 },
    { t: 8.2, x: 1.45, z: -2.75, yaw: -0.75, talk: true },
    { t: 10.5, x: 1.45, z: -2.75, yaw: -0.75 },
    { t: 11.5, x: 1.1, z: -5.0, yaw: Math.PI },
    { t: 12.7, x: -1.9, z: -7.4, yaw: Math.PI },
    { t: 99, x: -1.9, z: -7.4, yaw: Math.PI },
  ],
  father: [
    { t: 0.0, x: 0.75, z: -0.95, yaw: -0.5 },
    { t: 5.3, x: 0.75, z: -0.95, yaw: -0.5, talk: true },
    { t: 5.9, x: 0.75, z: -0.95, yaw: Math.PI * 0.85 },
    { t: 7.1, x: 1.5, z: -3.1, yaw: Math.PI },
    { t: 8.3, x: 0.9, z: -6.4, yaw: Math.PI },
    { t: 9.4, x: -0.4, z: -7.8, yaw: Math.PI },
    { t: 99, x: -0.4, z: -7.8, yaw: Math.PI },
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

  const bx = house.bedPos.x;
  const by = house.bedPos.y;
  const bz = house.bedPos.z;

  const sx = house.bedStandPos.x;
  const sy = house.bedStandPos.y;
  const sz = house.bedStandPos.z;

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
  const scene1Wake: CutsceneTimeline = {
    id: 'scene1_wake',
    duration: w + 8.2,
    cameraKeys: [
      // Establishing shot: drift across the yard towards the front of the house
      { t: 0.0, pos: [ox + 6.4, dyOut + 1.5, oz - 14.5], lookAt: [ox - 0.6, dyOut + 3.1, oz], fov: 50, snap: true },
      { t: w - 0.01, pos: [ox + 2.6, dyOut + 2.1, oz - 11.6], lookAt: [ox, dyOut + 2.9, oz], fov: 46 },
      // Inside, beside the bed
      { t: w, pos: [ox - 0.35, oy + 1.4, bz - 1.35], lookAt: [bx + 0.1, by + 0.1, bz + 0.15], fov: 50, snap: true },
      { t: w + 3.0, pos: [ox - 0.15, oy + 1.5, bz - 1.5], lookAt: [bx + 0.15, by + 0.3, bz + 0.1], fov: 50 },
      // Boy on his feet, the room opens up behind him
      { t: w + 5.4, pos: [sx - 0.75, oy + 1.75, oz + 3.0], lookAt: [ox + 0.5, oy + 1.2, oz - 1.4], fov: 58 },
      { t: w + 8.2, pos: [sx - 0.55, oy + 1.8, oz + 2.95], lookAt: [ox + 1.1, oy + 1.2, oz - 3.0], fov: 60 },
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
      { t: 0.0, pose: 'lying', progress: 0 },
      { t: w + 2.9, pose: 'getting_up', progress: 0 },
      { t: w + 5.0, pose: 'getting_up', progress: 1 },
      { t: w + 5.05, pose: 'standing', progress: 1 },
    ],
    heroMoveKeys: [
      { t: 0.0, pos: [bx, by, bz], yaw: Math.PI },
      { t: w + 3.5, pos: [bx, by, bz], yaw: Math.PI },
      { t: w + 5.0, pos: [sx, sy, sz], yaw: Math.PI * 0.82 },
      { t: w + 8.2, pos: [sx, sy, sz], yaw: Math.PI * 0.8 },
    ],
    events: [
      { t: 0.0, kind: 'action', name: 'showVillageMorning' },
      { t: 0.0, kind: 'muffle', active: false },
      { t: 0.1, kind: 'sfx', name: 'bird_chirp', intensity: 0.9, pitch: 1.0 },
      { t: 0.4, kind: 'music', state: 'PEACEFUL' },
      { t: 1.9, kind: 'sfx', name: 'bird_chirp', intensity: 0.75, pitch: 1.15 },
      { t: 3.2, kind: 'sfx', name: 'bird_chirp', intensity: 0.65, pitch: 0.92 },
      { t: w, kind: 'action', name: 'setupMorningInterior' },
      { t: w + 1.6, kind: 'sfx', name: 'bird_chirp', intensity: 0.4, pitch: 1.05 },
      {
        t: w + 4.8,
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
      // Supper: slow push-in across the table with the hearth behind Mother
      { t: 0.0, pos: [ox - 2.5, oy + 1.95, oz + 2.75], lookAt: [tx + 0.5, oy + 1.0, tz - 0.4], fov: 54, snap: true },
      { t: 4.39, pos: [ox - 1.9, oy + 1.75, oz + 2.45], lookAt: [tx + 0.6, oy + 1.08, tz - 0.5], fov: 50 },
      // Father bolts for the door
      { t: 5.6, pos: [ox - 1.75, oy + 1.65, oz + 1.5], lookAt: [ox + 1.3, oy + 1.2, oz - 2.4], fov: 56, snap: true },
      { t: 7.99, pos: [ox - 1.55, oy + 1.6, oz + 1.1], lookAt: [ox + 1.4, oy + 1.25, oz - 2.8], fov: 54 },
      // Mother stops in the doorway to say goodbye
      { t: 8.0, pos: [ox - 0.1, oy + 1.5, oz - 1.15], lookAt: [ox + 1.42, oy + 1.38, oz - 2.75], fov: 44, snap: true },
      { t: 11.59, pos: [ox + 0.1, oy + 1.5, oz - 1.3], lookAt: [ox + 1.4, oy + 1.36, oz - 2.9], fov: 42 },
      // Over the boy's shoulder at the window
      { t: 11.6, pos: [wx + 0.55, oy + 1.8, wz + 1.7], lookAt: [ox - 1.3, oy + 1.9, oz - 12.0], fov: 60, snap: true },
      { t: 14.4, pos: [wx + 0.3, oy + 1.72, wz + 0.9], lookAt: [ox - 0.5, oy + 2.3, oz - 14.0], fov: 60 },
      { t: 17.2, pos: [wx + 0.3, oy + 1.7, wz + 0.75], lookAt: [ox - 0.2, oy + 1.9, oz - 11.0], fov: 64 },
      // Blast: thrown to the floor
      { t: 18.0, pos: [wx + 0.95, oy + 1.25, wz + 1.75], lookAt: [wx - 0.1, oy + 1.0, wz - 0.5], fov: 72, roll: 0.18 },
      { t: 20.4, pos: [wx + 1.35, oy + 0.5, wz + 2.0], lookAt: [wx, oy + 0.45, wz - 1.2], fov: 64, roll: 0.44 },
      { t: 24.4, pos: [wx + 1.4, oy + 0.44, wz + 2.05], lookAt: [wx, oy + 0.42, wz - 1.4], fov: 60, roll: 0.48 },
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
      { t: 10.6, pos: [hx, ty, tz], yaw: Math.PI * 1.08, walkSpeed: 2.6 },
      { t: 11.9, pos: [wx, wy, wz], yaw: Math.PI },
      { t: 17.4, pos: [wx, wy, wz], yaw: Math.PI },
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
      {
        t: 8.2,
        kind: 'subtitle',
        speaker: 'Mother',
        text: 'Stay hidden inside! Your father and I will hold it back!',
        duration: 3.0,
        color: '#a8e6ff',
      },
      // Ignis Rex swoops past & the village burns
      { t: 12.2, kind: 'action', name: 'dragonPass' },
      { t: 12.4, kind: 'sfx', name: 'boss_roar', intensity: 1.2 },
      { t: 12.6, kind: 'trauma', amount: 0.55 },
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
      // Low floor shot inside half-ruined house
      { t: 0.0, pos: [wx + 1.4, oy + 0.55, wz + 1.8], lookAt: [ox + 0.8, oy + 1.4, oz - 2.6], fov: 58, roll: 0.12, snap: true },
      { t: 2.2, pos: [wx + 1.4, oy + 0.55, wz + 1.8], lookAt: [ox + 0.8, oy + 1.4, oz - 2.6], fov: 58, roll: 0.1 },
      // Rise up as boy stands inside ruined house
      { t: 4.8, pos: [ox + 0.2, oy + 1.8, oz + 0.9], lookAt: [ox + 1.5, oy + 1.4, oz - 3.6], fov: 60, roll: 0 },
      // Follow boy walking out through broken doorway
      { t: 6.4, pos: [dxOut + 1.6, dyOut + 2.4, dzOut + 2.2], lookAt: [dxOut, dyOut + 1.3, dzOut - 4.0], fov: 62, roll: 0 },
      // Pull back wide to show ruined village from the SAME wide vista angle as morning!
      { t: 8.6, pos: [0, dyOut + 9.2, dzOut + 16.5], lookAt: [0, dyOut + 1.8, 128], fov: 64, roll: 0 },
      // Gently arc slightly as wisps rise, orbit boy, and lead toward Zone 1 (West)
      { t: 12.0, pos: [4.5, dyOut + 7.2, dzOut + 12.5], lookAt: [-8, dyOut + 1.8, 128], fov: 62, roll: 0 },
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
      {
        t: 9.0,
        kind: 'subtitle',
        speaker: 'Golden & Azure Wisps',
        text: 'Do not lose heart... Follow our light.',
        duration: 3.2,
        color: '#ffe09e',
      },
      { t: 10.2, kind: 'action', name: 'wispsLeadToZone1' },
    ],
  };

  return { scene1Wake, scene3Dragon, scene4Ruins };
}
