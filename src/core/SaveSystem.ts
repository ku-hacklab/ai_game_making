import type { Difficulty } from '../combat/CombatConstants';
import type { Quality } from './Engine';

export interface SaveData {
  version: number;
  act: number;
  shrineZone: number;
  defeatedBosses: string[];
  unlockedIce: boolean;
  unlockedCleave: boolean;
  unlockedPhoenix: boolean;
  unlockedFlight: boolean;
  unlockedTimeReverse: boolean;
  weaponTier: 0 | 1 | 2 | 3;
  level: number;
  xp: number;
  openedChests: string[];
  difficulty: Difficulty;
  quality: Quality;
  mouseSensitivity: number;
  masterVolume: number;
  hasPlayed: boolean;
}

const SAVE_VERSION = 2;
const STORAGE_KEY = 'emberbound_rewind_save_v2';
const VALID_DIFFICULTIES: readonly Difficulty[] = ['EMBERBOUND', 'STORY'];
const VALID_QUALITIES: readonly Quality[] = ['SMOOTH', 'HIGH', 'ULTRA'];

export function createDefaultSave(): SaveData {
  return {
    version: SAVE_VERSION,
    act: 0,
    shrineZone: 0,
    defeatedBosses: [],
    unlockedIce: false,
    unlockedCleave: false,
    unlockedPhoenix: false,
    unlockedFlight: false,
    unlockedTimeReverse: false,
    weaponTier: 0,
    level: 1,
    xp: 0,
    openedChests: [],
    difficulty: 'EMBERBOUND',
    quality: 'HIGH',
    mouseSensitivity: 1.0,
    masterVolume: 0.75,
    hasPlayed: false,
  };
}

function sanitizeSave(raw: unknown): SaveData {
  const def = createDefaultSave();
  if (!raw || typeof raw !== 'object') return def;
  const p = raw as Partial<SaveData>;
  if (p.version !== SAVE_VERSION) return def;

  const act = typeof p.act === 'number' && Number.isInteger(p.act) && p.act >= 0 && p.act <= 5 ? p.act : def.act;
  const shrineZone =
    typeof p.shrineZone === 'number' && Number.isInteger(p.shrineZone) && p.shrineZone >= 0 && p.shrineZone <= 4
      ? p.shrineZone
      : def.shrineZone;
  const weaponTier =
    p.weaponTier === 0 || p.weaponTier === 1 || p.weaponTier === 2 || p.weaponTier === 3 ? p.weaponTier : def.weaponTier;
  const difficulty = VALID_DIFFICULTIES.includes(p.difficulty as Difficulty) ? (p.difficulty as Difficulty) : def.difficulty;
  const quality = VALID_QUALITIES.includes(p.quality as Quality) ? (p.quality as Quality) : def.quality;
  const mouseSensitivity =
    typeof p.mouseSensitivity === 'number' && Number.isFinite(p.mouseSensitivity)
      ? Math.min(2.5, Math.max(0.3, p.mouseSensitivity))
      : def.mouseSensitivity;
  const masterVolume =
    typeof p.masterVolume === 'number' && Number.isFinite(p.masterVolume)
      ? Math.min(1.0, Math.max(0.0, p.masterVolume))
      : def.masterVolume;

  return {
    version: SAVE_VERSION,
    act,
    shrineZone,
    defeatedBosses: Array.isArray(p.defeatedBosses)
      ? p.defeatedBosses.filter((x): x is string => typeof x === 'string')
      : [],
    unlockedIce: Boolean(p.unlockedIce),
    unlockedCleave: Boolean(p.unlockedCleave),
    unlockedPhoenix: Boolean(p.unlockedPhoenix),
    unlockedFlight: Boolean(p.unlockedFlight),
    unlockedTimeReverse: Boolean(p.unlockedTimeReverse),
    weaponTier,
    level: typeof p.level === 'number' && Number.isInteger(p.level) && p.level >= 1 && p.level <= 10 ? p.level : 1,
    xp: typeof p.xp === 'number' && Number.isFinite(p.xp) && p.xp >= 0 ? Math.floor(p.xp) : 0,
    openedChests: Array.isArray(p.openedChests) ? p.openedChests.filter((x): x is string => typeof x === 'string') : [],
    difficulty,
    quality,
    mouseSensitivity,
    masterVolume,
    hasPlayed: Boolean(p.hasPlayed),
  };
}

export class SaveSystem {
  private data: SaveData;

  constructor() {
    this.data = this.load();
  }

  get current(): SaveData {
    return this.data;
  }

  hasExistingSave(): boolean {
    return this.data.hasPlayed;
  }

  load(): SaveData {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return createDefaultSave();
      const parsed: unknown = JSON.parse(raw);
      const clean = sanitizeSave(parsed);
      return clean;
    } catch {
      try {
        localStorage.removeItem(STORAGE_KEY);
      } catch {
        // Ignore storage errors
      }
      return createDefaultSave();
    }
  }

  save(patch?: Partial<SaveData>): void {
    if (patch) {
      this.data = sanitizeSave({ ...this.data, ...patch, version: SAVE_VERSION });
    }
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.data));
    } catch {
      // Ignore storage quota errors in private browsing
    }
  }

  resetForNewGame(keepSettings = true): SaveData {
    const prev = this.data;
    const fresh = createDefaultSave();
    if (keepSettings) {
      fresh.difficulty = prev.difficulty;
      fresh.quality = prev.quality;
      fresh.mouseSensitivity = prev.mouseSensitivity;
      fresh.masterVolume = prev.masterVolume;
    }
    fresh.hasPlayed = true;
    this.data = fresh;
    this.save();
    return this.data;
  }
}

export const saveSystem = new SaveSystem();
