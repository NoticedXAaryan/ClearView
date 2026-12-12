# Testing

- **Runner:** `node:test` (no test framework dependency). `pnpm test` runs `test/**/*.test.mjs`.
- **Unit tests** must not need a browser or network: discovery, SQL/Prisma/Drizzle readers, infra mapper, review store, task pipeline, briefs, server (on a random port), MCP (in-memory streams), setup, secret scan (temporary git repo), coverage and UI map.
- **End-to-end** (`test/e2e.test.mjs`) runs only with `CLEARVIEW_E2E=1` (set by `pnpm ci`): starts `examples/basic/server.mjs` on a random port and runs capture, flows, map, audit and build against it in Chromium.
- **Project index** (`test/project.test.mjs`) compares the checked-in `test/fixtures/shop` workspace with hand-written expected answers. Do not copy detector output into expectations.
- **Workspace** (`test/workspace-ui.test.mjs`) runs in Chromium: first run without a config, evidence, states, a false fix, and every view at 1440, 390 and 320 px with axe.
- **Claims** (`test/claims.test.mjs`) races real processes on one review folder.
- **States** (`test/states.test.mjs`, `test/states-ui.test.mjs`, `test/coverage.test.mjs`) compare recordings with hand-written truth in `examples/service-desk/expected-states.json`. Sentinel values must appear on no surface.
- **Engines** (`test/engines.test.mjs`) skips Firefox and WebKit when they are not installed. A skip is not a pass: say so when reporting support.
- **Reliability** (`test/reliability.test.mjs`) holds the failures found by the independent review.
- **Observation cost** `node scripts/bench-states.mjs` compares the same clicks with recording off and on. It is not part of CI.
- **Scale** `node scripts/bench-project.mjs 1000 10000 50000` prints timings, memory and answer sizes. It is not part of CI.
- **Fixtures** live in `test/fixtures/` and are excluded from lint. Fixture secrets are deliberately fake and tests assert they never appear in output.
- **Lint** (`scripts/lint.mjs`): `node --check` on every file, control characters (scripted edits once turned `\b` into a backspace), stray `debugger`, the old project name.
- **Licences** (`scripts/licenses.mjs --check`): walks the installed production tree; fails on licences outside the allow-list. `--write` regenerates `docs/licenses.md`.
- **UI changes:** check in a real browser at 1440×900 and 390×844, in light and dark, with keyboard only, and with reduced motion on.
- **CI:** `.github/workflows/ci.yml` runs the same steps as `pnpm ci` on Ubuntu and Windows with Node 22 and 24 (Node 20 is end of life, and pnpm 11 needs 22.13+).
