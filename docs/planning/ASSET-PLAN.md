# ASSET PLAN (Tripo + procedural)

Credits: ~3,200 for the whole team, **no reset**. Costs from the rulebook: HD 15 · Texture 10 · HD Texture 10 · Rigging 20 · Animation 20 · Smart Mesh 100. Set **Privacy = Private** before Generate. Do not change the account password/email/profile name.

## Style lock (write this before generating anything)
One shared style suffix appended to every prompt so the set looks consistent (judged under Visuals & Audio):
> *"stylized dark-fantasy, painterly hand-painted textures, chunky readable silhouette, warm ember accents, game-ready low-poly (under N tris), single mesh, neutral A-pose / T-pose where a character, no background"*

Record each generation in the [asset inventory](../assets.md) (prompt, credits, filename, verdict). Re-roll at most **twice** per asset.

## Budget model (rough; update with real numbers after the first 3 assets)
Model with HD + Texture ≈ 25 credits. 14 P0 assets × 25 ≈ 350; allow 3× for rerolls ≈ 1,050. Rigging only the hero ≈ 20 (+ 20 animation only if the first test is good). That leaves >1,500 for P1 assets. **Credits are not the bottleneck — time and style consistency are.** Avoid Smart Mesh except possibly for Ignis Rex.

## P0 assets (generate first, in this order)
| # | Key (`public/models/…`) | Tris cap | Notes | Status |
|---|---|---|---|---|
| 1 | `hero_boy` | 25k | A-pose, bare hands (weapon attaches). Test rigging here | GLB received, see inventory |
| 2 | `wpn_0_club` | 5k | handle at origin, blade +Y | GLB received, see inventory |
| 3 | `npc_father`, `npc_mother` | 15k each | for Act 0 + silhouettes | GLB received, see inventory |
| 4 | `prop_wardrobe` | 5k | slatted door for POV scene | GLB received, see inventory |
| 5 | `boss_frostfang` | 25k | Boss 1 | GLB received, see inventory |
| 6 | `boss_ignis_rex` | 30k | Final boss; most important visual | GLB received, see inventory |
| 7 | `mob_ice_crawler` | 8k | scale/tint variants reused as other mobs | GLB received, see inventory |
| 8 | `env_village_house` | 5k | reused burnt via shader morph | GLB received, see inventory |
| 9 | `env_tree_oak`, `env_tree_snow_pine` | 5k | instanced | ☐ |
| 10 | `env_ice_pillar` | 4k | destructible arena pillar | ☐ |
| 11 | `env_hearthfire_shrine` | 4k | save point | GLB received, see inventory |
| 12 | `env_gothic_bridge` | 8k | Zone 1 landmark | ☐ |

## P1 assets (integrate after M3 gate)
Mantis, Phoenix, Phoenix egg and three weapon variants are already in the [inventory](../assets.md). Check existing files before spending credits.
`boss_mantis`, `boss_phoenix` + `boss_phoenix_egg`, `wpn_1/2/3`, `mob_rift_beetle`, `mob_cinder_gargoyle`, `env_solar_obelisk`, `env_ruin_arch`, `env_tree_cursed`, `env_forest_boulder`, `env_watchtower`.

## P2 / skip
`mob_obsidian_knight`, `env_citadel_gate`, `env_knight_statue`, `env_floating_rock`, `env_tree_deadwood`, `env_village_well` → procedural fallback.

## Pipeline rules
- Export GLB → drop into `public/models/` with the exact key name → M2 `AssetManager` will normalize (height, pivot, sRGB).
- Compress heavy files if load time > ~5 s on itch.io (Draco/meshopt). Keep total build small.
- If an asset's style clashes, **re-skin with the shared palette in a shader tint** rather than burning credits.
- Audio is 100% synthesized in Web Audio — no files needed.

## Generation log
Use [docs/assets.md](../assets.md) for prompts, actual credits and results. Budget estimates above are for planning only.
