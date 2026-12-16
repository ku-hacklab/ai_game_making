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
