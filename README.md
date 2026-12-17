<div align="center">

# EMBERBOUND · Rewind the World

**A dark-fantasy 3D action game that runs in your browser. Fight to undo the end of your world.**

Team03 · KU HACKLAB · AI Game Making Hackathon (Bangkok Bank × MIT Media Lab), theme **SAVE THE WORLD**

`TypeScript` · `three.js` · `Vite` · `Web Audio` · no game engine

</div>

---

## Table of contents

1. [The pitch](#the-pitch)
2. [Story](#story)
3. [How to play](#how-to-play)
4. [Controls](#controls)
5. [Core systems](#core-systems)
6. [Zones and bosses](#zones-and-bosses)
7. [Technical highlights](#technical-highlights)
8. [Architecture](#architecture)
9. [Getting started](#getting-started)
10. [Build and deploy](#build-and-deploy)
11. [AI-assisted workflow](#ai-assisted-workflow)
12. [Assets and audio](#assets-and-audio)
13. [Hackathon compliance](#hackathon-compliance)
14. [Known limitations](#known-limitations)
15. [Documentation](#documentation)

---

## The pitch

The dragon **Ignis Rex** burns your village and takes your parents. They come back to you as two guiding wisps, one gold and one blue. Follow them across a ruined open world and defeat four bosses. In the last fight your parents shield you one final time. You then **rewind time itself**, and the broken world flows back into the golden morning where the story began.

"Save the world" here means more than winning. You undo the destruction: the story ends where it started, in the same village on the same morning.

**What sets it apart**

- **A full story arc in one sitting.** A playable prologue, four bosses, an aerial final battle and a scripted world rewind, all in a browser tab.
- **Readable combat.** Each attack shows a coloured warning that tells you how to answer it: **gold** means parry, **red** means dodge, **blue** means cut it with a spell.
- **Spells that change the world.** *Dimension Cleave* lets you draw a line across the screen and slices real 3D geometry along it. *Glacial Sovereign* freezes enemies inside crystal ice.
- **Built from scratch on the web platform.** No game engine and no editor: TypeScript, three.js and hand-written shaders.

---

## Story

| Act | Beat |
|---|---|
| **Act 0 · The Morning** | You wake in your parents' cottage. Mother gives you a flower and Father teaches you to fight: combo, dodge, parry. |
| **Cataclysm** | Ignis Rex attacks. Hidden in a wardrobe, you watch your parents stand against the dragon. |
| **Act 1 · The Ruins** | You wake among the ashes. Two wisps, gold for Father and blue for Mother, light the way forward. |
| **Acts 2–3 · The Trials** | Defeat Frostfang, the Mantis and the Phoenix. Each one grants a new spell, a stronger weapon and finally wings. |
| **Act 4 · Ignis Rex** | A three-phase fight that moves from the ground into the sky. When all seems lost, your parents return to block the dragon's beam. |
| **Rewind** | Hold **T**. Fire runs backwards, ruins rebuild themselves and the world returns to the morning it began. |

---

## How to play

**Understand it in 30 seconds**

1. Follow the **two wisps**. Their light ribbon always points to your next goal.
2. Read the warning ring around an enemy's attack:
   - 🟡 **Gold**: block at the right moment to **parry**
   - 🔴 **Red**: **dodge** away
   - 🔵 **Blue**: cut it with **Dimension Cleave** (`2`)
3. Each boss you beat unlocks a spell, a weapon or flight.
4. In the finale, hold **T** to rewind the world.

**Short on time?** Open the **Quick Play** drawer in the bottom-right corner of the title screen to jump straight to any boss or the finale. The **F5–F9** keys do the same in-game.

**Outcome loop.** If you fall, you respawn at the nearest Hearthfire Shrine in about 1.5 seconds. Win screens, a game-over flow and a restart from the menu are all built in.

---

## Controls

| Input | Action |
|---|---|
| `W` `A` `S` `D` | Move |
| `Shift` hold / tap | Sprint / quickstep dodge (i-frames) |
| `Space` | Jump · aerial dash while flying |
| Left click / `J` | Attack (3-hit combo) |
| Right click / `K` | Guard · tap on a **gold** warning to parry |
| `Tab` / `L` | Lock on to a target |
| `Q` | Ember Flask (heal) |
| `E` | Talk / interact · in the finale, unleash *Parents' Judgment* (also left click) |
| `1` | **Glacial Sovereign**: hold to charge, aim with the camera, release to cast |
| `2` | **Dimension Cleave**: drag the mouse to draw slice lines |
| `3` | **Phoenix Inferno**: hold to charge, release to cast |
| `F` | Spread or fold your wings (after Boss 3) |
| `T` | Rewind the world (finale) |
| `Esc` | Pause |
| `F3` | Performance overlay (FPS, draw calls, triangles, resolution) |
| `F5`–`F8` / `F9` | Quick warp to zones 1–4 / the finale |

Every attack has trackpad-friendly key alternatives (`J`, `K` and `L`). Attack, dodge, parry and spell presses are kept in a 150 ms input buffer, so the game catches inputs pressed slightly early.

---

## Core systems

**Combat**
- A 3-hit combo with hit-stop, guard, and a **Perfect Parry** window. A parry slows time briefly, restores Aether and reflects projectiles.
- **Posture.** Breaking an enemy's posture bar staggers them and opens a heavy finisher.
- **Style Rank** from C to SSS. It drops when you get hit. Reaching high rank earns *Parents' Grace*: once per boss, the game prevents a killing blow.
- **Weapon tiers.** Wooden club → Frost Club → Rift Blade → Solar Greatsword.

**Spells** (powered by Aether, which you earn by hitting and parrying)

| Key | Spell | Effect |
|---|---|---|
| `1` | Glacial Sovereign | Charged ice lance. Ice spires erupt where it lands, slow the area and freeze enemies in a crystal prison. |
| `2` | Dimension Cleave | Draw lines on screen. The game slices 3D meshes along them, with an impact frame. |
| `3` | Phoenix Inferno | A firebird sweeps the area and sets enemies burning. |
| `T` | Time Rewind | Reverses the world in the finale. |

Spells combine. **Freeze + Cleave** causes a Dimensional Shatter, **Freeze + Fire** an explosive steam burst, and **Fire + Cleave** a wall of flame.

**Progression and exploration.** You level from 1 to 10 by earning XP and loot drops. There are chests across the open world, roaming enemies, an inventory and equipment HUD, a minimap, and save/continue.

**Flight.** After Boss 3 you earn feathered wings. You can hover, cruise, dash in the air and attack while flying. The final boss fight takes place in the sky.

---

## Zones and bosses

| # | Zone | Field enemy | Boss | Reward |
|---|---|---|---|---|
| 0 | Hearth Village | — | Training with Father | Club, basic combat |
| 1 | Frozen River Valley | Ice Crawler | **Frostfang** | Glacial Sovereign `[1]`, Frost Club |
| 2 | Cursed Forest | Rift Beetle | **Mantis** | Dimension Cleave `[2]`, Rift Blade |
| 3 | Volcanic Peak | Cinder Gargoyle | **Phoenix** (and its egg) | Wings `[F]`, Phoenix Inferno `[3]`, Solar Greatsword |
| 4 | Sky Citadel | Obsidian Knight | **Ignis Rex** (3 phases) | Time Rewind `[T]` |

- **Frostfang:** armoured in ice in phase 2. Parry it, or bait it into the ice pillars.
- **Mantis:** rhythmic four-hit combos built for parrying. In phase 2 it splits into clones, and ice reveals the real one.
- **Phoenix:** cleave the solar obelisks. In phase 2 you must destroy the egg before it hatches.
- **Ignis Rex:** fights on the ground, then in the air, then enters a berserk phase. This leads into the parents' shield scene and the final rewind.

---

## Technical highlights

**Rendering** (three.js)
- **One** shadow-casting directional light. Its shadow map is snapped to world texels so shadows don't shimmer. No point light casts shadows.
- **HDR pipeline:** half-resolution bloom and a single "uber" post-processing pass. The GLSL guards against NaN values.
- **Baked textures.** Noise and normal textures are baked once at startup, so fragment shaders never run per-pixel FBM noise loops.
- **InstancedMesh** for foliage, clutter and set dressing, which keeps the draw-call budget under **140**.
- **Dynamic resolution scaling.** Device pixel ratio steps through 1.25 → 1.0 → 0.85 → 0.75 based on a rolling FPS average, aiming for a steady **60 FPS** on laptops.
- **Custom shaders:** river water, terrain splatting, spell runes, crystal ice prisons, and a world-morph shader that drives the ruin-to-morning rewind.

**Simulation**
- **Zero allocation in the frame loop.** Hot paths use scratch vectors and object pools.
- **Simulation gating.** Enemy AI runs only in the current zone and its neighbours.
- **Custom physics:** collision against a height-field terrain. No physics engine.
- **MeshSlicer:** real-time plane slicing of 3D meshes for Dimension Cleave.

**Animation**
- **Procedural rigs.** Tripo models arrive static, so the hero, parents, mobs and bosses are rigged and animated in code. The rigs use layered poses, damping, an air-attack layer and cutscene poses.

**Narrative**
- **Data-driven CutsceneDirector.** Timelines list camera, voice, subtitle, SFX and action events.
- **StoryDirector stage machine.** It runs the whole arc, from the prologue to the seven-beat outro.

**Audio**
- **Web Audio only.** Music, ambience, SFX and voice lines are all described in `public/audio/audio-manifest.json`.
- **Smooth mixing.** Looping music uses manifest loop points and crossfades. The music ducks under voice lines, and subtitles are synced to each spoken line.
- **Synth fallback.** If a file fails to load, the game plays a synthesized version of that sound, so the game is never silent.

---

## Architecture

```
src/
├── main.ts            Bootstraps engine, world, systems and the frame loop
├── core/              Engine (renderer, loop, DRS), EventBus, InputManager, AssetManager, ObjectPool, SaveSystem
├── combat/            PlayerController, CameraController, SpellSystem, MeshSlicer, ProjectileSystem, TimeReverseSystem
├── entities/          EnemyBase, EnemyManager, BossFrostfang / Mantis / Phoenix / IgnisRex, BossRig, DualWispGuide
├── game/              HeroRig, CharacterAnimator, Progression, Inventory, LootSystem, ChestSystem
├── narrative/         StoryDirector, CutsceneDirector, PrologueTimelines, PrologueHouse, DialogueScript
├── world/             TerrainSystem, WorldBuilder, AtmosphereSystem, RiverWater, foliage and zone dressing
├── vfx/               VFXManager, ParticleFX, FeatherWings, IcePrison, RewindFX, OutroFX
├── shaders/           Terrain splat, river, spell, uber post, world morph, texture bakers
├── audio/             AudioEngine (cue mapping, synth fallback), FileAudio (manifest playback, voice queue)
└── ui/                Menus, HUD, StoryOverlay, Minimap, InventoryUI, PerfOverlay

public/
├── models/            GLB models (Tripo), see docs/assets.md
└── audio/             music/, amb/, sfx/, voice/ and audio-manifest.json
```

Systems talk to each other through a typed **EventBus**, for example `enemy:killed`, `boss:defeated`, `audio:sfx`, `audio:voice` and `story:objective`. This keeps gameplay, audio, UI and narrative decoupled.

---

## Getting started

**Requirements:** Node.js **22.12+** and npm.

```sh
npm ci
npm run dev
```

Other scripts: `npm run build` (typecheck + production build), `npm test` (unit tests), `npm run check:world` (browser smoke test with a dev server on :5179), `npm run zip` (itch.io bundle).

Then open the URL that Vite prints.

For team testing over a LAN or Tailscale, `./run-dev.sh [port]` binds to Tailscale when it is available and falls back to localhost.

Supported browsers: current Chrome, Edge and Firefox on desktop or laptop. The game needs WebGL 2.

---

## Build and deploy

| Command | Purpose |
|---|---|
| `npm run typecheck` | Strict TypeScript check |
| `npm run build` | Type check, then build the static site into `dist/` |
| `npm run preview` | Serve the production build locally |
| `npm run zip` | Build, then package `dist/` as `emberbound-web.zip` for itch.io |

The build uses a relative base path (`base: './'`), so the zip runs from any static host, including itch.io's HTML5 player. Delete any old `emberbound-web.zip` before zipping so stale files don't end up in the archive.

---

## AI-assisted workflow

The game was built during the hackathon window by a small team working with several AI coding agents. Every session is logged and committed, as the event rules require.

| Tool | Role |
|---|---|
| **Claude Code** (Opus / Sonnet via Amazon Bedrock) | Architecture, combat, rigs, cutscenes, world dressing, audio integration, debugging and optimisation |
| **Codex** | Early movement, hero animation, inventory and HUD, training combat, field mobs |
| **Antigravity / Gemini** | World phases and lighting, prologue cutscenes, projectile VFX, enemy state machines, progression and loot |
| **Gemini** (music) | Prompts for the original soundtrack, recorded in `docs/audio-prompts.md` |
| **Tripo** | Text-to-3D GLB models, inventoried in `docs/assets.md` |

**How we worked**
- **Single source of truth.** Shared agent rules live in [`AGENTS.md`](AGENTS.md) (imported by `CLAUDE.md`). They hold the hard rules, the performance budget and the logging requirements.
- **Verify before done.** Every change must pass `npm run typecheck` / `npm run build`, and we test it in a running browser. Agents check the result in a live preview with screenshots, console logs and runtime state checks before reporting.
- **Token budget.** We kept instructions short and complete, read only the parts of files we needed, used cheaper models for small edits and Opus for hard design and debugging.
- **Traceable history.** We made small, frequent commits so `main` always stays playable. Each feature is also written up in [`docs/dev-log.md`](docs/dev-log.md), and the prompts behind each round are in [`docs/prompts.md`](docs/prompts.md).
- **Logs.** Session transcripts live in [`ai-logs/`](ai-logs/) and are named `<tool>-<account>-<MMDD>-<NN>.txt`. Before committing, `./scripts/check-logs.sh` scans them for leaked credentials.

---

## Assets and audio

- **3D models:** generated with Tripo during the event in one consistent dark-fantasy style, then normalized in code (ground pivot, +Z forward). The hero, parents, weapons, bosses, mobs and environment props are listed in [`docs/assets.md`](docs/assets.md).
- **Procedural content:** the terrain, water, foliage, ice, runes, wings and most VFX are built in code and shaders at runtime.
- **Audio:** the music, ambience, SFX and voice lines are listed in [`public/audio/audio-manifest.json`](public/audio/audio-manifest.json). The music prompts are in [`docs/audio-prompts.md`](docs/audio-prompts.md).

All content was created after the theme announcement (16 Dec 2026, 09:30 Bangkok time) for this project.

---

## Hackathon compliance

- ✅ **No game engine or editor.** The game is pure TypeScript in the browser, on three.js.
- ✅ **Every library is declared.** They are in [`package.json`](package.json), and the libraries section of [`docs/dev-log.md`](docs/dev-log.md) lists them.
- ✅ **All work is in this public repository**, and the commit history shows the AI workflow.
- ✅ **AI logs.** Every AI that wrote code has a log in [`ai-logs/`](ai-logs/).
- ✅ **No secrets are committed.** Logs are scanned with `scripts/check-logs.sh`.
- ✅ **The Minimum Viable Game is complete:**
  - title menu
  - clear goal
  - core combat loop
  - visual and audio feedback
  - progress, win and game-over flow
  - restart
  - a playable 3D world with audio

**Dependencies:** `three` (runtime). Development only: `vite`, `typescript`, `@types/three` and `@gltf-transform/cli` (model optimisation).

---

## Known limitations

Written by the team after a self-review, so reviewers do not have to guess.

- **Large files.** `StoryDirector.ts` (~2.4k lines), `PlayerController.ts`, `SpellSystem.ts` and `AudioEngine.ts` grew fast during a 2-day hackathon and should be split into smaller modules. We chose not to refactor them late, to keep the game playable.
- **Test coverage is partial.** Unit tests (`npm test`) cover save/load and progression/difficulty logic. Combat, rendering and cutscenes are verified by playing and by the Playwright smoke test, not by automated tests.
- **Bundle size.** The game is two ~0.7 MB JS chunks (about 420 KB gzip together) plus ~53 MB of models and audio, so the first load takes a few seconds.
- **Performance numbers are observations**, measured on team laptops (F3 overlay), not a benchmark suite.
- **Repo size.** Source audio and teaser media are committed, so `.git` is large.
- **AI logs.** Claude and Antigravity logs are full sanitized transcripts. Codex logs are short sanitized per-task records (prompt, work, verification). All logs are in `ai-logs/`.

## Documentation

| Document | Contents |
|---|---|
| [`docs/game-design.md`](docs/game-design.md) | Full design: combat numbers, spells, bosses, world layout, performance rules (Thai) |
| [`docs/theme.md`](docs/theme.md) | Theme and story summary |
| [`docs/prompts.md`](docs/prompts.md) | Verbatim master prompts and playtest prompts given to AI agents, with outcomes |
| [`docs/dev-log.md`](docs/dev-log.md) | Development log and library list |
| [`docs/assets.md`](docs/assets.md) | Tripo asset inventory (prompts and credits) |
| [`docs/audio-prompts.md`](docs/audio-prompts.md) | Music generation prompts |
| [`docs/rules-summary.md`](docs/rules-summary.md) | Hackathon rules summary (Thai) |
| [`AGENTS.md`](AGENTS.md) | Instructions for all AI coding agents |

---

<div align="center">

**EMBERBOUND · Rewind the World**: *the world ended once. You won't let it stay that way.*

Made by Team03 · KU HACKLAB · December 2026

</div>
