# Game Design — EMBERBOUND: REWIND THE WORLD

เอกสารออกแบบเกม (สรุปจาก spec ฉบับเต็มของทีม) ใช้เป็นแหล่งอ้างอิงเดียวสำหรับ AI agent และคนในทีม
ธีมและเนื้อเรื่อง: [theme.md](theme.md) · โมเดล: [assets.md](assets.md) · กฎแข่ง: [rules-summary.md](rules-summary.md)

## 1. ภาพรวม

- แนว: 3D dark-fantasy action boss-rush บนเบราว์เซอร์ (TypeScript strict + Vite + three.js)
- ความยาวเป้าหมาย: 20–25 นาที ไม่มีปริศนา เน้นต่อสู้และบอส
- เป้าหมายประสิทธิภาพ: 60 FPS บนโน้ตบุ๊ก, draw calls < 140, ไม่สร้างออบเจ็กต์ใหม่ใน frame loop
- เสียง: ไฟล์จริง 86 ไฟล์ตาม `public/audio/audio-manifest.json` (เพลง บรรยากาศ SFX เสียงพากย์) เล่นผ่าน Web Audio ใน `src/audio/FileAudio.ts` ถ้าไฟล์ไหนโหลดไม่ได้จะใช้เสียงสังเคราะห์แทน

## 2. เรื่องย่อ (วงกลมสมบูรณ์)

1. **Act 0 หมู่บ้านยามเช้า** — ฮีโร่คุยกับแม่ ฝึกดาบกับพ่อ (คอมโบ, หลบ, parry)
2. **Cataclysm** — Ignis Rex โจมตีหมู่บ้าน ฮีโร่หลบในตู้เสื้อผ้า เห็นพ่อแม่ปกป้อง
3. **Act 1 ซากหมู่บ้าน** — ฮีโร่ตื่นพร้อมวิญญาณสองดวง (ทอง = พ่อ, ฟ้า = แม่) คอยนำทาง
4. **Act 2–3 บอส 1–3** — ได้เวทและอาวุธใหม่จากแต่ละบอส บอส 3 ปลดปีก
5. **Act 4 Ignis Rex** — ใกล้แพ้ วิญญาณกลายเป็นพ่อแม่ป้องกันลำแสง ผู้เล่นกด `T` ย้อนเวลา
6. **ฉากจบ** — โลกฟื้นกลับเป็นยามเช้า (`uRebirthMorph` 1.0 → 0.0)

## 3. ระดับขอบเขต (ทำตามลำดับ)

| ระดับ | เนื้อหา |
|---|---|
| **P0 ต้องมี** | เมนู, หมู่บ้าน, ควบคุมตัวละคร third-person, คอมโบ 3 ท่า, หลบ (i-frames), parry, บอส 1 ตัวที่เล่นจบ, HP/Stamina HUD, ชนะ/แพ้, restart, เสียง, ฉากจบ scripted rewind |
| **P1 ควรมี** | บอส 3–4 ตัว, เวท Glacial Sovereign, Lock-On, Style Rank, อาวุธ 4 ระดับ, mob 4 ชนิด, Soul-Steal `[E]` |
| **P2 ถ้ามีเวลา** | Dimension Cleave + MeshSlicer, Seraphic Flight, Phoenix Inferno, แม่น้ำ shader, free-form Time Reverse, 5 โซนเต็ม |

กฎ: จบแต่ละระดับให้เล่นได้ครบและ `npm run build` ผ่านก่อนเริ่มระดับถัดไป

## 4. ตัวละครและการควบคุม

| ปุ่ม | การทำงาน |
|---|---|
| `WASD` | เดิน (5.5 m/s) |
| `Shift` ค้าง / แตะ | วิ่ง (9.5 m/s) / หลบ (18 m/s นาน 0.26 วิ, i-frames 0.22 วิ, stamina 22) |
| `Space` | กระโดด (vY 9.5, gravity −26) |
| คลิกซ้าย / `J` | คอมโบ 3 ท่า (1.0× / 1.15× / 1.75× + hit-stop 40 ms) |
| คลิกขวา / `K` | ยกการ์ด (กัน 65%) / แตะตรงจังหวะ = Perfect Parry |
| `Tab` / `L` / คลิกกลาง | Lock-On (≤ 45 ม.) |
| `Q` | Ember Flask (ฟื้น 65% HP) |
| `E` | คุย / Soul-Steal |
| `1` `2` `3` `T` | เวทประจำตัว (ปลดล็อกตามบอส) |
| `F` | เปิด/ปิดปีก |
| `F3` | Perf overlay · `R` รีเซ็ตฉาก · `Esc` พัก |

