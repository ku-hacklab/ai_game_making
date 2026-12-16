# Prompt Library: EMBERBOUND · Rewind the World

This file holds the master prompts and the most important bug-fix prompts we gave AI coding agents while building the game. It is evidence for the judges' **AI workflow, verification and token-efficiency** criterion, and a reusable playbook for the team.

> **Scope.** This file covers **Claude Code** sessions on a personal account (Opus 5.5 via Amazon Bedrock). Every prompt is copied from the session transcripts. Nothing was rewritten, except that the pasted-content wrappers were removed. Prompts used with Codex and Antigravity / Gemini are in their own session logs in [`ai-logs/`](../ai-logs/). The Tripo model prompts are in [`assets.md`](assets.md), and the music prompts are in [`audio-prompts.md`](audio-prompts.md).
>
> **Secrets check.** Before committing, the extracted text was scanned for `ABSK`, `AKIA`, `password`, `Bearer ` and `sk-`. Nothing matched.

---

## 1. How we prompt

The team used one repeatable pattern:

1. **Master spec prompt.** A long, structured brief that does five things:
   - sets a role, for example *"Act as a Principal Gameplay Engineer"*
   - restates the hard constraints: no engine, strict TypeScript, 60 FPS, under 140 draw calls, no point lights that cast shadows, NaN-safe GLSL
   - lists numbered deliverables
   - draws a strict safety boundary (what the agent must **not** touch)
   - ends with a verification checklist
2. **Short corrective prompts.** These are one or two sentences, usually in Thai and often with a screenshot, sent while playtesting. They name the symptom and nothing else, and the agent finds the root cause.
3. **Verification before "done".** Every round ends with `tsc --noEmit` and `npm run build`. Then the agent tests in a live browser preview with screenshots, console logs and checks of runtime state. Each round's result goes into [`dev-log.md`](dev-log.md).

**Why this saves tokens.** A complete brief at the start replaces dozens of back-and-forth turns. The safety boundary in each master prompt stops agents from "improving" systems that already work. Short corrective prompts are cheap. The agent reads only the files involved in a fix and does not re-read the whole codebase.

### Master-prompt skeleton (reusable)

```
# <ROUND TITLE IN CAPS>
Act as a <senior role(s)>. Build on the EXISTING codebase. Do not rewrite working systems.

HARD CONSTRAINTS: strict TypeScript + three.js, no engine, 60 FPS, <140 draw calls,
zero shadow-casting PointLights, no allocations in the frame loop, NaN-safe GLSL.

DELIVERABLES
1. <system> — <exact behaviour, numbers, files>
2. ...

SAFETY BOUNDARY: do NOT alter <combat / boss AI / audio / cutscene timing ...>.

VERIFY: npm run build passes · test in browser · no console errors · report real results.
```

---

## 2. Master prompts (chronological)

Times are Bangkok time (UTC+7).

| # | Date · time | Round | Main outcome |
|---|---|---|---|
| M1 | 16 Dec · 14:52 | AAA Environment, Lighting, Texture & Terrain Overhaul | Open-world terrain, splat textures, lighting and zone dressing |
| M2 | 16 Dec · 21:51 | Production-Grade Code Audit, Animation Rigging, Flight & Outro Overhaul | Code audit fixes, procedural rig, flight system, new outro structure |
| M3 | 16 Dec · 22:24 | Final Outro & Climax Cinematic Rebuild | Seven-beat finale: dying dragon → parents' sacrifice → Judgment → relic → rewind → family hug |
| M4 | 16 Dec · 23:11 | Final Polish & Fluid Animation Overhaul | Damped hero rig, fix for the character tilting over, warmer audio mix, beam clash paced to the dialogue, rewind effects |
| M5 | 16 Dec · 23:25 | AAA World Dressing & Final Setpiece Overhaul | Potted plants, citadel cathedral and relic sanctuary, roadside dressing, rebuilt ending village |

### M1 · AAA Environment, Lighting, Texture & Terrain Overhaul (Build On Existing Codebase)

<details>
<summary>Show full prompt (10,801 characters)</summary>

```text
# AAA ENVIRONMENT, LIGHTING, TEXTURE & TERRAIN OVERHAUL (BUILD ON EXISTING CODEBASE)

Act as a **Principal Environment Technical Artist & Three.js Graphics Programmer** (art direction benchmark: *Elden Ring*, *God of War Ragnarök*, *Final Fantasy XVI*).

Your job is to **upgrade the existing map, terrain, lighting, shadows, PBR textures, water, sky, and environment dressing** of our current WebGL game (**EMBERBOUND: REWIND THE WORLD**) from its current bland/flat state into a **breathtaking AAA dark-fantasy world running at a locked 60 FPS**.

---

## CRITICAL SCOPE BOUNDARY (DO NOT BREAK EXISTING SYSTEMS)
1. **FIRST, inspect the existing repository structure** (`src/world/`, `src/shaders/`, `src/core/`, `public/models/`).
2. **PRESERVE** all existing player movement, combat, spells, UI, boss logic, and loaded Tripo `.glb` models. Keep the public contract of `getTerrainHeight(x, z)` and existing zone/shrine/boss coordinates intact (only smooth/refine terrain elevation under buildings/arenas so nothing floats).
3. **FOCUS 100% OF YOUR EFFORT** on transforming the **Visual Fidelity, Terrain Sculpting, PBR Textures, Lighting, Crisp Shadows, Realistic Water, Atmosphere, and Layered World Dressing** across all 5 zones.

---

## 1. CINEMATIC AAA LIGHTING, PHYSICAL SKY & RAZOR-SHARP SHADOWS (KILL THE FLAT GREY LOOK)
Right now the scene looks washed-out and flat with weak shadows and grey fog swallowing contrast. Overhaul lighting completely:

1. **Physical Atmospheric Sky + Real-Time PMREM IBL:**
   - Replace any flat sky/fog backdrop with a custom **Physical Rayleigh + Mie Sky Dome Shader**: deep rich zenith color, glowing atmospheric horizon scattering, crisp sun disc with warm corona, and slow-drifting soft multi-layered procedural clouds.
   - **CRITICAL:** Bake this Sky Dome into `THREE.PMREMGenerator` at startup (and re-bake/blend cleanly on biome change) and assign it to `scene.environment`. This gives every Tripo `.glb` model, rock, roof, armor, and water surface rich sky-tinted specular reflections and realistic ambient occlusion instead of flat plastic shading.
   - Set `renderer.toneMapping = THREE.ACESFilmicToneMapping`, `renderer.toneMappingExposure = 1.1`, `renderer.outputColorSpace = THREE.SRGBColorSpace`.

2. **Dramatic High-Contrast Sun Shadows (`DirectionalLight`):**
   - **60 FPS Rule:** STRICTLY ZERO `PointLight`s may ever have `castShadow = true`.
   - Use ONE dramatic low-angle **Sun `DirectionalLight`** (angled ~28°–35° elevation for long sculptural shadows across snow, cliffs, and cottages; `intensity = 3.5`, warm golden key `#ffe0b0` in Village shifting smoothly per biome) paired with a restrained cool `HemisphereLight` (`intensity = 0.42`, cool steel-blue sky / dark earthy ground) so lit surfaces pop warmly against rich cool-blue shadows!
   - **Razor-Sharp Shadow Tuning:** `PCFSoftShadowMap`, `2048x2048` (`HIGH`/`ULTRA`) / `1024x1024` (`SMOOTH`), `shadow.bias = -0.00035`, `shadow.normalBias = 0.04`, tight orthographic frustum `[-45, 45]` following the player and **snapped to world shadow-texel increments** to eliminate edge shimmering.
   - Force `castShadow = true` and `receiveShadow = true` on `hero_boy`, all Tripo `.glb` landmarks, bridges, trees, pillars, and bosses; force `receiveShadow = true` on the terrain mesh.
   - Add soft dark **grounded contact-shadow decals** under every cottage, tree trunk, statue, boulder, and shrine so nothing ever feels pasted onto the ground.

3. **Depth-Layered Atmospheric Fog & Volumetric God-Rays:**
   - Match `FogExp2` hue precisely to the sky horizon (never muddy mid-grey!) and add subtle **height-based valley mist** inside the terrain/prop shaders (soft mist settling in the river gorge and ancient forest floor while mountain peaks stay crisp).
   - Add delicate, low-cost **fake volumetric sunbeam shafts** (`AdditiveBlending` fresnel/depth-faded shader cones) angling down through Zone 0 village trees, Zone 2 forest canopy, and Zone 4 cathedral arches.

---

## 2. HANDCRAFTED SCULPTED TERRAIN & ANTI-TILING AAA PBR TEXTURES
Replace smooth cone hills and pasted rectangular roads with natural, high-detail dark-fantasy geology:

1. **Eliminate Cone Mountains — Sculpt Stratified Alpine Peaks (`TerrainSystem.ts`):**
   - Subdivide terrain cleanly (`256x256` segments) with smooth analytical normals.
   - Replace all smooth symmetrical cone/dome hills with **asymmetrical multi-octave ridged noise** (`1.0 - abs(noise)` warped by domain distortion) creating dramatic craggy cliff faces, terraced foothills, and jagged mountain silhouettes framing the horizon.
   - Smoothly carve terraced **flat plateaus** under Village houses, Hearthfire Shrines, and Boss Arenas so ZERO buildings float or clip.
   - Carve a natural recessed **river gorge** (`riverbed = -2.4m`, `waterY = 0.0m`) with gently sloping pebbled riverbanks.

