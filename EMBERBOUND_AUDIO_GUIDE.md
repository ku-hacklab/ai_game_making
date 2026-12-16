# EMBERBOUND — Audio Guide (สำหรับ AI และทีมที่เขียนโค้ด)

อัปเดต 16 ธ.ค. 2026 · ไฟล์เสียงครบ 86 ไฟล์ · **ต่อเข้าเกมแล้ว** (`src/audio/FileAudio.ts` + `AudioEngine.ts`)

## 1. สรุปสำหรับ AI ที่เพิ่งมาอ่าน

- **งานของคุณ:** เขียน `src/audio/AudioEngine.ts` ให้เล่นไฟล์ใน `public/audio/` ตาม `public/audio/audio-manifest.json` แล้วต่อเข้ากับระบบเกม
- **ทำเฉพาะเสียงของ milestone ที่กำลังทำ** ดูช่อง Milestone ในแต่ละตาราง และหัวข้อ 10
- **ไม่ต้องสร้างหรือแก้ไฟล์เสียง** ทุกไฟล์ตัด ปรับความดัง และทำจุดวนเสร็จแล้ว
- **ไม่ต้องพิมพ์รายชื่อไฟล์ใหม่ในโค้ด** ให้อ่านจาก manifest ซึ่งมีข้อมูลชุดเดียวกับตารางในไฟล์นี้
- เอกสารเก่าที่เขียนว่าเสียงสังเคราะห์สดทั้งหมด (`PRD.md`, `ASSET-PLAN.md`, `dev-log.md`) **ถูกแทนด้วยไฟล์นี้**

| ชนิด | จำนวน | โฟลเดอร์ | สถานะ |
|---|---|---|---|
| เพลง | 14 | `public/audio/music/` | เสร็จ |
| บรรยากาศ | 9 | `public/audio/amb/` | เสร็จ |
| SFX | 42 | `public/audio/sfx/` | เสร็จ |
| เสียงพูด | 21 | `public/audio/voice/` | เสร็จ |
| `AudioEngine.ts` + `FileAudio.ts` | – | `src/audio/` | เสร็จ (synth เป็น fallback) |

## 2. กติกาที่ห้ามพลาด

1. ใช้ **Web Audio API** ล้วน ไม่ต้องเพิ่ม library
2. สร้างหรือ resume `AudioContext` หลังคลิกแรกที่หน้า Title เท่านั้น
3. สร้าง URL จาก `import.meta.env.BASE_URL + 'audio/' + track.file` ห้ามขึ้นต้นด้วย `/` เพราะเกมรันใน iframe ของ itch.io
4. ไฟล์หายหรือโหลดไม่ได้ ให้ `console.warn` ครั้งเดียวแล้วเล่นเกมต่อ ห้าม throw
5. เพลงและบรรยากาศต้องวนด้วย `loopStart` และ `loopEnd` จาก manifest ห้ามใช้แค่ `loop = true` และห้าม crossfade ตรงจุดวน
6. ห้าม normalize หรือปรับความดังรายไฟล์ ปรับได้ที่ bus เท่านั้น
7. นามสกุลไฟล์มีทั้ง `.mp3` และ `.wav` ให้ใช้ตาม manifest ห้ามเดา
8. ไฟล์ต้นฉบับย้ายไป `assets-src/audio/music_original/` แล้ว ไม่ถูก ship และห้ามโหลดตอนรัน

## 3. รูปแบบ manifest

```json
{ "id": "m06", "bus": "music", "file": "music/m06_maw_of_winter.mp3", "milestone": "M2",
  "duration": 47.0, "loop": true, "loopStart": 16.222, "loopEnd": 46.698, "when": "..." }
```

| ช่อง | ความหมาย |
|---|---|
| `bus` | `music`, `ambience`, `sfx`, `voice` |
| `loopStart`, `loopEnd` | วินาที มีเฉพาะเสียงที่วน |
| `syncAt` | เฉพาะ SFX: วินาทีในไฟล์ที่จังหวะหนักเกิดขึ้น |
| `textEn`, `textTh`, `speaker` | เฉพาะเสียงพูด: บท ซับไทย และคนพูด |

**ใช้ `syncAt` ยังไง:** ถ้ารู้เวลากระแทกล่วงหน้า ให้เริ่มเสียงก่อนกระแทก `syncAt` วินาที ถ้ารู้ตอนโดนแล้ว เช่น `hit_1` ให้เล่นด้วย `source.start(0, syncAt)` เสียงกระแทกจะดังทันที

