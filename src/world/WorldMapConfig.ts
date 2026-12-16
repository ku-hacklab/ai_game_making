import * as THREE from 'three';

export interface ZoneConfig {
  id: number;
  name: string;
  center: THREE.Vector3;
  baseY: number;
  radius: number;
  shrinePos: THREE.Vector3;
  arenaCenter?: THREE.Vector3;
  arenaRadius?: number;
  sunColor: number;
  sunIntensity: number;
  fogColor: number;
  fogDensity: number;
  skyTop: number;
  skyHorizon: number;
  gradeTint: number;
  particleType: 'pollen' | 'snow' | 'fireflies' | 'embers' | 'storm';
}

export const WORLD_SIZE = 420;
export const WATER_Y = 0.0;

/** Exact canonical coordinates for all 5 zones, shrines, arenas, and biome palettes. */
export const ZONES: readonly ZoneConfig[] = [
  {
    id: 0,
    name: 'Village of Home',
    center: new THREE.Vector3(0, 4, 140),
    baseY: 4,
    radius: 55,
    shrinePos: new THREE.Vector3(0, 4, 102),
    sunColor: 0xffd79a,
    sunIntensity: 2.4,
    fogColor: 0x9ec4e6,
    fogDensity: 0.0042,
    skyTop: 0x4b87d1,
    skyHorizon: 0xf7cfa0,
    gradeTint: 0xfff8ee,
    particleType: 'pollen',
  },
  {
    id: 1,
    name: 'Frostfang River Valley',
    center: new THREE.Vector3(-95, 2, 35),
    baseY: 2,
    radius: 70,
    shrinePos: new THREE.Vector3(-88, 2, 52),
    arenaCenter: new THREE.Vector3(-105, 2, 15),
    arenaRadius: 24,
    sunColor: 0x9ad4ff,
    sunIntensity: 2.0,
    fogColor: 0x1b2d42,
    fogDensity: 0.0068,
    skyTop: 0x122238,
    skyHorizon: 0x567d9e,
    gradeTint: 0xdff0ff,
    particleType: 'snow',
  },
  {
    id: 2,
    name: 'Cursed Ancient Forest',
    center: new THREE.Vector3(-80, 8, -85),
    baseY: 8,
    radius: 75,
    shrinePos: new THREE.Vector3(-82, 8, -55),
    arenaCenter: new THREE.Vector3(-75, 8, -105),
    arenaRadius: 25,
    sunColor: 0xa38bff,
    sunIntensity: 1.85,
    fogColor: 0x161124,
    fogDensity: 0.0078,
    skyTop: 0x0d091a,
    skyHorizon: 0x452f66,
    gradeTint: 0xe7dfff,
    particleType: 'fireflies',
  },
  {
    id: 3,
    name: 'Sky-Shattered Spire',
    center: new THREE.Vector3(45, 22, -105),
    baseY: 22,
    radius: 75,
    shrinePos: new THREE.Vector3(32, 16, -82),
    arenaCenter: new THREE.Vector3(65, 34, -125),
    arenaRadius: 26,
    sunColor: 0xff7b38,
    sunIntensity: 2.3,
    fogColor: 0x2a1310,
    fogDensity: 0.0065,
    skyTop: 0x1f0c0a,
    skyHorizon: 0x8f381c,
    gradeTint: 0xffe4d4,
    particleType: 'embers',
  },
  {
    id: 4,
    name: 'Floating Ash Citadel',
    center: new THREE.Vector3(65, 92, -125),
    baseY: 92,
    radius: 85,
    shrinePos: new THREE.Vector3(65, 92, -72),
    arenaCenter: new THREE.Vector3(65, 92, -135),
    arenaRadius: 34,
    sunColor: 0xff3b1f,
    sunIntensity: 2.5,
    fogColor: 0x1c090c,
    fogDensity: 0.0052,
    skyTop: 0x140407,
    skyHorizon: 0x701518,
    gradeTint: 0xffd6d1,
    particleType: 'storm',
  },
] as const;

