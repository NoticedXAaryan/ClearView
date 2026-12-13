# Decision records

Append-only. Number, date, context, decision, consequences. Supersede rather than edit.

## 001 — Plain ES modules, no build step (2026-11-28)
Context: contributors include AI agents and non-specialists; a toolchain adds failure points. Decision: Node ESM in `src/`, plain browser JS/CSS for the gallery, no bundler, no TypeScript compile (JSDoc where helpful). Consequences: fast to start; we write small helpers instead of pulling frameworks.

## 002 — Playwright as the browser driver (2026-11-28)
Context: the prototype used Puppeteer. Decision: Playwright, for built-in video recording, device emulation, robust locators and PDF. Consequences: users run `npx playwright install chromium` once; we fall back to an installed Chrome.

## 003 — Mermaid for every diagram (2026-11-28)
Context: we need ER diagrams, flowcharts and page maps rendered offline in a static page. Decision: Mermaid, copied into `.clearview/assets/`. D2 was considered (MPL-2.0, Go binary) but needs a native install. Consequences: large schemas need the "by area" and "one table" views to stay readable.

## 004 — Notes are tasks, stored as JSON in the user's repo (2026-11-28)
Context: people and AI agents must both read and act on feedback, without a hosted service. Decision: one `comments.json` with a Markdown twin (`REVIEW.md`, `TASKS.md`); each note has `kind`, `owner`, `state`. Consequences: works offline, reviewable in pull requests; concurrent edits merge like any JSON file.

## 005 — Default roles: Codex for assets, Claude Code for code (2026-11-28)
Context: the project owner found Codex produces better images and visual assets and Claude Code better code. Decision: route `asset` and `motion` to Codex, everything else to Claude, ideas to the human; asset delivery opens a linked integration task. Consequences: configurable via `agents.roles`; the gallery shows and lets you change the owner.

## 006 — MCP without the SDK (2026-11-28)
Context: we only need tools over stdio. Decision: implement JSON-RPC 2.0 directly (~150 lines). Consequences: no dependency; must track protocol changes ourselves.

## 007 — axe-core for accessibility (2026-11-28)
Context: accessibility findings need a trusted rule set. Decision: axe-core (MPL-2.0, used unmodified), WCAG 2.0/2.1 A and AA tags, serious and critical shown. Consequences: adds ~1 s per page; can be switched off with `checks.a11y: false`.

## 008 — Package name `clear-view`, command `clearview` (2026-11-28)
Context: the npm name `clearview` was published and unpublished by someone else, so it may be blocked. Decision: publish as `clear-view`, keep the binary `clearview`. Consequences: docs use `npx clear-view`. Note: "Clearview AI" is an unrelated, well-known company; we never use "Clearview AI" and present the product as "Clear View" (two words).

## 009 — Simple mode on by default (2026-11-28)
Context: the product must be usable by people with no technical background. Decision: the gallery starts in Simple mode (plain explanations, technical detail hidden); one switch reveals detail. Consequences: every finding needs plain text in `src/explain.mjs`.

## 010 — Private examples stay out of the public repo (2026-11-28)
Context: a client project's configuration reveals a private product's routes, domains and server layout. Decision: every example except `examples/basic/` is git-ignored; public examples must be self-contained (`examples/basic`). Consequences: the client project's proof run lives on the owner's machine only.

## 011 — Capture-first gallery (2026-11-28)

The gallery is a review workspace. Slate surfaces and a cobalt action colour give screenshots and status indicators room to stand out. Settings and help sit behind explicit controls. Capture actions stay beside the screenshot and Add note opens a keyboard-accessible dialog. The Agent board shows active work before pickup instructions. The focus-corner mark replaces the gradient placeholder.

## 012 — Project overview, inspection, and handoff (2026-11-28)

The workspace opens on project state and screenshots. A dedicated inspector uses keyboard-operable tabs for captures, comparison, and checks. Named device presets extend one capture at a time. Agent owners and routing are shared by the browser, CLI and stdio MCP. Research produces a task with source links a user or agent can open. Pine and mineral surfaces establish the workspace identity, with clay reserved for annotations. The app uses existing Playwright and browser APIs.

## 013 — Recorded actions and backend evidence (2026-11-28)

Use the recorded journey step as the boundary for inspecting actions and network activity. Collect same-app request metadata, configured route patterns, and selected Server-Timing phases. Keep the current environment inventory searchable by name. Expose both views through the same files the CLI and MCP use. Use original generated artwork and spectral gradients on the overview while keeping inspection surfaces readable.

## 014 — Targeted refresh and Android evidence

Watch one explicitly selected source file and serialize captures of one screen and device. This keeps repeated work predictable and requires no dependency graph or model calls. Use the existing task attachment pipeline for Android display captures. ADB and PNG import work with native UI without assuming web performance or accessibility measurements exist. Keep the Overview focused on actual captured screens.


## 015 — Evidence, permission and preview

A reviewer authorizes a change by writing the expected outcome. Keep the capture observation and acceptance criterion separate in the shared brief. Snapshot available web evidence in the ignored gallery output. Use Git worktrees and commits as the unit of preview and adoption. The task queue stores review decisions independently of branch state.

Reuse browser DOMParser for local JUnit imports and the project's existing mobile test runtime. Maestro provides flows for Android and iOS, while Appium supports projects already invested in drivers and WebDriver. A project can use either. Keep Playwright for web measurements, axe-core for accessibility, Mermaid for diagrams, YAML for infrastructure and the optional PostgreSQL driver for configured database reads. Project check hooks cover specialized assessments. A web app manifest gives the existing local workspace a desktop window on supporting browsers. No additional runtime package or cloud gateway was needed.


