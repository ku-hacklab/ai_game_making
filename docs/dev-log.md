# Dev Log

บันทึก library, เครื่องมือ, การตัดสินใจสำคัญ (ต้องระบุ library ที่ใช้ทุกตัว)

## Libraries
Runtime (shipped in the browser build)
- **three** (3D rendering, includes GLTFLoader, DRACOLoader, MeshoptSimplifier, post-processing) — npm
- Audio: Web Audio API (no library). Music, ambience and most SFX are pre-rendered files in `public/audio/`; some cues are synthesized at runtime (`AudioEngine`). Physics: custom collision (no physics library)

Dev-only (never shipped; all npm, all in `package.json`)
- **vite** (build/dev server), **typescript** (strict), **@types/three**
- **vitest** — unit tests for pure logic (`npm test`, `tests/`)
- **playwright-core** — browser smoke test `scripts/worldcheck.mjs` (`npm run check:world`, needs a local Chrome)
- **@gltf-transform/cli** — offline GLB simplify / resize / WebP re-encode

Offline tooling (not game code, not shipped): `scripts/teaser_audio.py` and `scripts/cut_teaser_vo.py` (Python, NumPy/SciPy/ffmpeg) cut the pitch-teaser audio; the SFX/ambience sources were synthesized with Python by Claude (see `EMBERBOUND_AUDIO_GUIDE.md`). The game itself is 100% TypeScript.

## AI tooling overview

| Tool | Used for | Logs / records |
|---|---|---|
| **Claude Code** (Opus / Sonnet 5.5 via Amazon Bedrock) | Architecture, world and environment, combat feel, procedural rigs, flight, boss polish, cutscenes and the seven-beat finale, audio integration, performance, debugging, submission prep | `ai-logs/claude-*`, prompts in [`prompts.md`](prompts.md) |
| **Codex** | Gray-box movement, hero animation, inventory and HUD, training combo, Frostfang, field mobs | `ai-logs/codex-*` |
| **Antigravity / Gemini** | Four-phase world, lighting rescue, prologue CutsceneDirector, pooled projectile VFX, enemy state machine, progression and loot | `ai-logs/antigravity-*` |
| **Gemini** (music) | Original score, from prompts the team wrote | [`audio-prompts.md`](audio-prompts.md) |
| **Tripo AI** | All 33 GLB models in one dark-fantasy style | [`assets.md`](assets.md) |

### Key bottlenecks solved with AI

| Problem | Fix |
|---|---|
| Draw calls and FPS on laptops | `InstancedMesh` for foliage and props, one shadow-casting sun, half-res bloom with a single post pass, dynamic resolution scaling → under 140 draw calls at about 60 FPS |
| 208 MB of models | `@gltf-transform` WebP re-encode at 1024 px → 40 MB. Unused sources moved out of `public/` (93 MB → 53 MB) |
| Freeze on biome change, effect lag | Constant light budget and shader prewarm, so no shader recompiles mid-game |
| River with a striped "zebra-crossing" look | Fixed the water-normal zebra stripes, along with biome weight bleed, grass normals and fog matched to the sky horizon (environment pass) |
| Tripo models arrive static (no skeleton) | Procedural rigs in code: `HeroRig` (about 15 bones plus a damped `finish(dt)` pass), `MobRig`, `BossRig` and `NpcAnimator` turn static meshes into skinned, animated characters |
| Character tilts over after flight or a cutscene | `resetOrientation()` plus an automatic reset on teleport |
| Ice prison stuck on bosses | Boss update loops skipped the base-class freeze logic → shared `tickFreeze()` |