/** Charred Village palette when uRebirthMorph = 1.0 */
export const VILLAGE_CHARRED_PALETTE = {
  sunColor: 0xff6a33,
  sunIntensity: 1.9,
  fogColor: 0x26181a,
  fogDensity: 0.0072,
  skyTop: 0x180e10,
  skyHorizon: 0x6b2f21,
  gradeTint: 0xf7dcd1,
};

/** Winding River Spline flowing through Zone 1 from waterfall (-160, 80) -> (-80, 65) -> (30, 85). */
export const RIVER_CONTROL_POINTS: readonly THREE.Vector2[] = [
  new THREE.Vector2(-162, 82),
  new THREE.Vector2(-132, 76),
  new THREE.Vector2(-100, 69),
  new THREE.Vector2(-62, 68), // Gothic Bridge crossing
  new THREE.Vector2(-24, 72),
  new THREE.Vector2(10, 79),
  new THREE.Vector2(42, 88),
];

export const WATERFALL_POS = new THREE.Vector3(-155, 0, 82);
export const GOTHIC_BRIDGE_POS = new THREE.Vector3(-62, 0.2, 68);
/** Aligned straight along the road approach (-52, 82) -> (-62, 68) -> (-70, 54) across the river. */
export const GOTHIC_BRIDGE_ROT_Y = Math.atan2(-28, 18);

/** Connecting cobblestone road path Zone 0 -> Bridge -> Zone 1 -> Zone 2 -> Zone 3. */
export const ROAD_CONTROL_POINTS: readonly THREE.Vector2[] = [
  new THREE.Vector2(0, 140),
  new THREE.Vector2(0, 102),
  new THREE.Vector2(-28, 88),
  new THREE.Vector2(-52, 82),
  new THREE.Vector2(-62, 68),
  new THREE.Vector2(-70, 54),
  new THREE.Vector2(-88, 52),
  new THREE.Vector2(-105, 15),
  new THREE.Vector2(-90, -30),
  new THREE.Vector2(-82, -55),
  new THREE.Vector2(-75, -105),
  new THREE.Vector2(-22, -98),
  new THREE.Vector2(32, -82),
  new THREE.Vector2(54, -104),
  new THREE.Vector2(65, -125),
];

export interface WindGeyserSpec {
  pos: THREE.Vector3;
  launchVel: THREE.Vector3;
  zoneId: number;
}

export const WIND_GEYSERS: readonly WindGeyserSpec[] = [
  { pos: new THREE.Vector3(-24, 0, 92), launchVel: new THREE.Vector3(-14, 13, -10), zoneId: 0 },
  { pos: new THREE.Vector3(-95, 0, -16), launchVel: new THREE.Vector3(3, 14, -14), zoneId: 1 },
  { pos: new THREE.Vector3(-32, 0, -94), launchVel: new THREE.Vector3(16, 15, 2), zoneId: 2 },
  { pos: new THREE.Vector3(46, 0, -96), launchVel: new THREE.Vector3(10, 18, -12), zoneId: 3 },
];

export const FLOATING_ROCK_STEPPING_STONES: readonly THREE.Vector3[] = [
  new THREE.Vector3(65, 48, -98),
  new THREE.Vector3(50, 64, -84),
  new THREE.Vector3(74, 78, -74),
];

export function getZoneAtPosition(pos: THREE.Vector3): ZoneConfig {
  if (pos.y > 58) return ZONES[4];
  let best: ZoneConfig = ZONES[0];
  let bestScore = Infinity;
  for (let i = 0; i < 4; i++) {
    const z = ZONES[i];
    const d = Math.hypot(pos.x - z.center.x, pos.z - z.center.z) / z.radius;
    if (d < bestScore) {
      bestScore = d;
      best = z;
    }
  }
  return best;
}
