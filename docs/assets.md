# Asset Bible: Tripo 3D Models

This file is the full record of every 3D model in **EMBERBOUND: REWIND THE WORLD**. All models were generated with **Tripo AI** (studio.tripo3d.ai, shared team account, Privacy = Private) during the hackathon window, after 16 Dec 2026 09:30. They are exported as `.glb` into `public/models/`.

> The shared team account's credentials are **not** stored in this repo. The `Credits` column is filled in by whoever generated each model. Cells marked `pending` have not been confirmed yet. We never write estimated numbers into that column.

---

## 1. Art direction (locked for every prompt)

One style keeps the game visually consistent, which the judges score under *Visuals & Audio cohesion*.

- **Style:** Dark-fantasy PBR in the spirit of *Elden Ring / Final Fantasy XVI*, with weathered materials and warm ember or cold frost accents.
- **Clauses that prevent known Tripo bugs**, used in every prompt where they apply:
  - `no base` / `no ground base`: stops Tripo fusing a pedestal or ground patch onto the mesh
  - `symmetrical A-pose, empty open hands, no weapon`: characters can be rigged in code and weapons attached to the hand bone
  - `upright vertical orientation`: weapons share one grip axis
  - `solid sculpted ... without loose smoke`: no particles or smoke frozen into solid geometry
  - `isolated`, `game-ready`, `PBR textures`

## 2. Generation and export settings

| Setting | Value |
|---|---|
| Export format | `.glb` with PBR textures embedded (one file per asset) |
| Polygon budget | Smart Low Poly / Decimate in Tripo to the per-asset triangle budget below |
| Texture size | 2048² for the hero and bosses · 1024² for mobs and environment |
| Post-process | Re-encoded with `@gltf-transform/cli`: textures to 1024 px WebP, total size cut from **208 MB to 40 MB** (see [`dev-log.md`](dev-log.md)) |
| Normalisation (in code) | Scaled to `targetSize`, pivot at `min.y = 0`, facing +Z (`src/core/AssetManifest.ts`) |
| Animation | Tripo models are static. The hero, parents, mobs and bosses are **rigged and animated procedurally in TypeScript** (`HeroRig`, `MobRig`, `BossRig`, `NpcAnimator`) |
| Folder | The prompt plan proposed sub-folders (`chars/`, `weapons/`, …). The shipped build keeps a **flat** `public/models/` folder for simpler relative paths |

**Tripo credit rate card** (team total ≈ 3,200, no reset): HD model 15 · Texture 10 · HD Texture 10 · Rigging 20 · Animation 20 · Smart Mesh 100 (hero assets only).

---

## 3. Inventory

Status: ✅ shipped in `public/models/` · ⚪ planned and prompted, not in the build (the game draws a procedural or substitute version instead)

### 3.1 Hero, family and story props

| Asset | Budget | Status | Size | Credits |
|---|---|---|---|---|
| `hero_boy.glb` ⭐ | ≤ 20k tris | ✅ | 1.47 MB | pending |
| `npc_father.glb` ⭐ | ≤ 12k tris | ✅ | 1.03 MB | pending |
| `npc_mother.glb` ⭐ | ≤ 12k tris | ✅ | 1.23 MB | pending |
| `prop_wardrobe.glb` | ≤ 4k tris | ✅ | 0.68 MB | pending |

<details><summary>Prompts</summary>

**hero_boy**
```
Young dark fantasy adventurer boy in torn medieval linen tunic, worn leather shoulder guard, cloth belt and leather boots, determined face, symmetrical A-pose, empty open hands, no weapon, no base, clean game-ready topology, PBR weathered fabric textures, Final Fantasy XVI art style
```
**npc_father**
```
Warm kind medieval village father, sturdy woodcutter tunic, leather apron, short beard, gentle strong build, symmetrical A-pose, empty hands, no base, realistic dark fantasy RPG NPC, PBR textures, game-ready
```
**npc_mother**
```
Gentle medieval village mother in warm earth-tone wool dress with woven shawl and linen apron, braided hair, warm caring expression, symmetrical A-pose, empty hands, no base, realistic fantasy RPG NPC, PBR textures, game-ready
```
**prop_wardrobe** (Act 0 wardrobe hiding scene)
```
Old rustic medieval carved oak wooden wardrobe cabinet with slatted louvered wooden double doors, wrought iron hinges, weathered dark wood PBR texture, isolated prop, no base, game-ready
```
</details>

### 3.2 Weapons: four evolution tiers

All four are modelled upright, so one grip pivot fits each of them to the right-hand bone.