## 4. เพลง

เริ่มเล่นจากวินาทีที่ 0 พอถึง `loopEnd` จะกระโดดกลับ `loopStart` ท่อนเปิดจึงเล่นครั้งเดียว เพลงที่ไม่มีค่า loop เล่นครั้งเดียวจบ

| id | ไฟล์ | ใช้เมื่อ | Milestone | ยาว (วิ) | loopStart | loopEnd |
|---|---|---|---|---|---|---|
| `m01` | `m01_embers_of_the_fallen.mp3` | Title, Pause, Settings, AI Pipeline Info | M1 | 46.69 | 16.797 | 46.390 |
| `m02` | `m02_golden_morning.mp3` | Act 0 เดินในหมู่บ้าน | M2 | 36.75 | 7.206 | 36.455 |
| `m03` | `m03_ashes_of_home.mp3` | Act 1 ซากหมู่บ้าน | M3 | 54.70 | 3.876 | 54.402 |
| `m04` | `m04_hearthfire.mp3` | อยู่ใกล้ Hearthfire Shrine | M2 | 49.07 | 18.534 | 48.773 |
| `m05` | `m05_cinder_hunt.mp3` | สู้ฝูงมอนทุกโซน และ training dummy | M1 | 56.51 | 18.116 | 56.212 |
| `m06` | `m06_maw_of_winter.mp3` | บอส Frostfang Drake | M2 | 47.00 | 16.222 | 46.698 |
| `m07` | `m07_four_cuts_to_silence.mp3` | บอส Astral Mantis | M4 | 52.86 | 16.188 | 52.562 |
| `m08` | `m08_pyre_of_rebirth.mp3` | บอส Ashen Phoenix | M4 | 43.88 | 12.101 | 43.582 |
| `m09` | `m09_wings_of_daybreak.mp3` | Wing Awakening และบินสู่ปราสาท | M4 | 45.98 | 14.458 | 45.678 |
| `m10a` | `m10a_ember_throne.mp3` | Ignis Rex เฟส 1–2 | M3 | 43.53 | 13.232 | 43.232 |
| `m10b` | `m10b_ember_throne_rage.mp3` | Ignis Rex เฟส 3 (คลั่ง) | M3 | 47.20 | 16.895 | 46.895 |
| `m11` | `m11_two_little_embers.mp3` | พ่อแม่บังลำแสง | M3 | 34.01 | – | – |
| `m12` | `m12_rewind_the_world.mp3` | ชุบชีวิตโลก และเครดิต | M3 | 85.84 | – | – |
| `m13` | `m13_soul_claimed.mp3` | ชนะบอส 1–3 หลังเสียงบอสตายจบ | M2 | 8.00 | – | – |

แผนทีมมี music state 4 แบบ ให้จับคู่ดังนี้: PEACEFUL = `m02` · EXPLORATION = ไม่มีเพลง มีแค่บรรยากาศโซน (Act 1 ใช้ `m03`) · BOSS = `m06`, `m07`, `m08`, `m10a`, `m10b` · ASCENSION = `m09`, `m12`

## 5. บรรยากาศ

ทุกไฟล์วนด้วย `loopStart` 0.2 และ `loopEnd` 30.2 เล่นซ้อนกับเพลงได้

| id | ไฟล์ | ใช้เมื่อ | Milestone |
|---|---|---|---|
| `amb_village` | `amb_village.mp3` | Act 0 หมู่บ้าน และหมู่บ้านหลังโลกฟื้น | M2 |
| `amb_town` | `amb_town.mp3` | ใกล้บ้านเรือนใน Act 0 เล่นซ้อน amb_village | M2 |
| `amb_shrine` | `amb_shrine.mp3` | ใกล้ Hearthfire Shrine เล่นซ้อนบรรยากาศโซน | M2 |
| `amb_cataclysm` | `amb_cataclysm.mp3` | มังกรบุก ปลาย Act 0 | M3 |
| `amb_ashes` | `amb_ashes.mp3` | Act 1 ซากหมู่บ้าน | M3 |
| `amb_ice` | `amb_ice.mp3` | Zone 1 หุบเขาน้ำแข็ง | M2 |
| `amb_forest` | `amb_forest.mp3` | Zone 2 ป่ามิติฉีก | M4 |
| `amb_volcano` | `amb_volcano.mp3` | Zone 3 หอคอยเพลิง | M4 |
| `amb_castle` | `amb_castle.mp3` | Zone 4 ปราสาท และลานสู้ Ignis Rex | M3 |

