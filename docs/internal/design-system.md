# Gallery design system

The gallery uses plain browser CSS and JavaScript in `src/gallery/client/`. The primary job is to inspect a capture and leave feedback. The navigation rail, capture workspace and notes each have a distinct surface.

## Colour and typography

- The rail uses deep navy with light text. Light mode uses a slate canvas and white panels. Dark mode uses layered slate surfaces.
- Cobalt marks primary actions and selected controls. Clay identifies screenshot annotations. Health and task states use labels alongside colour.
- System sans serif carries page titles and controls. Monospace is reserved for paths, commands and measurements.
- The Clear View mark uses opposing focus corners and a single reference point. The same mark appears on the rail and in the favicon.

## Layout and interaction

- The sidebar holds navigation and a search and filter section for captured pages. On narrow screens it opens from the navigation button and closes with Escape or the backdrop.
- Page actions sit beside the heading. Capture controls sit next to the screenshot. Page notes sit alongside the capture when there is room and underneath it on narrower screens.
- Add note works from the keyboard and the screenshot accepts points and areas. Both paths use the same dialog. Optional settings sit behind a disclosure.
- Agent board starts with the four task states and keeps pickup commands under a disclosure.
- Respect visible focus, explicit theme overrides and reduced-motion preferences. Theme is applied before the first paint and persists in `localStorage`.
