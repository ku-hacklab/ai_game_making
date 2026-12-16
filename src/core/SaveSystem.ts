import type { Difficulty } from '../combat/CombatConstants';
import type { Quality } from './Engine';

export interface SaveData {
  version: number;
  act: number; // 0: Village Morning, 1: Ashes Awakening, 2..4: Active Journey, 5: Free Roam Post-Rebirth
  shrineZone: number; // 0..4
  defeatedBosses: string[];
  unlockedIce: boolean;
  unlockedCleave: boolean;
  unlockedPhoenix: boolean;
  unlockedFlight: boolean;
  unlockedTimeReverse: boolean;
  weaponTier: 0 | 1 | 2 | 3;
  difficulty: Difficulty;
  quality: Quality;
  mouseSensitivity: number;
  masterVolume: number;
  hasPlayed: boolean;
}

const STORAGE_KEY = 'emberbound_rewind_save_v1';

export function createDefaultSave(): SaveData {
  return {
    version: 1,
    act: 0,
    shrineZone: 0,
    defeatedBosses: [],
    unlockedIce: false,
    unlockedCleave: false,
    unlockedPhoenix: false,
    unlockedFlight: false,
    unlockedTimeReverse: false,
    weaponTier: 0,
    difficulty: 'EMBERBOUND',
    quality: 'HIGH',
    mouseSensitivity: 1.0,
    masterVolume: 0.75,
    hasPlayed: false,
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
      const parsed = JSON.parse(raw) as Partial<SaveData>;
      return {
        ...createDefaultSave(),
        ...parsed,
        defeatedBosses: Array.isArray(parsed.defeatedBosses) ? parsed.defeatedBosses : [],
      };
    } catch {
      return createDefaultSave();
    }
  }

  save(patch?: Partial<SaveData>): void {
    if (patch) {
      this.data = { ...this.data, ...patch };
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
