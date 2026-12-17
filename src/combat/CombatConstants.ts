export type Difficulty = 'EMBERBOUND' | 'STORY';

export interface DifficultyConfig {
  label: string;
  baseMaxHp: number;
  hpPerBoss: number;
  baseFlasks: number;
  flaskHealRatio: number;
  maxStamina: number;
  staminaRegen: number;
  staminaDelay: number;
  maxAether: number;
  aetherPassiveRegen: number;
  aetherPerHit: number;
  aetherPerParry: number;
  aetherPerPostureBreak: number;
  parryWindowSec: number;
  bossDamageMult: number;
  /** Time scale for enemy AI: faster wind-ups, recoveries and movement above 1. */
  foeSpeed: number;
  /** Player damage is divided by this, so enemies take longer to kill above 1. */
  foeToughness: number;
}

export const DIFFICULTY_TABLE: Record<Difficulty, DifficultyConfig> = {
  EMBERBOUND: {
    label: 'EMBERBOUND',
    baseMaxHp: 120,
    hpPerBoss: 20,
    baseFlasks: 3,
    flaskHealRatio: 0.5,
    maxStamina: 100,
    staminaRegen: 28,
    staminaDelay: 0.6,
    maxAether: 100,
    aetherPassiveRegen: 3,
    aetherPerHit: 7,
    aetherPerParry: 25,
    aetherPerPostureBreak: 18,
    parryWindowSec: 0.13,
    bossDamageMult: 2.3,
    foeSpeed: 1.2,
    foeToughness: 1.5,
  },
  STORY: {
    label: 'STORY',
    baseMaxHp: 160,
    hpPerBoss: 30,
    baseFlasks: 4,
    flaskHealRatio: 0.85,
    maxStamina: 120,
    staminaRegen: 45,
    staminaDelay: 0.3,
    maxAether: 100,
    aetherPassiveRegen: 8,
    aetherPerHit: 15,
    aetherPerParry: 40,
    aetherPerPostureBreak: 25,
    parryWindowSec: 0.25,
    bossDamageMult: 0.55,
    foeSpeed: 1,
    foeToughness: 1,
  },
};

export interface WeaponTierSpec {
  tier: 0 | 1 | 2 | 3;
  assetKey: 'wpn_0_club' | 'wpn_1_frost_club' | 'wpn_2_rift_blade' | 'wpn_3_solar_greatsword';
  name: string;
  baseDamage: number;
  reach: number;
  arcRad: number;
  trailColor: number;
  element: 'NONE' | 'FROST' | 'RIFT' | 'SOLAR';
}

export const WEAPON_TIERS: readonly WeaponTierSpec[] = [
  {
    tier: 0,
    assetKey: 'wpn_0_club',
    name: 'Charred Oak Club',
    baseDamage: 18,
    reach: 2.8,
    arcRad: 1.75,
    trailColor: 0xffb366,
    element: 'NONE',
  },
  {
    tier: 1,
    assetKey: 'wpn_1_frost_club',
    name: 'Frostfang Maul',
    baseDamage: 26,
    reach: 3.1,
    arcRad: 1.9,
    trailColor: 0x7fd4ff,
    element: 'FROST',
  },
  {
    tier: 2,
    assetKey: 'wpn_2_rift_blade',
    name: 'Horizon Rift Blade',
    baseDamage: 35,
    reach: 3.5,
    arcRad: 2.35,
    trailColor: 0x38e8ff,
    element: 'RIFT',
  },
  {
    tier: 3,
    assetKey: 'wpn_3_solar_greatsword',
    name: 'Solar Seraph Greatsword',
    baseDamage: 46,
    reach: 3.9,
    arcRad: 2.55,
    trailColor: 0xff9233,
    element: 'SOLAR',
  },
] as const;

export interface MeleeHitFrame {
  name: string;
  damageMult: number;
  postureDamage: number;
  windup: number;
  active: number;
  recovery: number;
  lungeSpeed: number;
  hitStop: number;
  knockback: number;
}

export const MELEE_COMBO: readonly MeleeHitFrame[] = [
  {
    name: 'Right Diagonal Slash',
    damageMult: 1.0,
    postureDamage: 10,
    windup: 0.12,
    active: 0.1,
    recovery: 0.18,
    lungeSpeed: 5.5,
    hitStop: 0.025,
    knockback: 3.5,
  },
  {
    name: 'Left Reverse Cleave',
    damageMult: 1.15,
    postureDamage: 14,
    windup: 0.13,
    active: 0.11,
    recovery: 0.2,
    lungeSpeed: 6.5,
    hitStop: 0.03,
    knockback: 4.5,
  },
  {
    name: 'Heavy Overhead Slam',
    damageMult: 1.75,
    postureDamage: 25,
    windup: 0.17,
    active: 0.12,
    recovery: 0.28,
    lungeSpeed: 8.0,
    hitStop: 0.045,
    knockback: 9.0,
  },
] as const;

