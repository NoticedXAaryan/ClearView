# Worklog

Newest first. Start an entry when you begin (what and why); close it when you finish (what changed, how it was verified, what is left).

## 2026-11-28 — secret-scan precision (Claude Code)
- A real-project run reported 8 possible secrets; 7 were tests, an `.env.example` and an `autocomplete` value. Low-confidence rules now skip non-runtime paths and need secret-looking values (`looksSecret`). Same project now reports 1 (a real hard-coded dev database password).
- Added a fallback for locating `mermaid.min.js` after one unreproducible resolve failure.
- Verified: `pnpm ci`.

## 2026-11-28 — Workspace rebuild
- Started the reference-led workspace rebuild, device comparisons and configurable agent routing.

## 2026-11-28 — 0.1.1 gallery redesign
- Rebuilt the gallery around the capture, with a new focus mark and slate palette, direct page notes, a keyboard-accessible note dialog and a task-first Agent board.
- Saved four roadmap ideas in the local demo review for agent connections, reference search, reference curation and component recommendations. The preview uses port 6461 because the default port was occupied.
- Verified the gallery in Chromium at desktop and phone widths in light and dark themes with reduced motion. Used axe-core to check Pages, the note dialog, Agent board, Health, Map and Journeys. All `pnpm ci` checks passed, including the keyboard note workflow and point and area interactions.

## 2026-11-28 — 0.1.0 initial build (Claude Code)
- Started from a PicoBooth-only prototype (`scripts/ui-gallery`: capture, booth flow, gallery, Open Design export) and generalised it into Clear View.
- Built: config + setup, route discovery, capture with checks and measurements, journeys with video, review notes and server, task pipeline (Codex/Claude), MCP server, health audit, stress test, maps (UI, infra, DB), agent index, exports, plugins, gallery redesign (Simple mode, themes, point-and-note), docs, tests, local CI.
- Verified: `pnpm ci` locally (lint, 23 unit tests + e2e on `examples/basic`, licence check of 131 production packages); gallery checked in Chromium at 1440×900 and phone width, light and dark; full run on PicoBooth local staging (private, not committed).
- Left: logo and brand artwork (owner will provide from the vision in `docs/brand.md`); npm publish; GitHub Actions minutes may be limited, so CI also runs locally.
