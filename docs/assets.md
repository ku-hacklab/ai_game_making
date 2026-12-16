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

[PR #1](https://github.com/ku-hacklab/ai_game_making/pull/1) · 16 ธ.ค. 2026 · ตรวจ header และอ่านจำนวนสามเหลี่ยมจาก mesh primitives ทั้ง 8 ไฟล์ ไม่มี animation clip ใน GLB ชุดนี้

ก่อนนำเข้า M2 ให้ลดจำนวนสามเหลี่ยมของพ่อ แม่ ตู้ และกระบองเริ่มต้นตามงบในแผน ตรวจแกน ขนาด และวัสดุในเกมด้วย ไฟล์ต้นฉบับรวมประมาณ 151 MB และ Vite คัดลอกไปยัง dist ทุกครั้ง แม้ฉาก M1 จะใช้รูปทรงจาก three.js ทั้งหมด
