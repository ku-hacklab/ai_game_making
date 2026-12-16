import { bus } from '../core/EventBus';

/** Cumulative XP required to reach each level (index 0 = Lv 1 .. index 9 = Lv 10). */
export const LEVEL_XP_TABLE: readonly number[] = [0, 40, 100, 180, 280, 400, 540, 700, 880, 1080] as const;
export const MAX_LEVEL = 10;

export const ZONE_LEVELS: readonly number[] = [1, 2, 4, 6, 8] as const;

export const BOSS_XP_REWARDS: Record<string, { level: number; xp: number }> = {
  boss_frostfang: { level: 2, xp: 100 },
  boss_mantis: { level: 4, xp: 160 },
  boss_phoenix: { level: 6, xp: 240 },
  boss_ignis_rex: { level: 8, xp: 0 },
};

export interface LevelGapScaling {
  /** Multiplier on damage the player receives from this enemy (+10%/lvl up to +60%). */
  damageTakenMult: number;
  /** Multiplier on damage the player deals to this enemy (-5%/lvl down to -25%). */
  damageDealtMult: number;
  /** Multiplier on XP gained (1.0 normally, 0.2 if enemy is 3+ levels below player). */
  xpMult: number;
  /** Whether enemy is trivially low-level (triggers 3% reduced loot drop rate). */
  isLowLevel: boolean;
}

/** Computes level-gap scaling per docs/open-world-plan.md Section 3. */
export function computeLevelGapScaling(playerLevel: number, enemyLevel: number): LevelGapScaling {
  const gap = enemyLevel - playerLevel;
  if (gap > 0) {
    return {
      damageTakenMult: 1 + Math.min(0.6, gap * 0.1),
      damageDealtMult: 1 - Math.min(0.25, gap * 0.05),
      xpMult: 1.0,
      isLowLevel: false,
    };
  }
  if (gap <= -3) {
    return {
      damageTakenMult: 1.0,
      damageDealtMult: 1.0,
      xpMult: 0.2,
      isLowLevel: true,
    };
  }
  return {
    damageTakenMult: 1.0,
    damageDealtMult: 1.0,
    xpMult: 1.0,
    isLowLevel: false,
  };
}

/**
 * Manages Player Level (1-10) and XP progression:
 * - Automatic per-level bonuses: +10 Max HP, +5% Damage (applies to melee & spells), full heal on level-up
 * - Listens to enemy:killed and boss:defeated to grant XP with level-gap scaling
 */
export class Progression {
  level = 1;
  xp = 0;

  onStateChanged?: (level: number, xp: number, leveledUp: boolean) => void;

  constructor(initialLevel = 1, initialXp = 0) {
    this.setState(initialLevel, initialXp);
    bus.on('enemy:killed', (ev) => {
      const raw = ev.elite ? ev.baseXp * 3 : ev.baseXp;
      this.grantXp(raw, ev.level);
    });
    bus.on('boss:defeated', ({ id }) => {
      const spec = BOSS_XP_REWARDS[id];
      if (spec && spec.xp > 0) {
        this.grantXp(spec.xp, spec.level);
      }
    });
  }

  get damageMult(): number {
    return 1 + 0.05 * (this.level - 1);
  }

  get bonusHp(): number {
    return 10 * (this.level - 1);
  }

  get nextLevelXp(): number {
    if (this.level >= MAX_LEVEL) return LEVEL_XP_TABLE[MAX_LEVEL - 1];
    return LEVEL_XP_TABLE[this.level];
  }

  get currentLevelFloorXp(): number {
    return LEVEL_XP_TABLE[Math.max(0, Math.min(MAX_LEVEL - 1, this.level - 1))];
  }

  setState(level: number, xp: number): void {
    this.level = Math.max(1, Math.min(MAX_LEVEL, Math.floor(level)));
    this.xp = Math.max(0, Math.floor(xp));
    // Re-sync level if xp already exceeds threshold
    while (this.level < MAX_LEVEL && this.xp >= LEVEL_XP_TABLE[this.level]) {
      this.level++;
    }
    bus.emit('player:xp', { gained: 0, level: this.level, xp: this.xp, nextLevelXp: this.nextLevelXp });
  }

  reset(): void {
    this.level = 1;
    this.xp = 0;
    bus.emit('player:xp', { gained: 0, level: 1, xp: 0, nextLevelXp: this.nextLevelXp });
    this.onStateChanged?.(1, 0, false);
  }

  grantXp(rawXp: number, enemyLevel?: number): number {
    if (rawXp <= 0) return 0;
    const mult = enemyLevel !== undefined ? computeLevelGapScaling(this.level, enemyLevel).xpMult : 1.0;
    const gained = Math.max(1, Math.round(rawXp * mult));
    this.xp += gained;

    let leveledUp = false;
    while (this.level < MAX_LEVEL && this.xp >= LEVEL_XP_TABLE[this.level]) {
      this.level++;
      leveledUp = true;
    }

    bus.emit('player:xp', { gained, level: this.level, xp: this.xp, nextLevelXp: this.nextLevelXp });
    if (leveledUp) {
      bus.emit('player:levelUp', { level: this.level });
      bus.emit('audio:sfx', { name: 'ui_rank_up', intensity: 1.0 });
    }
    this.onStateChanged?.(this.level, this.xp, leveledUp);
    return gained;
  }
}
