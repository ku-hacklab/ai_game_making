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
