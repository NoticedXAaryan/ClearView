# Using the gallery

Open it with `clearview serve` (or `clearview up`). It runs at http://localhost:6450 on your machine only.

## Pages

- The sidebar lists every page, grouped by app, with a status dot and the number of open notes. Use the search box or the **Problems** / **With notes** filters.
- The top bar shows the page name, a Desktop/Phone (and any other device) switch, previous/next, and **Open** to visit the real page.
- Finding chips sit above the screenshot. Click one to see what it means and why it matters.

## Pointing at things

- **Click** the screenshot to drop a numbered pin. **Drag** to mark an area.
- Write what should change. Type keywords naturally ("icon", "animation", "spacing", "typo") and Clear View picks the type; tap another type if you prefer. Add `@codex` or `@claude` to choose who does it, or `#asset`, `#motion`, `#design`, `#fix`, `#copy`, `#idea` to set the type.
- Paste reference links (Pinterest, Dribbble, Behance, Figma, Mobbin or any site) in the note or the links field. Phrases such as "make it Pinterest worthy", "premium", "minimal" or "playful" add a concrete style brief for the agent.
- Attach or paste images (PNG, JPEG, WebP, GIF, up to 8 MB).
- `Ctrl/⌘ + Enter` saves, `Esc` cancels.

## Notes panel

Each note shows its number, who owns it, its type and its state. Buttons: **Mark done**, **Reply**, delete. Notes in "Ready to check" show **Looks good** and **Not yet**.

## Journeys

The video jumps to the step you select; each step's screenshot accepts pins like a page.

## Health

Overall score, six area scores, what to fix (most common first, explained), slowest pages, security, broken links and pages not yet checked. See [health checks](health-checks.md).

## Map

Tabs for how pages connect, infrastructure, and each database. Drag to pan, Ctrl/⌘ + scroll or the buttons to zoom. Large databases open "by area"; pick "one table and its links" to focus. See [maps](maps.md).

## Tasks

A board with To do, In progress, Ready to check and Done. Click a card's picture to jump to the spot. Click the owner to hand a task to someone else. Simple mode off shows copyable agent commands.

## Settings and keys

The gear menu holds the theme (Light, Dark, Match system) and Simple mode. Keys: `←` `→` previous/next, `1`–`9` device, `/` search, `T` theme, `S` Simple mode, `?` help, `Esc` close.

Opened as a file (without `clearview serve`), notes stay in the browser; export them from Tasks and run `clearview review import <file>`.
