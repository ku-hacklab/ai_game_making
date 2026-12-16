# สรุปกติกา AI Game Making (team03 · KU HACKLAB)

สรุปจาก Technical Rulebook (ปรับปรุง 15 ธ.ค.) และ Setup Guide — ถ้ามีข้อสงสัยให้ยึดเอกสารของผู้จัด / ถามผู้จัด

## ข้อมูลทีม
ธีม **SAVE THE WORLD** · [แผนเกม](planning/PRD.md) · [รายการโมเดล](assets.md) · [บันทึกการพัฒนา](dev-log.md)

ทีมตั้งเป้าหยุดเพิ่มฟีเจอร์ 17 ธ.ค. 10:30 และส่ง 14:00 ตามเวลาไทย กำหนดส่งของผู้จัดคือ 15:00

## ไทม์ไลน์
| วัน | เหตุการณ์ |
|---|---|
| 16 ธ.ค. 09:30 | ประกาศธีม เริ่มเขียนโค้ด (ของที่ทำก่อนหน้านี้ใช้ไม่ได้) |
| 17 ธ.ค. **15:00** | **ส่งผลงาน** แล้วนำเสนอรอบที่ 1 15:00–17:00 (คัดเหลือ 3 ทีม) |
| 18 ธ.ค. 11:00 | รอบชิงชนะเลิศ เวทีกลาง ชั้น 8 |

