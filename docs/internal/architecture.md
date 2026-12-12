# Architecture

Clear View is a Node.js CLI (ES modules, no build step) plus a static browser gallery. Everything runs on the user's machine.

## Pipeline

```
config (clearview.config.mjs)
   │
   ├─ discover ── routes from source (Next app/pages, React Router) + config screens → plan
   ├─ capture ─── Playwright: per (auth profile × device) context → screenshot + checks + measurements → manifest.json
   ├─ flows ───── user scripts with step() → step screenshots + video → manifest.json (flows)
   ├─ map ─────── db readers + infra scanner → map/map.json, MAP.md, *.mmd, *.dbml
   ├─ audit ───── manifest + repo + npm audit + link checks → health.json, HEALTH.md
   ├─ build ───── coverage + UI map + agent index + data.js + index.html + assets/ → static gallery
   └─ serve ───── 127.0.0.1 HTTP server: gallery files + notes API → clearview-review/
                       ▲
   agents ─── CLI (`tasks …`) or MCP (`clearview mcp`) read/write the same clearview-review/comments.json
```

`src/project/` sits beside this pipeline and needs no config. `inventory → packages → parse → graph → snapshot`, then `query.mjs` answers for every caller:

| Module | Role |
|---|---|
| `inventory.mjs` | One record per file, ignore rules, sensitive files by name only, partial results with a reason |
| `packages.mjs` | Workspaces, packages, targets, declared edges, port conflicts |
| `parse.mjs` | Structure of one file. Raise `PARSER_VERSION` when extraction changes |
| `graph.mjs` | Module resolution, symbols, routes, endpoints, requests, tables |
| `snapshot.mjs` | Incremental scan, content-based snapshot ID, atomic generations (the last three are kept) |
| `query.mjs` | `summary find explain path impact why context changes`, budgets and cursors |
| `runtime.mjs`, `traces.mjs`, `history.mjs` | Recorded steps, imported traces, run history and grouped findings |
| `docs.mjs`, `runbook.mjs`, `reports.mjs`, `corrections.mjs`, `lockfile.mjs`, `git.mjs` | Guides, prerequisites, test results, corrections, installed versions, changed paths |

The server exposes questions under `/api/project/*` and refuses `project/`, `traces/` and the history files as static paths. `data.js` gets a bounded summary from `galleryProjection`, never the graph.

To support another framework, add its manifest clue in `packages.mjs`, its extraction in `parse.mjs`, and a fixture with expected answers in `test/project.test.mjs`. Unsupported parts must leave the rest of the project usable.

## Files Clear View writes

In the user's project:

| Path | Committed? | Contents |
|---|---|---|
| `clearview.config.mjs` | yes | apps, devices, auth profiles (references to secrets, not values), flows, map, agents |
| `clearview.secrets.json` | **no** (git-ignored) | test passwords etc. |
| `.clearview/` | **no** (git-ignored) | `manifest.json`, `shots/`, `flows/`, `map/`, `health.json`, `HEALTH.md`, `MAP.md`, `COVERAGE.md`, `coverage.json`, `index.json`, `AGENT_INDEX.md`, `stress.json`, `data.js`, `index.html`, `assets/`, `export/` |
| `clearview-review/` | yes | `comments.json` (source of truth for notes and tasks), `agents.json` (optional routing and roster overrides), `project.json` (corrected detections), `expected.json` (findings marked as expected), `journeys.json` (steps added by a person), `REVIEW.md`, `TASKS.md`, `attachments/`, `assets/<task>/` (agent deliverables) |

## Key shapes

**manifest.json** `{ project, generatedAt, apps: [{ id, name, baseUrl, routes: [{ pattern, source, router, excluded }], skipped }], screens: [Screen], flows: [Flow] }`

Screen: `{ id: "<appId>/<slug>", app, appId, name, path, url, pattern, source, auth, shots: { [device]: Shot } }`

Shot: `{ file, status, finalUrl, title, heading, issues: [Issue], capturedAt, viewport, perf: { ttfb, domReady, load, lcp, cls, requests, kb }, a11y: [{ id, impact, help, nodes, target }], headers, meta, links }`

