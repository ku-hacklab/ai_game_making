# MILESTONES

T0 = **16 Dec 09:30**. Hard deadline **17 Dec 15:00 = T+29.5 h**. We target **submit by 14:00 (T+28.5 h)**. Hours below are targets; if a gate is missed, **cut scope, never move the freeze**.

Every milestone ends with the same **gate**: `npx tsc --noEmit && npm run build` pass → play it for 2 min → commit + push → `/export` AI log → `./scripts/check-logs.sh`. A milestone is not "done" until the game still runs.

Token budget (team $100, check `/usage` + team usage page each gate): M0 3% · M1 15% · M2 15% · M3 15% · M4 20% · M5 12% · M6 10% · reserve 10%.

| # | Name | Window | Output | Cumulative playable? |
|---|---|---|---|---|
| M0 | Setup & asset kickoff | T+0 → +1.5 h | repo scaffold, itch.io pipeline proven, Tripo jobs running | cube scene on itch.io |
| M1 | Combat greybox | +1.5 → +6 h | player + camera + enemy dummy + HUD + title/restart + audio stub | fight a dummy |
| M2 | Vertical slice | +6 → +12 h | village → Zone 1 → Frostfang boss with real assets | boss 1 beatable |
| M3 | Full-loop skeleton | +12 → +17 h | cataclysm cutscene, Ignis Rex ground fight, parents twist, rebirth ending, warp keys | **start → ending complete** |
| — | Rest / low-risk work | +17 → +21 h | sleep in shifts; agent only on safe tasks (assets, audio tuning) | |
| M4 | P1 content | +21 → +25 h | Mantis + Cleave and/or Phoenix + flight, as time allows | richer |
| M5 | **Feature freeze** | **+25 h = 17 Dec 10:30** | no new features after this | |
| M6 | Polish, test, submit | +25 → +28.5 h | perf, cross-browser, bugs, itch.io upload, logs, pitch | **submitted 14:00** |
| — | Buffer | +28.5 → +29.5 h | only emergencies | |

---

## M0 — Setup & asset kickoff (T+0 → +1.5 h)
- [x] Confirm theme text → `docs/theme.md`; commit docs (first commit is **after** 09:30)
- [x] `npm create vite` TS template, add `three`, `@types/three`; `base: './'`; strict tsconfig; folder tree from the spec (empty modules only where used)
- [x] `Engine.ts`: renderer, one sun + shadow, resize loop, F3 FPS stub
- [ ] Upload the spinning-cube build to **itch.io** (HTML5, "play in browser") to prove the pipeline now
- [ ] **Write `docs/planning/ASSET-PLAN.md` prompts and start Tripo generation immediately** (parallel 10 jobs) — generation is the long pole
- [ ] Confirm account assignments and hero rig test with the team (PRD §7).
**Gate:** itch.io link plays the cube; Tripo jobs queued. Record external checks in [the dev log](../dev-log.md). Local builds alone do not prove this gate.

## M1 — Combat greybox (T+1.5 → +6 h)
- [x] `InputManager` (150 ms buffer, pointer lock), player controls in `Duel.ts` (walk/sprint/dodge i-frames/jump)
- [x] Camera in `Arena.ts` (spring 3rd-person, collision, lock-on diamond, trauma shake)
- [x] 3-hit combo, parry window (180 ms / 270 ms STORY), stamina, HP, hit-stop
- [x] Sentinel state machine in `Duel.ts` + telegraph rings (gold/red/cyan) on a training dummy that attacks
- [x] HUD: HP/Stamina/Aether, boss bar, style rank stub; title screen, pause, **restart**, difficulty
- [x] `AudioEngine` v0: master compressor, hit, parry, dodge SFX, one music loop
- [x] Postprocessing in `Engine.ts` (grade + vignette + impact frame) + bloom half-res + DRS

M1 loads the unrigged hero and club using a model-specific rig with a geometric fallback. General asset loading and bosses remain in M2.

**Gate:** you can fight the dummy for 2 min and parry feels good (tune before moving on — this is 30% of the score).

