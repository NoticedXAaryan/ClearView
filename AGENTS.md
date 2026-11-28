# AGENTS.md — working on Clear View

This file is for anyone changing Clear View itself: AI coding agents (Claude Code, Codex, others) and people. It is the entry point of the **agent doc system** described in [docs/internal/agent-doc-system.md](docs/internal/agent-doc-system.md). (If you want to *use* Clear View on your own project, read the [README](README.md) instead.)

## Read first, every task

1. This file.
2. [docs/internal/README.md](docs/internal/README.md): index of the internal docs.
3. [docs/internal/architecture.md](docs/internal/architecture.md): how the pieces fit, data files and their shapes.
4. [docs/internal/worklog.md](docs/internal/worklog.md): what is in flight and what was just done. Add an entry when you start and finish.
5. The page for the area you are touching, if there is one.

## Ground rules

- **Never read or store secret values.** Env vars by name only; passwords resolved at run time; masked secret-scan output. Tests in `test/map.test.mjs` fail if a value leaks.
- **Read-only capture.** Capturing must never submit forms or change the target app.
- **Local first, no telemetry.** Network calls only to the user's own apps (and npm for audits).
- **Plain words.** Every new finding kind gets an entry in `src/explain.mjs`. UI copy is short and non-technical in Simple mode.
- **No build step.** Source is plain ES modules (`.mjs`); the gallery is plain browser JS and CSS in `src/gallery/client/`. Do not add a bundler or framework without a decision record.
- **Few dependencies.** Each must be on the licence allow-list (`scripts/licenses.mjs`) and justified in `docs/internal/decisions.md`.
- **Accessible UI.** Keyboard reachable, visible focus, labelled icon buttons, both themes, `prefers-reduced-motion` respected.
- **Docs move with code.** User-visible change → `docs/` + `README.md` + `CHANGELOG.md`. Design change → `docs/internal/decisions.md`. Always → `docs/internal/worklog.md`.

## Commands

```bash
pnpm install
pnpm test            # unit tests, no browser (seconds)
pnpm lint            # syntax, control characters, leftovers
pnpm ci              # lint + unit + e2e (needs Chromium) + licences + pack check — run before every push
pnpm example:basic   # full run on examples/basic; open with: node bin/clearview.mjs serve -c examples/basic/clearview.config.mjs
```

## Where things live

| Path | What |
|---|---|
| `bin/clearview.mjs` | CLI entry |
| `src/cli.mjs` | commands and help text |
| `src/config.mjs` | config loading, defaults, secret resolution |
| `src/setup.mjs` | project detection, starter config, AGENTS.md/CLAUDE.md block for user projects |
| `src/discover/` | route discovery (Next.js, React Router) and screen planning |
| `src/capture/` | browser, sign-in, per-screen capture, checks, journeys |
| `src/analyze/` | per-page measurements, audit (health), stress test, UI map and agent index |
| `src/agents/` | task pipeline (`tasks.mjs`) and MCP server (`mcp.mjs`) |
| `src/review/` | notes storage (`store.mjs`) and the local server (`server.mjs`) |
| `src/map/` | database readers (`db/`) and infrastructure mapper (`infra.mjs`) |
| `src/gallery/` | static gallery build and the browser client |
| `src/export/` | images, PDF, Open Design |
| `src/explain.mjs` | plain-language text for every finding |
| `test/` | node:test suites and fixtures |
| `examples/basic/` | a self-contained demo product used by the e2e test |
| `docs/` | user documentation (published) |
| `docs/internal/` | maintainer and agent documentation (this system) |

## Definition of done

- `pnpm ci` passes.
- New behaviour has tests; UI changes were checked in a real browser in light and dark themes and at phone width.
- Docs updated as above, worklog entry closed with what changed and what was verified.
- No secrets, personal paths or private project details in commits (the PicoBooth example and any `examples/*-private/` folder are git-ignored for this reason).

## Using Clear View on Clear View

The gallery is a web app too. Run `pnpm example:basic`, serve it, and leave notes on it: they become tasks you can pick up with `node bin/clearview.mjs tasks next --agent claude -c examples/basic/clearview.config.mjs`.
