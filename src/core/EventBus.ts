import type * as THREE from 'three';
import type { Quality } from './Engine';
import type { Difficulty, StyleRankLetter } from '../combat/CombatConstants';

export type TelegraphColor = 'GOLD' | 'CRIMSON' | 'CYAN';

export interface EventMap {
  // Audio & Music
  'audio:music': { state: 'SILENCE' | 'PEACEFUL' | 'EXPLORATION' | 'BOSS_PHASE_1' | 'BOSS_PHASE_2_SSS' | 'ASCENSION_REBIRTH'; zoneId?: number; track?: string };
  /** Queue recorded voice lines (manifest ids); AudioEngine shows their subtitles. */
  'audio:voice': { ids: string[]; interrupt?: boolean };
  'audio:muffle': { active: boolean; cutoffHz?: number };
  'audio:sfx': {
    name:
      | 'swing'
      | 'hit_wood'
      | 'hit_blade'
      | 'hit_heavy'
      | 'parry_perfect'
      | 'parry_wood'
      | 'parry_steel'
      | 'parry_block'
      | 'dodge'
      | 'dodge_perfect'
      | 'jump'
      | 'footstep'
      | 'water_splash'
      | 'flask'
      | 'telegraph_gold'
      | 'telegraph_crimson'
      | 'telegraph_cyan'
      | 'ice_cast'
      | 'ice_shatter'
      | 'cleave_focus_start'
      | 'cleave_line'
      | 'cleave_silence'
      | 'cleave_rip'
      | 'cleave_sheathe'
      | 'phoenix_cast'
      | 'steam_blast'
      | 'wing_unfold'
      | 'aerial_dash'
      | 'boss_roar'
      | 'wing_thump'
      | 'apocalypse_charge'
      | 'apocalypse_beam'
      | 'beam_clash'
      | 'judgment_drop'
      | 'boss_intro_drum'
      | 'soul_absorb'
      | 'time_reverse_tick'
      | 'rebirth_wave'
      | 'shrine_rest'
      | 'ui_click'
      | 'parents_grace'
      | 'impact_light'
      | 'impact_heavy'
      | 'impact_ultimate'
      | 'sonic_boom'
      | 'eclipse_pinch'
      | 'bird_chirp'
      | 'rumble'
      | 'explosion'
      | 'door_step'
      | 'wisp_chime'
      | 'ui_rank_up'
      | 'ui_confirm'
      | 'ui_save';
    intensity?: number;
    pitch?: number;
  };

  // Combat & Camera
  'camera:trauma': { amount: number };
  'camera:fovSurge': { delta: number; duration: number };
  'combat:hitstop': { duration: number; timeScale?: number };
  'combat:playerDamaged': { amount: number; hp: number; maxHp: number };
  'combat:perfectParry': { position: THREE.Vector3; reflectedProjectile?: boolean; weaponTier?: 0 | 1 | 2 | 3; tangent?: THREE.Vector3 };
  'combat:normalBlock': { position: THREE.Vector3; weaponTier?: 0 | 1 | 2 | 3 };
  'combat:perfectDodge': { position: THREE.Vector3; yaw: number; dirX: number; dirZ: number };
  'combat:styleRank': { rank: StyleRankLetter; points: number; progress: number; parentsGraceActive: boolean };
  'combat:parentsGrace': { position: THREE.Vector3 };
  'combat:damageNumber': { position: THREE.Vector3; amount: number; crit?: boolean; label?: string; color?: string };
  'combat:playerDied': { respawnShrine: number };

  // Spells & Post-FX
  'vfx:impactFrame': { blackoutMs: number; invertMs: number; bloomBoost?: number };
  'vfx:radialShock': { position: THREE.Vector3; strength: number; duration: number };
  'vfx:cleaveSplit': { lines: Array<[number, number, number, number]>; amount: number; duration: number };
  'vfx:waterDrops': { intensity: number };
  'vfx:comboBanner': { title: string; subtitle: string; color: string };
  'world:morph': { value: number };
  'world:rebirthWave': { origin: THREE.Vector3; radius: number };

  // Boss & Narrative
  'boss:intro': { id: string; name: string; epithet: string; maxHp: number; maxPosture: number; phaseThresholds: number[] };
  'boss:update': { hp: number; maxHp: number; posture: number; maxPosture: number; phase: number; eggTimer?: number; eggHp?: number; eggMaxHp?: number };
  'boss:executePrompt': { visible: boolean; label?: string };
  'boss:defeated': { id: string };
  'story:subtitle': { speaker?: string; text: string; duration: number; color?: string };
  'story:letterbox': { active: boolean };
  'story:skipProgress': { visible: boolean; progress: number };
  /** Radial HOLD ring (e.g. HOLD [T] to rewind). */
  'story:holdProgress': { visible: boolean; progress: number; label?: string; key?: string };
  'story:prompt': { visible: boolean; key?: string; text?: string; highlight?: boolean };
  'story:objective': { text: string };
  'story:act0Marker': { visible: boolean; kind?: 'NPC' | 'WAYPOINT'; worldPos?: THREE.Vector3; label?: string; objective?: string };
  'story:zoneChanged': { zoneId: number; name: string };
  'story:sparringStep': { step: number; text: string };

  // Open-World Progression, Loot, Chests & Respawn
  'enemy:killed': { id: string; assetKey: string; zoneId: number; level: number; baseXp: number; elite: boolean; position: THREE.Vector3 };
  'player:xp': { gained: number; level: number; xp: number; nextLevelXp: number };
  'player:levelUp': { level: number };
  'loot:picked': { itemId: 'flask' | 'whetstone' | 'charm' | 'soul_orb' | 'ember_shard'; amount: number };
  'chest:opened': { id: string };
  'shrine:rested': { zoneId: number; position: THREE.Vector3 };

  // System & Showcase
  'system:quality': { quality: Quality };
  'system:difficulty': { difficulty: Difficulty };
  'system:pause': { paused: boolean };
  'system:warp': { zoneId: number };
  'system:triggerClimax': Record<string, never>;
  'system:restoreScenery': Record<string, never>;
  'system:restartGame': { newGame: boolean };
}

type Handler<T> = (payload: T) => void;

export class EventBus {
  private readonly listeners = new Map<keyof EventMap, Set<Handler<unknown>>>();

  on<K extends keyof EventMap>(event: K, handler: Handler<EventMap[K]>): () => void {
    let set = this.listeners.get(event);
    if (!set) {
      set = new Set();
      this.listeners.set(event, set);
    }
    set.add(handler as Handler<unknown>);
    return () => {
      set?.delete(handler as Handler<unknown>);
    };
  }

  emit<K extends keyof EventMap>(event: K, payload: EventMap[K]): void {
    const set = this.listeners.get(event);
    if (!set) return;
    for (const fn of set) {
      (fn as Handler<EventMap[K]>)(payload);
    }
  }

  clear(): void {
    this.listeners.clear();
  }
}

export const bus = new EventBus();
