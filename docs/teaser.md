# Teaser: EMBERBOUND (~2:15)

Mother tells the legend of the **Ember Stone** over real in-game footage. Every shot uses the game's own sounds (music, ambience, roars, combat SFX), with the narration on top. **Each boss fight uses that boss's own theme.**

Files live in `media/teaser/` (outside `public/`, so they are not in the itch.io build).

```
media/teaser/
  voice/   vo_teaser_m01–m12, m10a–m10d (Mother) · vo_teaser_f01–f04 (Father)   24 kHz mono WAV
  music/   original teaser tracks from Gemini (teaser_legend / ashes / battle / rebirth)
  cues/    music already cut to each shot's length, ready to drop into the edit
```

## Shot list (final timing)

| # | Time | Shot | Camera | Music | SFX / ambience (in-game) | Voice |
|---|---|---|---|---|---|---|
| **Part 1: The legend** |||||||
| 1 | 0:00–0:08 | Black → embers floating up | Fade in from black, slow tilt up following the embers | `cue_t1_legend` (whole Part 1) | wind (X1) | m01 |
| 2 | 0:08–0:16 | Golden village from the air | Low drone shot over the rooftops, sun flaring behind the trees | ↑ | `amb_village` | m02 |
| 3 | 0:16–0:24 | Ember Stone, runes glowing | Slow 180° orbit at low height | ↑ | stone hum (X2) | m03 |
| 4 | 0:24–0:31 | Family at the table, morning light | Dolly-in through the window to the table | ↑ | `amb_town` | m04 |
| 5 | 0:31–0:36 | Mother at the window | Slow push-in on her face | ↑ fades out | heartbeat (X3) | m05 |
| **Part 2: The disaster** |||||||
| 6 | 0:36–0:40 | The window turns red | Static shot | **silence** | `amb_cataclysm` fades in | m06 |
| 7 | 0:40–0:46 | Dragon crosses the sky | Ground-level shot looking up as the dragon fills the frame | – | `ignis_roar` (in the gap after f01) | f01 |
| 8 | 0:46–0:50 | House explodes | Fast push-in + shake, white flash | – | `explosion` + `rumble` | m07 |
| 9 | 0:50–1:00 | The boy alone in the burning ruins | Slow pull-back rising into a wide shot | `cue_t2_ashes` | fire crackle (X4) + `amb_ashes` | m08 → f02 |
| **Part 3: Title card** |||||||
| 10 | 1:00–1:04 | Embers drawn into one point | Static, embers in the centre | – | reverse riser (X5) | – |
| 11 | 1:04–1:10 | **"EMBERBOUND" slams in** with a flash and fire | Static, tiny shake on the hit | – | title boom (X6) + braam (X7), then silence | – |
| **Part 4: Gameplay** |||||||
| 12 | 1:10–1:18 | Fast sweep over the 4 zones, zone names on the beat | High aerial sweep | `cue_t3_battle` (shots 12–13) | – | m09 |
| 13 | 1:18–1:26 | Real combat: combo, dodge, perfect parry | Over-the-shoulder, cut on the hits | ↑ | `hit_1-3` `parry` `dodge` | f03 |
| 14 | 1:26–1:32 | **Frostfang** | Low-angle reveal circling the boss + ice skill | **`cue_boss1_frostfang`** | `frost_roar` on the cut + ice | m10a "Ice…" |
| 15 | 1:32–1:38 | **Astral Mantis** | Boss splits in two + cleave skill | **`cue_boss2_mantis`** | `mantis_cry` + cleave | m10b "…shadow…" |
| 16 | 1:38–1:44 | **Phoenix** | Wings open, camera flies alongside | **`cue_boss3_phoenix`** | `phoenix_cry` + `wings_open` | m10c "…flame…" |
| 17 | 1:44–1:54 | **Ignis Rex** → black | Close-up on the roaring face, hard cut to black | **`cue_boss4_ignis`** (hard stop) | `ignis_roar` | m10d "…and the one who burned our sky." |
| **Part 5: Ending** |||||||
| 18 | 1:54–2:03 | The parents shield the boy | Slow push-in on the light | `cue_t4a_rebirth_soft` | `grace` | f04 → m11 |
| 19 | 2:03–2:09 | Rewind wave, the world turns gold | Camera rising fast | `cue_t4b_rebirth_finale` (to the end) | `time_rewind` + `rebirth_wave` + clock (X8) | – |
| 20 | 2:09–2:15 | Golden morning + "REWIND THE WORLD" | Wide shot, title fades in | ↑ final chord | title hit (X9) | m12 |

## Boss themes in the boss shots

Instead of one battle track all the way through, the music changes on every boss shot, so each boss keeps its own identity like in the game:

