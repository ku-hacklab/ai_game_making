# Dev Log

บันทึก library, เครื่องมือ, การตัดสินใจสำคัญ (ต้องระบุ library ที่ใช้ทุกตัว)

## Libraries
- three (3D rendering) — npm
- vite (build/dev server) — npm, dev
- typescript — npm, dev
- @types/three — npm, dev
- Audio: Web Audio API (synthesized, no library). Physics: custom collision (Rapier only if needed)

## Log
- 2026-12-16: สร้าง repo, AGENTS.md, CLAUDE.md, docs/rules-summary.md, docs/planning/*
- 2026-12-16 M0: scaffold Vite + TS strict + three.js, `Engine.ts` (sun shadow, DRS, F3 overlay), placeholder cube scene, `base: './'`; `npm run build` passes
- 2026-12-16 M0 verification (Codex) — synced through `afc40c2`, ran `npm ci` and `npm run build` successfully. Standardized GLB path on `public/models/`. No new dependencies. itch.io playback, Tripo credit records and earlier AI session exports remain unverified.
- 2026-12-16 Full Production Build (Antigravity / Gemini) — Implemented complete 4-phase production architecture for EMBERBOUND: REWIND THE WORLD with zero new external npm dependencies (Three.js, Vite, TypeScript, Web Audio API):
  - Auto-discovered 19 Tripo `.glb` models in `public/models/` (`hero_boy`, `npc_father`, `npc_mother`, `prop_wardrobe`, 4 evolving weapons, 5 boss models, 4 fodder mobs, `env_hearthfire_shrine`, `env_village_house`) normalized via `Box3` + `ProceduralAnimator` hybrid spring overlay, paired with 14 sculpted multi-part procedural dark-fantasy environment assets.
  - 60 FPS WebGL Stack: Single Sun Shadow snapped to world-space texels (zero shadow-casting PointLights), PMREM studio IBL, startup-baked CanvasTextures (`TextureBaker`), Half-Res Bloom + Single-Pass `UberPostShader` (ACES, Impact Frame, Dimension Cleave viewport pixel screen-split, Time Reverse ripple, Water Lens droplets), `WorldMorphInjector` (`uRebirthMorph`), `TerrainSplatShader`, `RiverWaterShader`, `WorldInteractivity` Instance-to-Dynamic Swap, Spatial Sector Streaming, and rolling DRS.
  - Complete Combat & Narrative: Act 0 Village + 3-Move Father Sparring + Wardrobe POV -> Act 1 Awakening -> 5-Zone Action World (Village, Frostfang River Valley, Cursed Forest, Sky-Shattered Spire, Floating Ash Citadel) -> 4 Multi-Phase Bosses (Frostfang Drake, Astral Mantis, Ashen Phoenix + Solar Egg Trial + Wing Awakening, 3-Phase Ignis Rex Aerial Dogfight) -> Real-time 3D `MeshSlicer`, 4 Spells + 3 Elemental Overkill Combos, 30Hz 8-second `TimeReverseSystem`, Parents' Sacrifice Twist & 450m Chrono Rebirth Ending, Adaptive Procedural Web Audio Engine, Diegetic UI & F3/F5–F9 Showcase Hotkeys.
