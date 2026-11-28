# Third-party software and credits

Clear View is MIT licensed. It uses the packages below at run time. None of their source is copied into this repository; they are installed by your package manager, and the gallery copies `mermaid.min.js` into your local `.clearview/assets/` folder when you build it. A full list of every production package (direct and transitive) with its licence is in [docs/licenses.md](docs/licenses.md) and is checked on every CI run by `scripts/licenses.mjs`.

## Direct dependencies

| Package | Licence | What Clear View uses it for |
|---|---|---|
| [playwright](https://github.com/microsoft/playwright) | Apache-2.0 | Drives Chromium: screenshots, sign-in, journeys, video recording, PDF export |
| [mermaid](https://github.com/mermaid-js/mermaid) | MIT | Draws the page map, infrastructure map and database diagrams in the gallery |
| [axe-core](https://github.com/dequelabs/axe-core) | MPL-2.0 | Accessibility checks on every page. Used unmodified; MPL-2.0 is file-level copyleft and allows use from MIT code. Source: github.com/dequelabs/axe-core |
| [yaml](https://github.com/eemeli/yaml) | ISC | Reads Docker Compose files for the infrastructure map |
| [pg](https://github.com/brianc/node-postgres) (optional) | MIT | Reads table and column definitions from a live Postgres database (catalog views only, read-only session) |

## Ideas and formats we build on

No code from these projects is included; we credit them because Clear View's design follows their lead.

- **Playwright's `webServer` option** inspired Clear View's `webServer` config for starting your app before a run.
- **gitleaks** (MIT) and **GitHub secret scanning** documentation informed the secret patterns in `src/analyze/audit.mjs`. Our patterns are written from scratch and are deliberately few.
- **OWASP Secure Headers Project** guided which response headers the security check looks for.
- **Google Core Web Vitals** thresholds (Largest Contentful Paint 2.5 s, Cumulative Layout Shift 0.1) are used for the speed findings.
- **DBML** (dbdiagram.io, Apache-2.0 format) is the export format for database schemas, so they open in other ERD tools.
- **Model Context Protocol** (open specification) is implemented directly in `src/agents/mcp.mjs` without an SDK.
- **Marker.io, BugHerd and Figma comments** set the expectation for pin-on-screenshot feedback; Clear View's pin and area drawing is its own small implementation.
- **Open Design** (desktop app) is supported as an export target through its own CLI; Clear View does not bundle it.

## Icons and artwork

The interface icons are simple line drawings made for Clear View (`src/gallery/client/app.js`). The Overview header artwork (`src/gallery/client/workspace-art.webp`) and the concept sheet (`docs/assets/workspace-concepts.webp`) are original images generated for this project; their prompts are recorded in [docs/internal/visual-study.md](docs/internal/visual-study.md). The current mark is provisional until the final logo described in [docs/brand.md](docs/brand.md) is supplied.
