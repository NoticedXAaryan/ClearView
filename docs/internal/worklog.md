# Worklog

Newest first. Start an entry when you begin (what and why); close it when you finish (what changed, how it was verified, what is left).

## 2026-12-13 — workspace and release

- Reopened release checks after the Windows Node 24 runner resolved the Playwright CLI outside the checkout. Use the project's pnpm executable lookup on both runners.
- Constrained narrow journey controls, waited for decoded inspector images, sampled the review revision before acknowledging subscriptions and retried transient Windows lock removal. Local CI passed all 135 tests with Chromium, Firefox and WebKit installed. Five additional claims suite runs passed.

- Started a rendered UI review against the reference board, delivery audit and release checks.
- Finished the Home queue and evidence layout, capture-time sorting, screen list and journey shortcuts. Checked light and dark themes at 1440, 390 and 320 px across the sample runs. Local CI passed (133 passed, Firefox and WebKit skipped). Installed the 0.3.0 archive in a fresh project and verified scan and summary. The public demo contains only bundled fixtures. Native device and assistive technology testing remain open.

## 2026-12-13 — recorder corrections

- Started fixing masked labels, live state checks at recording limits, frame identity and label-only updates.
- Fixed all four cases and added five browser regressions, including both observation and byte limits. Document-local instance IDs separate identical frames and reloads. Updated the normalizer and documentation. Full CI passed with 133 tests passed and two optional browser tests skipped.

## 2026-12-13 — state capture review

- Started independent verification of state identity, evidence quality and the earlier reliability fixes.
- Confirmed earlier search, impact freshness, budget and missing-request fixes. Reproduced masked dialog labels in state metadata, a stale assertion after the observation limit, ambiguous frame identities and missed label-only changes. No application code changed. A mobile journey timed out on the first combined run, passed alone, and the full CI retry passed with 128 tests passed and 2 skipped.

## 2026-12-13 — states behind one address

- Fixed the reliability findings from the review first, each with a test that failed before the fix. Then added state recording, the element inspector, transitions, diagnosis, comparison, browser engines, attach, screen imports and a compatibility list. See decisions 023 to 027.
- Truth set: 16 checkpoints, 0 missed, 0 false splits, one unreachable state never reported. The set is small and synthetic.
- Found by measuring: reading a 10,000-node page took 220 ms because of a sibling count that grew with the square of the page; it now takes 13 ms. Clicks after the recording limit were reported as doing nothing. Keys inside covered regions were saved.
- Firefox and WebKit passed the one-address, screenshot and history test once on Windows with separately downloaded builds. The normal suite skips them when they are not installed.
- Full `pnpm run ci` passed: 128 tests passed, 2 skipped. The packed release ran with only its declared dependencies linked in. A clean registry install of this build was not run. CI first caught a scan race between processes and a tab order that changed an existing keyboard path; both were fixed.
- Not verified: browsers on Linux (system libraries were missing), macOS, real phones or emulators, Electron, WebView2, Flutter, a screen reader, and any outside developer.

## 2026-12-12 — state-aware capture planning

- Started a local-only assessment of same-page changes, element identity and cross-platform coverage for the next implementation brief.
- Completed a bounded source-parser probe and comparison with existing saved capture metadata. Updated the private plan and reader. Verified local links, copy-block selection with a mock clipboard, search and layout at 1440 and 390 px. No target app was started and no product code changed.

## 2026-12-12 — post-implementation review

- Started checking developer and agent answers against small independent examples and the repository test suite.
- Reproduced search cursor omissions, inaccessible direct users, stale impact results, post-budget response growth, unsupported handler attribution and unrelated pending traffic affecting diagnosis. Recorded local reproduction and test recommendations. No product changes. After an environment-specific video failure and a transient demo startup failure, a standalone full CI rerun passed all 87 tests, lint, licences and package checks.

## 2026-12-12 — source index, evidence path and workspace

- Added `src/project/`, `clearview scan`, `clearview project`, the orders example, the rebuilt gallery navigation, sample states, comparison tools, safe review writes and claims, trace and test-report imports, runbooks and Documents. Setup and the map now use the shared package reader. See decisions 019 to 022.
- Fixed on the way: duplicate app IDs, Vue labelled as React Router, renumbered ports and an invented app on port 3000; manifest warnings lost before they reached the index; Clear View's own output changing the snapshot.
- Measured on Windows 11, i7-13620H, Node 22.21: 10,041 files cold 6.0 s, unchanged 0.9 s; 50,201 files cold 29.9 s, unchanged 4.2 s, warm answer p95 10.5 ms, peak memory 777 MB. One run each, generated files. Answers on the small fixture were 28% to 64% smaller than the files they replace, and 98% smaller on this checkout.
- The combined test stage did not stall again: it finished in 51 s before any change. CI now prints each test as it runs and stops a step after 15 minutes.
- Not verified: Linux and macOS, a screen reader, and any outside developer. Linking a 50,000-file project pauses the local server for up to 2 s.