2. **High-Detail Baked PBR Texture Library + Anti-Tiling Terrain Splat Shader:**
   - Pre-bake rich, organic **`512x512` seamless tileable PBR texture sets** (Albedo + Sobel Normal Map + Roughness Map) once at startup on offscreen canvases (with anisotropic filtering + mipmaps) for:
     1. *Lush Sunlit Meadow / Mossy Earth* (Zone 0 & 2)
     2. *Crisp Wind-Swept Snow with subtle sparkle roughness* (Zone 1)
     3. *Stratified Dark Basalt / Granite Cliff Rock* (steep slopes everywhere)
     4. *Wet Dark Riverbed Pebbles & Mud* (shorelines)
     5. *Weathered Medieval Cobblestone Path* (roads)
     6. *Scorched Volcanic Ash & Glowing Magma Cracks* (Zone 3 & 4)
   - **Zero Visible Tiling:** Sample each biome layer using **dual-scale macro + micro blending** (`1.0x` crisp surface detail + `0.19x` rotated macro variation) + world-space organic hue variation so there are ZERO repeating grid tiles from any camera angle!
   - **Natural Environmental Blending (DELETE any floating brick road rectangle!):**
     - Blend the worn cobblestone road directly into the terrain splat shader using a **noise-feathered edge mask** with scattered dirt/moss/snow creeping over the stones.
     - Automatically blend steep slopes (`worldNormal.y < 0.72`) into **triplanar-projected stratified cliff rock** with deep normal-mapped crevices and snow resting naturally on upward ledges.
     - Automatically darken and lower roughness (`roughness = 0.18`) on terrain within `0.9m` above the waterline so riverbanks look **physically wet and glossy**.

---

## 3. PHOTOREALISTIC FLOWING RIVER & WATERFALL (FIX ZEBRA STRIPES PERMANENTLY)
Completely rewrite the river mesh UVs and `RiverWaterShader`:
- **Fix UV Stretching:** Map `u` cleanly `0..1` across river width and `v` smoothly by true world arc-length (`meters / 12.0`). Remove ALL high-frequency sine-wave stripe math!
- **Photorealistic Water Shading:**
  - Dual-scrolling pre-baked Sobel ripple Normal Maps flowing downstream at counter-angles (`scale 1.0` & `scale 2.1`) for realistic liquid micro-facets.
  - **Beer-Lambert Depth Absorption (`aDepth`):** Translucent crystal-clear shallows (`aDepth < 0.8m`, revealing wet riverbed pebbles + gentle animated caustics, smooth shoreline alpha feathering `smoothstep(0.0, 0.25, aDepth)`) transitioning into deep dark glacial-teal (`#071e2b`) in the center.
  - **Schlick Fresnel (`F0 = 0.02`)** reflecting the new Physical Sky dome + crisp GGX sun specular sparkle.
  - Soft, noise-broken organic white foam **ONLY** along very shallow banks (`aDepth < 0.32m`), around bridge piers/river boulders, and in a misty splash pool beneath the distant cliff waterfall.

---

## 4. FIX ASSET PLACEMENT, TRIPO `.GLB` MATERIALS & DENSE LAYERED WORLD DRESSING
Make every zone feel handcrafted, grounded, and alive (keeping Draw Calls `< 140` via `InstancedMesh` and merged static geometry):

1. **Fix Placement Bugs & Tripo `.GLB` Material Polish:**
   - **Bridge Alignment:** Rotate and place `env_gothic_bridge` **perpendicular across the river** so the road seamlessly crosses over the bridge deck, with stone piers firmly sunk into the riverbed.
   - **Zero Floating Props:** Audit EVERY rock, boulder, tree, arch, pillar, and lantern. Strictly ground all non-Zone-4 props at `getTerrainHeight(x, z) - 0.30m` (and delete any stray floating rock discs on mountainsides!). Attach iron lanterns cleanly onto bridge posts/shrine brackets with warm glowing cores and soft non-shadow `PointLight` pools.
   - **Upgrade Tripo `.GLB` Shading:** Enforce `SRGBColorSpace` on albedo maps, clamp `roughness >= 0.58` and `metalness <= 0.15` on stone/wood/fabric/foliage so Tripo models never look like shiny plastic, and preserve `uRebirthMorph` support on Zone 0 Village assets.

2. **Strict Biome-Accurate Layered Dressing (Large -> Medium -> Small):**
   - **Zone 0 (Village of Home):** Lush sunlit grass tufts & golden wildflowers (ONLY here!), stone low-walls, wooden fences, stacked firewood, cozy glowing cottage windows, drifting golden pollen & butterflies.
   - **Zone 1 (Frostfang River Valley):** REMOVE all yellow summer wildflowers from snow! Dress with snow-laden pines, mossy/frosted river boulders partially submerged along the water edges, frozen dry reeds, weathered stone cairns, glowing blue frost crystal clusters around the arena, and gentle falling snow.
   - **Zone 2 (Cursed Ancient Forest):** Dense gnarled trees, overgrown mossy boulders, fern clusters around tree roots, crumbling gothic archways, purple-emerald ground mist, sun god-rays, and floating fireflies.
   - **Zone 3 (Sky-Shattered Spire):** Jagged obsidian outcrops, scorched deadwood, ruined cliffside watchtowers, cracked glowing magma fissures on the ground, and rising ash embers.
   - **Zone 4 (Floating Ash Citadel):** Dramatic hovering basalt island platforms (`env_floating_rock`) with underside magma glow, towering gothic cathedral gateway (`env_citadel_gate`), eroded knight statues lining the skybridge, and storm-lit clouds below.
   - **Wind-Swaying Instanced Ground Cover:** 8,000–12,000 instanced grass/reed/fern tufts colored to match terrain albedo at their roots (seamless grounding), swaying softly with GPU wind waves + player-proximity bend, distance-culled beyond `75m` (`castShadow = false`).

---

## 5. POST-PROCESSING COLOR GRADING & 60 FPS VERIFICATION
- Tune `UberPostShader` for filmic richness: subtle warm-highlight / cool-shadow color grading per biome, gentle edge vignette, crisp Half-Res `UnrealBloomPass` (`threshold = 0.90`, `strength = 0.45` during exploration—strictly NaN-guarded in all shaders so bloom never blacks out).
- Keep `[G]` Free-Fly / World Inspect and `F3` Perf Overlay working cleanly.
- **Before finishing:** Run `npx tsc --noEmit && npm run build` (ZERO errors), confirm Draw Calls `< 140`, ZERO `PointLight` shadow casters, locked **60 FPS**, and report the exact visual & terrain upgrades completed across all 5 zones.
```

</details>

### M2 · Production-Grade Code Audit, Animation Rigging, Flight & Outro Overhaul

<details>
<summary>Show full prompt (14,539 characters)</summary>

```text
# PRODUCTION-GRADE CODE AUDIT, ANIMATION RIGGING, FLIGHT & OUTRO OVERHAUL

Act as a **Principal Gameplay Engineer, Character Technical Animator, VFX Artist, and Lead Code Reviewer**.

**CRITICAL MINDSET SHIFT — STOP CHECKBOX CODING:**
The current build feels like a rough prototype where features were minimally stubbed just to check boxes: character movement/jump/dash are stiff and buggy, the dragon wobbles like a static statue, flight cannot actually ascend, wings and companion spirits look like raw geometry, boss parry telegraphs feel clunky, and NPCs stand frozen in T-pose/A-pose.

**YOUR MANDATE:** Perform a real **Lead Engineer Code Audit** of the existing codebase FIRST, diagnose the root causes of every broken state machine, physics clamp, and stiff visual, and engineer genuine **AAA production-quality implementations** for all 6 systems below while keeping **60 FPS** (`< 140` draw calls, zero `PointLight` shadow casters, zero NaN Bloom errors).

---

## SYSTEM 1: TRUE ARTICULATED HERO ANIMATION, JUMP & DASH (NO STIFF/FROZEN POSES)
Audit `PlayerController.ts`, `AssetManager.ts`, and `ProceduralAnimator.ts`. Fix all buggy/stuck animation states and make the hero move like a real action RPG character:

