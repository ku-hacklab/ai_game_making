import { beforeEach, describe, expect, it } from 'vitest';

// Minimal in-memory localStorage so SaveSystem can run under Node.
const store = new Map<string, string>();
(globalThis as unknown as { localStorage: Storage }).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
  clear: () => store.clear(),
  key: () => null,
  length: 0,
} as Storage;

const { SaveSystem, createDefaultSave } = await import('../src/core/SaveSystem');
const KEY = 'emberbound_rewind_save_v2';

describe('SaveSystem', () => {
  beforeEach(() => store.clear());

  it('returns defaults when nothing is stored', () => {
    expect(new SaveSystem().current).toEqual(createDefaultSave());
  });

  it('recovers from corrupted JSON and clears it', () => {
    store.set(KEY, '{not json');
    expect(new SaveSystem().current).toEqual(createDefaultSave());
    expect(store.has(KEY)).toBe(false);
  });

  it('rejects a save with a different version', () => {
    store.set(KEY, JSON.stringify({ ...createDefaultSave(), version: 1, level: 7 }));
    expect(new SaveSystem().current.level).toBe(1);
  });

  it('clamps out-of-range values on save', () => {
    const s = new SaveSystem();
    s.save({ masterVolume: 9, mouseSensitivity: -4, level: 99, act: 42 });
    expect(s.current.masterVolume).toBe(1);
    expect(s.current.mouseSensitivity).toBe(0.3);
    expect(s.current.level).toBe(1);
    expect(s.current.act).toBe(0);
  });

  it('persists a valid patch and reloads it', () => {
    const s = new SaveSystem();
    s.save({ level: 5, unlockedFlight: true, defeatedBosses: ['boss_frostfang'] });
    const again = new SaveSystem().current;
    expect(again.level).toBe(5);
    expect(again.unlockedFlight).toBe(true);
    expect(again.defeatedBosses).toEqual(['boss_frostfang']);
  });

  it('new game keeps settings but wipes progress', () => {
    const s = new SaveSystem();
    s.save({ level: 6, masterVolume: 0.3, difficulty: 'STORY' });
    const fresh = s.resetForNewGame(true);
    expect(fresh.level).toBe(1);
    expect(fresh.masterVolume).toBe(0.3);
    expect(fresh.difficulty).toBe('STORY');
    expect(fresh.hasPlayed).toBe(true);
  });
});
