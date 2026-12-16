import type { CutsceneTimeline } from './CutsceneDirector';
import type { PrologueHouse } from './PrologueHouse';

export interface PrologueTimelineSet {
  scene1Wake: CutsceneTimeline;
  scene3Dragon: CutsceneTimeline;
  scene4Ruins: CutsceneTimeline;
}

/**
 * Pure data timelines for the 3 prologue cutscenes (Scene 1 ~8s, Scene 3 ~20s, Scene 4 ~12s).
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
  // SCENE 1: MORNING WAKE-UP (~8s)
  // =========================================================================
  const scene1Wake: CutsceneTimeline = {
    id: 'scene1_wake',
    duration: 8.0,
    cameraKeys: [
      // Close-up beside bed looking toward boy & golden window light
      { t: 0.0, pos: [bx + 1.5, oy + 1.35, bz - 1.3], lookAt: [bx, oy + 0.72, bz + 0.25], fov: 56, snap: true },
      // Slowly drift back as eyes open
      { t: 2.6, pos: [bx + 1.85, oy + 1.48, bz - 1.65], lookAt: [bx - 0.1, oy + 0.85, bz + 0.1], fov: 58 },
      // Follow boy getting up off bed
      { t: 5.2, pos: [sx + 1.6, oy + 1.65, sz + 1.4], lookAt: [sx - 0.1, oy + 1.28, sz - 0.8], fov: 60 },
      // Settle behind boy looking toward sunlit open doorway
      { t: 8.0, pos: [sx - 0.4, oy + 1.85, sz + 1.65], lookAt: [ox + 1.4, oy + 1.3, oz - 3.2], fov: 62 },
    ],
    fadeKeys: [
      { t: 0.0, opacity: 1.0, color: '#060508' },
      { t: 0.6, opacity: 1.0, color: '#060508' },
      { t: 1.35, opacity: 0.22, color: '#060508' },
      { t: 1.65, opacity: 0.58, color: '#060508' }, // subtle blink
      { t: 2.6, opacity: 0.0, color: '#060508' },
    ],
    blurKeys: [
      { t: 0.0, px: 7.0 },
      { t: 1.35, px: 2.8 },
      { t: 2.6, px: 0.0 },
    ],
    morphKeys: [
      { t: 0.0, value: 0.0 },
    ],
    heroPoseKeys: [
      { t: 0.0, pose: 'lying', progress: 0 },
      { t: 2.7, pose: 'getting_up', progress: 0 },
      { t: 5.0, pose: 'getting_up', progress: 1 },
      { t: 5.05, pose: 'standing', progress: 1 },
    ],
    heroMoveKeys: [
      { t: 0.0, pos: [bx, by, bz], yaw: Math.PI },
      { t: 3.6, pos: [bx, by, bz], yaw: Math.PI },
      { t: 5.0, pos: [sx, sy, sz], yaw: Math.PI * 0.88 },
      { t: 8.0, pos: [sx, sy, sz], yaw: Math.PI * 0.82 },
    ],
    events: [
      { t: 0.0, kind: 'action', name: 'setupMorningInterior' },
      { t: 0.0, kind: 'muffle', active: false },
      { t: 0.1, kind: 'sfx', name: 'bird_chirp', intensity: 0.9, pitch: 1.0 },
      { t: 0.4, kind: 'music', state: 'PEACEFUL' },
      { t: 1.4, kind: 'sfx', name: 'bird_chirp', intensity: 0.75, pitch: 1.15 },
      { t: 2.4, kind: 'sfx', name: 'bird_chirp', intensity: 0.65, pitch: 0.92 },
      {
        t: 5.2,
        kind: 'subtitle',
        speaker: 'Father',
        text: 'Wake up, son! Today I will teach you how to wield a weapon.',
        duration: 3.4,
        color: '#ffe09e',
      },
    ],
  };

  // =========================================================================
  // SCENE 3: DRAGON ATTACK (~20s)
  // =========================================================================
  const scene3Dragon: CutsceneTimeline = {
    id: 'scene3_dragon',
    duration: 20.0,
    cameraKeys: [
      // Warm interior shot around dining table
      { t: 0.0, pos: [ox + 2.4, oy + 1.85, oz + 2.1], lookAt: [tx - 0.3, oy + 1.2, tz - 0.3], fov: 58, roll: 0, snap: true },
      { t: 3.5, pos: [ox + 1.9, oy + 1.75, oz + 1.7], lookAt: [tx - 0.4, oy + 1.25, tz - 0.5], fov: 58, roll: 0 },
      // Tremor & red light shift — pan toward window
      { t: 5.8, pos: [ox + 0.6, oy + 1.7, oz + 0.8], lookAt: [wx, oy + 1.6, oz - 4.0], fov: 60, roll: 0 },
      // Over-shoulder at window looking out over village as Ignis Rex flies past & parents stand guard
      { t: 7.4, pos: [wx + 0.45, oy + 1.62, wz + 1.15], lookAt: [ox - 1.0, oy + 3.2, oz - 18.0], fov: 64, roll: 0 },
      { t: 10.2, pos: [wx + 0.15, oy + 1.68, wz + 0.45], lookAt: [ox + 0.6, oy + 1.6, oz - 8.5], fov: 62, roll: 0 },
      { t: 12.8, pos: [wx + 0.25, oy + 1.65, wz + 0.65], lookAt: [ox + 0.2, oy + 2.1, oz - 10.0], fov: 66, roll: 0 },
      // Shockwave impact -> boy collapses, camera drops low & tilts!
      { t: 13.6, pos: [wx + 0.9, oy + 1.25, wz + 1.6], lookAt: [wx - 0.2, oy + 1.0, wz - 0.5], fov: 72, roll: 0.18 },
      { t: 16.0, pos: [wx + 1.35, oy + 0.48, wz + 1.9], lookAt: [wx - 0.1, oy + 0.45, wz - 1.2], fov: 64, roll: 0.44 },
      { t: 20.0, pos: [wx + 1.4, oy + 0.42, wz + 1.95], lookAt: [wx - 0.1, oy + 0.42, wz - 1.4], fov: 60, roll: 0.48 },
    ],
    fadeKeys: [
      { t: 0.0, opacity: 1.0, color: '#07060a' },
      { t: 0.7, opacity: 0.0, color: '#07060a' },
      { t: 12.9, opacity: 0.0, color: '#ff9044' },
      { t: 13.15, opacity: 0.72, color: '#ffd8a0' }, // blast flash
      { t: 13.8, opacity: 0.15, color: '#140606' },
      { t: 16.4, opacity: 0.28, color: '#060508' },
      { t: 19.3, opacity: 1.0, color: '#060508' }, // unconscious black
      { t: 20.0, opacity: 1.0, color: '#060508' },
    ],
    blurKeys: [
      { t: 0.0, px: 0.0 },
      { t: 12.9, px: 0.0 },
      { t: 13.6, px: 4.5 },
      { t: 16.0, px: 10.0 },
      { t: 19.5, px: 16.0 },
    ],
    morphKeys: [
      { t: 0.0, value: 0.0 },
      { t: 4.0, value: 0.0 },
      { t: 8.5, value: 0.65 },
      { t: 14.0, value: 0.92 },
      { t: 20.0, value: 1.0 },
    ],
    heroPoseKeys: [
      { t: 0.0, pose: 'standing', progress: 1 },
      { t: 13.1, pose: 'falling', progress: 0 },
      { t: 15.6, pose: 'falling', progress: 1 },
      { t: 15.65, pose: 'fallen', progress: 1 },
    ],
    heroMoveKeys: [
      { t: 0.0, pos: [tx - 0.4, ty, tz + 0.2], yaw: Math.PI },
      { t: 5.8, pos: [tx - 0.4, ty, tz + 0.2], yaw: Math.PI * 0.92 },
      { t: 7.4, pos: [wx, wy, wz], yaw: Math.PI, walkSpeed: 2.6 },
      { t: 13.0, pos: [wx, wy, wz], yaw: Math.PI },
      { t: 15.6, pos: [wx + 0.15, wy, wz + 0.7], yaw: Math.PI * 0.82 },
    ],
    events: [
      { t: 0.0, kind: 'action', name: 'setupDinnerInterior' },
      { t: 0.0, kind: 'music', state: 'PEACEFUL' },
      {
        t: 1.0,
        kind: 'subtitle',
        speaker: 'Mother',
        text: 'Supper is warm and ready. Come sit and catch your breath, sweetheart.',
        duration: 2.4,
        color: '#a8e6ff',
      },
      // Music stops abruptly!
      { t: 3.5, kind: 'music', state: 'SILENCE' },
      // Ground tremor + crimson light shift
      { t: 4.0, kind: 'sfx', name: 'rumble', intensity: 1.0 },
      { t: 4.0, kind: 'trauma', amount: 0.52 },
      { t: 4.0, kind: 'action', name: 'windowRedShift' },
      { t: 4.8, kind: 'sfx', name: 'boss_roar', intensity: 1.1 },
      { t: 4.8, kind: 'trauma', amount: 0.68 },
      {
        t: 4.9,
        kind: 'subtitle',
        speaker: 'Father',
        text: 'What was that roar?! Stay inside—do not come out!',
        duration: 2.5,
        color: '#ffe09e',
      },
      // Parents rush outside to block the house front; Ignis Rex swoops past & village burns!
      { t: 6.2, kind: 'action', name: 'showParentsAtDoor' },
      { t: 7.8, kind: 'action', name: 'dragonPass' },
      { t: 8.0, kind: 'sfx', name: 'boss_roar', intensity: 1.2 },
      { t: 8.2, kind: 'trauma', amount: 0.62 },
      { t: 8.4, kind: 'action', name: 'igniteVillage' },
      {
        t: 9.8,
        kind: 'subtitle',
        speaker: 'Mother',
        text: 'Stay hidden inside! Your father and I will hold it back!',
        duration: 3.0,
        color: '#a8e6ff',
      },
      // Explosion shockwave knocks boy down!
      { t: 13.0, kind: 'sfx', name: 'explosion', intensity: 1.2 },
      { t: 13.0, kind: 'trauma', amount: 1.0 },
      { t: 13.0, kind: 'action', name: 'shockwaveBlast', skipSafe: false },
      // Audio muffles as boy loses consciousness
      { t: 15.2, kind: 'muffle', active: true, cutoffHz: 260 },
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
