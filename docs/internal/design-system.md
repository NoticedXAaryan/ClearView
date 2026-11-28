# Gallery design system

Everything lives in `src/gallery/client/app.css` (tokens and components) and `app.js` (markup via the `h()` helper).

## Principles

1. **Calm first.** Neutral surfaces; colour is reserved for meaning (status, owner) and for the brand gradient in a few places.
2. **One way to do each thing.** Navigation lives in the sidebar; page actions in the top bar; preferences in the settings menu. Nothing important hides behind hover.
3. **Point, don't fill in.** Notes need only text. Type and owner are guessed and editable in one tap. No severity, no required fields.
4. **Plain words by default.** Simple mode is on; technical detail (paths, timings, rule ids, commands) appears only when it is off.
5. **Both themes are first-class.** Light, Dark and Auto (follows the OS). The choice lives in the settings menu and persists in `localStorage` (`clearview:theme`); an inline script in `index.html` applies it before first paint.

## Tokens

Neutral: `--bg`, `--panel`, `--panel-2`, `--canvas`, `--ink`, `--ink-2`, `--muted`, `--line`, `--line-2`. Status: `--ok`, `--warn`, `--bad`, `--info` with `-soft` backgrounds. Owners: `--codex` (violet), `--claude` (amber), `--human` (teal). Pins: `--pin` (rose). Brand: `--grad` (violet → purple → teal), `--grad-soft`, `--mesh` (three soft radial glows behind screenshots and pages). Radii `--r` 14 px, `--r-sm` 10 px. Shadows `--shadow-sm`, `--shadow`, `--shadow-lg`.

Dark values are defined twice: under `prefers-color-scheme: dark` (when not forced light) and under `[data-theme="dark"]`. Change both together.

## Where the gradient is allowed

Brand name in the sidebar, logo tile glow, primary buttons, the active navigation item and page (soft), the health hero card, step numbers on the Tasks page, empty-state badges, the selected note type. Not on text blocks, tables or status colours.

## Components

Sidebar (brand, nav with counts, search, filters, page list, footer with help, mode label and settings), top bar (sticky, frosted), segmented control (`.seg`), buttons (`.btn`, `.primary`, `.ghost`, `.icon`, `.sm`), tags (`.tag` + tone), notes (`.note`), owner chip (`.who`), kind and state chips, composer, cards, score tiles, health ring, problem rows, board columns and task cards (thumbnail crops the screenshot around the pin), diagrams with zoom controls, overlay sheet, toast.

## Motion

Short (120–200 ms) fades and lifts on screenshots, the composer, the settings menu and task cards, all inside `prefers-reduced-motion: no-preference`.

## Copy

Sentence case. Verbs on buttons ("Save note", "Looks good", "Not yet"). No jargon in Simple mode; every finding title comes from `src/explain.mjs`.

## References

Patterns follow widely used product UIs and popular dashboard work on Dribbble and Pinterest boards: frosted sticky headers, soft mesh gradients, segmented controls, kanban boards with image thumbnails, score rings. They are general conventions, not copies of any specific design.