## ใช้อะไรได้ / ห้ามอะไร
- ✅ โค้ดหลักเป็น **JavaScript / TypeScript รันบนเบราว์เซอร์**
- ✅ IDE ทุกตัว, library open-source ที่ใช้กับ JS/TS ทุกตัว (three.js, Babylon.js, Rapier, Howler.js, Vite…) — **ต้องระบุใน `package.json` หรือ Dev Log**
- ✅ AI เขียนโค้ด: Token Bedrock ของ Kit (Claude Code) หรือบัญชีส่วนตัว — **ต้องเก็บ Log**
- ❌ Game Engine / editor สำเร็จรูป: Unity, Unreal, Godot, PlayCanvas Editor, Construct, GameMaker
- ❌ เขียนภาษาอื่นแล้วคอมไพล์ขึ้นเว็บ (C#, C++, Rust, Python)
- ไม่แน่ใจ? ติดตั้งผ่าน npm / เรียกจากโค้ด JS = ใช้ได้ แค่บันทึกไว้

## ตัดสิทธิ์ถ้า…
1. ใช้ Game Engine / โปรแกรมสร้างเกมสำเร็จรูป
2. ไม่ได้พัฒนาใน Repo ที่ส่งลิงก์ให้ผู้จัด
3. ใช้ AI เขียนโค้ดโดยไม่เก็บ Log
4. ใช้โค้ด/ผลงานที่ทำก่อน 16 ธ.ค. 09:30
5. ส่งช้ากว่า 17 ธ.ค. 15:00
6. เนื้อหาไม่เหมาะสม หรือละเมิดลิขสิทธิ์

## เกมขั้นต่ำที่ต้องมี (Minimum Viable Game)
- เมนู/หน้าจอเริ่มต้น + เป้าหมายการเล่นชัดเจน
- Core Gameplay Loop อย่างน้อย 1 ระบบ, ผู้เล่นโต้ตอบได้อย่างมีความหมาย
- ตอบสนองด้วยภาพ/เสียง, มีความคืบหน้า ผลลัพธ์ หรือการจบเกม
- **ปุ่มเริ่มใหม่ (restart)**
- ฉาก 3 มิติที่เล่นได้จริง ≥ 1 ฉาก
- ระบบเสียงใช้งานได้, ไม่มี error ร้ายแรง

## สิ่งที่ต้องส่ง (ภายใน 17 ธ.ค. 15:00 ผ่านลิงก์ส่งงานของผู้จัด)
1. **Playable Web Build บน itch.io** เล่นในเบราว์เซอร์ได้ทันที — ทดสอบกับเบราว์เซอร์/โน้ตบุ๊กเครื่องอื่นก่อนส่ง
2. **ลิงก์ Git Repo (Public)** ล่าสุด พร้อมโฟลเดอร์ `ai-logs/`
3. **นำเสนอ 5–10 นาที** แสดงเกมจริงหรือวิดีโอการเล่น แล้วตอบคำถามกรรมการ (ใช้โน้ตบุ๊กทีม)

## เกณฑ์ตัดสิน (100%)
| เกณฑ์ | % | หัวใจ |
|---|---|---|
| ความสนุกและการควบคุม | 30 | เข้าใจใน 30 วินาที ควบคุมลื่น เล่นจบ 1 รอบชัดเจน |
| การใช้และกำกับ AI | 25 | สัดส่วนงานที่ AI สร้าง, คุณภาพ prompt, **ประหยัด Token**, Git history + AI Log โปร่งใส |
| ธีม ความคิดสร้างสรรค์ การเล่าเรื่อง | 20 | ตีโจทย์ธีมดี ไอเดียสดใหม่ เรื่องราวผสานกับการเล่น |
| ภาพและเสียง | 15 | โมเดล 3D จาก Tripo **สไตล์เดียวกัน** + เสียงประกอบและเพลง |
| ความสมบูรณ์ทางเทคนิค | 10 | เมนู ปุ่มเริ่มใหม่ เสียง ไม่ค้าง ไม่ error ข้ามเบราว์เซอร์ |

ทริคประหยัด Token: สั่งงานให้ชัดในครั้งเดียว, `/clear` เมื่อเปลี่ยนเรื่อง, ไม่สั่งซ้ำโดยไม่จำเป็น

## AI Log
1. `mkdir ai-logs` (ทำไว้แล้วใน repo นี้)
2. จบทุก session: `/export ai-logs/<เครื่องมือ>-<บัญชี>-<MMDD>-<NN>.txt`
   - `claude-kit-1216-01.txt`, `claude-personal-1216-02.txt`, `codex-personal-1216-03.txt`
   - ลืมใส่ชื่อ → `/export` แล้วเลือก Save to file แล้วย้ายเข้า `ai-logs/`
3. ตรวจ token หลุด: `./scripts/check-logs.sh` (= `grep -rn "ABSK" ai-logs/`) ต้องไม่เจอ; log บัญชีส่วนตัวให้ตรวจด้วยตาด้วย
4. commit พร้อมโค้ด: `git add <โค้ด> ai-logs/ && git commit`
- แชตคิดไอเดีย/เรื่อง/ภาพ ไม่ต้องเก็บ log · แต่ถ้า **คัดลอกโค้ดจากแชต (เช่น ChatGPT เว็บ) ต้องเก็บแชตนั้น**

## Tripo (โมเดล 3D)
- studio.tripo3d.ai → Email + Password (จากลิงก์ Bitwarden) · **ห้ามเปลี่ยนรหัสผ่าน อีเมล ชื่อโปรไฟล์** · อย่ากดขอรหัส code (ไปที่อีเมลผู้จัด)
- แผน Pro ~3,200 เครดิตต่อทีม ไม่รีเซ็ต: HD 15 · Texture 10 · HD Texture 10 · Rigging 20 · Animation 20 · **Smart Mesh 100 (แพง ใช้เฉพาะตัวหลัก)**
- ≈ 80–100 โมเดลมี texture ต่อทีม → วางลิสต์ asset ก่อนกด Generate (`docs/assets.md`)
- ตั้ง Privacy = Private ก่อน Generate · ใช้เชิงพาณิชย์ได้

## Claude Code + Bedrock
- Claude Code **2.1.280+** (`claude update`, `claude --version`)
- `claude` → 3rd-party platform → Amazon Bedrock → Bedrock API key → วาง token ของเครื่องนี้ (1 token/เครื่อง) → region `us-east-1`
- หน้า Pin model versions เลือก **2. Choose different models…** แล้วใส่ (ข้าม Fable):
  - Opus `us.anthropic.claude-opus-5-5` · Sonnet `us.anthropic.claude-sonnet-5-5` · Haiku `us.anthropic.claude-haiku-5-5`
- ถ้า login บัญชีตัวเองอยู่: พิมพ์ `/setup-bedrock` ให้ครบคำ
- ตรวจ: `/status` (ต้องเห็น Bedrock + us-east-1), `/usage` (ค่าใช้จ่าย session), งบรวมทีมดูที่ "Your usage page" ในอีเมล
- **งบรวมทั้งทีม $100** ใช้ร่วมกัน 2 tokens — ช่วยกันดู; งบหมด token ถูกระงับ (403)
- ไม่มี web search บน Bedrock (ปกติ)
- VS Code: ทำทาง Terminal ก่อน + ติดตั้ง extension + ติ๊ก `claudeCode.disableLoginPrompt`
- หลังจบงาน: ลบ `CLAUDE_CODE_USE_BEDROCK`, `AWS_BEARER_TOKEN_BEDROCK`, `AWS_REGION`, `ANTHROPIC_DEFAULT_*_MODEL` ออกจาก `~/.claude/settings.json` แล้ว `/login`

## ข้อควรระวังด้านความปลอดภัย
- ข้อมูลบัญชี (Bitwarden link, token, รหัส Tripo) เก็บในทีมเท่านั้น **ห้ามใส่ใน repo (public!)**
- ลิงก์ Bitwarden เปิดได้ 10 ครั้ง หมดอายุ 7 วัน — เปิดแล้วเก็บไว้ที่ปลอดภัย
- ปัญหา/ข้อสงสัย: เรียกผู้จัด · คู่มือแก้ปัญหา d37rewz62x0f0u.cloudfront.net/help.html
