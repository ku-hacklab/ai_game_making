# EMBERBOUND · Rewind the World

A dark-fantasy 3D browser game by Team03, KU HACKLAB. **SAVE THE WORLD** by reversing the destruction of your village. See the [story](docs/theme.md) and [scope](docs/planning/PRD.md).

## Local development

Use Node 22.12+ and npm. Run from the repository root.

```sh
npm ci
npm run dev
```

Open the URL printed by Vite. F3 toggles FPS, draw calls, triangles and resolution. For team testing, `./run-dev.sh [port]` binds to Tailscale when available and falls back to localhost.

## Verify and package

- `npm run typecheck` checks strict TypeScript.
- `npm run build` checks types and generates the static site in `dist/`. Use `npm run preview` to test that build.
- `npm run zip` packages the contents of `dist/` as `emberbound-web.zip` for itch.io. Start with a fresh archive to avoid stale entries.
- Follow the [milestone checks](docs/planning/MILESTONES.md) and [AI logging rules](AGENTS.md) before pushing.

## Project map

- [Planning](docs/planning/README.md) · [Dev log](docs/dev-log.md) · [Asset inventory](docs/assets.md)
- [Thai rules summary](docs/rules-summary.md) · [Contributor instructions](AGENTS.md)
- `src/main.ts` starts the scene. `src/core/Engine.ts` owns the renderer, frame loop and dynamic resolution.
- Static models live in `public/models/`. Vite copies the full directory into each build. Use relative URLs for itch.io.
