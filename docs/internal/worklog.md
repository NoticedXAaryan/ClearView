# Worklog

Newest first. Start an entry when you begin (what and why); close it when you finish (what changed, how it was verified, what is left).

## 2026-11-28 — 0.1.0 initial build (Claude Code)
- Started from a PicoBooth-only prototype (`scripts/ui-gallery`: capture, booth flow, gallery, Open Design export) and generalised it into Clear View.
- Built: config + setup, route discovery, capture with checks and measurements, journeys with video, review notes and server, task pipeline (Codex/Claude), MCP server, health audit, stress test, maps (UI, infra, DB), agent index, exports, plugins, gallery redesign (Simple mode, themes, point-and-note), docs, tests, local CI.
- Verified: `pnpm ci` locally (lint, 23 unit tests + e2e on `examples/basic`, licence check of 131 production packages); gallery checked in Chromium at 1440×900 and phone width, light and dark; full run on PicoBooth local staging (private, not committed).
- Left: logo and brand artwork (owner will provide from the vision in `docs/brand.md`); npm publish; GitHub Actions minutes may be limited, so CI also runs locally.
