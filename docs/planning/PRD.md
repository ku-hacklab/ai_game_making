# PRD — EMBERBOUND: REWIND THE WORLD

Theme: **SAVE THE WORLD** · Team03 KU HACKLAB · Source spec: the "Master Production Specification" prompt (full detail of systems, coordinates, tuning numbers). This PRD decides **what we actually ship in ~29 hours** and in what order. Where the two disagree, this PRD wins.

## 1. Product in one paragraph
A browser 3D dark-fantasy action boss-rush (20–25 min in the full vision, **8–12 min in the guaranteed build**). A boy loses his parents to the dragon Ignis Rex, fights through bosses with a club, parries and spells, and in the finale his parents (the two guiding wisps) shield him and he rewinds time so the burnt world returns to the golden morning of the opening. Full circle.

## 2. Goals mapped to judging
| Criterion | % | What we must show | Primary features |
|---|---|---|---|
| Gameplay & Fun | 30 | Understandable in 30 s, fluid controls, one run completes | Move/dodge/3-hit combo/parry, 3-colour telegraph, lock-on, boss fights, instant retry |
| AI workflow & verification | 25 | Transparent logs, good prompts, token efficiency, git history | `ai-logs/`, small commits, per-milestone prompts, `[I] AI Pipeline Info` screen, `docs/dev-log.md` |
| Theme & Innovation | 20 | SAVE THE WORLD told through play | Wisps-as-parents twist, Rebirth morph ending, Time Reverse, Dimension Cleave |
| Visuals & Audio | 15 | One consistent Tripo style + music/SFX | Style guide in `ASSET-PLAN.md`, procedural Web Audio, post FX |
| Technical polish | 10 | Menu, restart, no freeze/error, cross-browser | Title/pause/restart, DRS, error boundary, tested on 2 browsers |

## 3. Priority tiers (this is the contract)
**P0 — must ship (a complete game, ≈ Milestones M0–M4).**
- Title screen (New Game / Continue, difficulty STORY/EMBERBOUND), pause, restart, auto-save
- Act 0 village (short: walk, parents, sparring tutorial optional → cut to 3 prompts), Cataclysm + wardrobe POV cutscene
- Player: walk/sprint, dodge with i-frames, 3-hit combo, parry (right-click), stamina, HP, Ember Flask, 150 ms input buffer, third-person camera + lock-on
- 3-colour telegraph system (gold/red/cyan) on all enemy attacks
- Zone 1 (Frost valley, simple river shader OK) + **Boss 1 Frostfang** (2 phases) + spell **[1] Glacial Sovereign**
- **Final boss Ignis Rex, ground only (phases 1 and 3, no aerial dogfight)** + **parents' twist + Chrono Rebirth ending** (`uRebirthMorph` 1→0, "HOLD T")
- Dual Wisp guide
- Adaptive procedural audio (≥3 music states + core SFX)
- Post FX: uber pass (grade, vignette, impact frame), bloom half-res, DRS, F3 overlay
- Demo hotkeys F5–F9 (warp to bosses/ending) — **required for the judges' pitch**
- Playable on itch.io; no console errors; tested on a second browser/laptop

**P1 — should ship (adds depth; each is independently cuttable).**
- Boss 2 Astral Mantis + **[2] Dimension Cleave** (MeshSlicer on a *whitelist* of props + enemies; screen-split VFX; skip terrain gash / river parting)
- Boss 3 Ashen Phoenix + Seraphic Flight (F + Space) + Wing Awakening cutscene + [3] Phoenix Inferno
- Fodder mobs per zone (2–3 types), Hearthfire shrines, Style Rank + Parents' Grace
- Weapon evolution (hot-swap weapon GLB per boss), Soul-Steal finisher [E]
- Elemental combos (Shatter, Meltdown, Rift Slash)

**P2 — stretch (do not start before P1 is stable).**
- Zone 2/3 full biomes, Zone 4 floating citadel at y=92, Ignis Rex Phase 2 aerial dogfight
- Time Reverse as a playable 8-second world rewind (`TimeReverseSystem`) beyond the ending cinematic
- Instance-to-Dynamic Swap for the whole world, terrain gashes, river parting, sector streaming
- Photoreal river extras, water lens UI, 33-asset full manifest

## 4. Explicit simplifications vs the master prompt
| Master prompt says | We do |
|---|---|
| 33 canonical Tripo assets | **P0 set ≈ 12 assets**; everything else uses the procedural fallback the spec already describes |
| 420 × 420 m, 5 zones | Build **Village + Zone 1 + a boss arena for Ignis Rex** first; zones 2–4 as P1/P2 (can be warp-only arenas) |
| 4 phases in one agent run | **Milestone-gated runs**; each ends with `tsc` + `build` + a manual play check + commit |
| Full Time Reverse ring buffer | Ending uses a scripted reverse (beam back into mouth + morph wave) first |
| Full 24-node audio engine | 3 music states + ~10 SFX first |
| Zero-GC, <140 draws everywhere | Enforce in **new** code; audit once in M6 rather than gold-plating every file |

## 5. Non-functional requirements
- 60 FPS target on laptop iGPU; DRS on; no `castShadow` on PointLights; one sun shadow.
- Build is static: Vite `base: './'`, assets in `public/`, **zip < itch.io limits**, no network at runtime except bundled files.
- Pure TS strict; no game engine. Libraries recorded in `package.json` + `docs/dev-log.md` (three, vite, @dimforge/rapier3d-compat if used, howler NOT needed since audio is synthesized).
- Never commit secrets (`ABSK…`); logs exported per session.
- Save format versioned in `localStorage` key `emberbound.save.v1`.

## 6. Definition of Done (whole project)
1. Fresh browser load of the itch.io page → title → New Game → can reach the ending (via normal play **or** F9) without errors.
2. Dying restarts at the shrine in ≤ 1.5 s; full restart from pause works.
3. Audio starts after first click (autoplay policy) and never throws.
4. `ai-logs/` has one log per session per account; `./scripts/check-logs.sh` clean.
5. Pitch (5–10 min) rehearsed with fallback gameplay video recorded.

## 7. Open decisions (owner: team, answer before M1)
- Rapier or custom simple collision? (Recommend: **custom capsule-vs-heightfield + sphere hits**; skip Rapier unless needed. Saves integration time.)
- Real animation: Tripo rigging costs 20 credits per model; static models + the procedural animator in the spec is the default. Rig **only the hero** if the first test looks good.
- Who is on the keyboard for the Kit token vs personal accounts (both need logs).
