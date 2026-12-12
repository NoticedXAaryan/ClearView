# Worklog

Newest first. Start an entry when you begin (what and why); close it when you finish (what changed, how it was verified, what is left).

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