- `teaser_battle` only runs under the map sweep and combat (shots 12–13). Its drums build into the first boss.
- **Each boss's music lands on its theme's strongest drum or horn hit**, together with the boss's roar.
- **No hard cuts (crossfade):** the incoming theme starts 0.6 s early and fades in, so its hit lands on the cut at full volume. The outgoing theme keeps playing 1 s past the cut and fades out underneath. The roar covers the join.
- **Ignis Rex gets 10 s** (the others get 6), and fades out quickly (0.4 s) into silence before the ending, keeping the impact without a click.

| Cue | Source (the boss's in-game music) | Range used (including the 0.6 s pre-roll) | Why |
|---|---|---|---|
| `cue_boss1_frostfang` | `m06_maw_of_winter` | 14.40–22.00 s (hit at 15.00) | loudest stretch, opens on a hit |
| `cue_boss2_mantis` | `m07_four_cuts_to_silence` | 30.15–37.75 s (hit at 30.75) | starts on the track's strongest hit |
| `cue_boss3_phoenix` | `m08_pyre_of_rebirth` | 24.90–32.50 s (hit at 25.50) | most intense stretch |
| `cue_boss4_ignis` | `m10a_ember_throne` | 20.65–31.25 s (hit at 21.25) | starts on a hit; heaviest stretch |

## Crossfades between scenes

All of these are set in `scripts/teaser_audio.py` (`CUE_LIST`: source start, timeline start, length, fade in, fade out). Change the numbers there and run the script again; it re-cuts every cue and rebuilds `teaser_audio_preview.mp3`.

| Join | Time | How |
|---|---|---|
| Legend → red window | 0:32–0:36 | legend fades out over 4 s into silence (intentional) |
| Ambience between scenes | each scene | every ambience fades in 1–1.5 s and out 1.5–2 s; adjacent scenes overlap |
| Explosion → ruins | 0:49.5 | sad music fades in over 1.5 s under the tail of the crash |
| Ruins → title card | 0:58–1:00.5 | fades out over 2.5 s into silence for the title |
| Battle → Frostfang | 1:26 | crossfade 1 s (fade out) + 0.6 s pre-roll (fade in) |
| Boss → boss | 1:32 / 1:38 / 1:44 | the same crossfade, with each roar on the cut |
| Ignis Rex → ending | 1:54 | 0.4 s fade out → silence → soft music fades in over 1.5 s |
| Soft → finale | 2:02.5–2:04.5 | 2 s crossfade |

Measured on the preview: the level change at each boss join is 3–15 dB per 0.1 s, with no sudden drop to silence. The silences that remain (red window, title card, after Ignis Rex) are deliberate, for impact.

Other cues:

| Cue | Source | Range |
|---|---|---|
| `cue_t1_legend` | `teaser_legend` | 0–36 s |
| `cue_t2_ashes` | `teaser_ashes` | 0–11 s |
| `cue_t3_battle` | `teaser_battle` | 0–17 s (the drum build) |
| `cue_t4a_rebirth_soft` | `teaser_rebirth` | 0–10.5 s (the soft opening) |
| `cue_t4b_rebirth_finale` | `teaser_rebirth` | 95.5–108.3 s (the climb to the final chord and its natural fade) |
| `cue_amb_*` | `public/audio/amb/` | ambience for village / town / cataclysm / ashes, with fades |

## Voice lines (cut and ready)

Mother = Gemini TTS voice **Sulafat**, Father = **Algieba** (the same voices as in the game; Father regenerated on 17 Dec with a normal-pitch prompt, then raised 1 semitone in `scripts/cut_teaser_vo.py`, now about 82–94 Hz, close to the in-game 90–105 Hz). Loudness matches the in-game lines (about −18 LUFS).

| File | Length | Line | Shot |
|---|---|---|---|
| `vo_teaser_m01` | 6.6 s | Long ago... before the sky turned to ash... there was a stone that remembered time. | 1 |
| `vo_teaser_m02` | 5.9 s | They called it the Ember Stone. Whoever held its light... could bring back the morning. | 2 |
| `vo_teaser_m03` | 3.7 s | For a hundred years, our little village kept it safe. | 3 |
| `vo_teaser_m04` | 5.8 s | Every morning, the sun came through our window... and we were happy. We were home. | 4 |
| `vo_teaser_m05` | 3.1 s | I used to think... nothing could ever take that away. | 5 |
| `vo_teaser_m06` | 3.0 s | But one night... the sky turned red. | 6 |
| `vo_teaser_m07` | 2.0 s | Run! Don't look back! | 8 |
| `vo_teaser_m08` | 4.5 s | Fire took everything we loved... but it could not take you. | 9 |
| `vo_teaser_m09` | 5.2 s | Now the land lies broken... and four beasts guard what is left of it. | 12 |
| `vo_teaser_m10` | 5.4 s | Ice... shadow... flame... and the one who burned our sky. (all of it) | spare |
| `vo_teaser_m10a` | 0.9 s | Ice... | 14 |
| `vo_teaser_m10b` | 1.0 s | ...shadow... | 15 |
| `vo_teaser_m10c` | 1.0 s | ...flame... | 16 |
| `vo_teaser_m10d` | 2.0 s | ...and the one who burned our sky. | 17 |
| `vo_teaser_m11` | 2.8 s | We are still with you... we always were. | 18 |
| `vo_teaser_m12` | 3.4 s | Be brave, my little ember... and rewind the world. | 20 |
| `vo_teaser_f01` | 4.2 s | Stay behind me. Whatever happens... protect the boy. | 7 |
| `vo_teaser_f02` | 4.1 s | Hold on, son... the fire remembers your name. | 9 |
| `vo_teaser_f03` | 4.9 s | Steady your feet. Read the strike. Then answer it. | 13 |
| `vo_teaser_f04` | 6.0 s | Our light was always inside you. Now... let it burn. | 18 |

If a new line doesn't work, use an in-game line from `public/audio/voice/` instead: shot 4 `vo_mother_flower` · 7 `vo_father_light` · 8 `vo_mother_hide` · 9 `vo_father_club` · 13 `vo_father_train` · 15 `vo_mother_mantis` · 16 `vo_father_wings` · 17 `vo_father_ignis` · 18 `vo_father_shield` / `vo_mother_shield` · 19 `vo_father_rewind` · 20 `vo_mother_home`

### Check by ear

- **m12 may be clipped at the end.** The generated `mother.wav` still has sound in its last 0.1 s, so "world" may be cut short. If it is, regenerate that line on its own and send it in.
- **The m04/m05 boundary** was set from the pause pattern because the file has no long silence there. If m04 ends on "We were home" or m05 starts in the wrong place, move the boundary in `scripts/cut_teaser_vo.py` (m04 ends at 23.38 s, m05 starts at 24.42 s in `mother.wav`).
- The other lines line up with the pauses in the text (12 lines, 25 phrases), so they should be right.

## Still to make

| # | Sound | Who | Status |
|---|---|---|---|
| X1 | night wind | Claude (Python synthesis) | not made |
| X2 | Ember Stone hum | Claude | not made |
| X3 | soft heartbeat, 2–3 beats | Claude | not made |
| X4 | house fire crackle | Claude | not made |
| X5 | reverse riser before the title, 3–4 s | Claude | not made |
| X6 | title boom: deep hit + echo | Claude | not made |
| X7 | braam chord layered with X6 | Claude | not made |
| X8 | clock ticking backwards | Claude | not made |
| X9 | soft final title hit | Claude | not made |

Work still needed in the game before recording:
1. **Ember Stone** (shot 3): a stone with glowing runes in the village. It doesn't exist yet.
2. **Climax scene** (shot 18): the parents don't appear yet, and the white glare covers the screen.
3. **Teaser mode**: one key plays the cinematic shots in order with the HUD hidden and letterbox bars.
4. **Recording**: cinematic shots from teaser mode; combat and bosses (13–17) from real play, then edited together with title cards and subtitles.

The prompts for every voice and music file are in `docs/audio-prompts.md` (Teaser section).

## Rendering the video

The teaser is rendered from the real game, frame by frame at 60 fps (1920×1080), so it never stutters:

1. `npm run dev`, open the game, and keep the browser window visible (a hidden tab renders very slowly).
2. In the console: `await teaser.record('s04_prologue')` for one shot, `teaserQueue([[...shots], ...])` to render groups of shots, each in a fresh page. Set `teaser.preview = true` first for a quick low-resolution check.
3. `python3 scripts/teaser_video.py` joins the frames from `recordings/teaser/` with the teaser audio and the game sound effects logged in each gameplay shot → `media/teaser/emberbound_teaser.mp4` (not in git; about 230 MB).

Shots, camera paths, slow motion, title cards and embers are all in `src/dev/TeaserShots.ts` (DEV only, not in the build). The engine gained `manualStep` / `step()` / `fixedSize` / `beforeRender` for this; normal play is unchanged.

## Optional inserts made outside the game (Veo / Gemini)

The renderer already adds non-game graphics: the embers, the title card, the animated journey map (1:10–1:18), the boss name cards and the letterbox. To add AI-generated cutaways too, generate these in Gemini (Veo), 16:9, 4–6 s each, no text, no people's faces. Then put the file in `media/teaser/inserts/` and ask Claude to cut it in.

| # | Where | Prompt |
|---|---|---|
| V1 | 0:16, before the Ember Stone | Extreme close-up macro shot of a dark obsidian crystal floating above an ancient stone altar, slow golden rings orbiting it, glowing cyan core, drifting embers, warm low-poly stylised fantasy look, soft volumetric light, slow dolly-in, cinematic, 24fps |
| V2 | 0:40, the dragon in the sky | Silhouette of a huge red dragon gliding across a blood-red sunset sky above a small medieval village of wooden houses, embers in the air, low camera looking up, stylised low-poly fantasy art style, cinematic slow motion |
| V3 | 1:00, behind the title | Thousands of glowing orange embers swirling into a single bright point in total darkness, then bursting outward, black background, cinematic, no text |
