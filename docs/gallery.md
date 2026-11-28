# Using the gallery

Open it with `clearview serve` (or `clearview up`). It runs at http://localhost:6450 on your machine only.

## Pages

- The sidebar groups captured pages by app and shows their status and open note count. Use **Find a page**, **Issues**, or **With notes** to narrow the list.
- **Open live page** visits the app. The **Capture** toolbar switches devices and moves between pages.
- Finding chips sit above the screenshot. Click one to see what it means and why it matters.

## Pointing at things

- Use **Add note** for feedback about the whole page. Click the screenshot to drop a numbered pin or drag to mark an area.
- Write what should change. Clear View guesses the type and owner. Open **Type, references and attachments** to select another type, add links or attach images. Add `@codex` or `@claude` to choose who does it, or `#asset`, `#motion`, `#design`, `#fix`, `#copy`, `#idea` to set the type.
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

## Agent board

The board opens on your tasks, grouped by To do, In progress, Ready to check and Done. Click a card's capture or page link to find the note. Click the owner to hand a task to someone else. Expand **How agents pick up tasks** for copyable agent commands.

## Settings and keys

The gear menu holds the theme (Light, Dark, Match system) and Simple mode. Keys: `←` `→` previous/next, `1`–`9` device, `/` search, `T` theme, `S` Simple mode, `?` help, `Esc` close.

Opened as a file (without `clearview serve`), notes stay in the browser. Export them from Agent board and run `clearview review import <file>`.