## 6. SFX

### UI

| id | ไฟล์ | เล่นเมื่อ | Milestone | ยาว (วิ) | syncAt |
|---|---|---|---|---|---|
| `ui_select` | `ui_select.wav` | เลื่อนเมนู | M1 | 0.40 | 0.00 |
| `ui_confirm` | `ui_confirm.wav` | กดยืนยัน | M1 | 0.70 | 0.00 |
| `ui_back` | `ui_back.wav` | กดกลับ / ปิดหน้าต่าง | M1 | 0.45 | 0.00 |
| `ui_rank_up` | `ui_rank_up.wav` | Style Rank ขึ้นขั้น | M4 | 1.30 | 0.38 |
| `ui_save` | `ui_save.wav` | Auto-Save ที่ Shrine | M2 | 1.60 | 0.00 |

### การต่อสู้

| id | ไฟล์ | เล่นเมื่อ | Milestone | ยาว (วิ) | syncAt |
|---|---|---|---|---|---|
| `tell_gold` | `tell_gold.wav` | เริ่มโชว์วงสีทอง (Parry ได้) | M1 | 0.60 | 0.00 |
| `tell_red` | `tell_red.wav` | เริ่มโชว์วงสีแดง (ต้องหลบ) | M1 | 0.60 | 0.00 |
| `tell_blue` | `tell_blue.wav` | เริ่มโชว์วงสีฟ้า (ใช้ Cleave ฟันได้) | M1 | 0.60 | 0.00 |
| `hit_1` | `hit_1.wav` | คอมโบฮิต 1 โดนเป้า | M1 | 0.45 | 0.07 |
| `hit_2` | `hit_2.wav` | คอมโบฮิต 2 โดนเป้า | M1 | 0.50 | 0.07 |
| `hit_3` | `hit_3.wav` | คอมโบฮิต 3 โดนเป้า | M1 | 0.95 | 0.07 |
| `parry` | `parry.wav` | Perfect Parry สำเร็จ | M1 | 1.20 | 0.00 |
| `dodge` | `dodge.wav` | กลิ้งหลบ | M1 | 0.45 | 0.00 |
| `player_hurt` | `player_hurt.wav` | ผู้เล่นโดนดาเมจ | M1 | 0.60 | 0.00 |
| `flask` | `flask.wav` | ดื่ม Ember Flask | M1 | 1.50 | 0.00 |
| `grace` | `grace.wav` | Parents' Grace รับดาเมจแทน | M4 | 1.80 | 0.00 |
| `soul_steal` | `soul_steal.mp3` | กด E ปิดฉากบอส | M2 | 3.20 | 2.10 |

### สกิล

| id | ไฟล์ | เล่นเมื่อ | Milestone | ยาว (วิ) | syncAt |
|---|---|---|---|---|---|
| `ice_cast` | `ice_cast.mp3` | ใช้ [1] Glacial Sovereign | M2 | 2.10 | 0.42 |
| `ice_shatter` | `ice_shatter.wav` | มอนแช่แข็งแตก / เกราะ Frostfang แตก | M2 | 1.60 | 0.00 |
| `cleave_focus` | `cleave_focus.wav` | เข้า Chrono-Slash Focus | M4 | 1.50 | 0.00 |
| `cleave_cut` | `cleave_cut.wav` | ปล่อยเส้นตัดแต่ละเส้น | M4 | 1.00 | 0.05 |
| `cleave_sheath` | `cleave_sheath.wav` | หลังค้างภาพ 0.35 วิ | M4 | 0.50 | 0.10 |
| `cleave_collapse` | `cleave_collapse.mp3` | ทันทีหลัง cleave_sheath ชิ้นส่วนไถลหลุด | M4 | 2.80 | 0.55 |
| `inferno` | `inferno.mp3` | ใช้ [3] Phoenix Inferno | M4 | 4.00 | 1.42 |
| `steam_blast` | `steam_blast.mp3` | คอมโบ Freeze + Inferno | M4 | 2.20 | 0.00 |
| `wings_open` | `wings_open.wav` | กด F กางปีก | M4 | 1.80 | 0.42 |
| `air_dash` | `air_dash.wav` | Aerial Dash | M4 | 1.10 | 0.00 |
| `time_rewind` | `time_rewind.mp3` | กด T ค้าง / โลกย้อนเวลา | M3 | 3.00 | 0.00 |

