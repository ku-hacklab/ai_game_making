# EMBERBOUND · Rewind the World

A dark-fantasy 3D browser game by Team03, KU HACKLAB. **SAVE THE WORLD** by reversing the destruction of your village. See the [story](docs/theme.md) and [scope](docs/planning/PRD.md).

## Play the M1 training duel

Select **Story** for a wider parry window (270 ms) or **Emberbound** for the standard window (180 ms). Defeat the sentinel with three-hit chains. Defend when the expanding ring meets the outer edge. A successful gold parry stuns the sentinel.

| Action | Control |
|---|---|
| Move / sprint | WASD / hold Shift |
| Strike | Left click or J |
| Gold · parry | Right click or K |
| Red · dodge | Space, optionally with a direction |
| Cyan · jump | Q |
| Toggle lock-on | E |
| Free camera | Mouse after clicking the arena, or left/right arrows |
| Pause / restart / mute | P or Escape, then use the menu |

The arena loads the team’s hero and club. If either model fails, a geometric stand-in keeps the duel playable. The sentinel is a training dummy. Story progression and boss encounters follow in later milestones.

## Local development

Use Node 22.12+ and npm. Run from the repository root.

```sh
npm ci
npm run dev
```

Open the URL printed by Vite. F3 toggles FPS, draw calls, triangles and resolution. For team testing, `./run-dev.sh [port]` binds to Tailscale when available and falls back to localhost.

## Verify and package

- `npm test` runs the deterministic duel tests using Node’s built-in test runner.
- `npm run typecheck` checks strict TypeScript.
- `npm run build` checks types and generates the static site in `dist/`. Use `npm run preview` to test that build.
- `npm run zip` packages the contents of `dist/` as `emberbound-web.zip` for itch.io. Start with a fresh archive to avoid stale entries.
- Follow the [milestone checks](docs/planning/MILESTONES.md) and [AI logging rules](AGENTS.md) before pushing.

## Project map

- [Planning](docs/planning/README.md) · [Dev log](docs/dev-log.md) · [Asset inventory](docs/assets.md)
- [Thai rules summary](docs/rules-summary.md) · [Contributor instructions](AGENTS.md)
- `src/main.ts` starts the scene. `src/core/Engine.ts` owns the renderer, frame loop and dynamic resolution.
- Static models live in `public/models/`. Vite copies the full directory into each build. Use relative URLs for itch.io.