1. **Dual-Path Real Articulation (Works for BOTH Rigged & Unrigged Tripo `.glb` Models):**
   - Inspect loaded `hero_boy.glb` via `traverse()` for `SkinnedMesh` / `Bone` hierarchies.
   - **Path A (If Rigged Bones Exist):** Map actual skeleton bones (`Hips`, `Spine`, `Head`, `Left/RightUpLeg`, `Left/RightLeg`, `Left/RightArm`, `Left/RightForeArm`) and drive full multi-joint procedural keyframe blending (`0.12s` smooth damp transitions) for every state.
   - **Path B (If Static/Unrigged Tripo `.glb` — DO NOT JUST WOBBLE THE ROOT!):** Inject a custom **`onBeforeCompile` Procedural Vertex-Skinning Animator** into the hero's shader using local normalized mesh coordinates (`yNorm = localPos.y / height`, `xNorm = localPos.x / height`, `zNorm`) driven by live uniforms (`uWalkPhase`, `uSpeedNorm`, `uJumpPhase`, `uDashBlend`, `uAttackSwing`, `uFlyBlend`, `uHugBlend`):
     - **Walk & Run:** Smooth opposing stride swing of left/right legs (`yNorm < 0.47`), realistic knee bend on forward swing, alternating opposite arm swings (`abs(xNorm) > 0.14 && yNorm > 0.48 && yNorm < 0.82`), natural hip bob, shoulder counter-twist, and forward lean proportional to run speed.
     - **Jump (`Space`):** Clean 3-stage vertical animation: brief anticipation crouch -> **Airborne Ascent pose** (one knee driven high, arms lifted, torso stretched) -> **Apex/Fall pose** (legs extended ready for impact, cloak/hair trailing up) -> **Landing compression** (knees bend cleanly on touchdown with subtle dust puff). Fix any double-jump/ground-snap jitter!
     - **Dodge-Dash (`Shift`):** Fix broken dash physics completely! Instant crisp directional burst (`18 m/s`, `0.26s`, i-frames `0.22s`) with deep low-center aerodynamic lunge pose, ghost afterimage trail, wind streaks, and clean recovery blend back into run/idle—never freezes or slides stiffly.
     - **Melee Swings & Parry Stance:** Real torso twist, shoulder follow-through, and weapon-hand arc synced with hit frames.

---

## SYSTEM 2: MAJESTIC ARTICULATED DRAGON (`IGNIS REX`) — REAL FLIGHT, WING FLAPS & AURA
Fix the intro and boss fight where Ignis Rex currently looks like a rigid floating model wobbling left/right:

1. **Full Multi-Joint / Vertex-Skinned Dragon Animation (`BossIgnisRex.ts` & Dragon Shader):**
   - Drive real wing/neck/tail/jaw bones if present; if Tripo `.glb` is static, inject a dedicated **Dragon Vertex-Skinning Shader (`onBeforeCompile`)**:
     - **Power-Stroke Wing Flapping:** Detect wing vertices (`abs(localPos.x) > bodyHalfWidth`) and apply dramatic vertical sweeping flaps with **realistic phase lag from shoulder to wingtip** (`sin(uFlapPhase - distFromShoulder * 1.4)`), creating heavy, believable aerodynamic downstrokes and folded upstrokes!
     - **Sinusoidal Spine, Neck & Tail Undulation:** Apply traveling S-wave motion along `localPos.z` so the dragon's long neck tracks targets smoothly and its tail whips dynamically through the air.
     - **Combat Expressiveness:** Fierce neck pullback before fire breath, roaring head-tilt with widening glowing magma fissures across its chest/throat, and aggressive banking turns.
2. **True Dragon Flight Path & Presence (Intro Cutscene & Boss Fight):**
   - Replace stiff side-to-side bobbing in the Act 0 Intro and Boss Phase 2 with sweeping **Catmull-Rom 3D aerial flight splines** (banking into turns, dramatic low swoop over the village rooftops, powerful hovering wing-beats that visibly push dust/sparks outward).
   - **Dragon Aura:** Surround Ignis Rex with volumetric billowing heat-ash embers, flickering internal magma glow along scale crevices, subtle dark-crimson atmospheric pressure haze, and booming wingbeat air-thumps in `AudioEngine.ts`.

---

## SYSTEM 3: PARENTS' SPIRIT FLAME COMPANION & DEEPWOKEN-STYLE PARRY WARNING
1. **Redesign the Parents' Companion (`DualWispGuide.ts`):**
   - **REMOVE** the two plain geometric spheres spinning in a circle around the player!
   - Replace with **ONE unified, soulful Floating Spirit Flame** that **trails smoothly beside the player's right/left shoulder** using soft damped spring physics (gently bobbing, curving slightly behind when sprinting/flying—NEVER orbiting in a mechanical circle).
   - **True Ethereal Fire Visuals (ZERO Geometric Spheres):** Render using layered custom GLSL **Additive Ethereal Soul-Flame Shader** billboards (organic rising flame tongues eroded by scrolling noise texture, blending warm radiant Gold core with ethereal Sky-Blue outer wisps) + delicate rising spark motes + soft non-shadow warm `PointLight`.
   - **Upgrade Parents' HUD Emblem:** Replace any plain geometric circle icon in the UI with a refined, glowing **custom stylized SVG/Canvas Twin-Soul Flame crest** that pulses gently when active.

2. **Deepwoken / Dark Souls-Inspired Diegetic Parry Telegraph System:**
   - **REMOVE** ugly giant geometric circles/rings spinning around bosses during attacks!
   - Instead, make combat telegraphing razor-sharp, readable, and emotionally tied to the **Parents' Spirit Flame**:
     - The exact moment an enemy or boss begins a parryable/dangerous windup (`0.38s – 0.48s` before impact), the **Parents' Spirit Flame beside the player flares dramatically** AND a sharp weapon-tip glint flashes on the attacker:
       - **PARRYABLE ATTACK (Gold):** The Parents' Flame snaps into a **crisp blinding Golden-White 4-point starburst flash** right next to the hero + iconic *Deepwoken*-style razor-sharp high crystalline/metallic **warning chime** (`SHING!`) -> pressing `Right-Click` on that beat triggers an ultra-satisfying **Perfect Parry** (sparks, clang, slow-mo, Posture shatter, Aether surge).
       - **UNBLOCKABLE / DODGE ATTACK (Crimson):** The Parents' Flame violently pulses **Deep Crimson** with a sharp danger flare + resonant low warning horn -> player knows instantaneously to Dodge (`Shift`) or Jump!
       - **SLICEABLE CONSTRUCT (Cyan):** Sharp **Cyan prism glint** on the boss's pillar/meteor + crystalline chime -> slice with `[2]` Dimension Cleave!

---

## SYSTEM 4: SLEEK SCULPTED FEATHERED WINGS & TRUE 3D SERAPHIC FLIGHT PHYSICS
Audit the flight controller and wing renderer thoroughly—right now the wings look like large clunky geometric ovals, UI looks odd, and **the player cannot actually fly upward (only strafing left/right)!**

1. **Fix Flight Physics Root Cause (`PlayerController.ts`):**
   - Find and **FIX** every ground-height clamp (`pos.y = Math.max(groundY, ...)`) or gravity override that is trapping the player on the ground during flight!
   - Implement **silky-smooth, exhilarating 3D Aerial Flight**:
     - Press **`F`** to ignite wings and lift smoothly off the ground (`+3.5m` initial upward burst).
     - True 3D camera-directed flight: `W/S` flies forward/backward along camera pitch (look up + `W` smoothly climbs into the sky; look down + `W` dives!), `A/D` banks/strafes cleanly with aerodynamic body roll (`±28°`), **`Space` / `E`** ascends straight up, **`C` / `Ctrl`** descends smoothly, and landing near terrain cleanly cushions into ground stance.
     - **Explosive Aerial Dash Surge (`Shift` or Double-Tap `Space` in flight):** Instant high-speed exponential velocity burst (`42 m/s` decaying over `0.45s`), expanding 3D Mach sonic-boom ring around the hero, `+14°` FOV warp, trailing spring camera lag, and subtle anime speed-lines at screen edges!
