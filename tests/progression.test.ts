import { describe, expect, it } from 'vitest';
import { LEVEL_XP_TABLE, MAX_LEVEL, computeLevelGapScaling } from '../src/game/Progression';
import { DIFFICULTY_TABLE } from '../src/combat/CombatConstants';

describe('level-gap scaling', () => {
  it('is neutral at equal level', () => {
    expect(computeLevelGapScaling(5, 5)).toMatchObject({ damageTakenMult: 1, damageDealtMult: 1, xpMult: 1, isLowLevel: false });
  });

  it('punishes under-levelled players, capped at +60% / -25%', () => {
    const r = computeLevelGapScaling(1, 3);
    expect(r.damageTakenMult).toBeCloseTo(1.2);
    expect(r.damageDealtMult).toBeCloseTo(0.9);
    const cap = computeLevelGapScaling(1, 10);
    expect(cap.damageTakenMult).toBeCloseTo(1.6);
    expect(cap.damageDealtMult).toBeCloseTo(0.75);
  });

  it('reduces XP and flags trivial enemies 3+ levels below', () => {
    const r = computeLevelGapScaling(8, 5);
    expect(r.xpMult).toBe(0.2);
    expect(r.isLowLevel).toBe(true);
    expect(computeLevelGapScaling(8, 6).isLowLevel).toBe(false);
  });
});

describe('data tables', () => {
  it('XP table is strictly increasing with one entry per level', () => {
    expect(LEVEL_XP_TABLE).toHaveLength(MAX_LEVEL);
    for (let i = 1; i < LEVEL_XP_TABLE.length; i++) expect(LEVEL_XP_TABLE[i]).toBeGreaterThan(LEVEL_XP_TABLE[i - 1]);
  });

  it('every difficulty has sane positive stats', () => {
    for (const cfg of Object.values(DIFFICULTY_TABLE)) {
      expect(cfg.baseMaxHp).toBeGreaterThan(0);
      expect(cfg.parryWindowSec).toBeGreaterThan(0);
      expect(cfg.foeToughness).toBeGreaterThan(0);
    }
  });
});
