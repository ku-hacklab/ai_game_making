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

### 16 Dec • Gray-box movement test
- Reused hero_boy.glb (static, +Z forward), three.js GLTFLoader and procedural primitives. Disabled the model's normal map after a black silhouette in Chrome. No new dependencies.
- Tested in Chrome via the existing local playwright-core install. Walk up the center lane and jump from box to box to reach 2 m. Ramp left, stairs right.

### 16 Dec • Hero animation
- Added a three.js runtime skeleton and skin weights tailored to the existing static hero_boy.glb. Procedural idle, walk, run, jump and landing use the controller's speed and ground state. No new assets or libraries.
