# Gallery design system

> Updated 12 December 2026. Tokens in `workspace.css` override `app.css`: canvas `#F7F7F3` / `#101623`, surface `#FFFFFF` / `#1B2538`, ink `#172238` / `#F2F5FA`, links and selection `#34489A` / `#B7C7FF`. Amber `#F6BC62` with dark ink is kept for one primary button per task. Corners are 8 px, lists use dividers instead of cards, and the darkest background belongs to the navigation and image stage.

The signature element is the **evidence path**: an ordered list of screen, page, action, request, handler, code and table. A thick line was seen in a run, a thin line is in source, and a dotted line with its reason is not confirmed. It turns vertical below 900 px. Never draw a likely link as solid.

The gallery uses plain browser CSS and JavaScript in `src/gallery/client/`. The primary job is to inspect a capture and leave feedback. The navigation rail, capture workspace and notes each have a distinct surface.

## Colour and typography

- Light mode uses warm paper surfaces and ink text. Dark mode uses blue-black. The rail is indigo in both themes.
- Amber marks primary actions and selection. Clay identifies screenshot annotations. Health and task states use labels alongside colour.
- The Overview leads with the most relevant saved capture, its named device and a direct link to its checks. An indigo preview stage keeps the image at its captured aspect ratio. Below it, the screen, journey and change-review links give each testing workflow a clear entry point.
- Bahnschrift with system fallbacks carries headings. The rest of the interface uses system sans serif. Monospace is reserved for paths, commands and measurements.
- The Clear View mark pairs a faceted iris with a winged upper lid. The same mark appears on the rail and in the favicon.

## Layout and interaction

- On desktop the rail can expand, collapse to labelled icons or hide entirely. The header restores it and the choice persists. The sidebar groups the workspace and collaboration views. On narrow screens it opens from the navigation button and closes with Escape or the backdrop.
- The Overview leads with a concrete project status and then shows real captures. The screenshot library is searchable from the main column on every viewport.
- Screen tabs use arrow keys and preserve their state in the URL. Device controls stay above the screen. Page notes sit alongside the capture when there is room and underneath it on narrower screens.
- Add note works from the keyboard and the screenshot accepts points and areas. Notes, agent briefs and help open in native modal side panels with contained scrolling. They fill the phone viewport. A short slide introduces the panel when motion is enabled. Optional settings sit behind a disclosure.
- Agent board supports board and list layouts. Integration setup and routing have a dedicated view. The note composer shows the recommended owner and gives the user a direct override.
- Journeys links recording and request tabs through a shared step selector. Request rows show timing, method, route and outcome. Backend phases and setting locations open on demand.
- Respect visible focus, explicit theme overrides and reduced-motion preferences. Theme is applied before the first paint and persists in `localStorage`.
- States reads left to right as a strip, with one image below it and facts beside it. Say what was seen first, then what is uncertain, in text rather than a tooltip. Candidates never look like confirmed sources. The element list is the keyboard route to everything the image offers by pointing.