**Input buffer** 150 ms สำหรับโจมตี หลบ parry และเวท

## 5. ระบบต่อสู้

- **Telegraph 3 สี:** ทอง = parry ได้ · แดง = ต้องหลบ · ฟ้า = ตัดได้ด้วย Dimension Cleave
- **Parry Window:** 180 ms (โหมดยาก) / 270 ms (โหมด Story) สำเร็จ = slow-mo 0.2 วิ, ไม่เสีย HP, +30 Aether, สะท้อนโปรเจกไทล์ 2.2×
- **ทรัพยากร:** HP 120 (+30 ต่อบอส), Stamina 100 (ฟื้น 34/วิ), Aether 100 (ได้จากการตีและ parry)
- **Posture:** ศัตรูมี Posture bar พังแล้วล้ม ใช้ execute ได้
- **Style Rank:** C → B → A → S → SSS ถูกตีแล้วตกหนึ่งขั้น ระดับ A ขึ้นไปได้ Parents' Grace (กันตายได้ 1 ครั้งต่อบอส ฟื้น 35%)
- **ตายแล้ว:** เกิดที่ Hearthfire Shrine หน้าอารีนาใน 1.5 วิ

### อาวุธ

| ระดับ | โมเดล | ดาเมจ |
|---|---|---|
| 0 | `wpn_0_club` | 18 |
| 1 | `wpn_1_frost_club` | 26 |
| 2 | `wpn_2_rift_blade` | 35 |
| 3 | `wpn_3_solar_greatsword` | 46 |

## 6. ศัตรูและบอส

| โซน | Mob | บอส | ปลดล็อก |
|---|---|---|---|
| 1 หุบเขาแม่น้ำน้ำแข็ง | `mob_ice_crawler` | `boss_frostfang` (HP 650) | เวท `[1]` Glacial Sovereign, `wpn_1` |
| 2 ป่าต้องคำสาป | `mob_rift_beetle` | `boss_mantis` (HP 850) | เวท `[2]` Dimension Cleave, `wpn_2` |
| 3 ยอดเขาไฟ | `mob_cinder_gargoyle` | `boss_phoenix` + `boss_phoenix_egg` (HP 1050) | ปีก `[F]`, เวท `[3]`, `wpn_3` |
| 4 ปราสาทลอยฟ้า | `mob_obsidian_knight` | `boss_ignis_rex` (HP 1600, 3 เฟส) | `[T]` ย้อนเวลา |

- **Frostfang:** เฟส 2 มีเกราะน้ำแข็ง ต้อง parry 2 ครั้งหรือล่อให้ชนเสา `env_ice_pillar`
- **Mantis:** คอมโบ 4 ท่าเป็นจังหวะ parry, เฟส 2 มีร่างโคลน, เวทน้ำแข็งเผยตัวจริง
- **Phoenix:** ตัด `env_solar_obelisk` 3 ต้นด้วยฟ้า, เฟส 2 ต้องทำลายไข่ภายใน 12 วิ
- **Ignis Rex:** เฟส 1 ภาคพื้น, เฟส 2 ต่อสู้กลางอากาศ, เฟส 3 บ้าคลั่ง แล้วฉากพ่อแม่ป้องกันลำแสง

## 7. เวท