| Asset | Unlock | Budget | Status | Size | Credits |
|---|---|---|---|---|---|
| `wpn_0_club.glb` ⭐ | Start | ≤ 3k tris | ✅ | 0.42 MB | pending |
| `wpn_1_frost_club.glb` | Boss 1 | ≤ 4k tris | ✅ | 0.69 MB | pending |
| `wpn_2_rift_blade.glb` | Boss 2 | ≤ 5k tris | ✅ | 0.46 MB | pending |
| `wpn_3_solar_greatsword.glb` | Boss 3 | ≤ 6k tris | ✅ | 0.58 MB | pending |

<details><summary>Prompts</summary>

**wpn_0_club**
```
Heavy rustic medieval oak wooden club wrapped with worn leather grip, charred blackened tip with faint glowing orange ember cracks, upright vertical orientation, isolated weapon, no base, realistic PBR wood texture, game-ready
```
**wpn_1_frost_club**
```
Dark fantasy battle greatclub encased in jagged glowing translucent cyan frost crystals and spiked dark iron bands, upright vertical orientation, isolated game weapon, no base, high-detail PBR metal and crystal textures
```
**wpn_2_rift_blade**
```
Sleek dark fantasy astral curved blade sword forged from black obsidian steel with razor-sharp glowing cyan-violet dimensional energy edge, ornate gothic crossguard, upright vertical orientation, isolated weapon, no base, PBR textures
```
**wpn_3_solar_greatsword**
```
Majestic dark fantasy seraphim greatsword, sculpted golden winged crossguard, charred obsidian fuller with blazing molten gold solar runes along the blade, upright vertical orientation, Elden Ring weapon style, isolated, no base, PBR textures
```
</details>

### 3.3 Bosses

| Asset | Role | Budget | Status | Size | Credits |
|---|---|---|---|---|---|
| `boss_frostfang.glb` ⭐ | Boss 1 | ≤ 25k tris | ✅ | 0.92 MB | pending |
| `boss_mantis.glb` ⭐ | Boss 2 | ≤ 25k tris | ✅ | 0.69 MB | pending |
| `boss_phoenix.glb` ⭐ | Boss 3 | ≤ 25k tris | ✅ | 0.92 MB | pending |
| `boss_phoenix_egg.glb` | Boss 3, phase 2 | ≤ 6k tris | ✅ | 0.77 MB | pending |
| `boss_ignis_rex.glb` ⭐ | Final boss | ≤ 30k tris | ✅ | 0.71 MB | pending |

<details><summary>Prompts</summary>

**boss_frostfang**
```
Colossal armored ice drake lizard boss, muscular quadruped reptile predator, dark slate scales armored with jagged pale-cyan frost crystal dorsal spikes and glowing icy veins along neck and tail, fierce open jaws, isolated monster, no base, Elden Ring boss art style, PBR textures
```
**boss_mantis**
```
Terrifying giant dark fantasy astral praying mantis boss, sleek segmented obsidian chitin armor with glowing violet-cyan void seams, massive curved serrated scythe blades for forelimbs, lethal humanoid-insectoid upright stance, isolated monster, no base, AAA dark fantasy PBR textures
```
**boss_phoenix**
```
Majestic dark fantasy Ashen Phoenix boss with wide outstretched fiery wings in flight pose, charred black obsidian feathers edged with molten glowing gold embers, regal horned avian head and sharp talons, solid sculpted plumage without loose smoke, isolated, no base, PBR textures
```
**boss_phoenix_egg**
```
Colossal cracked volcanic obsidian phoenix egg glowing intensely from within with bright molten gold solar magma fissures, ornate ancient rune bands etched on shell, isolated object, no base, dark fantasy PBR texture
```
**boss_ignis_rex**
```
Massive crimson demon dragon final boss Ignis Rex, volcanic cracked dark-red dragon scales glowing with deep internal magma fissures on chest, colossal tattered leathery wings spread wide, crown of jagged black obsidian horns, fierce muscular predator posture, isolated, no base, AAA Soulsborne boss PBR textures
```
</details>

### 3.4 Field mobs

| Asset | Zone | Budget | Status | Size | Credits |
|---|---|---|---|---|---|
| `mob_ice_crawler.glb` | 1 · Frozen River Valley | ≤ 8k tris | ✅ | 0.76 MB | pending |
| `mob_rift_beetle.glb` | 2 · Cursed Forest | ≤ 8k tris | ✅ | 0.67 MB | pending |
| `mob_cinder_gargoyle.glb` | 3 · Volcanic Spire | ≤ 8k tris | ✅ | 0.79 MB | pending |
| `mob_obsidian_knight.glb` | 4 · Ash Citadel | ≤ 10k tris | ✅ | 0.63 MB | pending |