2. **Replace Geometric Oval Wings with Sleek Animated Feathered Wings:**
   - Scale wings down slightly to heroic, balanced dark-fantasy proportions (sleek, sharp silhouette that never blocks the player's combat view).
   - **ZERO plain oval/ellipsoid geometry!** Build articulated left & right **Multi-Tier Feathered Wings** (primary, secondary, and covert feather layers using curved tapered feather cards with baked high-res **alpha-cutout feather barb textures** + luminous golden-to-cyan plasma edge gradient shader).
   - **Real Wing Animation:** Idle hovering beats gently; climbing drives deep powerful wingbeats; diving tucks wings sleekly back; Aerial Dash flares wings wide with luminous golden-cyan ribbon trails streaming from the wingtips!
   - Clean up the Wing/Flight HUD indicator so it integrates seamlessly into the minimal bottom hotbar without clutter or overlapping glitches.

---

## SYSTEM 5: PRODUCTION-GRADE CINEMATIC OUTRO (SACRIFICE -> TIME RELIC CHEST -> REWIND -> ANIMATED FAMILY HUG)
Completely rebuild the Act 4 Ending (`StoryDirector.ts`) as a **seamless, emotional, production-quality playable & animated Outro** following this exact 6-beat sequence (also wire `F9` directly to trigger Beat 1 cleanly for immediate testing!):

1. **Beat 1 — Ignis Rex's Final Desperation Beam:**
   - Upon hitting `0 HP`, Ignis Rex crashes down, roars in final fury, knocks the hero back, and fires a **colossal, blinding crimson-black devastation beam** straight at the hero with heavy camera shake and roaring sub-bass.
2. **Beat 2 — Animated Parents' Sacrifice (Cinematic Cutscene):**
   - The **Parents' Spirit Flame** streaks forward in front of the hero, igniting into the **luminous, expressive ethereal silhouettes of Mother and Father stepping together with arms raised** projecting a radiant golden-blue barrier dome against the beam.
   - Cracks spiderweb across their dome as they hold the entire blast back to protect their child -> their radiant forms **shatter dramatically into hundreds of drifting golden-blue light petals/embers** that wash gently over the hero as Ignis Rex's beam finally exhausts and the dragon collapses into ash!
3. **Beat 3 — Discovery of the Chrono Relic / Time Stone Behind the Arena:**
   - Control briefly returns (or guided cinematic walk) as a radiant cyan-gold beacon opens **behind the shattered throne / past the fallen dragon**, revealing an ancient **Ornate Relic Chest / Pedestal holding the floating glowing Chrono Stone (ศิลาย้อนเวลา)** pulsing with concentric golden clockwork rings.
4. **Beat 4 — `HOLD [T]` AAA Time Reversal Spectacle:**
   - Approaching the Chrono Stone displays a clean centered prompt: **`HOLD [T] TO REWIND THE WORLD`**.
   - While holding `T`, execute a **true production-grade Time Rewind sequence**:
     - Celestial clockwork rings expand overhead in the sky, `UberPostShader` surges with golden-cyan temporal distortion waves, Web Audio swells with soaring choir pads & reverse-chimes.
     - Shattered rocks/ruins visibly float backward and reassemble, dark storm clouds rewind into radiant golden sunrise, and a massive **450m Golden-Blue Rebirth Wave** sweeps across the entire world smoothly morphing `uRebirthMorph` from `1.0` back to `0.0` (scorched trees burst with sunlit green leaves, wildflowers bloom, ruined cottages restore!).
5. **Beat 5 — Return to the Restored Village Gate (With Seraphic Wings):**
   - Smooth cinematic transition to the **front entrance of the sunlit, restored Village of Home**. The hero stands/descends gracefully with **full Seraphic Wings glowing softly on their back**, golden morning light streaming through oak trees, butterflies drifting in the air, and peaceful folk harp playing.
6. **Beat 6 — Animated Emotional Reunion Hug (STRICTLY ZERO T-POSE / A-POSE!):**
   - Mother (`npc_mother`) and Father (`npc_father`) stand warmly waiting outside the home—**they MUST NOT stand frozen in T-pose or A-pose!**
   - Animate the hero walking warmly forward toward them as their wings gently fold -> **BOTH Mother, Father, and the Hero perform a genuine, heartfelt hugging animation** (using Bone Animation OR the Vertex-Skinning Shader `uHugBlend = 0.0 -> 1.0`: lowering arms out of A-pose, stepping closer, **wrapping arms warmly around each other**, leaning heads gently inward together) while the cinematic camera performs a slow, golden backlit 360° orbit -> two soft luminous feathers drift skyward -> clean AAA Credits overlay + `Continue Free Roam` / `Return to Title`.

---

## SYSTEM 6: MANDATORY SELF-REVIEW & END-TO-END VERIFICATION GATE
Before finishing, YOU MUST act as a strict QA Lead and verify every item in code and build:
1. Run `npx tsc --noEmit && npm run build` — **ZERO TypeScript errors, ZERO warnings, ZERO missing imports**.
2. **Code-Review Audit Checklist (Verify each line in actual source files):**
   - Hero actually bends legs/arms on Walk, Run, Jump (3-stage), and Dash (no frozen root sliding).
   - Ignis Rex genuinely flaps wings with wingtip lag, undulates neck/tail, flies along 3D curves, and radiates fiery aura.
   - Parents' companion is ONE shoulder-following GLSL Spirit Flame (zero orbiting spheres) + refined flame UI icon.
   - Boss parry warnings fire crisp *Deepwoken*-style flash + chime on the Parents' Spirit Flame (zero clunky rings around bosses).
   - Wings are sleek sculpted alpha-card feathered wings AND pressing `F` -> looking up + `W` / `Space` genuinely flies high into the sky + `Shift`/`Space` dashes smoothly with sonic ring.
   - Pressing `F9` plays the ENTIRE 6-beat Outro cleanly: Beam -> Parents shield & shatter -> Walk to Time Relic Chest -> Hold `T` Rewind -> Restored Village with wings -> Animated Family Hug (zero T-pose!).
   - Confirm `F3` maintains **60 FPS**, `< 140` draw calls, and ZERO `PointLight` shadow casters.
3. Report specifically what root-cause bugs you found in the existing code and exactly how each of the 6 systems was re-engineered.
```

</details>

### M3 · Final Outro & Climax Cinematic Rebuild: Dying Dragon -> Parents Sacrifice -> Judgment Ultimate -> Time Relic -> Rewind -> Family Hug

<details>
<summary>Show full prompt (12,372 characters)</summary>

```text
# FINAL OUTRO & CLIMAX CINEMATIC REBUILD: DYING DRAGON -> PARENTS SACRIFICE -> JUDGMENT ULTIMATE -> TIME RELIC -> REWIND -> FAMILY HUG

Act as a **Principal Cutscene Director, Character Technical Animator, VFX Technical Artist, and Graphics Programmer**.

The current Act 4 Outro sequence is incorrect and visually underwhelming. **COMPLETELY REBUILD the Act 4 Outro inside `src/narrative/StoryDirector.ts`, `src/entities/BossIgnisRex.ts`, `src/combat/SpellSystem.ts`, `src/vfx/VFXManager.ts`, and `src/audio/AudioEngine.ts`** to deliver a jaw-dropping, production-grade **7-Beat Playable Cinematic Finale**.

**CRITICAL REQUIREMENTS:**
- Wire hotkey **`F9`** to jump cleanly straight into **Beat 1** (Ignis Rex hitting `0 HP` in the Zone 4 Citadel Arena) so the entire Outro can be tested immediately end-to-end.
- **STRICT ANTI-GEOMETRY VFX LAW:** Neither the Dragon's final beam NOR the Hero's **JUDGMENT** beam may EVER be a plain solid `CylinderGeometry` or plain `SphereGeometry`. Every beam, barrier, and rewind wave MUST be built from **layered custom GLSL shaders** (turbulent noise-eroded plasma core, spiraling helical energy ribbons, crackling lightning arcs, soft billboarded smoke/fire/spark particles, dynamic non-shadow `PointLight`s, and `UberPostShader` screen distortion/impact frames).
- Maintain **locked 60 FPS**, `< 140` draw calls, ZERO `PointLight` shadow casters, and strictly NaN-safe GLSL (`max(x, 0.0001)`).

---

## EXACT 7-BEAT OUTRO SEQUENCE (IMPLEMENT EVERY BEAT WITH AAA POLISH)

### BEAT 1: IGNIS REX DYING AGONY & DESPERATION CHARGE (Automatic at `0 HP` / `F9`)
Do NOT freeze or despawn the dragon at `0 HP`! Smoothly engage Cinematic Letterbox bars (`10%` top/bottom) and execute a visceral **3.5-second dying animation**:
1. **Collapse & Death Throes:** Ignis Rex shrieks, staggers violently, drops heavily onto the cracked citadel stones with a ground dust shockwave + camera shake, wings spasming and dragging asymmetrically (driven by Bone animation or Dragon Vertex-Skinning Shader uniforms `uDeathAgony`, `uJawOpen`, `uCoreOverload`).
2. **Desperation Inhale:** Refusing to die alone, its wounded chest cracks wide open with blinding volcanic fissures. It violently pulls its head back, inhaling a swirling vortex of crimson embers, dark ash, and crackling red lightning into its jaws while the sky darkens and audio swells with a terrifying rising low-frequency turbine/roar (`45Hz -> 140Hz`).

### BEAT 2: THE APOCALYPSE DESPERATION BEAM (Complex Non-Geometric VFX)
Ignis Rex snaps its head forward and fires a colossal **Apocalypse Devastation Beam** straight toward the knocked-back hero:
- **Multi-Layer Complex Beam Assembly (NO plain cylinders!):**
  1. **Turbulent Eroded Plasma Core:** Custom GLSL shader scrolling high-contrast `texNoiseErode` at rapid speed along UV, glowing blinding white-yellow center fading into molten crimson-black jagged plasma edges (`AdditiveBlending`, depthWrite false).
  2. **Twin Counter-Rotating Helical Energy Ribbons:** Two twisted ribbon meshes spiraling furiously down the beam axis with dissolving fiery alpha trails.
  3. **Crackling Crimson Lightning Arcs:** 4 animated jagged lightning spline ribbons arcing erratically around the beam sheath.
  4. **Shock-Cones & Ground Scorch:** 3 layered translucent Fresnel pressure cones near the dragon's jaws + heavy billowing dark `texWispySmoke` + 120 streaking hot embers + intense flickering non-shadow crimson `PointLight` + heavy 6-DOF camera trauma shake.

### BEAT 3: PARENTS' TRANSFORMATION & LAST-MILLISECOND SACRIFICE
Split-second before the Apocalypse Beam incinerates the hero:
1. **Transformation Cutscene:** The **Parents' Spirit Flame** streaks rapidly in front of the hero and erupts in a fluid rising vortex of warm gold and sky-blue ribbons, **animating smoothly into the luminous ethereal human forms of Mother (`npc_mother`) and Father (`npc_father`)** (with radiant glowing rim-light spirit shader—**strictly posed in heroic protective stances, NEVER T-Pose/A-Pose!**).
2. **Blocking the Beam:** Father steps forward with arms raised forward bracing against the blast, Mother stands tightly beside him channeling radiant energy with both hands into a **layered, swirling golden-blue ethereal Barrier Dome** (hex/organic plasma ripples eroded by noise—NOT a plain translucent ball).
3. **The Clash & Sacrifice:** The crimson Apocalypse Beam violently splashes outward across their golden dome in a massive shower of opposing crimson and golden-blue sparks, heat waves, and deafening clash audio. Cracks of light spiderweb across their forms as they whisper:
   - *"We will always shield you... Take our light—finish this, our child!"*
   - Their barrier absorbs the final surge; their radiant forms dissolve gracefully into a **swirling golden-blue river of light that floods straight into the hero's chest and weapon**, granting the ultimate final gift!

### BEAT 4: THE PARENTS' FINAL GIFT — PLAYABLE "JUDGMENT" ULTIMATE BEAM
Control snaps dynamically to a dramatic hero power-stance camera as the screen pulses with radiant gold & sky-blue light and a bold cinematic prompt appears:
- **On-Screen Prompt:** **`PRESS [E] OR [LEFT-CLICK] — UNLEASH PARENTS' JUDGMENT`** (auto-highlights on HUD).
- **Activating `JUDGMENT` (Over-the-Top Production Spectacle):**
  1. **Ascension & Celestial Array (`0.0s – 0.8s`):** The hero rises `2.5m` off the ground with **Seraphic Wings flared wide**, raising their weapon skyward. **Three massive counter-rotating `texMagicRuneCircle` Celestial Judgment Rings (`18m–45m` wide)** unfurl both around the hero and high in the heavens directly above Ignis Rex, pulling golden-blue particles inward as audio drops to near-silence.
  2. **The Impact Frame (`0.8s – 0.92s`):** Trigger `45ms` Blackout Dip + `75ms` stark High-Contrast Anime Impact Frame (`UberPostShader.uImpactInvert = 1.0`, Bloom surge `strength = 2.2`, radial screen shockwave distortion) + massive **`30Hz` Sub-Bass Drop + soaring choir chord**!
  3. **Twin-Source JUDGMENT Devastation Beam (`0.92s – 3.4s`):**
     - **Hero's Lance of Judgment:** A colossal, intricate **golden-white & sky-blue plasma beam** erupts from the hero's weapon straight through the dragon (turbulent noise-eroded core + twin spiraling golden-cyan energy helices + trailing radiant feather particles + 4 pulsing shockwave rings).
     - **Heavenly Pillar of Judgment:** Simultaneously, a titanic **orbital pillar of celestial fire** crashes straight down from the sky rune rings onto Ignis Rex, intersecting the hero's beam in a blinding supernova vortex!
  4. **Dragon Annihilation:** Ignis Rex thrashes in its final agony animation before its dark scales crack with golden light and **disintegrate completely into thousands of upward-drifting golden embers and ash**, clearing the red storm clouds above the citadel.

### BEAT 5: DISCOVERY OF THE CHRONO RELIC (Short Playable Walk)
After the dust settles, cinematic bars recede slightly and **control returns to the hero** as a serene, resonant chime echoes from **behind the fallen dragon's shattered throne (`22m` ahead)**:
- A soft beam of golden-cyan sunlight illuminates an **Ancient Carved Stone Reliquary Altar / Open Ornate Chest** holding **`THE CHRONOS SIGNET` (ศิลาห้วงเวลา)**:
  - **Custom Artifact Design:** A floating, faceted crystalline obsidian-and-gold Time Stone pulsing with liquid cyan-gold light inside, surrounded by **3 delicate counter-rotating golden astrolabe/clockwork gimbal rings** with glowing rune inlays and drifting temporal motes.
- Subtitle whisper: *"A relic untouched by ash... the echo of every dawn before the fire."*
- As the player walks up within `4.5m` of the Chronos Signet, the floating relic rises toward the hero's hand and displays the glowing centered prompt: **`HOLD [T] TO REWIND THE WORLD`**.

### BEAT 6: `HOLD [T]` — PRODUCTION-GRADE TIME REWIND SPECTACLE
While the player holds **`T`** (progress radial ring fills smoothly over `3.5s` of holding; releasing pauses gracefully without breaking):
1. **Celestial Clockwork Sky:** Enormous translucent **golden-cyan astronomical clock hands and concentric astrolabe gear-rings** materialize across the heavens, spinning rapidly **COUNTER-CLOCKWISE** with accelerating rhythmic chime/reverse-tick Web Audio SFX and swelling D-Lydian ethereal choir pads!
2. **Physical World Reversal:**
   - Fallen citadel stones, pillars, and volcanic ash particles visibly **reverse gravity and float backward**, snapping cleanly back into intact structures.
   - `UberPostShader` drives a sweeping concentric **Temporal Ripple Wave** (`uTimeReverseProgress = 0.0 -> 1.0`) with chromatic prism edges and reverse light-streaks racing across the sky.
   - Dark crimson storm clouds rewind rapidly into a **radiant, warm golden morning sunrise** as a colossal **450m Expanding Golden-Blue Rebirth Wave** sweeps across the entire map, morphing **`uRebirthMorph` smoothly from `1.0` back down to `0.0`**!
3. At `100%` hold completion, a warm blinding white-gold sunrise flash transitions cleanly into Beat 7.

### BEAT 7: RETURN TO THE RESTORED VILLAGE & ANIMATED FAMILY HUG (ZERO T-POSE!)
1. **The Restored Village Gate:** Fade in smoothly at the **front entrance of the sunlit, fully restored Village of Home** (`Zone 0`, `uRebirthMorph = 0.0`): lush green oak trees swaying in golden light, blooming wildflowers, drifting pollen/butterflies, gentle folk harp & warm strings playing.
2. **Hero with Full Seraphic Wings:** The hero stands at the village entrance with their **sculpted feathered Seraphic Wings glowing softly** on their back, looking toward their restored cottage where **Mother (`npc_mother`) and Father (`npc_father`)** stand warmly waiting.
3. **Genuine Animated Walking & 3-Person Reunion Hug (STRICTLY ZERO T-POSE / A-POSE!):**
   - **Audit and fix `npc_mother` and `npc_father` poses first!** Never leave them with arms stretched out stiffly in T-pose/A-pose!
   - Drive real articulated animation (via Skeleton Bones OR Vertex-Skinning Shader uniforms `uWalkPhase`, `uArmLower`, `uHugBlend = 0.0 -> 1.0`, `uHeadTilt`):
     1. The hero's wings gently fold and fade into warm golden motes as the hero walks smoothly forward with real leg/arm stride toward Mother and Father.
     2. Mother and Father **step forward eagerly**, lowering their arms from rest and opening them warmly to welcome their child.
     3. All three meet in the center and execute a **real, heartfelt embracing hug animation**: Mother and Father lean gently inward wrapping their arms warmly around the hero's shoulders/back, the hero leans in wrapping arms around them, with subtle breathing motion and warm backlit golden sunbeams!
   - **Final Shot:** Camera performs a slow, cinematic **360° golden-hour orbit** rising gently upward over the embracing family and the sunlit village as **two soft luminous feathers (Gold & Sky-Blue)** drift upward into the bright sky -> tasteful AAA Credits overlay + **`Continue Free Roam (All Powers + Judgment Unlocked)`** / **`Return to Title`**.

---

## FINAL VERIFICATION GATE (MANDATORY BEFORE REPORTING)
1. Run `npx tsc --noEmit && npm run build` — **ZERO errors**.
2. Test pressing **`F9`** end-to-end and verify EVERY single beat triggers smoothly without soft-locks:
   - Beat 1: Dragon visibly collapses and plays dying agony + breath charge animation.
   - Beat 2: Dragon fires complex multi-layer non-geometric Apocalypse Beam.
   - Beat 3: Spirit Flame transforms into posed ethereal Mother & Father blocking the beam and gifting their light.
   - Beat 4: Prompt appears -> pressing `[E]`/`[Click]` unleashes the colossal non-geometric **JUDGMENT** ultimate beam (hero lance + sky pillar + impact frame + sub-bass) disintegrating Ignis Rex!
   - Beat 5: Player freely walks behind the arena to the floating **Chronos Signet** relic with rotating astrolabe rings.
   - Beat 6: Holding `[T]` plays the full counter-clockwise sky clockwork + debris reversal + golden Rebirth Wave (`uRebirthMorph: 1.0 -> 0.0`).
   - Beat 7: Transitions to the restored Village entrance with wings -> hero walks up and performs a **genuine animated Family Hug with Mother & Father (ZERO T-pose/A-pose!)** -> Credits + Free Roam.
3. Verify `F3` maintains **60 FPS**, `< 140` draw calls, ZERO `PointLight` shadow casters, and ZERO NaN Bloom black glitches during both giant beams.
```

</details>

### M4 · Final Polish & Fluid Animation Overhaul: 15-Bone Auto-Rigged Hero, Zero-Tilt Fix, Warm Cinema Audio, Dialogue-Paced Beam Clash & Spectacular Time Rewind

<details>
<summary>Show full prompt (11,871 characters)</summary>

```text
# FINAL POLISH & FLUID ANIMATION OVERHAUL: 15-BONE AUTO-RIGGED HERO, ZERO-TILT FIX, WARM CINEMA AUDIO, DIALOGUE-PACED BEAM CLASH & SPECTACULAR TIME REWIND

Act as a **Principal Character Technical Animator, Graphics Programmer, VFX Artist, and Audio DSP Engineer**.
Fix these **5 exact remaining defects** in **EMBERBOUND: REWIND THE WORLD** with true shipped-AAA quality, strictly preserving locked **60 FPS**, `< 140` draw calls, ZERO `PointLight` shadow casters, and NaN-safe GLSL.

---

## FIX 1: HERO FLUIDITY OVERHAUL — TRUE 15-BONE `THREE.SkinnedMesh` AUTO-RIGGER & DAMPED ANIMATION ENGINE
The hero STILL looks stiff and robotic across walking, running, jumping, slashing, and charging spells. Fix the root cause properly inside `src/core/AssetManager.ts`, `src/entities/ProceduralAnimator.ts`, and `src/combat/PlayerController.ts`:

1. **Support BOTH Real Skeletal Clips AND Automatic Runtime 15-Bone Skinning:**
   - **If `hero_boy.glb` already has a `SkinnedMesh` + embedded animations (e.g., from Mixamo/Tripo Auto-Rig):** Drive it cleanly via `THREE.AnimationMixer` with `0.15s` smooth crossfades (`crossFadeTo`) and foot-speed playback scaling.
   - **If `hero_boy.glb` is a Static Unrigged Mesh (CRITICAL BREAKTHROUGH — Replace crude root-wobbling completely!):**
     - At load time, convert the normalized A-pose hero mesh (`height = 1.65m`, centered at `x = 0, z = 0`, feet at `y = 0`) into a **genuine `THREE.SkinnedMesh` bound to a real 15-Bone Hierarchical `THREE.Skeleton`**:
       - `Root` -> `Hips (y=0.88)` -> `Spine (y=1.02)` -> `Chest (y=1.22)` -> `Head (y=1.44)`
       - `Chest` -> `L_Shoulder / R_Shoulder (±0.17, 1.33)` -> `L_UpperArm / R_UpperArm (±0.23, 1.31)` -> `L_ForeArm / R_ForeArm (±0.42, 1.15)` -> `R_Hand (±0.58, 1.00)`
       - `Hips` -> `L_Thigh / R_Thigh (±0.10, 0.84)` -> `L_Shin / R_Shin (±0.10, 0.45)`
     - Compute smooth, artifact-free **4-bone soft distance-blended `skinIndex` and `skinWeight` vertex attributes** (normalized to sum `1.0`, separating left/right limbs cleanly by `x` sign and torso radius so legs NEVER stick together and arms NEVER pull chest vertices).
     - Attach `weaponPivot` directly as a child of the **`R_Hand` bone** so weapons follow natural shoulder -> elbow -> wrist arcs automatically!

2. **Fluid Critically Damped Pose Solver (Anticipation -> Action -> Follow-Through):**
   - **NEVER snap bone rotations directly.** Smoothly blend EVERY bone's Euler rotation and hip Y offset every frame using frame-rate-independent exponential damping (`THREE.MathUtils.damp(curr, target, lambda, dt)` with `lambda = 12–22`).
   - Author expressive, organic multi-joint animation curves for every state:
     - **Idle:** Subtle weight shift across hips, gentle chest breathing rise/fall, relaxed slightly bent elbows, natural head micro-turn.
     - **Walk (`peacefulUnarmedMode` & slow move):** Natural pelvic counter-twist against chest, smooth heel-to-toe knee flexion on swing phase, relaxed opposite arm swing.
     - **Run:** Athletic `12°` torso forward lean, dynamic hip drop on footplant, high thigh lift + sharp knee fold on recovery, bent elbows pumping vigorously (`75°`), smooth banking into turns.
     - **3-Stage Jump (`Space`):** Crisp `70ms` anticipation knee bend -> explosive upward stretch with lead knee driven high and arms sweeping upward -> smooth airborne apex/fall pose with legs slightly staggered -> soft cushioned knee-bend absorption on landing!
     - **Quickstep Dodge (`Shift`):** Deep athletic hip drop (`-0.26m`), crisp shoulder tuck leaning into dodge direction, smooth spring recovery.
     - **3-Hit Sword/Club Combo (`Left-Click`):** Real full-body kinetic chain—hips and spine coil back on windup, snap violently through the arc on active frames with shoulder + elbow extension, and decelerate naturally on follow-through (no stiff arm-only twitching!).
     - **Hold-to-Charge Spell Ritual (`Hold [1]` / `[3]`):** Grounded wide battle stance, spine arched slightly back, left hand bracing forward while right arm raises smoothly higher as `chargeProgress` climbs from `0 -> 1`, releasing with an explosive forward thrust of torso and arm!
     - **Flight & Family Hug:** Graceful arched aerial pose with legs gently trailing during flight; in Outro Beat 7, completely zero combat stance so both arms rest naturally on walk and **genuinely lift and wrap warmly around Mother & Father during the hug**.
   - Apply the same smooth skeletal/skinning polish to `npc_mother` and `npc_father` so their arms drop naturally out of A-pose and wrap authentically during the Beat 7 embrace.

---

## FIX 2: KILL THE "TILTED CHARACTER" BUG AT SCENE START & ENDING TRANSITIONS
Right now, the hero spawns or enters the ending scene visibly tilted/slanted sideways or forward! Diagnose and eliminate ALL root causes permanently:
1. **Audit Every `lookAt()` & Rotation Assignment:** NEVER call `heroMesh.lookAt(target3D)` where `target3D.y !== hero.y` (that tilts the character's X/Z pitch & roll!). Always compute flat horizontal yaw (`Math.atan2(dx, dz)`) and apply ONLY `rotation.y = yaw` to the character root.
2. **Strict Transform & Lean Reset Helper (`hero.resetOrientation(yaw)`):**
   - Call `resetOrientation()` immediately on: Title -> New Game, Act 0 start, Act 1 wake-up, every `F5–F9` warp, exiting Seraphic Flight, and entering Outro Beat 5 & Beat 7!
   - Explicitly zero out: `root.rotation.set(0, yaw, 0)`, `mesh.rotation.set(0, 0, 0)`, `flightPitch = 0`, `flightRoll = 0`, `turnBankAngle = 0`, `knockbackTilt = 0`, and reset camera roll to `0`.
   - Confirm the hero stands **100% upright and vertically plumb (`0°` pitch, `0°` roll)** at every scene start and throughout the Ending Village walk and hug!

---

## FIX 3: ELIMINATE ALL SHRILL / HIGH-PITCHED SOUND EFFECTS (`src/audio/AudioEngine.ts`)
The user hates shrill, piercing, high-pitched sound effects. Perform a strict frequency sanitization pass across the entire `AudioEngine.ts`:
1. **Master De-Harshing Filter Chain:** Route ALL procedural SFX and synth buses through a dedicated **warm low-pass smoothing filter (`BiquadFilterNode`, `type = 'lowpass'`, `frequency = 1800Hz`, `Q = 0.7`)** before the reverb and master compressor so NO piercing high-frequency ear-fatigue spikes can EVER escape!
2. **Delete All High-Pitched Oscillators & Pings:**
   - Remove every oscillator/chime/bell/beep above **`900Hz`** (no sharp metal screeches, no high crystalline chimes, no piercing parry-warning pings, no shrill spell-charge whines, no high UI clicks).
   - **Replace with Deep, Warm, Cinematic Cinema-Grade Sound Design:**
     - *Parry Warning Cue:* Replace high ping with a **short, focused low-mid breath/blade tension pulse** (`300Hz–750Hz` filtered noise swell, `110ms`, warm and unmistakable without being shrill).
     - *Perfect Parry Clash:* Warm heavy anvil/steel thud (`140Hz–950Hz` resonant metallic body + `55Hz` punch)—authoritative and weighty, ZERO ear-piercing ringing!
     - *Spell Charge & Time Rewind:* Deep resonant cello/brass low-mid swell (`65Hz–420Hz`), warm wooden grandfather-clock low resonant ticks (`240Hz` band-passed thump, NOT high ticking!), and lush warm low-pass choir pads (`< 1100Hz`).
     - *UI & Prompts:* Soft muted leather/stone low thud (`180Hz`), never bright digital beeps.
3. Keep optional `public/audio/*.mp3` auto-loading intact (passing `.mp3` files cleanly without choking their natural mix).

---

## FIX 4: LONGER, DIALOGUE-PACED DRAGON BEAM VS. PARENTS' SHIELD CLASH (OUTRO BEAT 3)
Right now, the dragon beam clashing against the parents' shield ends too quickly before the emotional dialogue finishes:
1. **Sync Beat 3 Duration to Full Subtitle Completion (`StoryDirector.ts`):**
   - Do NOT shatter the parents' shield on a rushed short timer!
   - Choreograph Beat 3 as a gripping **`8.0–9.5 second` dialogue-paced climax** where Ignis Rex's roaring crimson beam continuously hammers against Mother & Father's glowing golden-blue barrier dome while **every emotional subtitle line displays cleanly with full reading time**:
     - *Line 1 (`0.5s – 3.2s`):* **"Hold on, my child... we won't let the fire reach you!"** (Barrier flares brightly, crimson & gold sparks erupt violently, camera holds dramatic side-profile clash).
     - *Line 2 (`3.5s – 6.2s`):* **"No matter how dark the world grows... our light is always inside you."** (Glowing cracks spread slowly across the barrier dome; camera slowly pushes closer to Mother & Father embracing inside the light).
     - *Line 3 (`6.5s – 8.8s`):* **"Take everything we have left—and end this!"** (Final surge of golden-blue wind; ONLY AFTER Line 3 completes cleanly does the barrier burst into swirling golden-blue light streams flowing into the hero to unlock **JUDGMENT**!).

---

## FIX 5: SPECTACULAR PRODUCTION-GRADE `HOLD [T]` TIME REWIND VFX (OUTRO BEAT 6)
Right now, holding `T` just displays plain blue spinning circles. **COMPLETELY DELETE** the plain spinning blue circles and build a jaw-dropping, cinematic **Temporal Reversal Spectacle**:

1. **Giant Astronomical Clockwork Sky Projection (Custom High-Res Baked `CanvasTexture` + GLSL Shader):**
   - Bake a crisp, intricate `1024x1024` **Golden-Cyan Celestial Astrolabe & Roman Numeral Clock Dial texture** (fine tick marks, ornate sun/moon astrolabe arcs, crisp filigree hands—NOT plain geometric rings!).
   - Project this massive translucent golden-cyan clockwork astrolabe (`80m` wide) across the sky above the hero with **separately animated Hour & Minute hands spinning rapidly COUNTER-CLOCKWISE** as `rewindProgress` climbs `0.0 -> 1.0`, accented by soft golden volumetric light shafts streaming downward!
2. **Physical 3D World Reversal Around the Player:**
   - **Reverse-Gravity Debris & Ash Vortex:** Spawn `120+` pooled glowing volcanic rock fragments, shattered stone shards, and golden-cyan light ribbons that visibly **lift off the ground and accelerate BACKWARD along curved arcs** into the sky and broken pillars!
   - **Time-Lapse Sky & Lighting Scrub:** Continuously drive the Physical Sky Dome, Sun position, Fog color, and `uRebirthMorph` directly from `rewindProgress (0.0 -> 1.0)`: visibly scrub the sun **backward across the sky** as blood-red storm clouds peel away into twilight purple -> warm rose dawn -> blinding golden morning!
3. **Full-Screen Temporal Post-Processing (`UberPostShader`):**
   - Drive concentric golden-cyan **Temporal Shockwave Ripples**, subtle prismatic chromatic edge-split, radial inward time-streaks, smooth accelerating camera orbit pulling wider to show the entire valley transforming, and a warm swelling low-passed orchestral choir crescendo -> culminating at `100%` in a radiant golden sunrise transition straight into Beat 7!

---

## VERIFICATION CHECKLIST (RUN BEFORE REPORTING)
1. Run `npx tsc --noEmit && npm run build` — **ZERO TypeScript or shader errors**.
2. Verify **Hero Fluidity:** Confirm the hero uses real 15-bone `SkinnedMesh` articulation (or embedded skeleton) with smooth damped bending on hips, knees, spine, shoulders, elbows, and weapon hand across Idle, Walk, Run, 3-Stage Jump, Quickstep, 3-Hit Combo, Hold-to-Charge Spell, and Family Hug.
3. Verify **Zero Tilt Bug:** Confirm hero starts 100% vertically upright (`pitch = 0, roll = 0`) at New Game, all `F5–F9` warps, and throughout Outro Beat 5 & Beat 7.
4. Verify **Audio Warmth:** Confirm ZERO shrill/high-pitched beeps or piercing chimes remain anywhere.
5. Verify **`F9` Full Outro:** Beam vs. Parents' Shield holds long enough (`~8.5s`) for all 3 subtitle lines to finish cleanly -> Judgment -> Peaceful Unarmed Walk -> `Hold [T]` showcases the massive counter-clockwise Astronomical Astrolabe sky, reverse-gravity debris, and live sunset-to-sunrise timelapse -> Upright unarmed walk into the animated 3-person Family Hug!
6. Confirm `F3` maintains **60 FPS** and `< 140` draw calls.
```

</details>

### M5 · AAA World Dressing & Final Setpiece Overhaul (Memorable Finale, Detailed Surfaces & Fix Opening Potted Plants)

<details>
<summary>Show full prompt (9,453 characters)</summary>

```text
# AAA WORLD DRESSING & FINAL SETPIECE OVERHAUL (MEMORABLE FINALE, DETAILED SURFACES & FIX OPENING POTTED PLANTS)

Act as a **Principal Environment Artist & World Builder** (visual benchmark: *Elden Ring*, *Final Fantasy XVI*, *Ghost of Tsushima*).

**STRICT SAFETY BOUNDARY (PLAYTEST TOMORROW — DO NOT BREAK WORKING SYSTEMS):**
- **DO NOT** alter combat mechanics, boss AI, hero 15-bone animation, flight physics, audio engine, or cutscene timing/dialogue.
- **FOCUS 100% ON VISUAL WORLD-BUILDING:** Transform empty, flat, bare-textured areas—**especially the Final Zone (Zone 4 Citadel), the Chrono Relic Sanctuary, and the Ending Restored Village**—into dense, handcrafted, breathtaking AAA environments, and fix the geometric sphere potted plants in Act 0.
- **60 FPS HARD LOCK:** Batch ALL new props, rubble, arches, banners, lanterns, wildflowers, and floating rocks via `InstancedMesh` (`matrixAutoUpdate = false` on static props) or `BufferGeometryUtils.mergeGeometries`. Keep Draw Calls **`< 140`**, ZERO `PointLight` shadow casters, and strictly NaN-safe GLSL.

---

## PART 1: FIX THE OPENING POTTED PLANTS (`Act 0` — ZERO SPHERES!)
Search the entire codebase (`WorldBuilder.ts`, `StoryDirector.ts`, `AssetManager.ts`) for ANY potted plants / indoor planters / village flower pots built using `SphereGeometry` or `IcosahedronGeometry` balls:
1. **DELETE all sphere/ball foliage on potted plants completely!**
2. Rebuild them as crisp, non-geometric **Sculpted Botanical Planters**:
   - **Pot:** Sculpted terracotta or carved stone vessel using `LatheGeometry` (flared lip, subtle beveled rim, dark rich soil disc inside—NOT a plain cylinder).
   - **Foliage:** 3–5 slender curved stems (`TubeGeometry` or tapered curved cards) topped with **layered, outward-arching Alpha-Cutout Leaf/Fern/Blossom Cards** using baked crisp high-res leaf textures (`alphaTest = 0.4`, double-sided, subtle warm sunlit color variation from deep emerald base to warm sunlit leaf tips, gentle sway in breeze). Zero spheres, zero lumpy balls!

---

## PART 2: OVERHAUL THE FINAL ARENA & CHRONO RELIC SANCTUARY (ZONE 4 — KILL THE FLAT EMPTY FLOOR!)
Right now, the final Zone 4 arena and post-boss walk look like an empty flat plane with a plain texture and 2–3 objects. Transform Zone 4 into an **unforgettable, monumental Ruined Gothic Sky-Cathedral**:

1. **Multi-Layered Architectural Floor (NEVER a Plain Flat Disc!):**
   - Build a sculpted, multi-tiered **Cathedral Colosseum Floor** with crisp PBR Normal + Roughness detail:
     - **Central Carved Sanctuary Medallion:** Raised slightly (`+0.08m`) with intricate concentric dark-stone slab rings, weathered runic gold-bronze inlay bands, and cracked masonry seams (using crisp baked cobblestone/flagstone normal + roughness maps so oblique light catches every stone edge!).
     - **Outer Stepped Curbing & Broken Edges:** Stepped circular stone border blocks, jagged broken cliff overhang slabs along the perimeter, and **clustered piles of shattered stone rubble, cracked tile slabs, and fallen pillar drums** (`InstancedMesh`) breaking up the floor silhouette organically.
     - **Glowing Volcanic Floor Fissures:** Subtle recessed magma cracks glowing faintly along broken floor lines (emissive dark orange veins with rising ember motes) without interfering with flat walkable collision.
2. **Monumental Cathedral Framing & Living Sky Abyss:**
   - Ring the outer edge of the colosseum with **shattered towering Gothic arches, broken flying buttresses, eroded `env_knight_statue`s, and 8–10 ornate iron Gothic fire braziers** burning with layered billboard `texNoiseErode` flames + rising `texWispySmoke` wisps + warm non-shadow glow accents.
   - Hang **tattered dark-crimson & gold cathedral banners** from the surviving arches, rippling dramatically in the storm wind via GPU vertex shader.
   - **Epic Sky Vista Backdrop:** Surround the distant sky abyss (`65m–160m` out) with a dramatic ring of **drifting volcanic monoliths (`env_floating_rock`), shattered distant cathedral spires, swirling storm cloud decks below, and distant magma waterfalls/ash storms** so every camera angle looks vast and apocalyptic!
3. **Handcrafted Chrono Relic Sanctuary (Beat 5 Walk Behind the Arena):**
   - Do NOT leave the Chronos Signet sitting on bare flat ground! Build a **Ruined Celestial Apse / Sanctuary Alcove** behind Ignis Rex's fallen throne:
     - 3 wide cracked stone steps leading up to a raised carved circular dais, framed by **two broken fluted temple columns and a shattered Gothic rose-arch** behind it.
     - Scattered glowing golden-blue dust motes, worn floor rune mosaic, fallen masonry fragments flanking the steps, and a soft **volumetric shaft of golden-cyan light** piercing down from the parted storm clouds directly onto the floating Chronos Signet!

---

## PART 3: MAKE THE ENDING RESTORED VILLAGE TRULY UNFORGETTABLE (BEAT 7 FINALE SHOWCASE)
The final scene is the last impression players and judges will remember forever. Keep the central **`14m` landing & reunion walking corridor completely collision-free**, while transforming the entire Village of Home into a **lush, warm, richly layered storybook masterpiece**:

1. **Rich Foreground & Midground Framing Along the Reunion Path:**
   - **Carved Cobblestone Lane:** Border the central walkway with low mossy curb stones, rustic timber fences, weathered stone low-walls draped with blooming ivy, and **warm wrought-iron / stone path lanterns** spaced naturally along both sides.
   - **Blooming Floral Archway & Village Life Details:** Place a picturesque **wooden/stone village entrance archway draped in golden-white blooming vines** framing the opening shot (high & wide enough—`10m` tall × `14m` wide—so the hero glides cleanly underneath with ZERO collision!), flanked by cozy village props: rustic wooden handcarts, stacked firewood under eaves, flower-filled stone planters (using the new non-sphere botanical foliage!), wooden benches, and stepping stones.
   - **Cozy Living Cottages:** Ensure cottages framing the left and right sides feature **warm glowing amber windows**, gentle curling **chimney smoke wisps**, lush flowerbeds hugging their stone foundations (grounded contact shadows so nothing floats), and towering sunlit oak trees arching gracefully overhead.
2. **Dense Sunlit Meadow & Panoramic Ending Vista:**
   - Blanket the surrounding slopes and garden edges with **multi-tiered wind-swaying sunlit grass and colorful wildflower clusters** (warm golden marigolds, soft sky-blue blossoms, white daisies—using high-density `InstancedMesh` alpha-cards, zero spheres).
   - **Memorable Horizon Backdrop:** Frame the valley behind Mother & Father with layered golden-lit alpine mountain ridges, warm atmospheric haze, shimmering distant river glint, **angled golden-hour volumetric sunbeams (God-Rays)** piercing through the oak leaves right onto the embracing family, and hundreds of softly backlit **drifting blossom petals & golden pollen motes** floating across the 44° portrait-lens camera!

---

## PART 4: LAYERED WORLD DRESSING PASS ACROSS ZONES 1, 2 & 3 (ELIMINATE EMPTY GAPS)
Apply fast, high-impact `InstancedMesh` dressing along the roads and arenas of Zones 1–3 so EVERY zone feels rich, grounded, and cohesive (zero bare terrain stretches):
- **Roadside Framing Everywhere:** Place weathered mile-markers, rustic lantern posts, low broken stone walls, and boulder clusters along the bends of the cobblestone road connecting Zones 0 -> 1 -> 2 -> 3 so the player feels guided through a real crafted world.
- **Zone 1 (Frostfang Valley):** Add snow-dusted boulder clusters and frozen driftwood along the riverbanks, weathered stone cairns near the bridge approaches, clusters of jagged translucent cyan frost crystals jutting from rocks around Frostfang's arena, and subtle ground snow-drift banks.
- **Zone 2 (Cursed Ancient Forest):** Add dense fern clusters & mossy fallen logs around tree roots, crumbling temple column fragments & carved ruin stones lining the approach to Astral Mantis, soft glowing emerald/violet forest flora tufts, and angled forest sunbeams.
- **Zone 3 (Sky-Shattered Spire):** Add jagged dark basalt rock spires framing the cliff climb, cracked volcanic rubble piles, tattered warning banners fluttering in volcanic updrafts, and glowing ember vents along the rocky path leading up to Ashen Phoenix's summit.

---

## VERIFICATION CHECKLIST (MUST PASS BEFORE REPORTING)
1. Run `npx tsc --noEmit && npm run build` — **ZERO TypeScript errors, ZERO shader warnings**.
2. Verify **Act 0 Opening:** Check potted plants—confirm **ZERO geometric spheres/balls** remain; they now show sculpted pots with crisp layered alpha-card leaves.
3. Verify **`F8` (Zone 4 Citadel) & `F9` (Full Outro):**
   - Zone 4 floor is rich, multi-tiered, cracked/inlaid masonry ringed by Gothic arches, statues, braziers, fluttering banners, rubble, and floating sky monoliths (NOT an empty flat disc!).
   - Beat 5 Chrono Relic rests in a dramatic ruined celestial sanctuary alcove with steps, broken arches, and sky light shaft.
   - Beat 7 Restored Village looks genuinely lush, warm, richly dressed, and cinematic—with ZERO obstacle collisions on the central landing/walking path.
4. Confirm `F3` Perf Overlay remains **locked 60 FPS**, Draw Calls **`< 140`**, ZERO `PointLight` shadow casters, and zero regressions to combat, hero animations, or audio. Report every visual setpiece upgraded.
```

</details>


---

## 3. Corrective prompts from playtesting (verbatim, with outcomes)

Short prompts sent while playtesting. The original Thai is kept, typos included, as evidence of real use. The English summary and the fix are added for reviewers.

| Time (17 Dec) | Prompt (verbatim) | Meaning | Root cause → fix |
|---|---|---|---|
| 22:46* | เสียงพาร์ก พ่อแม่ตอน โดนมังกรยยิงหายไป และลำแสงสุดท้ายยมันแลค อาจจให้แอฟเฟคใหญ่ และนาน กว่านี้้ และพอชนะบอสให้เอาดาบเก็บไว้เลย | The parents' voices disappear when the dragon fires, the final beam lags (make it bigger and longer), and the hero should sheathe the sword after the boss | Restored the parents' voice lines, removed what made the Judgment beam lag and made it bigger, sheathed the sword after victory |
| 23:42* | ตอนนี้ทมันบัคอนิเมชั่น ตอนลุกจากเตียง … ไม่รู้ว่าต้องไปกด E คุยกับพ่อ … อนิเมชั่นพ่อถือดาบก็บัค | The get-out-of-bed animation is broken, players don't know to press E to talk to Father, and Father's sword animation glitches | Turned off rig smoothing during cutscene poses, fixed the Act 0 marker and objective that were invisible (wrong CSS opacity), added a prompt mirror and a Father call-out |
| 23:57* | อนิเมชั่นตอนบินยังไม่มีเลย … ปีกก็ไม่ติดกับตัว … ไม่มีอนิเมชั่นตีกลางอากาศ … ลบเอฟเฟค Dash สีขาวออก | Flight has no animation, the wings aren't attached, there is no air attack, and the white dash effect should go | Real hover and cruise flight poses, wings attached to the chest bone, a layered air-attack animation, white dash effect removed |
| 00:08 | ตอนนี้เอฟเฟคน้ำแข็งมันบัค ไม่หาย ตอนติดตัวบอส … ดูเป็นแค่เรขาคณิต | The ice effect never disappears on bosses and looks like plain geometry | Boss update loops skipped the base-class freeze logic → added a shared `tickFreeze()`; built a new crystal-shard ice prison shader (`IcePrison.ts`) |
| 00:10 | บางทีเอฟเฟคดาบมันชอบค้าง (+ screenshot) | Sword slash lines sometimes stay stuck on screen | When Dimension Cleave timed out, the code cleared the 3D lasers but not the slice lines drawn on screen → both now clear on timeout and on mode change |
| 00:21 | อยากได้เสียงพ่อด้วยได้ไหม | Can Father's wake-up line be voiced? | Checked the audio manifest: no recording exists → asked the team for the file instead of faking one |
| 00:26 | สกิลน้ำแข็ง … ลากเมาส์ได้ไหม ตอนนี้บังคับเป้าข้างหน้าตัวละคร | Can the ice spell be aimed with the mouse? It currently always targets straight ahead | Added `computeIceAim()`: ray from the camera crosshair to the terrain, clamped to 4–22 m; the targeting sigil follows the aim point |
| 00:33 | ตอนเสียงตึงเอาออกได้ไหม … ตอนเลเวลเพิ่มหรือชนะมอน | Remove the "thud" sound on level-up and on monster kills | Removed `ui_rank_up` on level-up and `ui_confirm` on loot pickup |
| 00:46 | เอาเพลงเศร้าตอนเดินไปเอารีลิค … บอสสุดท้ายปล่อยลำแสงพร้อมเรขาคณิตสีแดง | Play sad music on the walk to the relic, and fix the final boss's red-geometry beam | Ash-of-Home theme plays during the relic walk; Ignis lightning moved from raw cylinders to ground sigils, shader flame pillars and particles; the raw breath cone is hidden |
| 00:48 | แก้ฉากจบ … ขึ้นเครดิตหลังกอดกัน … ปุ่มสองปุ่มบัค … ชื่อคนทำดูจาก log ของ git | Fix the ending: roll credits after the hug, fix the two clipped buttons, take names from the git log | Film-style credits roll inside the letterbox (roles summarised from `git log`), then a final card with the buttons centred and no longer clipped |
| 01:14 | ITCH.IO DEPLOYMENT & SUBMISSION PREP (ZERO GAMEPLAY CHANGES) | Audit the project for itch.io deployment | Audit only, nothing needed changing: relative base path and asset paths, exact file-name case for case-sensitive hosting, `.gitignore`, file sizes, build |

\* These three prompts were sent on **16 Dec** at the times shown.

---

## 4. Lessons learned

- **The safety boundary matters more than the deliverables.** Without "do NOT alter X", agents tend to refactor systems that already work.
- **Ask for the root cause, not a patch.** For example, the ice bug was one shared missing call across four boss classes. That fix was found because the prompt described the symptom and let the agent trace it.
- **Screenshots plus one sentence** beat long descriptions for visual bugs, and they are cheaper.
- **Never invent assets.** When a voice line didn't exist, the right move was to say so, not to synthesise a fake.
