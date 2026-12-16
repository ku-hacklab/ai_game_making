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
- 2026-12-16 [PR #1](https://github.com/ku-hacklab/ai_game_making/pull/1) — merged `3d-model` into main at `263bd0f`. Build passed. [Eight GLBs](assets.md) checked for header and length. M1 uses procedural geometry while high-poly models await optimization.
- 2026-12-16 M1 — added training duel, input, camera, HUD, title, retry and Web Audio. Postprocessing uses three.js addons (EffectComposer, UnrealBloomPass, ShaderPass, RenderPass, OutputPass). Node built-in tests and local playwright-core 1.66.0 with Chrome for verification only. No extra runtime package.
- 2026-12-16 M1 models — synced four additional boss assets from `1eeefd2`. Loaded only `hero_boy.glb` and `wpn_0_club.glb` via three.js GLTFLoader. Added a runtime skeleton for the T-pose, palm attachment, lock marker and style indicator. Dropped invalid tangent attributes in memory after reproducing a black frame with bloom enabled. The original files are unchanged.
- M1 verification — `npm test` passed eight cases. Production preview in Chrome loaded both GLBs (HTTP 200). Checked the title, difficulty, damage, pointer lock, pause, mute, win, loss and restart. Sampled nonzero Web Audio output after the compressor. No console errors on the successful run. Blocking both GLB requests separately confirmed the fallback. Cross-browser and second-laptop checks remain open.
- Automated Chrome defense test (Story, 120 s) — 43 telegraphs, 15 perfect parries, 16 evasion messages, 100 HP remaining, zero restarts or console errors. Timed keyboard inputs verify mechanics. Human feedback on parry feel is pending.
- Synced seven further GLBs from `48a6670`, including Ignis Rex, shrine, village house and four mobs. Inventory now covers 19 models. Rebuilt and reran tests, model requests and audio signal checks after syncing.