### บอส

| id | ไฟล์ | เล่นเมื่อ | Milestone | ยาว (วิ) | syncAt |
|---|---|---|---|---|---|
| `frost_roar` | `frost_roar.mp3` | Frostfang เปิดตัว และเข้าเฟส 2 | M2 | 3.20 | 0.00 |
| `frost_hurt` | `frost_hurt.wav` | Frostfang เสียหลัก (Posture แตก) | M2 | 1.00 | 0.00 |
| `frost_death` | `frost_death.mp3` | Frostfang แพ้ | M2 | 4.40 | 0.00 |
| `mantis_cry` | `mantis_cry.mp3` | Mantis เปิดตัว และแยกร่าง | M4 | 2.20 | 0.00 |
| `mantis_hurt` | `mantis_hurt.wav` | Mantis เสียหลัก | M4 | 0.90 | 0.00 |
| `mantis_death` | `mantis_death.mp3` | Mantis แพ้ | M4 | 3.40 | 0.00 |
| `phoenix_cry` | `phoenix_cry.mp3` | Phoenix เปิดตัว และฟื้นจากไข่ | M4 | 3.30 | 0.00 |
| `phoenix_hurt` | `phoenix_hurt.wav` | Phoenix เสียหลัก | M4 | 1.00 | 0.00 |
| `phoenix_egg` | `phoenix_egg.mp3` | ช่วงไข่ ยาวพอดี 12 วิ | M4 | 12.00 | 0.00 |
| `phoenix_death` | `phoenix_death.mp3` | Phoenix แพ้ | M4 | 4.40 | 0.00 |
| `ignis_roar` | `ignis_roar.mp3` | Ignis บุกหมู่บ้าน, เปิดตัว, เปลี่ยนเฟส | M3 | 5.40 | 0.00 |
| `ignis_hurt` | `ignis_hurt.wav` | Ignis เสียหลัก | M3 | 1.50 | 0.00 |
| `ignis_beam` | `ignis_beam.mp3` | World-Ender Beam | M3 | 5.40 | 1.95 |
| `ignis_death` | `ignis_death.mp3` | Ignis สลาย | M3 | 6.20 | 0.00 |

**รายละเอียดเพิ่ม**

- สุ่ม `playbackRate` 0.95–1.05 ให้ `hit_1`, `hit_2`, `hit_3`, `dodge`, `player_hurt` ห้ามสุ่มเสียง `tell_*` เพราะคนเล่นต้องจำเสียงได้
- ลำดับ Dimension Cleave: `cleave_focus` → `cleave_cut` ต่อเส้น → เงียบ 0.35 วิ → `cleave_sheath` → `cleave_collapse`
- ถ้ากด T ค้างเกิน 3 วิ ให้เล่น `time_rewind` ซ้ำโดยซ้อนกัน 0.3 วิ ปล่อยปุ่มแล้ว fade 0.2 วิ

## 7. เสียงพูด

พากย์อังกฤษ ขึ้นซับไทยทุกประโยคตลอดความยาวเสียง เล่นได้ครั้งละ 1 เสียง