<details><summary>Prompts</summary>

**mob_ice_crawler**
```
Aggressive frost-scaled cave lizard monster, low crouching quadruped stalker with pale blue ice spikes on back and sharp claws, dark fantasy RPG enemy, isolated, no base, optimized game-ready PBR textures
```
**mob_rift_beetle**
```
Armored dark fantasy horned rhinoceros beetle monster, glossy cracked obsidian carapace with glowing purple rift crystal fissures, six articulated chitin legs, menacing curved horn, isolated, no base, game-ready PBR textures
```
**mob_cinder_gargoyle**
```
Weathered gothic dark slate stone gargoyle demon with cracked glowing magma seams, outstretched jagged stone wings, horned head and clawed limbs in hovering attack pose, dark fantasy cathedral enemy, isolated, no base, PBR textures
```
**mob_obsidian_knight**
```
Tall intimidating dark fantasy obsidian plate armor knight, horned gothic helm with glowing red visor slit, tattered burnt cape, symmetrical A-pose, empty hands, weathered blackened steel PBR textures, Soulsborne enemy style, isolated, no base
```
</details>

### 3.5 Environment and architecture

The environment pieces are modular, so they can be drawn with `InstancedMesh` and sliced by *Dimension Cleave*.

| Asset | Zone | Budget | Status | Size | Credits |
|---|---|---|---|---|---|
| `env_hearthfire_shrine.glb` ⭐ | All (checkpoint) | ≤ 5k tris | ✅ | 0.40 MB | pending |
| `env_village_house.glb` ⭐ | 0 · Village | ≤ 6k tris | ✅ | 0.40 MB | pending |
| `env_village_well.glb` | 0 · Village | ≤ 3k tris | ✅ | 0.45 MB | pending |
| `env_tree_oak.glb` ⭐ | 0 · Village | ≤ 6k tris | ✅ | 0.40 MB | pending |
| `env_gothic_bridge.glb` ⭐ | 1 · River Valley | ≤ 8k tris | ✅ | 0.42 MB | pending |
| `env_tree_snow_pine.glb` | 1 · River Valley | ≤ 5k tris | ⚪ | — | — |
| `env_ice_pillar.glb` | 1 · Frostfang arena | ≤ 4k tris | ✅ | 0.43 MB | pending |
| `env_tree_cursed.glb` ⭐ | 2 · Cursed Forest | ≤ 6k tris | ✅ | 0.30 MB | pending |
| `env_ruin_arch.glb` | 2 · Cursed Forest | ≤ 5k tris | ✅ | 0.34 MB | pending |
| `env_forest_boulder.glb` | 2 · Cursed Forest | ≤ 2.5k tris | ✅ | 0.36 MB | pending |
| `env_watchtower.glb` ⭐ | 3 · Volcanic Spire | ≤ 8k tris | ✅ | 0.38 MB | pending |
| `env_solar_obelisk.glb` | 3 · Phoenix arena | ≤ 4k tris | ✅ | 0.55 MB | pending |
| `env_tree_deadwood.glb` | 3 · Volcanic Spire | ≤ 4k tris | ⚪ | — | — |
| `env_citadel_gate.glb` ⭐ | 4 · Ash Citadel | ≤ 10k tris | ⚪ | — | — |
| `env_knight_statue.glb` | 4 · Ash Citadel | ≤ 6k tris | ✅ | 0.48 MB | pending |
| `env_floating_rock.glb` | 4 · Ash Citadel | ≤ 3k tris | ✅ | 0.36 MB | pending |

The three ⚪ assets are covered in code instead:
- `src/core/AssetManager.ts` builds a procedural fallback mesh for any GLB that is missing, and that covers the snow pine, deadwood and citadel gate
- the Zone 4 citadel is also dressed with a procedural gothic cathedral (`src/world/CitadelDressing.ts`)

<details><summary>Prompts</summary>

