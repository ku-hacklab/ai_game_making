# AGENTS.md — AI Game Making (team03 · KU HACKLAB)

Shared instructions for every AI coding agent (Claude Code, Codex, Cursor, …) working in this repo.
Plan, scope tiers and milestones: `docs/planning/` (read `PRD.md` + `MILESTONES.md` before building; build only the current milestone).
`CLAUDE.md` imports this file. Full rule summary (Thai): `docs/rules-summary.md`.

## What this project is
A **3D browser game** built for the AI Game Making hackathon (Bangkok Bank × MIT Media Lab).
Theme **SAVE THE WORLD** (16 Dec 2026, 09:30 Bangkok). Game **EMBERBOUND: REWIND THE WORLD**. See `docs/theme.md`.
Judges score: Gameplay & Fun 30%, AI workflow/verification/token efficiency 25%, Theme & Innovation 20%,
Visuals & Audio cohesion 15%, Technical polish 10%.

## Timeline (Asia/Bangkok)
- 16 Dec 09:30 — theme announced, coding starts. **Nothing written before this may be used.**
- 17 Dec **15:00 — hard submission deadline** (itch.io link + repo link), then round-1 pitch 15:00–17:00.
- 18 Dec 11:00 — final, central stage, floor 8.

## HARD RULES (violating any = disqualification)
1. **No game engines / editors**: no Unity, Unreal, Godot, PlayCanvas Editor, Construct, GameMaker.
2. **Game code is JavaScript or TypeScript running in the browser.** No C#/C++/Rust/Python compiled to web.
3. Allowed: any npm/open-source JS/TS library (three.js, Babylon.js, Rapier, Howler.js, Vite…). **Every library must appear in `package.json` or `docs/dev-log.md`.** If unsure: if it installs via npm / is called from our JS, it's OK — still log it.
4. **All work happens in this repo.** Public repo, link submitted to organizers.
5. **Every AI that writes code must have a log in `ai-logs/`** (Kit account and personal accounts). Code from a browser chat (e.g. ChatGPT) counts — log that chat or don't use the code.
6. **Never commit secrets.** Bedrock tokens start with `ABSK`. Strip all keys/tokens from logs before committing.
7. No inappropriate or copyrighted content.
8. Don't reuse code/assets made before the start time.

## Minimum Viable Game (must all exist)
Start menu/title screen · clear goal · ≥1 core gameplay loop · meaningful interaction · visual or audio feedback ·
progress / result / game-over · **restart** function · ≥1 playable 3D scene · working audio · no fatal errors.
Must be understandable in ~30 seconds and run across browsers/laptops.

## Stack (current — change only with team agreement, and log it)
Strict TypeScript + Vite + three.js. Use Web Audio and custom collision for M1 per the dev log.
3D assets come from **Tripo** (see below), exported as glTF/GLB into `public/models/`.
Build output must be a static web build that can be zipped to itch.io (relative base path: `base: './'` in Vite).

## Working style (token budget matters: $100 for the whole team, and token efficiency is scored)
- Give clear, complete instructions in one go; avoid repeated or redundant requests.
- Use `/clear` when switching topic. Don't re-read huge files unnecessarily; prefer targeted reads.
- Use a cheaper model (Haiku/Sonnet) for small edits, Opus for hard design/debugging.
- No web search is available on Bedrock — don't rely on it.
- Keep the game working at all times: small commits, `main` always playable. Commit often with clear messages
  (Git history is judged as evidence of AI workflow).
- Verify before claiming done: run `npm run build`, run the game, test restart/audio/menu. Report real results.
- Mention which libs/assets you add in `docs/dev-log.md`.

## Bedrock / Claude Code setup (per machine)
Claude Code ≥ **2.1.280**, Amazon Bedrock API key (1 token per machine), region **`us-east-1`**.
Pin models: Opus `us.anthropic.claude-opus-5-5`, Sonnet `us.anthropic.claude-sonnet-5-5`, Haiku `us.anthropic.claude-haiku-5-5`
(skip Fable — not enabled). Wizard writes `~/.claude/settings.json`. Check with `/status`, spend with `/usage`.
403 / not authorized = team budget exhausted. Tokens are team-only and die after the event.
Never print, paste or commit tokens or the Tripo password.

## Tripo (3D models)
Shared team account at studio.tripo3d.ai (email + password via organizers' Bitwarden link — **not stored here**).
- **Don't change password, email or profile name.** Don't request login codes (they go to the organizer).
- Set Privacy = Private before Generate.
- ~3,200 credits total, no reset: HD 15, Texture 10, HD Texture 10, Rigging 20, Animation 20, Smart Mesh 100 (use only for hero assets).
  ≈ 80–100 textured models for the team. **Plan the asset list first** (`docs/assets.md`), keep one consistent art style
  (judged under Visuals & Audio), then generate.
- Record each generated asset (name, prompt, credits) in `docs/assets.md`.

## AI logs (mandatory)
- At the end of **every** session: `/export ai-logs/<tool>-<account>-<MMDD>-<NN>.txt`
  e.g. `claude-kit-1216-01.txt`, `claude-personal-1216-02.txt`, `codex-personal-1216-03.txt`.
- If the client lacks /export, save a sanitized session transcript with prompts, work performed and verification under the same naming scheme.
- Run `./scripts/check-logs.sh` (greps for `ABSK`), eyeball personal-account logs for other keys, then commit logs with the code.
- Idea-only chats (story, concept art) need no log.

## Repo layout (target)
```
AGENTS.md / CLAUDE.md     agent instructions
docs/                     rules-summary.md, theme.md, dev-log.md, assets.md
ai-logs/                  exported AI session logs (committed)
scripts/check-logs.sh     token leak check
src/                      game code (TS)
public/models/            GLB models (inventory in docs/assets.md)
```

## Before submitting (17 Dec, aim for 14:00)
- [ ] Playable build uploaded to itch.io (browser-playable); tested on another browser and another laptop
- [ ] Repo public, latest commit pushed, `ai-logs/` has logs for every AI used, no `ABSK` in them
- [ ] Menu, restart, audio, no console errors
- [ ] Prepared 5–10 min pitch with playable build or gameplay video; team laptop ready
- [ ] Both links sent through the organizers' submission link before 15:00