| ปุ่ม | ชื่อ | Aether | Cooldown | ผล |
|---|---|---|---|---|
| `1` | Glacial Sovereign | 25 | 4.5 วิ | หอกน้ำแข็ง + โซนช้า 45% + แช่แข็งศัตรู |
| `2` | Dimension Cleave | 35 | 6 วิ | ลากเส้นตัดวัตถุ 3D จริง (MeshSlicer) + impact frame |
| `3` | Phoenix Inferno | 40 | 8 วิ | นกไฟกวาดพื้นที่ ติดไฟ 14/วิ นาน 6 วิ |
| `T` | Time Reverse | — | — | ย้อน buffer 8 วิ (30 Hz) |

คอมโบธาตุ: แช่แข็ง + Cleave = Dimensional Shatter (2.5×), แช่แข็ง + ไฟ = ไอน้ำระเบิด, ไฟ + Cleave = กำแพงไฟ

## 8. โลก (420 × 420 ม.)

พิกัดศูนย์กลางโซน (x, z): หมู่บ้าน (0, 140) · แม่น้ำ (−95, 35) · ป่า (−80, −85) · ยอดเขา (45, −105) · ปราสาทลอยฟ้า (65, −125, y 92)
ใช้ `getTerrainHeight(x, z)` วางทุกอย่างบนพื้น สีและแสงแต่ละโซนต่างกัน ผู้นำทางคือวิญญาณคู่ที่ฉายริบบิ้นแสงไปยังเป้าหมายถัดไป

## 9. กฎประสิทธิภาพ (ห้ามละเมิด)

1. มีไฟที่เปิดเงาได้แค่ `DirectionalLight` ดวงเดียว (shadow map 1024–2048, snap ตาม texel) ห้าม `PointLight` ที่ `castShadow`
2. Post-processing: half-res bloom + uber shader พาสเดียว ป้องกัน NaN ใน GLSL ด้วย `max(x, 0.0001)`
3. อบ noise/normal texture ตอนเริ่มเกม ห้ามลูป FBM ใน fragment shader
4. ใช้ `InstancedMesh` สำหรับต้นไม้และฉาก เปิด AI เฉพาะโซนปัจจุบันและโซนติดกัน (< 110 ม.)
5. ห้าม `new Vector3/Matrix4/Quaternion` ใน frame loop ใช้ตัวแปร scratch และ object pool
6. DRS ปรับ DPR 1.25 → 1.0 → 0.85 → 0.75 ตาม FPS (ต่ำกว่า 50 ลด, สูงกว่า 58 นาน 3 วิ เพิ่ม)

## 10. สถานะโมเดล (`public/models/`)

มีครบ 29 ไฟล์: ฮีโร่ 1, NPC 2, ตู้ 1, อาวุธ 4, บอส 5, mob 4, ฉาก 12
(`env_village_house`, `env_village_well`, `env_hearthfire_shrine`, `env_tree_oak`, `env_tree_cursed`, `env_gothic_bridge`, `env_ice_pillar`, `env_ruin_arch`, `env_forest_boulder`, `env_watchtower`, `env_solar_obelisk`, `env_knight_statue`)

ยังไม่มีไฟล์ (spec กล่าวถึง): `env_tree_snow_pine`, `env_tree_deadwood`, `env_citadel_gate`, `env_floating_rock` ใช้ของที่มีแทนหรือสร้างจากรูปทรงพื้นฐานไปก่อน
โมเดลจาก Tripo เป็นแบบนิ่ง ให้ normalize ขนาด/จุดหมุน (`min.y = 0`, หันหน้า +Z) และทำแอนิเมชันด้วยโค้ด

## 11. ลำดับการสร้าง

1. **เฟส 1:** Engine, โหลดโมเดล, ควบคุม + กล้อง, คอมโบ/หลบ/parry, HUD, เมนู, Act 0–1
2. **เฟส 2:** โลกและโซน, mob, แสงตามโซน, shrine/respawn
3. **เฟส 3:** บอส 1–3, เวท, อาวุธ, ปีก
4. **เฟส 4:** Ignis Rex, ฉากพ่อแม่, Time Reverse, เสียงเต็ม, ขัดเกลาและ audit ประสิทธิภาพ

หลังจบแต่ละเฟส: `npm run build` ต้องผ่าน, อัปเดต [dev-log.md](dev-log.md) และบันทึก AI log ใน `ai-logs/`
