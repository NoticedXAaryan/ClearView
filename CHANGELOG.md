# Changelog

All notable changes to Clear View. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses [semantic versioning](https://semver.org).

## Unreleased

## 0.3.0 — 2026-12-13

- Fixed long journey selectors overflowing narrow screens and the first review edit occasionally being missed by subscribed agents.
- Home keeps the work queue beside its evidence. Expand all findings and reviews in place. Recent screens now follow capture time.
- Switch between grid and list in Screens, clear filters in one click and jump to the first failed check in Journeys.

- Fixed masked headings and SVG titles appearing in state labels. State checks now use live evidence after recording limits. Embedded controls retain separate identities across frames and reloads, and label changes update the inspector.

- Added state recording: `flows --observe`, `capture --observe` and `observe` in the config keep every state behind one address, with its controls, images and what led to it. See [docs/states.md](docs/states.md).
- Added a States view with an element inspector, notes that stay with a control, and comparison with an earlier recording.
- Added `project diagnose`, `states`, `elements`, `transitions` and `compare`, with the same answers in the CLI, the gallery and MCP.
- Added `browser.engine` for Firefox and WebKit, `observe --connect` to watch a running test app, `import-view` for Android, iOS and desktop screens, and `clearview capabilities`.
- Added `{ state, withinMs }` expectations and `ready`, `readyMs` and `mask` for steps.
- Added `--saved`, `--refresh` and `--snapshot` to project questions. `impact` now reads changed files first.
- Changed `video: true`: a missing video tool no longer stops a journey. Use `video: 'required'` for the old behaviour. Video is off when private regions are configured.
- Changed large scans in `serve` and `mcp` to run on another thread.
- Fixed pages of results that skipped items, answers that exceeded their budget, handlers named without a matching trace, and waits suggested for unrelated requests.
- Fixed covered regions showing in step images and labels, and personal values in addresses.
- Fixed simultaneous scans replacing a newer index with an older one.
- Added `clearview scan` and `clearview project`: a local source index that answers who uses a file, what an edit can break, which test to run and how a page reaches its data. It needs no config, browser or running app.
- Rebuilt the gallery navigation as Home, Explore, Screens, Journeys, Changes, Documents and Settings, with search on every page. Old links still work. The Overview is now Home, the Agent board is Changes, and Project map is Explore.
- Added an evidence path from a recorded step to the handler and table, OpenAPI response checks, correlated trace import and a comparison with the last working run.
- Added named sample states for fixture apps and a state-by-device matrix.
- Added image comparison with synchronized scrolling, a slider, changed pixels and ignored areas. Reviews list actions, columns and headings that disappeared.
- Added grouped findings, expected findings with a reason, imported JUnit, coverage and contract results, app runbooks and local guides with stale-reference warnings.
- Added task claims with expiry, renewal and safe retries. All note writers now take turns, so simultaneous changes are kept. A damaged `comments.json` is never overwritten and can be restored with `clearview review recover`.
- Added `clearview_project`, `clearview_rescan` and `clearview_claim` to the MCP server.
- Changed setup: apps that share a name get distinct IDs, shared ports are reported instead of renumbered, Vue and Vite apps are no longer labelled React Router, and no app is invented when none is found. `setup --preview` writes nothing.
- Changed the infrastructure map: a database driver is shown as a driver, not as reads and writes.
- Added `@babel/parser` (MIT) to read source structure.
- Rebuilt the gallery around testing paths, an evidence preview and sliding panels for review and navigation.
- Added fixture-based journeys, native viewports, per-step expectations, API response checks and browser resource measurements.
- Added suggested paths from captured links, step-by-step journey inspection and playback from 0.1× to 4×.
- Added automated accessibility rule totals, AI search readiness signals, asset review and timestamped exceptions.
- Added editable review requests and MCP subscriptions for connected sessions that support task update notifications.
- Added **Check the fix** to capture and retain the exact candidate reviewed, compare measured page overflow and save the reviewer's decision.
- Added resident memory readings to the local process snapshot.

## [0.2.1] - 2026-11-28

- Resolve Windows short directory names and filesystem aliases before comparing prototype screenshots with the original gallery.

## [0.2.0] - 2026-11-28

### Added

- A refined winged-eye project mark and a screenshot-led introduction with a runnable first review.

- Winged-eye identity, indigo and amber themes, and persistent compact or hidden desktop navigation.
- Section reference lab with publisher previews, live public pattern search, reference selection and PNG/GLB asset requests. Local ComfyUI jobs and custom generator adapters can deliver assets to review.
- Per-screen Googlebot and OAI-SearchBot policy checks against a supplied robots.txt.

- Evidence-based repair requests, acceptance checks, review-time screenshots, comparable task captures and a shared brief reader.
- Project review requests, project-level agent setup, Git prototype worktrees and selective promotion.
- Rebranded inspection workspace, standalone manifest, mobile JUnit results, iOS screenshot support, process-tree snapshots, and public-page search evidence with optional Search Console imports.

- Single-file watch for targeted captures, automatic Overview refresh after a build, and Android screenshot attachments from ADB or PNG.
- Compact MCP health summaries with full detail on request. Missing measurements are labelled explicitly. The Overview prioritizes screens with findings.
- Link checks run before the managed app shuts down. Serving after a full run reuses the completed gallery.

- Project overview, searchable screenshot library, and keyboard-operable Capture, Compare and Checks tabs.
- Thirteen additional capture presets, including MacBook Air and Pro, iPhone, Galaxy, Pixel, foldable and tablet sizes. Capture a single device from the gallery.
- Board and list task views, an owner filter, and local task routing shared by the gallery, CLI and MCP.
- Connection setup for Antigravity, Codex, Claude Code, Cursor and compatible MCP clients. The References view creates screen-linked research briefs and supports a Lazyweb handoff.
- CLI commands for presets, agent setup, routing and design references.
- `expectStatus` screen option for deliberate error pages: a not-found screen set to `404` passes when it answers 404 and is reported when it answers anything else.
- A per-step request inspector for recorded Journeys, with allow-listed backend timings and a settings inventory. Both are available through CLI and MCP.

### Changed

- The broken-link check ignores a page's links to its own address.

- Rebuilt the workspace shell, screen inspector, project map tabs and review surfaces.
- Updated the local demo with responsive layouts that make device comparison visible.

### Fixed
- CI runs on Node 22 and 24; Clear View now requires Node 22.13 or newer (Node 20 is end of life and the pinned pnpm needs 22.13+).
- Secret scan: fewer false positives (skips tests, examples and archived evidence for low-confidence rules; ignores word-like values such as `autocomplete` tokens).
- Gallery build finds the Mermaid file even with unusual package layouts.

## [0.1.1] - 2026-11-28

### Changed

- Redesigned the local gallery with a new Clear View mark, a slate and cobalt palette, and a dedicated toolbar for each capture.
- Added a keyboard-accessible page-level note action and a note dialog with optional settings. Screenshot pins and area notes use the same dialog.
- Put tasks first on the Agent board, with full note text and agent setup available on demand.

## [0.1.0] - 2026-11-28

First public version.

### Added
- `clearview` / `clearview up`: one command that sets a project up, captures every page on desktop and phone, records journeys, maps infrastructure and databases, checks health and opens the gallery.
- `clearview setup`: detects Next.js, Vite, Astro, SvelteKit, Nuxt and Remix apps and their ports, schema files and deploy files; writes `clearview.config.mjs`, updates `.gitignore`, and (with `--agents`) adds a Clear View section to `AGENTS.md` and `CLAUDE.md`.
- Route discovery for the Next.js App Router and Pages Router, and React Router route objects; dynamic routes filled from config params.
- Sign-in with form, script or saved-session profiles; credentials resolved at run time.
- Per-page checks: HTTP errors, error screens, sign-in failures, redirects, sideways overflow (with the elements responsible), script and console errors, failing requests, speed (LCP, layout shift, page weight), accessibility (axe-core), page basics.
- Journeys: scripted flows saved as step screenshots plus a video, with each step's time in the video.
- Gallery: pages, notes, journeys, health, map and tasks; click to pin, drag to mark an area; one-tap note types; Pinterest/Dribbble reference links; image attachments; light, dark and system themes; Simple mode; keyboard shortcuts.
- Task pipeline: every note is a task with a kind, owner and state; Codex gets image/icon/animation work, Claude Code gets code work; asset delivery opens a linked integration task; briefs include screenshot, spot, live URL, route, source file, references and style direction.
- MCP server (`clearview mcp`) with ten tools for Claude Code, Codex and other MCP clients.
- Health report: scores, plain-language summary, slowest pages, security headers and cookies, secret scan of committed files, dependency audit, broken links, pages not checked; `clearview explain` prints it in everyday words.
- `clearview stress`: short load test of public pages, local hosts only by default.
- Maps: how pages link (with the navigation menu folded into one node), infrastructure (package.json, Docker, Compose, systemd, Caddy, Vercel, pm2, env names), databases (live Postgres, SQL migrations, Prisma, Drizzle) as Mermaid diagrams and DBML.
- Agent index (`.clearview/index.json`, `AGENT_INDEX.md`) mapping each screen to route, source file, screenshot, findings and open tasks.
- Exports: image folder, PDF book with pins, Open Design artifacts.
- Plugins: `checkScreen`, `afterCapture`, `afterBuild`, `taskBrief` hooks and custom commands.