| id | คนพูด | Milestone | ยาว (วิ) | เล่นเมื่อ | บทพากย์ | ซับไทย |
|---|---|---|---|---|---|---|
| `vo_father_train` | พ่อ | M3 | 9.6 | Act 0 เริ่มซ้อม Parry | Feet wide. Hands steady. Don't chase the strike, let it come to you. Wait for it... now! Swing! | ยืนให้มั่น จับให้นิ่ง อย่าไล่ตาม ปล่อยให้มันเข้ามาหา รอก่อน... ตอนนี้แหละ! หวดเลย! |
| `vo_father_praise` | พ่อ | M3 | 7.8 | Act 0 ซ้อมครบ 3 จังหวะ | Ha! Did you see that? That's my boy. One day, you'll be the one protecting us. | ฮ่า! เห็นไหมนั่น? ต้องอย่างนี้สิลูกพ่อ สักวันลูกจะเป็นคนปกป้องพ่อกับแม่ |
| `vo_mother_flower` | แม่ | M3 | 9.1 | Act 0 ยื่นดอกไม้ให้ | Here, I saved this one for you. It only blooms in the morning light. Keep it close, and you'll always find your way home. | นี่จ้ะ แม่เก็บดอกนี้ไว้ให้ลูก มันบานแค่ในแสงยามเช้า เก็บไว้ใกล้ตัวนะ แล้วลูกจะหาทางกลับบ้านเจอเสมอ |
| `vo_mother_hide` | แม่ | M3 | 12.2 | มังกรบุก ผลักลูกเข้าตู้เสื้อผ้า | Inside, quickly! Not a sound, do you hear me? Whatever happens, don't open this door. I love you. I love you so much. | เข้าไปข้างใน เร็ว! ห้ามส่งเสียงนะ ไม่ว่าเกิดอะไรขึ้น อย่าเปิดประตูนี้ แม่รักลูก รักลูกที่สุด |
| `vo_father_light` | พ่อ | M3 | 12.2 | มองลอดตู้เสื้อผ้า และเล่นซ้ำเบาๆ ตอนบังลำแสง | Listen to me. No matter how dark it gets, look for our light. We will always, always be there. | ฟังพ่อนะ ไม่ว่ามืดแค่ไหน มองหาแสงของพ่อกับแม่ไว้ เราจะอยู่ตรงนั้นเสมอ |
| `vo_mother_slip` | แม่ (ดวงไฟ) | M3 | 7.4 | Act 1 ดวงไฟคู่ปรากฏตัว | My sweet boy... I mean, uh, hey! You there! Little hero! You're not alone, all right? | ลูกรัก... เอ่อ คือว่า เฮ้! เจ้าหนู! วีรบุรุษตัวน้อย! เจ้าไม่ได้อยู่คนเดียวนะ |
| `vo_father_club` | พ่อ (ดวงไฟ) | M3 | 5.7 | Act 1 หยิบกระบองติดไฟ | Pick it up, kid. There's still fire in that old wood. And there's still fire in you. | หยิบมันขึ้นมา เจ้าหนู ไม้เก่านั่นยังมีไฟอยู่ และในตัวเจ้าก็ยังมีเหมือนกัน |
| `vo_father_gold` | พ่อ (ดวงไฟ) | M2 | 2.0 | บอสใช้ท่าสีทองครั้งแรกเท่านั้น | Gold light! Hit it back! | แสงทอง! ตีสวน! |
| `vo_father_red` | พ่อ (ดวงไฟ) | M2 | 2.1 | บอสใช้ท่าสีแดงครั้งแรกเท่านั้น | Red light! Get out of there! | แสงแดง! รีบหลบ! |
| `vo_father_blue` | พ่อ (ดวงไฟ) | M4 | 2.4 | บอสใช้ท่าสีฟ้าครั้งแรกหลังได้สกิล Cleave เท่านั้น | Blue light! Cut it in half! | แสงฟ้า! ฟันให้ขาดครึ่ง! |
| `vo_mother_shrine` | แม่ (ดวงไฟ) | M2 | 6.2 | ถึง Hearthfire Shrine ครั้งแรกเท่านั้น | Rest a moment. The fire knows your name. It will keep you safe until you're ready. | พักสักครู่นะ ไฟนี้จำชื่อเจ้าได้ มันจะคุ้มครองเจ้าจนกว่าจะพร้อม |
| `vo_mother_first_win` | แม่ (ดวงไฟ) | M2 | 7.2 | ชนะ Frostfang Drake | You did it! You really did it! Oh, your father would be... he would be so proud. | ทำได้แล้ว! ทำได้จริงๆ ด้วย! โอ้ พ่อของเจ้าคงจะ... คงจะภูมิใจมาก |
| `vo_mother_mantis` | แม่ (ดวงไฟ) | M4 | 5.9 | Astral Mantis แยกร่างครั้งแรกเท่านั้น | Careful! It can be in two places at once. Freeze the ground, and watch for its footprints. | ระวัง! มันอยู่ได้สองที่พร้อมกัน แช่แข็งพื้น แล้วมองหารอยเท้าของมัน |
| `vo_mother_respawn` | แม่ (ดวงไฟ) | M2 | 5.8 | เกิดใหม่หลังแพ้ครั้งที่ 1, 5, 9 | It's all right. Falling isn't the end. Take a breath, and try again. | ไม่เป็นไรนะ ล้มไม่ใช่จุดจบ หายใจลึกๆ แล้วลองอีกครั้ง |
| `vo_mother_respawn_2` | แม่ (ดวงไฟ) | M2 | 4.4 | เกิดใหม่หลังแพ้ครั้งที่ 3, 7, 11 | I'm still here. I'm not going anywhere. Get up, little hero. | ฉันยังอยู่ตรงนี้ ไม่ไปไหนทั้งนั้น ลุกขึ้นนะ วีรบุรุษตัวน้อย |
| `vo_father_wings` | พ่อ (ดวงไฟ) | M4 | 5.6 | ซีน Wing Awakening ก่อนกางปีก | Don't look down. Look up. You were never meant to stay on the ground. | อย่ามองลงไป มองขึ้นฟ้า เจ้าไม่ได้เกิดมาเพื่ออยู่แค่บนพื้นดิน |
| `vo_father_ignis` | พ่อ (ดวงไฟ) | M3 | 10.2 | ก่อนเข้าห้อง Ignis Rex | There he is. The one who took our morning. Stand tall. You are not that frightened child anymore. | มันอยู่นั่น ตัวที่พรากยามเช้าของเราไป ยืนให้สง่า เจ้าไม่ใช่เด็กที่หวาดกลัวคนนั้นอีกแล้ว |
| `vo_mother_shield` | แม่ | M3 | 5.8 | พ่อแม่บังลำแสง ประโยคที่ 1 | Close your eyes, my love. It's warm, isn't it? Just like that morning. | หลับตานะลูกรัก อุ่นใช่ไหม เหมือนเช้าวันนั้นเลย |
| `vo_father_shield` | พ่อ | M3 | 9.0 | พ่อแม่บังลำแสง ประโยคที่ 2 | You carried our light all this way, son. Now let us carry you. One last time. | ลูกแบกแสงของเรามาไกลขนาดนี้ คราวนี้ให้พ่อกับแม่แบกลูกบ้าง เป็นครั้งสุดท้าย |
| `vo_father_rewind` | พ่อ | M3 | 7.8 | ก่อนผู้เล่นกด T ย้อนเวลา | Take back every second he stole from us. And bring the whole world home. | เอาทุกวินาทีที่มันขโมยไปกลับคืนมา แล้วพาโลกทั้งใบกลับบ้าน |
| `vo_mother_home` | แม่ | M3 | 6.4 | ภาพสุดท้าย ขนนกแสงลอยขึ้นฟ้า หลัง M12 จบ | Look at you. You found our light. And now, the whole world can see yours. | ดูลูกสิ ลูกหาแสงของเราเจอแล้ว และตอนนี้ ทั้งโลกก็มองเห็นแสงของลูก |

