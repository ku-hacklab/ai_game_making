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

### 16 Dec • Inventory and equipment HUD
- Added a versioned local inventory, boss reward hooks, three.js wrist attachments for the four existing wpn GLBs, original inline SVG icons, CSS parchment panel and synthesized Web Audio cues. No new dependencies or external fonts.
- Press I or tap the belt. Q uses the active consumable in game. In the panel Q/E or 1–3 switch categories. Select an orb, then press 1–4 or tap a slot. Chrono Rebirth uses provisional 100 Aether and 60s cooldown.
- Vite dev console: `inventory.grantAll()`, `inventory.takeDamage(95)`, `inventory.grantBossLoot('frostfang')`. Debug changes persist. Chrome tested at 1280×720 and 390×844.
