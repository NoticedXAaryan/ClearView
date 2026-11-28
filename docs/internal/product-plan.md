# Clear View product plan

Clear View gives a team a shared view of the product it is shipping. Start with a real captured screen or journey, understand what needs attention, compare behaviour across devices, and send a concrete brief to the right person or agent. Review the result in the same workspace.

## What already works

- Discover routes, capture screens and record journeys from the local app.
- Check page errors, mobile layout, accessibility and performance. Inspect page, infrastructure and database maps.
- Leave a page note or pin an issue to a screenshot. Review tasks through the gallery, CLI or MCP.
- Export captures, PDF and Open Design artifacts.

## Rebuild sequence

1. **Brand and shell.** Create a split-pane mark that reads at favicon size. Pair a plum rail, pale lilac surfaces and spectral gradient cards with an accent for annotations. Give all screens a consistent header, navigation and focus treatment.
2. **Overview.** Show capture freshness, coverage, health, and tasks that need a decision. Put actual captures above explanatory copy. Link every summary to the place where someone can act on it.
3. **Screens.** Add a searchable screenshot library and viewer tabs for a single capture, comparison, and checks. Compare actual captured layouts at named laptop, phone, foldable and tablet sizes. Let people select an uncaptured preset and capture that page on demand. Explain that device presets emulate a viewport and inputs.
4. **Journeys, health and maps.** Keep recordings, checks and diagrams in their own views. Link a recorded step to its requests and allow-listed backend phases. Give each project setting its own searchable declaration and usage entry.
5. **Agent board and integrations.** Show work states before setup. Choose a recommended owner by work type and make assignments editable. Provide connection recipes for Codex, Claude Code, Antigravity and editors that accept MCP, plus the CLI for custom agents. Use the same routing configuration for the browser, CLI and MCP.
6. **Design research.** Start with a component-specific query, source links and a research brief that a compatible agent can take to Lazyweb or other reference sources. Keep the selected references with the task and ask for rationale and accessible alternatives. Reuse the existing Open Design export for handoff.

## Future milestones

- Add authenticated provider adapters for in-app reference search where each provider offers a supported interface. Store provenance and rank relevance and usefulness before increasing source count.
- Add a capture history and visual diffs linked to a task's review state.
- Add a guided first-run flow for people who have never used a terminal.

## Research decisions

- Use a gallery for recognition and keep screen metadata close to the image. Pinterest-style discovery helped frame the library, and the project overview puts action ahead of browsing. [Dashboard reference collection](https://note.com/moqup_hei/n/nac34e30542d7) · [Project status and tasks study](https://dribbble.com/shots/26979961-Project-Status-Tasks-Dashboard-UI)
- Keep annotated captures and notes visible together. Put comparison and checks in distinct tabs so the cursor stays in the same part of the workspace. [NotchNote QA design study](https://dribbble.com/shots/27184994-NotchNote-QA-A-Design-QA-Tool)
- Label presets by device and viewport so users can reproduce the layout from the CLI. [Playwright device emulation](https://playwright.dev/docs/emulation)

## Acceptance

On a fresh local demo, someone can find a screen, compare two device captures, see what needs attention, write a note, choose an owner and find the resulting task. Existing projects retain their screenshots, notes and named devices. A custom agent can receive the same task through CLI or MCP. Verify light, dark, mobile, keyboard and reduced motion in Chromium. Run the repository CI.