## 2026-12-12 — documentation refresh

- Started reorganizing the documentation around user tasks and separating local planning material from shared reference pages.
- Refreshed navigation, setup, simple guide, FAQ and map interpretation. Kept proposed behaviour in a Git-ignored local handbook. Verified links, desktop and phone navigation, search and page widths in the standalone reader. Product code unchanged.
- Lint passed. Standalone tests passed 46 with 3 skipped. Stopped a repeated CI run that remained in the combined test stage. Browser suite completion, licence and pack checks remain unconfirmed.

## 2026-12-12 — repository intelligence planning

- Started a source and gallery review to prepare a reusable implementation prompt for project discovery, workflow tracing and agent collaboration.
- Finished the implementation prompt. Reproduced duplicate IDs, Vite/Vue misclassification and port reassignment in a temporary pnpm workspace. Reviewed the saved Overview image. No product behaviour changed.
- Checked all 25 local prompt links. Lint passed and pnpm test reported 46 passed, 3 skipped. Stopped pnpm run ci after the combined test stage remained silent for over six minutes. Full browser and packaging verification remains open.

## 2026-12-02 — testing workspace

- Started the testing-first redesign, fixture journeys, screen-level reviews and in-session agent handoff.
- Rebuilt the Overview, navigation, journey inspector and review drawers. Added serverless fixture runs, response and timing expectations, native viewports, playback rates, resource evidence, screen reviews and editable requests. Review decisions retain the exact candidate. The MCP server can publish task changes to subscribed clients.
- Verified the dispatch fixture without an application server, including all three demo assertions. Exercised a live journey, fixture failures, mobile keyboard navigation, both themes, resource measurements on Windows, and the review path that sends an incomplete fix back. Broader API schemas, uninstrumented worker internals and customer pilot results remain outside the evidence gathered here.
- Full `pnpm run ci` passed after the final journey and review updates, including Chromium end-to-end tests.

## 2026-12-02 — product direction and market review

- Started a review of shipped capabilities, competing workflows and first-person reviews to select the next release priority.
- Compared six alternatives and reviewer accounts across four products. Replaced the earlier rebuild sequence with a proposed release for reviewing a specific recapture against the original request. Updated roadmap priorities and defined a six-developer pilot. Demand and repeat use still need field validation.
- Checked the review controls and snapshot storage against the plan. Repository CI passed, including browser tests, licence checks and package validation.

## 2026-11-28 — Windows release verification

- Both hosted Windows jobs exposed a path alias mismatch during prototype comparison. Canonicalize the repo and output directories before checking containment. The 0.2.0 public package installed and initialized successfully from a clean project.

## 2026-11-28 — public 0.2.0 release

- Prepared the GitHub release package and versioned installation instructions. The public npm registry has no clear-view package. Browser setup uses the Playwright version verified with this release.

## 2026-11-28 — project introduction and visual identity

- Reworked the project homepage around a generated refinement of the original mark, a real demo capture and a reproducible first task. Checked the final logo and screenshot.

## 2026-11-28 — from findings to reviewed changes
- Shipped the observation → expected outcome → acceptance → before/after review workflow. Task-scoped Git previews support selective adoption. Added native JUnit import, iOS screenshot support, observed search directives, Search Console imports, supplied crawler-policy checks and process snapshots.
- Redrew the winged-eye mark with an indigo, paper and amber palette. Added persistent sidebar modes, a source-backed reference lab, saved references, PNG/GLB review and named local model adapters. The demo uses the updated assets.
- Verified the demo, Chromium workflows, worktree selection and whole-preview promotion, PNG/GLB handling, duplicate-generation protection, ComfyUI queue/collection with a test server, actual Windows process inspection and real WordPress search. Both themes passed Overview and Reference lab width checks and serious/critical axe checks at desktop and phone sizes. Native simulator execution and GPU inference require the configured toolchain.

## 2026-11-28 — evidence and workspace usability
- Traced capture, audit, review and MCP paths. Fixed stale screenshot references on failed recapture, unavailable measurements receiving passing scores, skipped links counted as checked, and the managed server stopping before link checks. Removed a duplicate gallery build and per-note manifest reads.
- Added targeted source watching, idle Overview refresh, compact health reads and Android task attachments. Prioritized actual captures and their findings on the Overview.
- Verified the demo, two sequential watch-triggered browser captures, PNG import, failure regressions and full CI. Rendered both themes at 1440×900 and 390×844. Demo MCP health output measured 287 bytes versus 3,652 for full detail.
- ADB reported no attached devices. Live-device capture and native journey automation remain unverified. The watcher maps one explicit source file to one screen and device.