- ไฟล์ทั้งหมดเป็น `.wav` ชื่อเดียวกับ id
- คำว่า "ครั้งแรกเท่านั้น" ให้จำไว้ใน save ไม่เล่นซ้ำหลังโหลดเกม
- `vo_father_gold`, `vo_father_red`, `vo_father_blue` ตัดเสียงพูดอื่นได้ทันที เสียงพูดอื่นที่ชนกันให้ข้าม ไม่ต้องต่อคิว
- เสียงตอนเป็นดวงไฟ ใส่ reverb เบาๆ ตอนเป็นคนไม่ต้องใส่
- ฉากบังลำแสงเล่นต่อกันได้ราว 35 วิ ถ้ายืดไป ให้ข้าม `vo_father_light` รอบที่สอง

## 8. ลำดับเสียงแต่ละฉาก

| ฉาก | เพลง | บรรยากาศ | ลำดับ |
|---|---|---|---|
| Title | `m01` | – | เริ่มหลังคลิกแรก |
| Pause / Settings | `m01` ที่ความดัง 50% | – | จำตำแหน่งเพลงเดิม แล้วกลับไปเล่นต่อ |
| Act 0 หมู่บ้าน | `m02` | `amb_village` + `amb_town` | ซ้อมกับพ่อ: `vo_father_train` → `vo_father_praise` จากนั้น `vo_mother_flower` |
| มังกรบุก | ตัด `m02` ทันที ไม่ fade | `amb_cataclysm` | `ignis_roar` → `vo_mother_hide` → `vo_father_light` |
| Act 1 ซากหมู่บ้าน | `m03` fade in 3 วิ | `amb_ashes` | `vo_mother_slip` → หยิบกระบอง `vo_father_club` |
| เดินสำรวจ | – | ของโซนนั้น | – |
| เจอฝูงมอน | `m05` | ของโซน ลด 6 dB | จบการสู้ fade out 2 วิ |
| ใกล้ Shrine | `m04` | ของโซน + `amb_shrine` | `ui_save` ครั้งแรกตามด้วย `vo_mother_shrine` |
| บอส 1 / 2 / 3 | `m06` / `m07` / `m08` | หยุด | Title card: เสียงคำรามของบอสตัวนั้น พร้อมเพลง |
| Phoenix เข้าไข่ | หยุด `m08` | – | `phoenix_egg` 12 วิ ไข่แตกหรือฟื้นให้เริ่ม `m08` ใหม่ |
| ชนะบอส 1–3 | หยุดเพลงบอส | ของโซน | กด E: `soul_steal` → เสียง `*_death` → `m13` · Frostfang ตามด้วย `vo_mother_first_win` |
| แพ้บอส | fade out 0.3 วิ | – | เกิดใหม่ใน 1.5 วิ เริ่มเพลงบอสใหม่ ตามด้วย `vo_mother_respawn` หรือ `_2` ตามตาราง |
| Wing Awakening | `m09` | `amb_castle` | `vo_father_wings` → `wings_open` พร้อมเริ่มเพลง |
| ก่อนห้อง Ignis | – | `amb_castle` | `vo_father_ignis` |
| Ignis เฟส 1–2 | `m10a` | `amb_castle` ลด 6 dB | `ignis_roar` |
| Ignis เฟส 3 | `m10b` | หยุด | `ignis_roar` แล้วสลับเพลงระหว่างคำราม |
| World-Ender Beam | fade out 1 วิ | – | `ignis_beam` ลำแสงออกที่วินาที 1.95 |
| พ่อแม่บังลำแสง | เงียบ 1.5 วิ แล้ว `m11` | – | `vo_mother_shield` → `vo_father_shield` → `vo_father_light` เบาลง 6 dB → `vo_father_rewind` |
| กด T ย้อนเวลา | fade out `m11` | – | `time_rewind` → `ignis_death` |
| โลกฟื้น + เครดิต | `m12` | `amb_village` | จบเพลงแล้ว `vo_mother_home` ต่อด้วย `m02` |