Issue: `{ kind, severity: "error"|"warn"|"info", message, detail?, rule? }` — every `kind` must exist in `src/explain.mjs`.

**comments.json** `{ version: 1, comments: [Note] }`

Note: `{ id, screen | flow+step, device, x, y | box: { x, y, w, h }, text, author, links, attachments, replies, context, kind, owner, state: todo|doing|review|done, status: open|resolved, log, outputs, inputs?, parent?, blockedBy?, createdAt, updatedAt }`. Coordinates are fractions of the screenshot. `status` is kept for compatibility and mirrors `state === "done"`.

## Modules

- `config.mjs`: `normalizeConfig` fills defaults; `resolveSecret` handles `{ env }`, `{ file, key }`, functions and strings.
- `discover/index.mjs`: pure functions over the file system; `planScreens` merges discovered routes with config screens and applies `params` (global or per-pattern), `public`, `exclude`.
- `capture/watch.mjs` observes one source file and serializes targeted recaptures. The gallery publishes `revision.json` after a build so an idle served Overview can refresh.
- `capture/android.mjs` attaches a PNG from an authorized ADB display or local file to an existing task.
- `capture/browser.mjs`: launches Chromium (falls back to installed Chrome), builds contexts per device, signs in (form, script, storageState) with one retry.
- `capture/checks.mjs` + `analyze/page.mjs`: findings from the response, DOM, console, network, Performance API and axe-core.
- `capture/flows.mjs`: runs user flows with `step`, `click` and `openPage`, records video and stores step times. `capture/journey-trace.mjs` attaches action and same-origin request metadata to each step.
- `capture/observe/page.mjs` is serialised into the page and may use nothing outside its own body. `recorder.mjs` turns its messages into states, observations, elements and transitions, and writes `.clearview/states/<run>.js`. `import.mjs` writes the same shape from native trees.
- `capture/privacy.mjs`: the one place that cleans addresses and labels and decides when video is allowed.
- `project/states.mjs`: answers about recordings, shared by the CLI, the server and MCP. They work without a source index.
- `project/scan-worker.mjs`: large scans for long-lived servers.
- `platform/capabilities.mjs`: the only list of support claims.
- `agents/tasks.mjs`: routing, roster, state transitions, asset follow-ups and `taskBrief`. The gallery receives the same note patterns and resolves owners against the same roster.
- `agents/mcp.mjs`: JSON-RPC 2.0 over stdio, protocol `2025-06-18`, tools only.
- `analyze/audit.mjs`: scores, security, secrets (`git ls-files`), dependency audit (pnpm/npm/yarn), broken links (never follows sign-out links).
- `map/db/*`: every reader returns the shared model in `model.mjs`; `map/infra.mjs` builds a graph of nodes/edges/env names and renders Mermaid.
- `gallery/build.mjs`: writes `data.js` (`window.CLEARVIEW = …`, safely inlined) and copies client assets; `gallery/client/app.js` renders everything with a tiny `h()` helper.
- `gallery/client/states.js` holds the States view and element inspector, and loads one recording at a time.
- `gallery/client/workspace.js` holds Home, search, Explore, evidence, comparison and Documents. `app.js` keeps the router, capture, journeys and tasks, and passes its helpers in.
- `review/server.mjs`: static files, notes, routing and one-screen captures. The server uses a host allow-list and checks request origins before writes. Media routes use path containment and support video ranges.
- `plugins.mjs`: loads plugin modules/objects, runs hooks, exposes plugin commands.

Review notes can include captured evidence, acceptance checks, baseline and preview image references, asset settings and generation results. Uncommitted screenshots are deduplicated under `.clearview/baselines/`. Optional mobile, crawler-policy and Search Console reports live in the output directory. Named local asset adapters and Git prototype commands run only on explicit requests.

The manifest labels live and fixture runs and records fixed device IDs for apps that declare native dimensions. Journey checkpoints store measured duration, declared check outcomes and browser resource usage. Their request trace keeps route labels, completion, status and configured backend timing phases. Fixture responses are supplied by the project and unmatched browser requests are blocked. The review record keeps each checked candidate and the outcome it supported. The local MCP server publishes an opt-in task update resource.