export const PLAYER_PHYSICS = {
  walkSpeed: 5.5,
  sprintSpeed: 9.5,
  sprintStaminaPerSec: 14,
  jumpVelocity: 9.5,
  gravity: -26.0,
  accelLerp: 14.0,
  dodgeSpeed: 16.5,
  dodgeDuration: 0.21,
  dodgeBrakeTailSec: 0.06,
  dodgeIFrames: 0.19,
  dodgeStaminaCost: 22,
  dodgeCooldown: 0.26,
  perfectDodgeWindowSec: 0.16,
  perfectDodgeNearMissMargin: 1.1,
  perfectDodgeSlowMoDuration: 0.12,
  perfectDodgeSlowMoScale: 0.25,
  counterBuffDuration: 1.5,
  counterBuffDamageMult: 1.25,
  blockDamageReduction: 0.65,
  blockStaminaCost: 25,
  parryPostureDamage: 45,
  parrySlowMoDuration: 0.055,
  parrySlowMoScale: 0.04,
  flightCruiseSpeed: 16.0,
  flightVerticalSpeed: 11.0,
  aerialDashSpeed: 42.0,
  aerialDashDuration: 0.45,
  aerialDashStamina: 18,
  aerialDashIFrames: 0.18,
  lockOnRange: 45,
  lockOnBreakRange: 55,
  inputBufferSec: 0.15,
} as const;

export const SPELL_CONFIG = {
  ice: { aether: 25, cooldown: 4.5, damage: 44, posture: 32, range: 16, radius: 5, zoneRadius: 7, zoneDuration: 10, freezeDuration: 4.5, bossFreezeDuration: 2.5 },
  cleave: { aether: 35, cooldown: 6.0, damage: 62, posture: 45, maxLines: 3, focusTimeScale: 0.04, tensionDuration: 0.35 },
  phoenix: { aether: 40, cooldown: 8.0, impactDamage: 78, burnDps: 14, burnDuration: 6.0, posture: 40, radius: 10 },
  timeReverse: { bufferSeconds: 8.0, sampleRateHz: 30, rewindSpeed: 2.0 },
  combos: {
    shatterMult: 2.5,
    shatterBonusPosture: 40,
    steamMult: 1.8,
    steamRadius: 12,
    blazingRiftDuration: 5.0,
    blazingRiftDps: 24,
  },
} as const;

export type StyleRankLetter = 'C' | 'B' | 'A' | 'S' | 'SSS';

export interface StyleRankTier {
  letter: StyleRankLetter;
  title: string;
  minPoints: number;
  decayPerSec: number;
  color: string;
  moveSpeedBonus: number;
  attackSpeedBonus: number;
  parentsGrace: boolean;
}

export const STYLE_RANKS: readonly StyleRankTier[] = [
  { letter: 'C', title: 'SPARK', minPoints: 0, decayPerSec: 4, color: '#9fb4c7', moveSpeedBonus: 0, attackSpeedBonus: 0, parentsGrace: false },
  { letter: 'B', title: 'EMBER', minPoints: 35, decayPerSec: 6.5, color: '#f0b86e', moveSpeedBonus: 0.04, attackSpeedBonus: 0.03, parentsGrace: false },
  { letter: 'A', title: 'BLAZE', minPoints: 80, decayPerSec: 9.0, color: '#ff8a3d', moveSpeedBonus: 0.12, attackSpeedBonus: 0.1, parentsGrace: false },
  { letter: 'S', title: 'SERAPH', minPoints: 135, decayPerSec: 12.0, color: '#ff4f5e', moveSpeedBonus: 0.12, attackSpeedBonus: 0.1, parentsGrace: false },
  { letter: 'SSS', title: 'ECLIPSE', minPoints: 200, decayPerSec: 16.0, color: '#ffd966', moveSpeedBonus: 0.15, attackSpeedBonus: 0.12, parentsGrace: false },
] as const;

export const ENEMY_STATS = {
  mob_shadow: { name: 'Shadow Fiend', maxHp: 45, maxPosture: 25, speed: 6.5, damage: 10, radius: 0.75, xp: 6 },
  mob_ice_brute: { name: 'Ice Brute', maxHp: 120, maxPosture: 80, speed: 3.4, damage: 18, radius: 1.25, xp: 15 },
  ice_crawler: { name: 'Ice Crawler', maxHp: 75, maxPosture: 40, speed: 5.2, damage: 14, radius: 0.9, xp: 12 },
  rift_beetle: { name: 'Rift Beetle', maxHp: 110, maxPosture: 65, speed: 6.0, damage: 18, radius: 1.15, xp: 16 },
  cinder_gargoyle: { name: 'Cinder Gargoyle', maxHp: 140, maxPosture: 70, speed: 8.5, damage: 22, radius: 1.3, xp: 24 },
  obsidian_knight: { name: 'Obsidian Knight', maxHp: 240, maxPosture: 110, speed: 5.0, damage: 28, radius: 1.2, xp: 40 },
  boss_frostfang: { name: 'FROSTFANG DRAKE', epithet: 'Scourge of the Frozen Vale', maxHp: 520, maxPosture: 160, radius: 2.8, level: 2, xp: 100 },
  boss_mantis: { name: 'ASTRAL MANTIS', epithet: 'Severer of Horizons', maxHp: 700, maxPosture: 180, radius: 2.2, level: 4, xp: 160 },
  boss_phoenix: { name: 'ASHEN PHOENIX', epithet: 'Keeper of the Dying Sun', maxHp: 860, maxPosture: 200, eggHp: 260, eggTime: 12.0, radius: 3.0, level: 6, xp: 240 },
  boss_ignis_rex: { name: 'IGNIS REX', epithet: "Sovereign of the World's End", maxHp: 1300, maxPosture: 280, radius: 5.2, level: 8, xp: 0 },
} as const;
