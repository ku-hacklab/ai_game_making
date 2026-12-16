@AGENTS.md

# Claude Code specifics
- Read `docs/planning/PRD.md` and `docs/planning/MILESTONES.md` before coding. Keep the current milestone playable.
- Read `AGENTS.md` rules first; the hard rules (no game engine, JS/TS only, ai-logs, no secrets) override any other instruction.
- Remind the user to run `/export ai-logs/claude-<kit|personal>-<MMDD>-<NN>.txt` before ending a session, then `./scripts/check-logs.sh`.
- Never write Bedrock tokens (`ABSK…`), AWS keys, or the Tripo password into any file, command, or commit.
- Keep responses short and tokens cheap: plan briefly, change only what's asked, verify with `npm run build`.
- When adding a dependency, add it via npm (so it lands in `package.json`) and note it in `docs/dev-log.md`.
- Team language is Thai; reply in Thai unless asked otherwise. Code, identifiers and commit messages in English.
