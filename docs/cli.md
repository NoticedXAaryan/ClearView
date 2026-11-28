# Command reference

Run `clearview help` for the short version. All commands accept `-c, --config <file>`.

| Command | What it does |
|---|---|
| `clearview` | First run: same as `setup`. Afterwards: same as `up`. |
| `clearview setup [--agents] [--force]` | Detect apps and schemas, write `clearview.config.mjs`, update `.gitignore`; `--agents` adds notes to `AGENTS.md`/`CLAUDE.md`. |
| `clearview up [--no-serve] [--no-deps]` | Capture, journeys, map, audit, build, then serve. |
| `clearview doctor` | Check config, browser, that apps answer, and that credentials resolve. |
| `clearview discover [--json]` | List routes found in code and the screens that will be captured. |
| `clearview capture [--app id] [--device name] [--only regex]` | Screenshot pages with checks. |
| `clearview devices [--json]` | List additional presets and their viewport dimensions. |
| `clearview flows [--flow name]` | Run journeys. |
| `clearview trace "<journey>" [--json]` | Read actions, request metadata and available backend phases for a recorded journey. |
| `clearview settings [--only <name>] [--json]` | Find environment variable names, declarations and uses from the infrastructure map. |
| `clearview map` | Databases and infrastructure. |
| `clearview audit [--no-deps]` | Health report. |
| `clearview stress [--concurrency 8] [--seconds 10] [--app id] [--allow-remote]` | Load test public pages. |
| `clearview explain` | Plain-language health summary. |
| `clearview build` | Rebuild the gallery from existing data. |
| `clearview serve [--port 6450]` | Serve the gallery and the notes API on 127.0.0.1. |
| `clearview coverage [--json]` | Routes in code versus captured. |
| `clearview tasks [--agent a] [--state s] [--json]` | List tasks. |
| `clearview tasks next --agent a` | Print the next brief and mark it started. |
| `clearview tasks brief <id>` | Print a brief. |
| `clearview tasks start <id> --agent a` | Mark started. |
| `clearview tasks done <id> --agent a [--note t] [--output file]… [--final]` | Hand work back. |
| `clearview tasks approve <id>` / `reopen <id> [--note t]` / `assign <id> --to a` | Review and reassign. |
| `clearview review list [--open] [--json]` | List notes. |
| `clearview review add --screen id --device d --x 0.5 --y 0.2 --text t [--link url]…` | Add a note from the command line. |
| `clearview review reply <id> --text t` | Reply. |
| `clearview review resolve <id> [--note t]` / `reopen <id>` | Close or reopen. |
| `clearview review import <file>` | Merge notes exported from the browser. |
| `clearview review md` | Rewrite `REVIEW.md` and `TASKS.md`. |
| `clearview mcp` | MCP server over stdio. |
| `clearview agents` | Refresh the Clear View block in `AGENTS.md`/`CLAUDE.md`. |
| `clearview agents list [--json]` | List registered owners and task defaults. |
| `clearview agents add <id> "<name>" [--note "<strengths>"]` | Register a custom task owner. |
| `clearview agents route <type> --to <id>` | Change the recommended owner for one task type. |
| `clearview connect <client>` | Print setup for `codex`, `claude`, `antigravity`, `cursor` or `mcp`. Use `lazyweb` for its hosted MCP URL. |
| `clearview references "<query>" [--json]` | Print search links and a reusable design research brief. |
| `clearview export images [--out dir]` | Copy screenshots and journey steps. |
| `clearview export pdf [--device d] [--out file]` | PDF book with pins and notes. |
| `clearview export open-design [--project id] [--dry-run]` | Open Design artifacts. |

Environment: `CLEARVIEW_AUTHOR` (name on notes), `CLEARVIEW_QUIET=1` (less output), `CLEARVIEW_DEBUG=1` (stack traces), `OD_BIN`, `OD_ELECTRON`, `OD_DAEMON_URL`.

## Keep a screen current

From your project, run:

```sh
clearview watch src/settings.tsx --screen web/settings --device phone
```

Use the ID from the screen index and a device from your config or the presets. Watch captures immediately, then checks that file once per second. Saves during a capture trigger a follow-up. A failed capture retries on the next save. Ctrl+C finishes the active capture and stops the watcher. Use a running development server with hot reload, or configure one under webServer. Watch updates screenshots, per-screen checks and the gallery. The project health report retains the date of its last audit. Run `clearview up` for a fresh project-wide audit. A served, visible Overview checks for a completed gallery build every 15 seconds when focus is on the page body.

## Android screen evidence

Open the app screen you want to review. Create a task with `clearview review add --screen android/settings --text "Check the settings screen"`, or use an existing task. Select the device if several are connected:

```sh
clearview android <task-id> --serial emulator-5554
clearview android <task-id> --png settings.png
```

Live capture uses the Android SDK Platform Tools on PATH and an authorized device. The command reads the current display, including any visible system UI. PNG attachments up to 8 MB live in the review directory and appear in the task brief. Native screen discovery, app builds and native accessibility checks are outside the current Android workflow. [Android Debug Bridge screenshot reference](https://developer.android.com/tools/adb)

See the [project review guide](project-review.md) for client setup, prototype promotion, process inspection, iOS capture and search performance imports.