## M2 — Vertical slice (T+6 → +12 h)
- [ ] `AssetManager`: load GLB, normalize to height, procedural fallback, `ProceduralAnimator` (static Tripo models still feel alive)
- [ ] Hero + club + village props in; `TerrainSystem.getTerrainHeight`; village + Zone 1 terrain/road
- [ ] Zone 1 river (simple scrolling-normal water, depth tint); Ice Crawler mobs
- [ ] **Boss 1 Frostfang** (P1 attacks, armor phase, shatter on pillar/parries), `[1]` Glacial Sovereign + FROZEN state, Soul-Steal `[E]`, Shrine + respawn ≤ 1.5 s, auto-save
- [ ] Boss title card + letterbox
**Gate:** Title → village → Zone 1 → beat Frostfang → shrine save. **Upload to itch.io.**

## M3 — Full-loop skeleton (T+12 → +17 h)  ← the most important milestone
Goal: a **complete story** exists before we spend time on optional bosses.
- [ ] `StoryDirector`: Act 0 → minimal sparring prompts → Cataclysm → wardrobe POV → Act 1 wake-up (`WorldMorphInjector` `uRebirthMorph` 0→1)
- [ ] `DualWispGuide` (orbit, ribbon to objective, Parents' Grace stub)
- [ ] **Ignis Rex** (GLB or fallback): ground phases 1 and 3 + World-Ender Beam
- [ ] Twist: wisps → parent silhouettes + dome; `HOLD T` → beam reverses, `uRebirthMorph` 1→0 wave, final orbit, credits, Return to Title
- [ ] `F5–F9` warp keys, Continue/New Game saves
- [ ] Adaptive music states: PEACEFUL / EXPLORATION / BOSS / ASCENSION
**Gate (the "ship-able" line):** a tester who has never seen the game can play start → ending in one sitting using F-keys when stuck. **If we get no further than this, we can still submit.** Upload to itch.io.

## Rest / low-risk window (T+17 → +21 h)
Plan sleep in two shifts so someone is always able to pull the plug. Safe agent tasks only: Tripo asset regeneration to match style, audio tuning, README/docs, pitch outline, recording a backup gameplay video. No big refactors while unattended.

## M4 — P1 content (T+21 → +25 h) — pick in this order, stop when time is up
1. `[2]` Dimension Cleave + `MeshSlicer` (whitelist of props/mobs) + **Astral Mantis**
2. Seraphic Flight + Wing Awakening + **Ashen Phoenix**
3. Fodder mob variety, Style Rank/Parents' Grace, weapon hot-swap, elemental combos
4. (P2) Ignis Rex aerial phase, Zones 2–4 full biomes
Each item ends with its own gate commit; an unfinished item is **reverted or feature-flagged off**, not left half-working.

## M5 — Feature freeze (T+25 h, 17 Dec 10:30)
Tag `freeze`. From here only bug fixes, perf, copy, balance numbers.

## M6 — Polish, test, submit (T+25 → +28.5 h)
- [ ] Balance pass (STORY must be beatable by a first-timer; EMBERBOUND hard but fair)
- [ ] Perf audit: F3 overlay on a weak laptop, DRS works, draw calls, no GC spikes
- [ ] Cross-browser + 2nd laptop (Chrome + Firefox/Edge); audio unlock; no console errors; WebGL context-loss message
- [ ] Final itch.io upload; open the **public** page in a private window and play start → ending
- [ ] `ai-logs/` complete for **every** account/tool; `check-logs.sh` clean; repo public; latest commit pushed
- [ ] `[I] AI Pipeline Info` modal accurate; `docs/dev-log.md` lists libs
- [ ] Submit itch.io + repo links through the organizers' link **by 14:00**
- [ ] Pitch deck/notes + backup gameplay video (5–10 min script in `docs/planning/PITCH.md`)

## Cut rules (decided now so nobody argues at 3 a.m.)
1. If a milestone is > 1.5 h late, drop its lowest-priority checkbox instead of extending.
2. Anything not working at a gate gets feature-flagged off in that commit.
3. Never start P2 while any P0 box is unchecked.
4. If M3 is not done by T+19 h, stop all new bosses; finish the ending.
5. Never change the engine/stack after M1.