เปลี่ยนเพลงปกติ crossfade 1.5 วิ ยกเว้นที่ตารางบอกไว้

## 9. สเปก AudioEngine

```ts
type Bus = 'music' | 'ambience' | 'sfx' | 'voice';

interface AudioEngineApi {
  init(): Promise<void>;                          // load the manifest only
  unlock(): Promise<void>;                        // call from the first click
  preload(ids: string[]): Promise<void>;          // fetch + decode
  release(ids: string[]): void;                   // drop decoded buffers
  playMusic(id: string | null, opts?: { fade?: number; gain?: number }): void;   // null = stop
  setAmbience(ids: string[], opts?: { fade?: number; gain?: number }): void;     // replaces the current set
  playSfx(id: string, opts?: { atSync?: boolean; rate?: number; gain?: number; position?: THREE.Vector3 }): void;
  playVoice(id: string, opts?: { wisp?: boolean; interrupt?: boolean; gain?: number }): Promise<void>; // resolves when done
  onSubtitle(cb: (textTh: string | null) => void): void;
  setBusVolume(bus: Bus, value: number): void;    // 0..1, saved to localStorage
  pauseGameAudio(): void;
  resumeGameAudio(): void;
}
```

- **เส้นทางสัญญาณ:** source → gain ของเสียง → bus → master compressor → ลำโพง
- **ความดัง bus เริ่มต้น:** music 0.75 · ambience 0.7 · sfx 1.0 · voice 1.0
- **Ducking เพลง:** −10 dB ระหว่างมีเสียงพูด · −6 dB นาน 0.3 วิ ตอน `parry` · −6 dB ตลอดเสียงเปิดตัวบอส (`ignis_roar`, `frost_roar`, `mantis_cry`, `phoenix_cry`) และ `ignis_beam` แล้วค่อยๆ กลับใน 0.5 วิ
- **แจ้งเตือนสำคัญสุด:** ถ้า SFX เล่นพร้อมกันเกิน 24 เสียง ให้ทิ้งเสียงเก่าสุด แต่ห้ามทิ้ง `tell_*` และ `parry`
- **หน่วยความจำ:** เพลงที่ decode แล้วกินราว 15–30 MB ต่อเพลง ให้ decode เฉพาะเพลงของโซนปัจจุบันและถัดไป แล้ว `release` ของเก่า ส่วน SFX ของ milestone นั้น preload ได้หมด
- **3D:** ใช้ `PannerNode` กับเสียงบอสและมอน ส่วน `ui_*`, `tell_*`, `parry`, เพลง และเสียงพูดไม่ต้องใส่
- **Pause:** หยุด sfx, voice และ ambience ไม่ให้เสียงค้าง

