# RISKS & WORKFLOW

## Top risks
| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| Scope too large for 29 h | High | Critical | PRD tiers + M3 "complete story first" + cut rules |
| One-shot "build everything" prompt burns budget and produces unverified code | High | High | Milestone-gated prompts; typecheck+build+play at every gate; token budget per milestone |
| Tripo models static/unrigged, inconsistent style | Med | High | Style lock suffix, procedural animator, rig hero only, tint to unify |
| Mesh slicing / time reverse bugs eat hours | High | Med | Both are P1/P2; whitelist slicing; scripted reverse for ending |
| Performance on judges' laptops | Med | High | DRS from M1, F3 overlay, test on a weak laptop in M6 |
| Audio blocked by autoplay policy | Med | Med | Start AudioContext on first click on Title |
| Disqualification: missing AI log, leaked token, late submit | Low | Critical | `/export` every session, `check-logs.sh`, submit target 14:00 |
| Budget ($100) runs out → 403 | Med | High | Check usage each gate; Sonnet/Haiku for small edits; `/clear` between topics |
| Merge conflicts between teammates | Med | Med | Own folders per person; small commits; pull before work |
| itch.io upload problems | Low | High | Prove the pipeline in M0, re-upload at each gate |

## How we prompt the coding agent (token-efficient)
1. One milestone → one **brief** that lists: files to create/edit, acceptance checks, and a pointer to the relevant spec section (do not paste the entire master prompt each time).
2. Tell the agent to: implement fully, run `npx tsc --noEmit && npm run build`, report real results, **not** to refactor unrelated files.
3. `/clear` between milestones; keep `AGENTS.md` + `docs/planning/*` as the persistent context.
4. Use Opus only for hard design (combat feel, shaders, slicer); Sonnet/Haiku for UI, wiring, bug fixes.
5. End each session: `/export ai-logs/<tool>-<account>-<MMDD>-<NN>.txt` → `./scripts/check-logs.sh` → commit with code.

## Suggested team roles (adjust to the people)
- **Driver A (code/gameplay):** M1 combat, bosses.
- **Driver B (world/render):** terrain, water, shaders, post FX, performance.
- **Asset owner:** Tripo generation, style consistency, GLB normalization checks, itch.io uploads.
- **Producer/tester:** gates, playtests, logs/commits hygiene, pitch + video.
Each machine uses its own Bedrock token; agree who touches which folders to avoid conflicts.

## Git rules
- Fetch before integrating. Compare the model branch against current main, review its file list, then merge the PR and fast-forward the local checkout.
- Verify GLB headers, sizes and triangle counts. Vite copies all of `public/models/` even when no model is loaded at runtime.
- `main` always builds and runs. Short-lived branches or direct small commits; tag `m1`…`m6`, `freeze`, `submit`.
- Commit messages in English, imperative; AI logs committed with the code they produced.
- Repo must be **Public**; confirm on GitHub before submitting.

## Pitch (5–10 min) outline — `docs/planning/PITCH.md` to be written in M6
1. 30 s hook: the story + theme SAVE THE WORLD
2. 3 min live demo (use F5–F9 to skip to highlights; keep backup video)
3. 1.5 min AI workflow: master prompt → milestone briefs → logs, token usage, verification
4. 1 min visuals/audio pipeline (Tripo + procedural audio)
5. Q&A prep: why browser/TS, how we verified, how we kept token use low, what was cut and why
