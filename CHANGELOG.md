# Changelog

All notable changes to Clear View. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses [semantic versioning](https://semver.org).

## [Unreleased]

### Fixed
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
