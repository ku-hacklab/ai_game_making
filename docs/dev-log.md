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

### 16 Dec • Gray-box movement test (Teammate / Codex)
- Reused hero_boy.glb (static, +Z forward), three.js GLTFLoader and procedural primitives. Disabled the model's normal map after a black silhouette in Chrome. No new dependencies.
- Tested in Chrome via the existing local playwright-core install. Walk up the center lane and jump from box to box to reach 2 m. Ramp left, stairs right.

### 16 Dec • Hero animation (Teammate / Codex)
- Added a three.js runtime skeleton and skin weights tailored to the existing static hero_boy.glb (`src/game/HeroRig.ts`). Procedural idle, walk, run, jump, landing, and planted-foot IK use the controller's speed and ground state. No new assets or libraries.

### 16 Dec • Inventory and equipment HUD (Teammate / Codex)
- Added a versioned local inventory, boss reward hooks, three.js wrist attachments for the four existing wpn GLBs, original inline SVG icons, CSS parchment panel and synthesized Web Audio cues. No new dependencies or external fonts.

### 16 Dec • Training combo and medieval HUD (Teammate / Codex)
- Left-click up to three times facing the practice target diagonally ahead to the right (`src/game/Combo.ts`, `src/game/HeroRig.ts` attack layer).

### 16 Dec • Full 4-Phase World, Lighting Rescue & Teammate Animation Integration (Antigravity / Gemini)
- Built complete 4-phase production architecture for EMBERBOUND: REWIND THE WORLD with zero new external npm dependencies:
  - Auto-discovered **30 Tripo `.glb` models** in `public/models/` (including all 11 newly merged environment `.glb`s from `main`: `env_tree_oak`, `env_village_well`, `env_gothic_bridge`, `env_ice_pillar`, `env_tree_cursed`, `env_ruin_arch`, `env_forest_boulder`, `env_watchtower`, `env_solar_obelisk`, `env_knight_statue`, `env_floating_rock`), stripping corrupted Tripo `VEC3` tangents and clamping organic roughness/metalness to eliminate black Bloom NaNs and plastic sheen.
  - Integrated teammate's `HeroRig.ts` procedural skeletal skinning rig (planted-foot IK on our 256×256 terrain, idle/walk/run/jump blending, forearm/wrist animation, 3-hit combo swings, and `wrist.R` weapon grip attachment) directly into `PlayerController.ts`.
  - AAA World & Lighting Rescue: Physical Rayleigh+Mie sky dome baked into real-time PMREM IBL, 2048px texel-snapped sun shadows (zero shadow-casting PointLights), 512px anti-tiling PBR terrain splat + valley height mist, 10,000 instanced wind-swaying grass/wildflowers, river/waterfall reflections, `[G]` World Inspect Free-Fly, 4 multi-phase bosses, real-time 3D `MeshSlicer`, 30Hz Time Reverse, and adaptive Web Audio synthesis.
