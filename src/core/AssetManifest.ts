export type AssetCategory = 'character' | 'weapon' | 'boss' | 'mob' | 'env' | 'vfx';

export type AssetKey =
  // Characters & Story
  | 'hero_boy'
  | 'npc_father'
  | 'npc_mother'
  | 'prop_wardrobe'
  // Evolving Weapons
  | 'wpn_0_club'
  | 'wpn_1_frost_club'
  | 'wpn_2_rift_blade'
  | 'wpn_3_solar_greatsword'
  // Bosses
  | 'boss_frostfang'
  | 'boss_mantis'
  | 'boss_phoenix'
  | 'boss_phoenix_egg'
  | 'boss_ignis_rex'
  // Fodder Mobs
  | 'mob_shadow'
  | 'mob_ice_brute'
  | 'mob_ice_crawler'
  | 'mob_rift_beetle'
  | 'mob_cinder_gargoyle'
  | 'mob_obsidian_knight'
  // Environment
  | 'env_hearthfire_shrine'
  | 'env_village_house'
  | 'env_village_well'
  | 'env_tree_oak'
  | 'env_gothic_bridge'
  | 'env_tree_snow_pine'
  | 'env_ice_pillar'
  | 'env_tree_cursed'
  | 'env_ruin_arch'
  | 'env_forest_boulder'
  | 'env_watchtower'
  | 'env_solar_obelisk'
  | 'env_tree_deadwood'
  | 'env_citadel_gate'
  | 'env_knight_statue'
  | 'env_floating_rock'
  // Projectile VFX (Existing GLB models in public/models/)
  | 'vfx_fireball'
  | 'vfx_ice_shard'
  | 'vfx_dark_magic'
  | 'vfx_energy_beam';

export interface AssetSpec {
  key: AssetKey;
  category: AssetCategory;
  /** Relative path under public/ if discovered on disk, otherwise null (uses sculpted procedural fallback). */
  glbPath: string | null;
  /** Exact normalized target height (or length for weapons, width for floating_rock/bridge). */
  targetSize: number;
  /** Axis used to normalize targetSize. */
  normalizeAxis: 'y' | 'x' | 'z';
  castShadow: boolean;
  receiveShadow: boolean;
  /** Inject WorldMorph (0.0 Golden Paradise <-> 1.0 Charred Ashes) into loaded materials. */
  applyWorldMorph: boolean;
  /** Load priority (1 = immediate Act 0/1, 2 = Zones 1-4 background/secondary). */
  priority: 1 | 2;
}

/**
 * Step Zero Auto-Discovered Asset Manifest (33 Canonical Keys):
 * - 19 Tripo .glb assets discovered in public/models/
 * - 14 Environment assets using richly sculpted multi-part procedural dark-fantasy geometry
 */