## 016 — Publisher references and local asset models

Use publisher-controlled source URLs and opt-in previews. The WordPress directory receives only the explicit search term. Use the local agent or a named local generator for asset production. Store reference links and acceptance checks with the task. ComfyUI jobs have a persisted job ID, PNG results and explicit collection. Custom generators can deliver GLB models. The MIT-licensed robots-parser dependency handles robots.txt rule specificity and wildcards for per-screen bot checks. No external content is required to open the gallery.

## 017 — Public project identity

The repository README is the homepage declared in the package metadata. Lead with the winged-eye mark, a capture from the bundled demo and a source-checkout walkthrough. Use the compact vector at favicon sizes.

## 018 — Test the journey and retain review evidence

Give the workspace three entry points for inspecting screens, following a journey and reviewing work. Use native dialogs for sliding editors and support the operating system's reduced-motion preference. Build route suggestions from observed links. Use explicit fixture responses and declared checkpoints for repeatable simulation. Persist the source of each run and the capture behind each review decision. Report missing measurements separately and require live observations for backend claims. Share request revisions through the existing review file and optional MCP resource subscriptions.

## 019 — One source index, read as data

**Problem.** Setup, the map and the agent index each detected packages differently. Two apps named `web` collided, Vite implied React Router, and duplicate ports were silently renumbered.

**Choice.** `src/project/` enumerates files once and derives packages, targets, symbols and connections from them. Setup, map, CLI, gallery and MCP all read it. Project code is never executed. `@babel/parser` 7 reads syntax; regular expressions mistook comments and strings for imports, and TypeScript's compiler is a much larger install. Version 8 needs a newer Node than we support.

**Storage.** JSON generations in `.clearview/project/`, published by renaming a folder and then a pointer. At 50,000 files a warm answer took 10.5 ms (p95), so an embedded database was not worth the dependency. Each generation is about 67 MB at that size.

**Trade-offs.** Linking runs over the whole project on every scan. That keeps incremental and fresh results identical, and costs about 4 s at 50,000 files with pauses of up to 2 s. Move linking to a worker if people report it. Reading `.vue` files covers scripts, not templates.

**Rollback.** Delete `.clearview/project/`. Notes and corrections are elsewhere.

## 020 — Say what a connection rests on

Every connection has a basis: declared, in source, convention, likely, sample data or trace. A matching route is only likely. An endpoint counts as having run only when a trace with the same correlation ID was imported, and never for a fixture run. Traces join by ID, not by time or name. Correlation values are stored as digests.

## 021 — Lead with a work list and its evidence

Home shows a list of work with the evidence for the selected row. The alternative led with one large capture. The list handles several apps and several failures without hiding any, and the capture stays beside it. This was compared in internal walkthroughs only; no outside developer has tested it. Destinations were cut from nine to seven. Health, Reference lab and the individual screen keep their old links.

## 022 — Writers take turns

Review changes run inside one lock: read, change, check, publish, refresh Markdown. Replacing a file atomically does not stop two writers from losing each other's work. The lock is a file in the review folder, so it covers every process that shares that folder and nothing beyond it. A lock left by a process that no longer exists is removed. Claims expire after two hours by default and are never taken over without an explicit request.

## 023 — A state is not an address

A screen holds states, a state has observations, and an observation has elements. The state ID hashes visible structure, and a second ID uses only declared markers so that layout changes do not split a named state. Elements carry how they were identified: key, unique name or this run only. Identity is never guessed across runs. Screenshots are checked against the page signature before and after, because a late image filed under an earlier state is worse than none. Recordings are separate files loaded on demand. Rollback: remove `observe` and delete `.clearview/states/`.

## 024 — Watch from inside the page, passively

One serialised function watches mutations and reads roles, names, geometry and build hints. Chromium's own tree would have been richer but ties recording to one engine. The same function ran in Chromium, Firefox and WebKit. Names and keys in covered regions stay in the page. An action is called a cause only within the same browser task. Trade-off: a page that is slow to read skips re-reading when nothing was reported as changed, so a change made only by an external style sheet is seen at the next event.

## 025 — Imported screens share records, not claims

Native trees use the same records as browser runs and are always labelled as imported. Reading a UI Automator file does not show that an Android app was run. `src/platform/capabilities.mjs` is the only list of support claims, and a test keeps the public page in step with it.

## 026 — Scan off the server thread

Linking paused a server for 609 ms at 10,000 files and 2.3 s at 50,000. Servers now scan projects above 2,000 files in a worker, with pauses of 20 ms and 203 ms. The CLI still scans in place. Results are identical because both use the same function.

## 027 — React and Vue for tests only

`react`, `react-dom` and `vue` (MIT) are development dependencies. They prove hydration, portals and source hints against the real libraries. Nothing is added to the published package.

## 028 — Separate live checks from retained observations

A recording limit can leave the newest stored observation behind the visible page. Evaluate state expectations against live markers and labels. Leave a step unlinked when its observation was omitted. Browser instance and action IDs now include a document-local random prefix so reused counters cannot join different frames or navigations. The prefix stays out of logical state signatures. Normalizer version 2 reflects the change to label-sensitive signatures.

## 029 — Keep related evidence together

The mixed Home queue expands in place because Health does not contain every task or journey. The stage and detail action stay with the selected row. Dense screen lists and the first-failure shortcut reduce navigation for large projects. The public sample uses an isolated static gallery with synthetic recordings. Real project data stays local.
