# Assets (Tripo)

[แผนและลำดับงาน](planning/ASSET-PLAN.md) · เก็บไฟล์ GLB ใน `public/models/` · ตั้ง Privacy เป็น Private ก่อน Generate · ~3,200 เครดิตทั้งทีม · สไตล์เดียวกันทั้งหมด

บันทึก prompt และเครดิตจริงจากผู้สร้าง หากยังไม่มีข้อมูลให้ใส่ pending

| Asset | Prompt | Credits | ไฟล์ |
|---|---|---|---|
| Hero · 14,065 tris | pending | pending | `hero_boy.glb` |
| Father · 1,256,046 tris | pending | pending | `npc_father.glb` |
| Mother · 1,244,678 tris | pending | pending | `npc_mother.glb` |
| Wardrobe · 549,074 tris | pending | pending | `prop_wardrobe.glb` |
| Club · 5,972 tris | pending | pending | `wpn_0_club.glb` |
| Frost club · 6,032 tris | pending | pending | `wpn_1_frost_club.glb` |
| Rift blade · 5,942 tris | pending | pending | `wpn_2_rift_blade.glb` |
| Solar greatsword · 6,048 tris | pending | pending | `wpn_3_solar_greatsword.glb` |
| Frostfang · 11,974 tris | pending | pending | `boss_frostfang.glb` |
| Mantis · 11,642 tris | pending | pending | `boss_mantis.glb` |
| Phoenix · 11,760 tris | pending | pending | `boss_phoenix.glb` |
| Phoenix egg · 11,866 tris | pending | pending | `boss_phoenix_egg.glb` |
| Ignis Rex · 11,694 tris | pending | pending | `boss_ignis_rex.glb` |
| Hearthfire Shrine · 4,908 tris | pending | pending | `env_hearthfire_shrine.glb` |
| Village House · 4,894 tris | pending | pending | `env_village_house.glb` |
| Cinder Gargoyle · 11,892 tris | pending | pending | `mob_cinder_gargoyle.glb` |
| Ice Crawler · 11,668 tris | pending | pending | `mob_ice_crawler.glb` |
| Obsidian Knight · 9,588 tris | pending | pending | `mob_obsidian_knight.glb` |
| Rift Beetle · 11,946 tris | pending | pending | `mob_rift_beetle.glb` |

[PR #1](https://github.com/ku-hacklab/ai_game_making/pull/1) · 16 ธ.ค. 2026 · ตรวจ header และอ่านจำนวนสามเหลี่ยมจาก mesh primitives ทั้ง 8 ไฟล์ ไม่มี animation clip ใน GLB ชุดนี้

ก่อนนำเข้า M2 ให้ลดจำนวนสามเหลี่ยมของพ่อ แม่ ตู้ และกระบองเริ่มต้นตามงบในแผน ตรวจแกน ขนาด และวัสดุในเกมด้วย ไฟล์ต้นฉบับรวมประมาณ 151 MB และ Vite คัดลอกไปยัง dist ทุกครั้ง แม้ฉาก M1 จะโหลดเฉพาะตัวเอกและกระบอง

ไฟล์บอสและไข่ 4 ไฟล์เพิ่มใน `1eeefd2` รวมเป็น 12 GLB ตัวบอสยังไม่ทำงานใน M1

M1 ใช้ `hero_boy` และ `wpn_0_club` ผ่าน `src/game/HeroRig.ts` ไฟล์ทั้งคู่มีค่าที่ไม่ใช่ตัวเลขใน attribute TANGENT จึงตัด attribute นี้เฉพาะในหน่วยความจำเพื่อให้ three.js คำนวณจาก UV โครงกระดูกและน้ำหนักของตัวละครผูกตามสัดส่วนของไฟล์ชุดแรก หากเปลี่ยนโมเดลให้ตรวจท่าพัก จุดจับ และการเหวี่ยงอีกครั้ง

ชุด `48a6670` เพิ่มอีก 7 ไฟล์ รวม 19 GLB (218.7 MB) ตรวจขนาดและจำนวนสามเหลี่ยมแล้ว โมเดลฉากและบอสชุดนี้ยังไม่โหลดในสนามฝึก