**env_hearthfire_shrine**
```
Ancient carved dark stone medieval brazier shrine monument with gothic filigree cage holding glowing warm ember coals, mossy weathered stone pedestal, Soulsborne checkpoint style, isolated, no base, PBR textures
```
**env_village_house**
```
Charming medieval European half-timbered village cottage, pitched weathered slate shingle roof, cobblestone chimney, wooden door and framed windows, warm realistic fantasy RPG architecture, isolated building, no ground base, PBR textures
```
**env_village_well**
```
Rustic medieval cobblestone village water well with timber roof overhang, wooden bucket rope crank, weathered moss and wood PBR texture, isolated prop, no ground base, game-ready
```
**env_tree_oak**
```
Lush ancient medieval village oak tree, gnarled thick mossy bark trunk with wide twisted roots and rich layered green canopy foliage, realistic fantasy RPG environment asset, isolated, no ground patch, PBR textures
```
**env_gothic_bridge**
```
Weathered gothic stone arched river bridge segment, carved pointed stone arch, beveled keystones, eroded stone balustrades with moss and frost patches, dark fantasy RPG architecture, isolated structure, no water, PBR textures
```
**env_tree_snow_pine**
```
Tall dark fantasy alpine pine tree heavily dusted with crisp white snow on dark evergreen boughs, rugged furrowed bark trunk, isolated environment tree, no ground base, realistic PBR textures
```
**env_ice_pillar** (bait Frostfang into it, slice it with Cleave)
```
Tall weathered gothic ruined stone column partially encased in thick jagged cyan frost crystal and icicles, cracked limestone PBR texture, vertical freestanding pillar, no ground base, game-ready
```
**env_tree_cursed**
```
Twisted gnarled ancient dark fantasy forest tree, knotted dark bark trunk, dramatic crooked limbs draped with mossy dark emerald foliage, ominous Elden Ring woodland style, isolated, no ground base, PBR textures
```
**env_ruin_arch**
```
Crumbling ancient gothic stone temple archway overrun with dark moss and creeping roots, broken pointed arch and weathered carved reliefs, dark fantasy ruin asset, isolated, no ground base, PBR textures
```
**env_forest_boulder**
```
Sharp stratified dark slate cliff boulder covered with thick damp green moss along top facets, realistic RPG environment rock asset, isolated, no base, high-detail PBR normal map
```
**env_watchtower**
```
Ruined gothic medieval cliff watchtower with crumbling stone battlements, pointed arched windows, weathered dark limestone masonry stained with volcanic soot, dark fantasy fortress architecture, isolated, no base, PBR textures
```
**env_solar_obelisk** (Cleave target in the Phoenix fight)
```
Tall ominous black basalt gothic obelisk pillar etched with blazing glowing cyan-gold arcane rune rings, sharp tapered top, destructible boss arena construct, isolated, no base, PBR textures
```
**env_tree_deadwood**
```
Scorched blackened deadwood tree with sharp twisted leafless branches and faint glowing volcanic ash cracks along the bark, dark fantasy volcanic biome asset, isolated, no base, PBR textures
```
**env_citadel_gate**
```
Colossal shattered dark gothic cathedral gateway and flying buttresses, towering black obsidian masonry with scorched medieval spire tips and ornate broken rose-window tracery, Soulsborne final boss citadel, isolated, no base, PBR textures
```
**env_knight_statue** (Cleave target in the citadel)
```
Heroic eroded ancient stone statue of a medieval knight resting hands on a massive vertical greatsword, cracked weathered dark limestone with volcanic dust, dark fantasy cathedral prop, isolated, no base, PBR textures
```
**env_floating_rock**
```
Jagged floating volcanic basalt island rock chunk with flat walkable top surface and sharp tapered stalactite underside glowing faintly with red lava veins, dark fantasy sky citadel platform, isolated, PBR textures
```
</details>

### 3.6 Additional models (outside the 33-asset plan)

These three were generated in the same Tripo style. Their prompts were not recorded in the asset bible.

| Asset | Used as | Status | Size | Credits |
|---|---|---|---|---|
| `Shadow Creature.glb` | `mob_shadow` roaming enemy and the dark-magic projectile VFX | ✅ | 0.32 MB | pending |
| `Ice Creature.glb` | `mob_ice_brute` roaming enemy | ✅ | 0.47 MB | pending |
| `Spherical_Fireball.glb` | Fireball projectile VFX | ✅ | 0.37 MB | pending |

---

## 4. Summary

| | Count |
|---|---|
| Planned in the asset bible | 33 |
| Shipped from the plan | 30 |
| Extra models shipped | 3 |
| **GLB files in `public/models/`** | **33** (≈ 21 MB total) |

## 5. How to add a model

1. Generate it in Tripo with the locked style and the clauses from section 1. Set Privacy to Private first.
2. Export a `.glb` with PBR textures. Run the `@gltf-transform/cli` WebP / 1024 px pass.
3. Drop the file into `public/models/` using a `snake_case` name. Avoid spaces in new file names.
4. Register it in `src/core/AssetManifest.ts`: `glbPath: './models/<name>.glb'`, plus `targetSize`, shadow flags and priority.
5. Add a row to this file with the prompt and the **real** credits spent.
