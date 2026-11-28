# Gallery design system

The gallery uses plain browser CSS and JavaScript in `src/gallery/client/`. The primary job is to inspect a capture and leave feedback. The navigation rail, capture workspace and notes each have a distinct surface.

## Colour and typography

- Light mode uses warm paper surfaces and ink text. Dark mode uses blue-black. The rail is indigo in both themes.
- Amber marks primary actions and selection. Clay identifies screenshot annotations. Health and task states use labels alongside colour.
- The Overview uses an evidence list and a compact project status column. Captures with findings appear first.
- Bahnschrift with system fallbacks carries headings. The rest of the interface uses system sans serif. Monospace is reserved for paths, commands and measurements.
- The Clear View mark pairs a faceted iris with a winged upper lid. The same mark appears on the rail and in the favicon.

## Layout and interaction

- On desktop the rail can expand, collapse to labelled icons or hide entirely. The header restores it and the choice persists. The sidebar groups the workspace and collaboration views. On narrow screens it opens from the navigation button and closes with Escape or the backdrop.
- The Overview leads with a concrete project status and then shows real captures. The screenshot library is searchable from the main column on every viewport.
- Screen tabs use arrow keys and preserve their state in the URL. Device controls stay above the screen. Page notes sit alongside the capture when there is room and underneath it on narrower screens.
- Add note works from the keyboard and the screenshot accepts points and areas. Both paths use the same dialog. Optional settings sit behind a disclosure.
- Agent board supports board and list layouts. Integration setup and routing have a dedicated view. The note composer shows the recommended owner and gives the user a direct override.
- Journeys links recording and request tabs through a shared step selector. Request rows show timing, method, route and outcome. Backend phases and setting locations open on demand.
- Respect visible focus, explicit theme overrides and reduced-motion preferences. Theme is applied before the first paint and persists in `localStorage`.