## 10. ทำอะไรก่อนหลัง

| Milestone | ต้องทำ | ผ่านเมื่อ |
|---|---|---|
| **M1** | `AudioEngine` + เสียงที่ระบุ M1 | คลิก Title แล้วได้ยิน `m01` สู้ dummy ได้ยิน `tell_*`, `hit_*`, `parry`, `dodge` ตรงจังหวะ |
| **M2** | หมู่บ้าน, Zone 1, Shrine, Frostfang, ซับไทย | เล่นถึงชนะ Frostfang โดยเพลงเปลี่ยนตามตารางข้อ 8 |
| **M3** | Cataclysm, Act 1, Ignis, ฉากพ่อแม่, ฉากจบ | เล่นตั้งแต่ต้นจนจบโดยไม่มีช่วงเงียบผิดที่ |
| **M4** | เสียงของ Mantis, Phoenix, ปีก, Cleave เฉพาะระบบที่ทำจริง | บอสที่ทำเสร็จมีเสียงครบ |
| **M6** | ทดสอบ Chrome และ Firefox/Edge ผ่านลำโพงโน้ตบุ๊ก | ไม่มี error ใน console และได้ยินสัญญาณ 3 สีชัด |

**เช็กทุก milestone**

- [ ] `npm run build` ผ่าน
- [ ] ปล่อยเพลงที่วนให้เล่นเกิน 1 นาที ไม่มีช่วงเงียบหรือสะดุด
- [ ] ตายแล้วเกิดใหม่ 5 ครั้งติด เพลงไม่ซ้อนกัน
- [ ] ลองเปลี่ยนชื่อไฟล์เสียงหนึ่งไฟล์ชั่วคราว เกมยังเล่นได้

## 11. ทำนองพ่อแม่ (ทำถ้ามีเวลา)

โค้ดเล่นเสียงพิณสังเคราะห์สั้นๆ เฉพาะตอนที่ไม่มีเพลง

| แบบ | โน้ต | ความยาว (วิ) | ใช้ที่ |
|---|---|---|---|
| อบอุ่น | A4 D5 F#5 E5 D5 A4 | 0.5 0.5 1.0 0.5 0.5 1.5 | ก่อน `m02` และหลัง `m12` |
| เศร้า | A4 D5 F5 E5 | 0.7 0.7 1.4 2.0 | ก่อน `m03` และก่อน `m11` |

## 12. งานค้างที่คนในทีมต้องทำ

- [ ] ย้าย `public/audio/music/_original/` ออกจาก `public` ก่อน build จริง ไม่งั้นไฟล์ราว 20 MB จะติดไปกับเกม
- [x] ทีมฟังเสียงบอสและเสียงตีชุดใหม่แล้ว ผ่าน ถ้าจะเปลี่ยน ให้วางทับชื่อเดิมและแก้ `duration` ใน manifest
- [ ] ถามผู้จัดว่าใช้เพลงและเสียงพูดจาก Gemini ได้
- [ ] บันทึกที่มาของเสียงลง `docs/dev-log.md` และเก็บ log แชตที่ใช้ทำเสียงไว้ใน `ai-logs/`

## 13. ที่มาของเสียง

| ชนิด | วิธีทำ |
|---|---|
| เพลง | Gemini (Create music) แล้วตัดและทำจุดวนด้วย Python · prompt อยู่ใน `docs/audio-prompts.md` |
| บรรยากาศ, SFX | Claude สังเคราะห์ด้วย Python (NumPy/SciPy) ไม่มีไฟล์เสียงของคนอื่น |
| เสียงพูด | Gemini TTS ใน Google AI Studio เสียง Algieba (พ่อ) และ Sulafat (แม่) แล้วตัดแยกด้วย Python |