export const ASSET_MANIFEST: Record<AssetKey, AssetSpec> = {
  // Characters & Story (4/4 discovered .glb)
  hero_boy: { key: 'hero_boy', category: 'character', glbPath: './models/hero_boy.glb', targetSize: 1.65, normalizeAxis: 'y', castShadow: true, receiveShadow: true, applyWorldMorph: false, priority: 1 },
  npc_father: { key: 'npc_father', category: 'character', glbPath: './models/npc_father.glb', targetSize: 1.8, normalizeAxis: 'y', castShadow: true, receiveShadow: true, applyWorldMorph: false, priority: 1 },
  npc_mother: { key: 'npc_mother', category: 'character', glbPath: './models/npc_mother.glb', targetSize: 1.68, normalizeAxis: 'y', castShadow: true, receiveShadow: true, applyWorldMorph: false, priority: 1 },
  prop_wardrobe: { key: 'prop_wardrobe', category: 'character', glbPath: './models/prop_wardrobe.glb', targetSize: 2.3, normalizeAxis: 'y', castShadow: true, receiveShadow: true, applyWorldMorph: true, priority: 1 },

  // Evolving Weapons (4/4 discovered .glb)
  wpn_0_club: { key: 'wpn_0_club', category: 'weapon', glbPath: './models/wpn_0_club.glb', targetSize: 0.92, normalizeAxis: 'y', castShadow: true, receiveShadow: false, applyWorldMorph: false, priority: 1 },
  wpn_1_frost_club: { key: 'wpn_1_frost_club', category: 'weapon', glbPath: './models/wpn_1_frost_club.glb', targetSize: 1.05, normalizeAxis: 'y', castShadow: true, receiveShadow: false, applyWorldMorph: false, priority: 2 },
  wpn_2_rift_blade: { key: 'wpn_2_rift_blade', category: 'weapon', glbPath: './models/wpn_2_rift_blade.glb', targetSize: 1.55, normalizeAxis: 'y', castShadow: true, receiveShadow: false, applyWorldMorph: false, priority: 2 },
  wpn_3_solar_greatsword: { key: 'wpn_3_solar_greatsword', category: 'weapon', glbPath: './models/wpn_3_solar_greatsword.glb', targetSize: 1.85, normalizeAxis: 'y', castShadow: true, receiveShadow: false, applyWorldMorph: false, priority: 2 },

  // Bosses (5/5 discovered .glb)
  boss_frostfang: { key: 'boss_frostfang', category: 'boss', glbPath: './models/boss_frostfang.glb', targetSize: 4.2, normalizeAxis: 'y', castShadow: true, receiveShadow: true, applyWorldMorph: false, priority: 2 },
  boss_mantis: { key: 'boss_mantis', category: 'boss', glbPath: './models/boss_mantis.glb', targetSize: 3.8, normalizeAxis: 'y', castShadow: true, receiveShadow: true, applyWorldMorph: false, priority: 2 },
  boss_phoenix: { key: 'boss_phoenix', category: 'boss', glbPath: './models/boss_phoenix.glb', targetSize: 6.5, normalizeAxis: 'y', castShadow: true, receiveShadow: true, applyWorldMorph: false, priority: 2 },
  boss_phoenix_egg: { key: 'boss_phoenix_egg', category: 'boss', glbPath: './models/boss_phoenix_egg.glb', targetSize: 3.5, normalizeAxis: 'y', castShadow: true, receiveShadow: true, applyWorldMorph: false, priority: 2 },
  boss_ignis_rex: { key: 'boss_ignis_rex', category: 'boss', glbPath: './models/boss_ignis_rex.glb', targetSize: 14.0, normalizeAxis: 'y', castShadow: true, receiveShadow: true, applyWorldMorph: false, priority: 1 },

  // Fodder Mobs (6/6 discovered .glb)
  mob_shadow: { key: 'mob_shadow', category: 'mob', glbPath: './models/Shadow Creature.glb', targetSize: 1.45, normalizeAxis: 'y', castShadow: true, receiveShadow: true, applyWorldMorph: false, priority: 1 },
  mob_ice_brute: { key: 'mob_ice_brute', category: 'mob', glbPath: './models/Ice Creature.glb', targetSize: 2.35, normalizeAxis: 'y', castShadow: true, receiveShadow: true, applyWorldMorph: false, priority: 1 },
  mob_ice_crawler: { key: 'mob_ice_crawler', category: 'mob', glbPath: './models/mob_ice_crawler.glb', targetSize: 1.3, normalizeAxis: 'y', castShadow: true, receiveShadow: true, applyWorldMorph: false, priority: 2 },
  mob_rift_beetle: { key: 'mob_rift_beetle', category: 'mob', glbPath: './models/mob_rift_beetle.glb', targetSize: 1.7, normalizeAxis: 'y', castShadow: true, receiveShadow: true, applyWorldMorph: false, priority: 2 },
  mob_cinder_gargoyle: { key: 'mob_cinder_gargoyle', category: 'mob', glbPath: './models/mob_cinder_gargoyle.glb', targetSize: 2.4, normalizeAxis: 'y', castShadow: true, receiveShadow: true, applyWorldMorph: false, priority: 2 },
  mob_obsidian_knight: { key: 'mob_obsidian_knight', category: 'mob', glbPath: './models/mob_obsidian_knight.glb', targetSize: 2.5, normalizeAxis: 'y', castShadow: true, receiveShadow: true, applyWorldMorph: false, priority: 2 },

  // Environment (13 discovered .glb + 3 sculpted dark-fantasy procedural models -> 30/33 total .glb!)
  env_hearthfire_shrine: { key: 'env_hearthfire_shrine', category: 'env', glbPath: './models/env_hearthfire_shrine.glb', targetSize: 3.2, normalizeAxis: 'y', castShadow: true, receiveShadow: true, applyWorldMorph: false, priority: 1 },
  env_village_house: { key: 'env_village_house', category: 'env', glbPath: './models/env_village_house.glb', targetSize: 7.2, normalizeAxis: 'y', castShadow: true, receiveShadow: true, applyWorldMorph: true, priority: 1 },
  env_village_well: { key: 'env_village_well', category: 'env', glbPath: './models/env_village_well.glb', targetSize: 2.6, normalizeAxis: 'y', castShadow: true, receiveShadow: true, applyWorldMorph: true, priority: 1 },
  env_tree_oak: { key: 'env_tree_oak', category: 'env', glbPath: './models/env_tree_oak.glb', targetSize: 11.0, normalizeAxis: 'y', castShadow: true, receiveShadow: true, applyWorldMorph: true, priority: 1 },
  env_gothic_bridge: { key: 'env_gothic_bridge', category: 'env', glbPath: './models/env_gothic_bridge.glb', targetSize: 18.0, normalizeAxis: 'x', castShadow: true, receiveShadow: true, applyWorldMorph: true, priority: 2 },
  env_tree_snow_pine: { key: 'env_tree_snow_pine', category: 'env', glbPath: null, targetSize: 12.0, normalizeAxis: 'y', castShadow: true, receiveShadow: true, applyWorldMorph: true, priority: 2 },
  env_ice_pillar: { key: 'env_ice_pillar', category: 'env', glbPath: './models/env_ice_pillar.glb', targetSize: 7.5, normalizeAxis: 'y', castShadow: true, receiveShadow: true, applyWorldMorph: false, priority: 2 },
  env_tree_cursed: { key: 'env_tree_cursed', category: 'env', glbPath: './models/env_tree_cursed.glb', targetSize: 13.0, normalizeAxis: 'y', castShadow: true, receiveShadow: true, applyWorldMorph: true, priority: 2 },
  env_ruin_arch: { key: 'env_ruin_arch', category: 'env', glbPath: './models/env_ruin_arch.glb', targetSize: 9.5, normalizeAxis: 'y', castShadow: true, receiveShadow: true, applyWorldMorph: true, priority: 2 },
  env_forest_boulder: { key: 'env_forest_boulder', category: 'env', glbPath: './models/env_forest_boulder.glb', targetSize: 3.5, normalizeAxis: 'y', castShadow: false, receiveShadow: true, applyWorldMorph: true, priority: 2 },
  env_watchtower: { key: 'env_watchtower', category: 'env', glbPath: './models/env_watchtower.glb', targetSize: 16.0, normalizeAxis: 'y', castShadow: true, receiveShadow: true, applyWorldMorph: true, priority: 2 },
  env_solar_obelisk: { key: 'env_solar_obelisk', category: 'env', glbPath: './models/env_solar_obelisk.glb', targetSize: 8.5, normalizeAxis: 'y', castShadow: true, receiveShadow: true, applyWorldMorph: false, priority: 2 },
  env_tree_deadwood: { key: 'env_tree_deadwood', category: 'env', glbPath: null, targetSize: 10.0, normalizeAxis: 'y', castShadow: false, receiveShadow: true, applyWorldMorph: true, priority: 2 },
  env_citadel_gate: { key: 'env_citadel_gate', category: 'env', glbPath: null, targetSize: 22.0, normalizeAxis: 'y', castShadow: true, receiveShadow: true, applyWorldMorph: true, priority: 2 },
  env_knight_statue: { key: 'env_knight_statue', category: 'env', glbPath: './models/env_knight_statue.glb', targetSize: 6.0, normalizeAxis: 'y', castShadow: true, receiveShadow: true, applyWorldMorph: true, priority: 2 },
  env_floating_rock: { key: 'env_floating_rock', category: 'env', glbPath: './models/env_floating_rock.glb', targetSize: 14.0, normalizeAxis: 'x', castShadow: false, receiveShadow: true, applyWorldMorph: true, priority: 2 },

  // Projectile VFX (100% existing GLB models from public/models/, normalized for combat projectiles, zero shadow casters)
  vfx_fireball: { key: 'vfx_fireball', category: 'vfx', glbPath: './models/Spherical_Fireball.glb', targetSize: 1.0, normalizeAxis: 'y', castShadow: false, receiveShadow: false, applyWorldMorph: false, priority: 1 },
  vfx_ice_shard: { key: 'vfx_ice_shard', category: 'vfx', glbPath: './models/env_ice_pillar.glb', targetSize: 1.35, normalizeAxis: 'y', castShadow: false, receiveShadow: false, applyWorldMorph: false, priority: 1 },
  vfx_dark_magic: { key: 'vfx_dark_magic', category: 'vfx', glbPath: './models/Shadow Creature.glb', targetSize: 1.05, normalizeAxis: 'y', castShadow: false, receiveShadow: false, applyWorldMorph: false, priority: 2 },
  vfx_energy_beam: { key: 'vfx_energy_beam', category: 'vfx', glbPath: './models/env_solar_obelisk.glb', targetSize: 1.55, normalizeAxis: 'y', castShadow: false, receiveShadow: false, applyWorldMorph: false, priority: 2 },
};

export const ALL_ASSET_KEYS = Object.keys(ASSET_MANIFEST) as AssetKey[];
export const DISCOVERED_GLB_KEYS = ALL_ASSET_KEYS.filter((k) => ASSET_MANIFEST[k].glbPath !== null);
export const PROCEDURAL_FALLBACK_KEYS = ALL_ASSET_KEYS.filter((k) => ASSET_MANIFEST[k].glbPath === null);
