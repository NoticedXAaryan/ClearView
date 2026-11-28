# Using the gallery

Open it with `clearview serve` (or `clearview up`). It runs at http://localhost:6450 on your machine only.

## Overview and screens

- **Overview** shows the latest capture date, screens that need attention, project health and tasks awaiting review.
- **Screens** is a searchable screenshot library. Filter by **Needs review** or **With notes**. Open a screen to use **Capture**, **Compare** or **Checks**. Use the sidebar to move to another page.
- In **Capture**, choose a device and click **Capture screen** if it has no saved image. The gallery checks and saves that viewport. Named presets include MacBooks, iPhone, Galaxy, Pixel, foldables and tablets. They emulate viewport and input settings in the capture browser.
- In **Compare**, select two devices to see their saved layouts side by side. In **Checks**, click a finding to see what it means and why it matters.
- **Open live page** visits the app. **Download** saves the selected capture.

## Pointing at things

- Use **Add note** for feedback about the whole page. Click the screenshot to drop a numbered pin or drag to mark an area.
- Write what should change. Clear View guesses the type and owner. Open **Type, references and attachments** to select another type, add links or attach images. Add `@codex` or `@claude` to choose who does it, or `#asset`, `#motion`, `#design`, `#fix`, `#copy`, `#idea` to set the type.
- Paste reference links (Pinterest, Dribbble, Behance, Figma, Mobbin or any site) in the note or the links field. Phrases such as "make it Pinterest worthy", "premium", "minimal" or "playful" add a concrete style brief for the agent.
- Attach or paste images (PNG, JPEG, WebP, GIF, up to 8 MB).
- `Ctrl/⌘ + Enter` saves, `Esc` cancels.

## Notes panel

Each note shows its number, who owns it, its type and its state. Buttons: **Mark done**, **Reply**, delete. Notes in "Ready to check" show **Looks good** and **Not yet**.

## Journeys

Select a step to jump to it in **Recording**. In **Requests**, see which scripted click happened, which page or API requests started, and how long they took. Expand **Backend timings** when the application reports configured timing phases. Use the screenshot alongside either tab to leave a note.

Re-record older journeys to collect request metadata. Route names come from project route patterns or the journey configuration. The request inspector stores methods, statuses and durations. It omits request bodies, query values and dynamic path values.

## Health

Overall score, six area scores, what to fix (most common first, explained), slowest pages, security, broken links and pages not yet checked. See [health checks](health-checks.md).

## Map

Use tabs for page links, infrastructure, project settings and each database. In **Settings**, search a variable by name and expand it to see declarations and uses. Drag diagrams to pan, then use the zoom buttons or Ctrl/⌘ + scroll. Large databases open "by area". Pick "one table and its links" to focus. See [maps](maps.md).

## Agent board

Use **Board** or **List** to see tasks grouped by To do, In progress, Ready to check and Done. Filter by owner or reassign a task from its owner menu. Click a capture or page link to find the note. Use **Refresh tasks** to pick up changes made through an agent or the CLI.

## References and integrations

In **References**, type the design decision you are working on. Open the search links yourself or create a research task for a screen. In **Integrations**, register an agent, choose your default owner for each task type and copy MCP connection information. See [AI agents and integrations](ai-agents.md) for Antigravity, Lazyweb and CLI examples.

## Settings and keys

The gear menu holds the theme (Light, Dark, Match system) and Simple mode. Keys: `←` `→` previous/next, `1`–`9` device, `/` search, `T` theme, `S` Simple mode, `?` help, `Esc` close.

Opened as a file (without `clearview serve`), notes stay in the browser. Export them from Agent board and run `clearview review import <file>`.