## Log
- 2026-12-16: สร้าง repo, AGENTS.md, CLAUDE.md, docs/rules-summary.md, docs/planning/*
- 2026-12-16 M0: scaffold Vite + TS strict + three.js, `Engine.ts` (sun shadow, DRS, F3 overlay), placeholder cube scene, `base: './'`; `npm run build` passes
- 2026-12-16 M0 verification (Codex) — synced through `afc40c2`, ran `npm ci` and `npm run build` successfully. Standardized GLB path on `public/models/`. No new dependencies. itch.io playback, Tripo credit records and earlier AI session exports remain unverified.

### 16 Dec • Gray-box movement test (Teammate / Codex)
- Reused hero_boy.glb (static, +Z forward), three.js GLTFLoader and procedural primitives. Disabled the model's normal map after a black silhouette in Chrome. No new dependencies.
- Tested in Chrome via the existing local playwright-core install. Walk up the center lane and jump from box to box to reach 2 m. Ramp left, stairs right.

### 16 Dec • Hero animation (Teammate / Codex)
- Added a three.js runtime skeleton and skin weights tailored to the existing static hero_boy.glb (`src/game/HeroRig.ts`). Procedural idle, walk, run, jump, landing, and planted-foot IK use the controller's speed and ground state. No new assets or libraries.

### 16 Dec • Inventory and equipment HUD (Teammate / Codex)
- Added a versioned local inventory, boss reward hooks, three.js wrist attachments for the four existing wpn GLBs, original inline SVG icons, CSS parchment panel and synthesized Web Audio cues. No new dependencies or external fonts.

### 16 Dec • Training combo and medieval HUD
- Left-click up to three times facing the practice target diagonally ahead to the right. Inventory damage × 1 / 1.15 / 1.75, 40 ms strike freeze on contact. Training tuning uses 10 stamina per swing, 34/s regeneration and 10 Aether per hit. The practice target resets after 300 damage.
- Replaced the inventory belt with a typed HUD, inline rune glyphs and a 20 Hz 2D compass. H toggles the HUD, +/- zoom, F2 previews vitals, boss, markers and cooldown without saving. Boss fights and spell casts are not implemented. No new dependencies or external assets.
- Strict build and Chrome checks at 1280×720 and 390×844 passed. F3 at spawn, five samples before and after: 60 FPS at DPR 1.00, 28 to 40 draws including the target. This is a capped local observation.

### 16 Dec • Frostfang and human animation
- Head west past the ramp for Frostfang (650 HP). C dodges in place, Space avoids the frost slam, R resets the fight and revives a defeated hero. The existing inventory reward hook grants Frost Club and Glacial Sovereign.
- F4 previews the hero and parents. The current three human GLBs are static, each 1 unit high. Shared procedural rig with model-specific joints and weights, plus SkeletonUtils.clone and AnimationMixer support for embedded clips. Parent meshes reduced at load with MeshoptSimplifier bundled in three.js. Existing boss_frostfang, npc_father and npc_mother models only. No new dependencies.
- Chrome fixed-step tests covered all 20 motions, damage, dodge, defeat, retry and both rewards including equip/reload. Paired 1280×720 F3 run reported 30 FPS for both builds. Uncapped medians were 344 and 300 FPS respectively (about 0.43 ms added per frame). Original NPC downloads remain about 94 MB total.

### 16 Dec • Field mobs
- Four existing static mob GLBs (ice crawler, rift beetle, cinder gargoyle, obsidian knight) normalized to 1.3/1.7/2.4/2.5 m, feet on y=0, facing +Z. No embedded clips, so `MobRig` adds a small runtime skeleton on clearly separated limbs/wings only (torso rigid) and drives procedural idle, walk, windup, per-mob attacks, recover, hit, stagger, frozen (blue tint) and death (fall + fade) through the shared `CharacterAnimator`. Knight carries the existing wpn_3 greatsword.
- `Mob`/`MobManager`: idle → chase (10 m) → 0.45 s ring telegraph (gold parryable, red dodge) → attack → recover; returns home past 18 m. Hooks `takeHit()`, `freeze(s)`, `kill()`. No damage yet. Spawned in the four ±28 m corners. Updates skipped beyond 60 m.
- F4: pick a mob, play any motion, Hit/Freeze/Death/Respawn, and a 12-mob test (SkeletonUtils clones, shared geometry/materials). `scripts/mobcheck.mjs` (playwright-core, dev server on :5178) checks the state machine, sizes and all motions: passed, 60 FPS capped with 12 mobs, no console errors. No new dependencies.

### 16 Dec • Full 4-Phase World, Lighting Rescue & Teammate Animation Integration (Antigravity / Gemini)
- Built complete 4-phase production architecture for EMBERBOUND: REWIND THE WORLD with zero new external npm dependencies:
  - Auto-discovered **30 Tripo `.glb` models** in `public/models/` (including all 11 newly merged environment `.glb`s from `main`: `env_tree_oak`, `env_village_well`, `env_gothic_bridge`, `env_ice_pillar`, `env_tree_cursed`, `env_ruin_arch`, `env_forest_boulder`, `env_watchtower`, `env_solar_obelisk`, `env_knight_statue`, `env_floating_rock`), stripping corrupted Tripo `VEC3` tangents and clamping organic roughness/metalness to eliminate black Bloom NaNs and plastic sheen.
  - Integrated teammate's `HeroRig.ts` procedural skeletal skinning rig (planted-foot IK on our 256×256 terrain, idle/walk/run/jump blending, forearm/wrist animation, 3-hit combo swings, and `wrist.R` weapon grip attachment) directly into `PlayerController.ts`.
  - AAA World & Lighting Rescue: Physical Rayleigh+Mie sky dome baked into real-time PMREM IBL, 2048px texel-snapped sun shadows (zero shadow-casting PointLights), 512px anti-tiling PBR terrain splat + valley height mist, 10,000 instanced wind-swaying grass/wildflowers, river/waterfall reflections, `[G]` World Inspect Free-Fly, 4 multi-phase bosses, real-time 3D `MeshSlicer`, 30Hz Time Reverse, and adaptive Web Audio synthesis.

### 16 Dec • Our HUD in the world, mob animation, zone transitions (Claude)
- Branch `revert/ui-animation`: world boots our `Hud` + `Minimap` (vitals bottom-left, orbs bottom-centre, hints bottom-right, compass top-right) via `HudBridge`; `StoryOverlay` keeps subtitles/banners/cleave preview. `PlayerLike` interface for enemies, bosses, spells, story.
- World mobs (`EnemyBase`) now use our `CharacterAnimator`/`MobRig` through `entities/MobAnimator.ts`: gaits, per-mob attacks (melee vs ranged variant), hit, stagger, frozen tint, death fade.
- Zone transitions: `AtmosphereSystem` cross-blends sky, fog, sun, hemi, mist toward the nearest neighbouring zone over a boundary band; warps/respawns fade in from black; zone title widens on entry. No new dependencies. Build + Chrome smoke test (`scripts/worldcheck.mjs`), no console errors.
- Bosses: `entities/BossRig.ts` adds a limb skeleton (from vertex-density maps of the raw GLBs) as a layer under ProceduralAnimator: Frostfang 4-leg diagonal gait + head + tail, Mantis scythe arms + legs, Phoenix and Ignis Rex wing flaps + head + tail; reacts to windup, strike, stagger, death. Torso stays rigid.
- NPC parents: `entities/NpcAnimator.ts` runs our CharacterAnimator/HeroRig on the already-loaded AssetManager model (no second 48 MB fetch): gaze/turn to hero, mother waves, father talks, sparring stance, strike and hit reactions; club gripped at `wrist.R`.
- Zone loading card: warps (F5–F9), respawn and climax show a titled card first, run the teleport/streaming/sky re-bake behind it, wait 12 frames (min 1.1 s), then dissolve, hiding the frame stalls.

### 16 Dec • 4-Scene Opening Prologue & Data-Driven CutsceneDirector (Antigravity / Gemini)
- Built data-driven `src/narrative/CutsceneDirector.ts` reading `CutsceneTimeline` tracks (camera pos/lookAt/FOV/roll, fade, canvas blur, world morph, hero pose/move, timed subtitle/SFX/music/muffle/trauma/action events) with letterbox bars, control lock, and Hold `Space` to skip (fast-forwarding state-critical events so game state remains consistent). Zero `Vector3`/`Quaternion` allocations in frame loops.
- Added procedural cutscene poses (`lying`, `getting_up`, `falling`, `fallen`) in `src/game/HeroRig.ts` and camera roll/FOV cutscene support in `src/combat/CameraController.ts`.
- Created `src/narrative/PrologueHouse.ts` (boy's house interior reusing `prop_wardrobe.glb` from `public/models/` + primitive bed/table/stools, golden/crimson window sunbeam, half-ruined charred state with drifting ash, zero shadow-casting lights) and `TrainingDummy` for Scene 2.
- Defined the 4-scene prologue in `src/narrative/PrologueTimelines.ts` & `src/narrative/StoryDirector.ts`:
  1. **Scene 1 (ตื่นนอน, ~8s)**: Black screen + synthesized morning birds -> eye-opening fade -> boy gets up -> Father calls -> free control (`"ออกไปหาพ่อ"`).
  2. **Scene 2 (ฝึกกับพ่อ, playable)**: Door fade to yard -> `[E]` talk to Father -> receive `wpn_0_club` -> 3-hit combo on dummy -> `Shift` dodge Father's swing -> Right-click golden parry (`"อย่ารีบ รอให้เป็นสีทอง แล้วค่อยรับ"`) with zero HP loss on retry -> Mother calls (`"เข้ามากินข้าวได้แล้ว"`, `"กลับเข้าบ้าน"`).
  3. **Scene 3 (มังกรบุก, ~20s)**: Warm interior -> abrupt music `SILENCE` -> tremor, dragon roar, crimson window shift -> look through window at Ignis Rex silhouette, burning village, parents blocking front -> explosion shockwave, camera tilt & blur, boy falls, muffled audio (`audio:muffle`), blackout.
  4. **Scene 4 (หมู่บ้านพัง, ~12s)**: 2s black hold -> blurry eye-open -> half-ruined house & ash -> boy walks out -> wide pull-back matching morning vista -> golden & blue wisps orbit and lead to Zone 1 -> control returned (`"ตามดวงไฟไป"`).
- Added Web Audio synthesized SFX (`bird_chirp`, `rumble`, `explosion`, `door_step`, `wisp_chime`), `SILENCE` music state, and low-pass muffle in `src/audio/AudioEngine.ts`, plus Pause Menu `Restart (เริ่มฉาก 1 ใหม่)` in `src/ui/Menus.ts`. No new dependencies; `npm run build` passes cleanly.

### 16 Dec • Environment overhaul + open-world map pass (Claude Code / Opus)
- Added dev dependency **`@gltf-transform/cli`** (npm, MIT) used offline only: simplified `npc_mother.glb`, `npc_father.glb` (~1.25M → ~25k tris each) and `prop_wardrobe.glb` (0.55M → ~11k) with meshoptimizer `simplify --ratio 0.02`, textures resized to 1024px. Cuts ~3M shadow-casting triangles from the village frame. Command: `npx gltf-transform simplify in.glb out.glb --ratio 0.02 --error 0.002` then `resize --width 1024 --height 1024` and `prune`.
- Lighting/terrain/water fixes (biome weight bleed, grass normals, water-normal zebra stripes, waterfall cliff, fog = sky horizon, split-tone grade) and open-world map dressing — no runtime libraries added.

### 16 Dec • Pooled GLB Projectile VFX Combat System (Antigravity / Gemini)
- Registered existing GLB VFX models in `src/core/AssetManifest.ts`: `vfx_fireball` (`Spherical_Fireball.glb`), `vfx_ice_shard` (`env_ice_pillar.glb`), `vfx_dark_magic` (`Shadow Creature.glb`), and `vfx_energy_beam` (`env_solar_obelisk.glb`), all normalized with `castShadow = false`.
- Built `src/combat/ProjectileSystem.ts` using `ObjectPool<PooledProjectile>` with zero frame-loop `Vector3`/`Quaternion` allocations, per-element flight orientation & rotation/AnimationMixer support, throttled elemental spark trails, 4 pooled non-shadow `PointLight`s, element-specific impact VFX, Baseball Perfect Parry reflection, Dimension Cleave Cyan slicing, and an optional `externalColliderCheck` hook for Rapier3D compatibility.
- Connected `EnemyBase`, `EnemyManager`, `BossFrostfang`, `BossMantis`, `BossPhoenix`, and `BossIgnisRex` to `ProjectileSystem`, replacing all placeholder projectile geometries (`OctahedronGeometry`, `TorusGeometry`, `ConeGeometry`, `DodecahedronGeometry`). Updated `PrologueHouse` to use `env_village_house.glb` externally and translated prologue subtitles/UI to English. No new dependencies; `npm run build` passes cleanly.

### 16 Dec • Optimisation: biome hitch, effect lag, asset size (Claude)
- Root cause of the biome-change freeze and effect lag: three.js bakes the light count into every shader. Zone-streamed groups with shrine lights, the Ignis Rex magma light, per-cast wyrm lights, burn lights and projectile lights toggled `visible` changed that count, recompiling every material (54 new programs in one fight, 0.5–1.9 s frames).
- `core/StableLights.ts`: all game point lights become logical lights; a fixed budget of 8 real lights is filled each frame with the most relevant ones (bright, near camera, parent visible). Constant light count, 26 → 8 lights per pixel, no per-frame allocation. Wyrm and burn lights pooled; projectile lights never hidden.
- `Engine.prewarm()` during loading: makes streamed batches visible, `compileAsync`, uploads textures, one full draw, and compiles one sample of every spell shader factory + obelisk.
- Measured (Chrome, swiftshader, uncapped): walking village→Frostfang and back, long frames 13 → 0 (max 1899 ms → 43 ms); spell/combo burst max 1014 ms → 269 ms (one-time), idle median 9 ms.
- Textures: all GLBs re-encoded with the existing `@gltf-transform/cli` dev dependency (`resize --width 1024 --height 1024`, `webp --quality 85`; hero_boy/npc_father_rig keep 2048, webp 88). `public/models` 208 MB → 40 MB, GPU texture memory ~4× lower.
- Removed dead code no longer reachable from main.ts (gray-box TestScene stack, old HUDManager, F4 AnimationPanel, mobcheck script).

### 16 Dec • Enemy Movement & Synchronized Skill Casting Animation State Machine (Antigravity / Gemini)
- Audited all 9 mob/boss GLBs (`mob_*.glb`, `boss_*.glb`): confirmed 0 embedded `AnimationClip`s, so extended the existing `ProceduralAnimator` (which already supports `AnimationMixer` + 0.15s crossfades when clips exist) and `MobAnimator`/`MobRig` without duplicating systems.
- Added `cast_prep`, `cast_release`, `heavy_attack`, and `recover` poses to `src/entities/ProceduralAnimator.ts` and `src/entities/MobAnimator.ts`.
- Upgraded `src/entities/EnemyBase.ts` AI state machine with active `PATROL` wandering (`walk`), smooth `lerpYawSmooth` turning with `turnRate` banking, and a synchronized `SKILL_PREP` → `SKILL_CAST` → `RECOVER` timeline: stops & faces player, charges an elemental glowing orb + swirling sparks + flash light at hand/mouth during `cast_prep`, releases the GLB projectile at the exact launch frame of `cast_release`, and cancels cleanly if staggered/frozen/killed. No new dependencies; `npm run build` passes cleanly.

### 16 Dec • Opening cutscene polish: Scene 1 → dragon explosion (Claude Code / Opus, personal)
- First draft of this pass written by Claude (Claude Code, Opus 5.5) from `HANDOFF_CUTSCENE_OPENING.md` + `cutscene-opening-wip.patch`; human reviewed in-game.
- **Framing:** every Scene 1/3/4 shot re-blocked so the hero, Mother, Father and Ignis Rex stay in frame for the shots they are in (checked per frame by projecting each character to NDC during real-speed runs). Timeline cameras now follow keys exactly (`setCutscenePose(..., exact)`), FOV is applied on the cut frame, and Scene 3 walks to the window with a cut on the action. Scene 4 cameras re-aimed at the boy and moved in front of the facade (fixes the roof hiding him from 7.4 s).
- **Bed wake-up animation:** new `bed_rise` pose in `HeroRig` (stir/stretch → sit up and swing legs over the edge → rub eyes → hands on knees, push up → settle), progress interpolated by `CutsceneDirector`.
- **Ignis Rex flight:** centripetal Catmull-Rom path, `BossRig.flight(phase, amp, turn)` wingbeats (glide on the dive, full beats on the climb), body bob with the downstroke, banking into turns, lagging neck and tail. No allocation in the frame loop.
- **Lighting/scenery:** softer red window light (0.05 opacity, 2.5 intensity), morning porch fill light (no shadow), village plinths now reach the ground (`WorldBuilder`), toy sword rebuilt as one rigid piece on two pegs, flames moved behind the parents.
- **Interior:** painted sage wainscot on all walls with chair rail, skirting and crown moulding; firewood stack, drying herbs, apple basket, boots and a cloak. `ShapeBatch` gained `Paint` (vertex-colour surfaces sharing one material) and the hearth/candle flames are one `InstancedMesh`, so the extra props cost no extra draw calls (worst angle indoors 175 → 157; the remaining ~107 are world instanced meshes + sun shadow pass).
- **Hitch fix:** `Engine.prewarm()` also compiles against the composer render target (linear output variant) — first indoor cut went from 0.23–1 s to < 40 ms.
- Checked at real speed in Chrome: NEW GAME → explosion with and without skip, door in/out, Restart, Return to Title, F5/F6/F9 warps, camera room clamp (144 orbit samples in every corner, 0 outside). No new dependencies; `npm run build` passes.

### 16 Dec • Winnable combat + particle skill VFX (Claude / Opus)
- Difficulty (EMBERBOUND): HP 120→150, flasks 3→4, parry window 0.18→0.24 s, boss damage ×0.75, passive Aether 2→4/s, dodge i-frames 0.22→0.30 s. Boss HP −20% (Frostfang 520, Mantis 700, Phoenix 860, Ignis Rex 1300). New 0.75 s post-hit grace in `PlayerController.receiveAttack` so breath ticks / overlapping hazards can't chain-kill.
- `vfx/ParticleFX.ts` (owned by `VFXManager.fx`): two CPU-simulated point clouds (additive glow 2600 + alpha smoke 900, 2 draw calls), noisy soft sprites with a 3-stop colour ramp per element (FIRE/FROST/RIFT/SOLAR/DARK/HOLY/ARC). API: `stream`, `trail`, `core`, `converge`, `burst`, `groundRing`.
- Replaced solid-geometry looks: Frostfang/Ignis breath cones → particle streams (cone kept at 6% as heat haze); enemy projectiles → particle core + trail (GLB bodies hidden except ice shard); enemy cast orb sphere → converging particles; Phoenix spell octahedron wyrm/plane wings → particle firebird; ice lance trail + frost burst; hero slash crescent gets an element-coloured particle wake; hit blooms, death embers and boss slam ground rings.

### 16 Dec • Open-World Progression (Lv 1–10), Loot, 10 Chests, Roamers & 8 Plan Bug Fixes (Antigravity / Gemini)
- Implemented Tasks A & B from `docs/open-world-plan.md`:
  - **8 Core Bug Fixes (Section 2)**: `onContinue` restores `defeatedBosses`, `equipWeaponIfStronger()` prevents downgrading weapons when fighting bosses out of order, `countDefeatedBosses()` counts real defeats, unified Ember Flask counter via `Inventory` (`onConsumeFlask` + `refillFlasks`), melee-breakable Phoenix Tri-Obelisks (3 light / 1 heavy hit), `inventory.reset()` on New Game, `F5`–`F8` showcase warps revive target boss without overwriting real save, and distance/Shrine mob respawn.
  - **Progression (`src/game/Progression.ts`)**: Lv 1–10 XP table (`[0..1080]`), automatic +10 Max HP & +5% damage per level, full heal on level-up, enemy level-gap scaling (+10%/lvl taken up to +60%, -5%/lvl dealt down to -25%, 20% XP for enemies ≥3 levels lower), and `SaveData` fields (`level`, `xp`, `openedChests`).
  - **Mobs, Elites & Respawn (`src/entities/RoamerSpawner.ts`, `EnemyBase.ts`, `EnemyManager.ts`)**: Added `mob_shadow` (`Shadow Creature.glb`) and `mob_ice_brute` (`Ice Creature.glb`), pooled roaming packs (max 8, 5 in Zone 4, 12s interval, 25–45m outside camera cone, 60m despawn, 10% Elite chance max 1, 0.8s ground emerge, max 2 simultaneous attackers), and fixed-mob respawn (>90m & ≥60s dead, or Shrine rest >25m).
  - **Loot & Chests (`src/game/LootSystem.ts`, `src/game/ChestSystem.ts`)**: Pooled 12-drop ground light pillars (4m auto-magnet, 45s lifetime, 25% Ember Shard, 10% item with 10-kill pity, 0-flask 20% rescue, full-bag +15 XP) and all 10 one-time treasure chests (`chest_0a`..`chest_sky`) with opening lids and save persistence.
  - **UI (`src/ui/StoryOverlay.ts`)**: Added compact XP/Level bar, `LEVEL X` center banner, and right-side loot pickup toast. No new dependencies; `npm run build` passes cleanly.

### 16 Dec • Recorded audio wired in, Quick Play, trackpad keys, smaller build (Claude / Opus)
- `src/audio/FileAudio.ts` (new, Web Audio only, no dependency): loads `public/audio/audio-manifest.json`, music/ambience loops with manifest `loopStart`/`loopEnd` and 1.6 s crossfades, SFX started at `syncAt`, voice queue with −10 dB music ducking, −6 dB on parry and boss roars. Decoded music kept in a small LRU (≈17 MB per minute decoded). Any load failure = one `console.warn`, then the old synthesis plays for that sound; the synth music sequencer only runs if the manifest itself fails.
- `AudioEngine`: maps existing cues to files (hits, parry, dodge, spells, UI), boss-specific roars/deaths via `boss:intro`/`boss:update`, victory sting `m13`, per-zone music + ambience from `atmosphere.currentZoneId`, title `m01`, climax `m11`, ending `m12`. New `audio:voice` event; AudioEngine shows the manifest `textEn` as the subtitle so text always matches the spoken line. Voices placed: mother flower / father train + praise (training), mother hide (dragon), wisps intro, shrine, first win, mantis split, respawn 1/3/5…, wings, Ignis intro, parents' shield → rewind, ending. Audio context now also unlocks on the first click on the title screen.
- Title screen "Quick Play" row (Boss 1–3, Ignis Rex, Finale) using the existing `system:warp` / `system:triggerClimax` showcase paths, so judges reach any fight in one click.
- Keyboard alternates for trackpads: J attack, K guard/parry, L lock-on (hints and controls reference updated).
- Build size: moved unused `village.glb`, villager GLBs, `npc_father_rig.glb` and the untrimmed `music/_original/` to `assets-src/` (not shipped). `public/` 93 MB → 53 MB.
- `scripts/check-logs.sh` had CRLF line endings and never ran; fixed, regex tightened to real key shapes (`ABSK…`, `AKIA…`) and extended to docs/src. Added `.gitattributes` (`*.sh eol=lf`, binary audio/GLB).
- Verified: `tsc --noEmit` passes (strict). Not yet verified in a browser by this session — needs a manual playthrough with sound.

### 16–17 Dec • Production audit, flight, seven-beat finale, polish and submission prep (Claude Code / Opus, personal)
- **Audit, rig and flight.** Code-audit fixes. Rebuilt `HeroRig.fly`: hover versus "superman" cruise, nose pitch limited to ±0.25. Wings parented to the chest bone (`FeatherWings`). A layered air attack. The white dash trails are gone, replaced by soft cruise arc trails.
- **Finale.** Seven-beat outro: dying dragon → parents' shield clash (paced to the dialogue) → *Parents' Judgment*, cast skyward as a sky pillar → Chronos Signet relic → hold-T rewind (`RewindFX` astrolabe, scrubbing rocks and sky) → family hug in the restored village (`EndingDressing`). The dragon's beam now comes from its mouth. The hero is unarmed and walks peacefully after the boss.
- **World dressing.** `Botanical.ts` potted plants, `CitadelDressing.ts` (Zone 4 cathedral and relic sanctuary), `RoadsideDressing.ts` (zones 1–3).
- **Opening fixes.** Get-out-of-bed and Father's club animations (rig smoothing off during cutscene poses and for NPCs). The Act 0 marker and objective were invisible because of a CSS opacity bug. A mirrored "Press [E]" prompt and a Father call-out subtitle.
- **Combat polish.**
  - New crystal-shard ice prison shader (`src/vfx/IcePrison.ts`) and a shared `tickFreeze()`, so the ice always melts on bosses.
  - Dimension Cleave lines no longer stick on screen after a timeout.
  - Glacial Sovereign is aimed with the camera crosshair (`computeIceAim`, 4–22 m).
  - Ignis Rex lightning and breath no longer show raw red geometry. They now use ground sigils, shader flame pillars and particles.
- **Audio.** Warmer mix. The parents' voice lines in the finale are restored. The level-up and loot "thud" is removed. A sad theme (`m03 Ashes of Home`) plays on the walk to the relic.
- **Credits.** Film-style credits roll inside the letterbox, with roles summarised from `git log`. The final card and its buttons are no longer clipped by the letterbox.
- **Docs and submission.**
  - Rewrote `README.md`.
  - Added `docs/prompts.md` (verbatim master prompts and playtest prompts).
  - Filled in `docs/assets.md` (the Tripo asset bible with all prompts).
  - itch.io audit: relative `base`, relative asset paths, exact file-name case for case-sensitive hosting, `.gitignore`, file sizes (largest 2.1 MB) and the build.
- **Verified.**
  - Every round passed `tsc --noEmit` and `npm run build`.
  - Checked in a live browser preview with screenshots: ice prison look and thaw, credits roll and final card.
  - Rounds not yet checked in a browser playthrough: cleave-line clear, ice aim, Ignis VFX, relic music.

- 2026-12-17 (Claude Code): bosses 1–3 now fight to 0 HP before [E] (was 10%); execute ground rings replaced by coloured smoke. `npm run build` passes; playtested by team.

### 17 Dec • SFX tone-down: no more shrill "ting" (Claude Code / Opus, personal)
- Measured every file in `public/audio/sfx` with ffmpeg (energy above 4 kHz and in the 2–6 kHz presence band). The shrill ones were `parry`, `ice_shatter`, `cleave_cut`, `cleave_sheath`, `air_dash`, `steam_blast`, `ice_cast` and the Mantis cries; hits and UI were already fine.
- `FileAudio`: all SFX recordings now pass a −5 dB high shelf at 4.2 kHz and a 9.5 kHz lowpass; the bright list above also gets a −7 dB peak cut at 3.4 kHz and a 6.2 kHz lowpass (nodes built once, no per-play allocation beyond the existing source/gain). Simulated with ffmpeg: the "ting" band drops 6–8 dB on those files, hit sounds are unchanged.
- `InventoryUI`: the equip blip (sine 1350→1900 Hz) is now a low triangle 440→560 Hz under a 1.4 kHz lowpass.
- Ice cues sounded like breaking glass: `ice_shatter` / `ice_cast` recordings now play pitched down (×0.78 / ×0.84) through two 2.4 kHz lowpasses plus a +4 dB low shelf at 300 Hz (−6 to −8 dB in the 3.5 kHz band, overall level kept).
- DEV-only sound board (`src/dev/SfxBoard.ts`, **F10**, never in the build): play each cue as the recording or the procedural synth; ticked cues use the synth in game (`AudioEngine.synthOnly`, saved in localStorage) so the team can pick by ear.
- Second ear pass: `cleave_cut` / `cleave_sheath` / `cleave_collapse` recordings play pitched down (×0.8 / ×0.78 / ×0.9), through the 2.4 kHz deep chain, quieter (×0.6 / ×0.5 / ×0.8) and faded out early (0.38 / 0.3 / 1.6 s) to kill the metal ring (3.5 kHz peak −13 to −14 dB on cut/sheathe). Ice cast/shatter recordings still read as glass, so they now always use the procedural version; procedural `ice_shatter` rebuilt as a low thump + lowpassed crackle + snow hiss with no tonal pings.
- `cleave_line` (one cue per drawn cleave line) raised its pitch by +0.22 per extra line, so the recording climbed into a "ting". It now always uses a rebuilt procedural low swish (pitch capped at ×1.15).

### 17 Dec • Teaser audio prep (Claude Code / Opus, personal)
- Script, shot list and audio plan for a ~2:15 teaser in `docs/teaser.md` (Mother narrates the Ember Stone legend; title card after the house burns; every boss shot uses that boss's own theme).
- Narration generated by the team in Google AI Studio (Gemini TTS, Sulafat / Algieba) and music in Gemini; prompts in `docs/audio-prompts.md`. Claude cut the two narration files into 20 per-line WAVs (`scripts/cut_teaser_vo.py`, boundaries from ffmpeg `silencedetect`), matched loudness to the in-game voices (−18 LUFS), and cut 9 music cues by measuring loudness/hit strength every 0.25 s (boss stings start on each theme's strongest hit). Assets in `media/teaser/` (not shipped in the build).
- Father's teaser lines regenerated (first take ~77 Hz, 3.5 semitones below the in-game Father) and re-cut. Music joins now crossfade (`scripts/teaser_audio.py`): each boss theme pre-rolls 0.6 s and fades in so its hit lands on the cut, the outgoing cue fades out over 1 s under the roar; ambience fades between scenes; the deliberate silences (red window, title card, after Ignis Rex) stay.

### 17 Dec • Ending 3-Way Family Hug & Articulated 9-Bone Ignis Rex Boss Animation (Antigravity / Gemini)
- **Ending Family Embrace (`HeroRig.ts`, `CharacterAnimator.ts`, `NpcAnimator.ts`, `StoryDirector.ts`)**:
  - Rebuilt `HeroRig.hug()` with bind-pose-aware arm lift offsets (`hero_boy` T-pose vs `npc_father` / `npc_mother` A-pose), open-arms welcome → tight wrap-around embrace, gentle breathing sway, head nestling, and Mother's comforting back-pat; added `HeroRig.tickTime(dt)` so NPC hug breathing animates smoothly.
  - Enabled real walking stride for `npc_mother` and `npc_father` when approaching the hero, tightened 3-way embrace coordinates (`(-0.34, cz+0.42)`, `(0.36, cz+0.44)`, `(0, cz)`), added golden embrace warmth burst, and framed an intimate 3.2m close-up before pulling out into the golden-hour 360° orbit.
  - **Bugfix (NPCs sinking underground in ending scene)**: Fixed 3 compounding bugs in `HeroRig.ts`, `CharacterAnimator.ts`, and `NpcAnimator.ts` where routing NPCs through hero leg-IK `update()` (with empty `blocks` and stale `pelvisY = 0` vs terrain `y ≈ 4.0`) plus cumulative `hips.position.y -= dip` in `hug()` while `social()` never reset `hips.position` drove `npc_mother` and `npc_father` meters underground. NPCs now run exclusively through `social(state, t, gaze, moveSpeed)` (upward walk bob `>= 0.47` with A-pose arm swing, never dropping `hips` below `0.47`), continuous `finish(dt)` damping in `NpcAnimator.ts`, and bind-pose-calibrated hug arm lifts (`mother +0.68`, `father +0.44`, `hero -0.18`).
- **Final Boss Ignis Rex Articulation (`BossRig.ts`, `BossIgnisRex.ts`)**:
  - Expanded `boss_ignis_rex` in `BossRig.ts` from 4 bones to a 9-bone hierarchical dragon skeleton (`wing.L/R`, `neck` → child `head`, `arm.L/R`, `leg.L/R`, `tail`) mapped to the measured `boss_ignis_rex.glb` vertex bounds, with per-bone damped Euler smoothing.
  - Added distinct, natural combat and locomotion poses (`idle` breathing/scanning, `run` quadruped diagonal stride, `fly` tucked forelimbs/hindlegs + full wingbeats, `attack1` right-claw slash + lunge, `attack2` 180° sweeping tail whip, `heavy_attack` aerial dive-slam, `cast_prep`/`cast_release` jaw-open roar/breath/meteor/lightning casts emitting fire breath from `mouthWorld()`, and `recover` panting). Zero frame-loop `Vector3`/`Quaternion` allocations; `npm run build` passes cleanly.
  - **Bugfix (Final Boss Ignis Rex invisible)**: Fixed `story.dragonAshed` staying `true` after Finale/Ending when warping to Zone 4 (`StoryDirector.enterJourneyAtZone`), `BossRig` shader `uDissolve` staying at `1.0` across resets/replays (`BossRig.reset()` called from `BossIgnisRex.resetFight()` & `positionForClimax()`), `animator.root` position/rotation not syncing on reset/pre-engage, and `BossRig.attach()` running before `ProceduralAnimator` + `skin.updateWorldMatrix(true, true)` before `skin.bind()`. Also kept Ignis Rex visible during the Zone 4 aerial climb (`player.position.y > 40`).

- 2026-12-17 (Claude Code): parent gait/sit/club-strike animations, ground-locked NPC walk (merged with teammate hug + 9-bone dragon rig), tilted dragon flyover, harder EMBERBOUND difficulty, tutorial card, fairy pathfinder trail, procedural stone bridge (replaces env_gothic_bridge.glb in the world). No new libraries. `npm run build` passes; checked with isolated renders, not a full playthrough.
- Teaser video renderer (DEV only): `src/dev/Teaser.ts` steps the engine at a fixed 30 fps and posts each frame to a Vite dev-server endpoint; `src/dev/TeaserShots.ts` scripts the shots (custom cameras over the real world, the prologue and ending cutscenes with time remapping, scripted boss fights, Canvas 2D embers/title cards/letterbox); `scripts/teaser_video.py` assembles frames + audio with ffmpeg.
- Teaser v2: 60 fps; roadside fight moved off the river to a pack on the forest edge with a smoothed over-the-shoulder camera and slow motion on the parry; the 4-zone fly-over replaced by an animated journey map (Canvas 2D); the game's full-screen hit flashes (impact invert, blackout dip, damage/grace flash) and bloom are capped while recording so beam clashes no longer turn into blank white frames.

### Teaser v3 (2026-12-17)
- Opening is now a torch-lit stone mural of the Ember Stone legend (`src/dev/TeaserMural.ts`, drawn on a 2D canvas) instead of floating embers.
- English + Thai subtitles for every voice line, timed to the audio (`src/dev/TeaserSubs.ts`), drawn in the lower letterbox bar.
- 1:18–1:26 is a skill showcase (Glacial Sovereign, Dimension Cleave, Phoenix Inferno, combo) with cut cameras and skill name cards.
- Boss shots: two camera angles each (over-the-shoulder / side / low front) and the hero casts a signature skill on every boss.
- Teaser-only VFX softening: spell point lights, star flares, clouds and particle bursts are scaled down while recording; impact invert off; enemy HP bars hidden. Fight shots skip frames whose mean brightness is above a limit (`flashCut`), which reads as a cut.

- 2026-12-17 (Claude Code): pre-judging self-review. Added `vitest` + `playwright-core` as dev dependencies, `tests/` (SaveSystem + progression/difficulty tables, 11 tests), `npm test` and `npm run check:world`. Split `three` into its own Vite chunk (entry 1.47 MB -> 0.72 MB, three 0.75 MB). Redacted personal e-mail addresses from two Antigravity logs, replaced the banner-only `claude-kit-1216-01.txt` with an honest session note. README gained a "Known limitations" section.
- 2026-12-17 (Claude Code): AI log for the teaser session added as `ai-logs/claude-personal-1217-02.txt` (sanitised).