## 2026-11-28 — validation pass (Claude Code)
- Reviewed the 0.1.1 redesign and workspace rebuild (capture API, device presets, agent routing file, journey trace, settings inventory, integrations). No defects found: the capture endpoint needs JSON and same-origin, routing input is validated, traces keep only allow-listed route labels and Server-Timing phases.
- Checked every gallery view (Overview, Screens, Journeys, Health, Project map, Agent board, References, Integrations) in light and dark at 1440×900 and 390×844: no page or console errors, no sideways scroll, no serious or critical axe-core violations.
- Fixed: CI on Node 20 failed because pnpm 11 needs Node 22.13+ (and Node 20 is end of life). CI now runs Node 22 and 24; `engines` and the docs say 22.13+. README labels match the current navigation. Notices credit the generated artwork.
- Verified: `pnpm ci` (26 tests including the browser end-to-end run).
- Note for whoever started it: a `clearview up -c examples/basic/clearview.config.mjs` from 16:31 is still running and holds port 4455 without answering; it was left alone.

## 2026-11-28 — secret-scan precision (Claude Code)
- A real-project run reported 8 possible secrets; 7 were tests, an `.env.example` and an `autocomplete` value. Low-confidence rules now skip non-runtime paths and need secret-looking values (`looksSecret`). Same project now reports 1 (a real hard-coded dev database password).
- Added a fallback for locating `mermaid.min.js` after one unreproducible resolve failure.
- Verified: `pnpm ci`.

## 2026-11-28 — Workspace rebuild
- Shipped the Overview, searchable screen library, device comparisons, task layouts, and configurable agent routing in the local demo. Added reference prompts and setup recipes for compatible CLI and MCP clients.
- Generated the Overview, Journeys and Project map concept sheet and packaged original header artwork. Applied gradient cards and the revised layered-screen mark. Used Open Design’s utility direction and linted a local screenshot export.
- Recorded a demo click, its HTTP request and the backend phases the demo reports. Added the searchable setting-name inventory and exposed both evidence views in the CLI and MCP.
- Verified desktop and phone layouts in Chromium in light and dark themes with reduced motion. Checked keyboard controls, axe-core, the device capture flow, agent routing, trace privacy and the names-only settings inventory. `pnpm ci` passed. The demo preview is available on port 6464.

## 2026-11-28 — 0.1.1 gallery redesign
- Rebuilt the gallery around the capture, with a new focus mark and slate palette, direct page notes, a keyboard-accessible note dialog and a task-first Agent board.
- Saved four roadmap ideas in the local demo review for agent connections, reference search, reference curation and component recommendations. The preview uses port 6461 because the default port was occupied.
- Verified the gallery in Chromium at desktop and phone widths in light and dark themes with reduced motion. Used axe-core to check Pages, the note dialog, Agent board, Health, Map and Journeys. All `pnpm ci` checks passed, including the keyboard note workflow and point and area interactions.

## 2026-11-28 — 0.1.0 initial build (Claude Code)
- Started from a prototype built for one client project (capture, user flow, gallery, Open Design export) and generalised it into Clear View.
- Built: config + setup, route discovery, capture with checks and measurements, journeys with video, review notes and server, task pipeline (Codex/Claude), MCP server, health audit, stress test, maps (UI, infra, DB), agent index, exports, plugins, gallery redesign (Simple mode, themes, point-and-note), docs, tests, local CI.
- Verified: `pnpm ci` locally (lint, 23 unit tests + e2e on `examples/basic`, licence check of 131 production packages); gallery checked in Chromium at 1440×900 and phone width, light and dark; full run on a client project's local staging (private, not committed).
- Left: logo and brand artwork (owner will provide from the vision in `docs/brand.md`); npm publish; GitHub Actions minutes may be limited, so CI also runs locally.

## 2026-11-28 — `expectStatus` for deliberate error pages (Claude Code)
- Found while setting Clear View up in a client project: every not-found screen was counted as broken (HTTP 404 + "not found" wording), lowering the score for correct behaviour.
- Added the `expectStatus` screen option (`src/capture/checks.mjs`, `capture.mjs`, types, `docs/configuration.md`) and `test/expect-status.test.mjs`. `pnpm test` 28/28, lint ok.
- Link check skips a page's links to its own address (not-found pages were reported as linking to a broken page: themselves).
