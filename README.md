<p align="center"><img src="docs/assets/winged-eye.png" width="124" height="124" alt="Clear View winged eye"></p>

<h1 align="center">Clear View</h1>
<p align="center"><strong>Test the whole journey. See where it breaks. Give your agent a fix you can verify.</strong></p>
<p align="center"><a href="https://noticedxaaryan.github.io/ClearView/">Open the live demo</a> · <a href="#try-the-demo">Run locally</a> · <a href="docs/README.md">Documentation</a> · <a href="CONTRIBUTING.md">Contribute</a> · <a href="LICENSE">MIT licence</a></p>

Clear View is a local testing and review workspace for web apps. Scan a folder to see its apps and connections, or start with a screen check or a recorded journey. Follow the user's steps, inspect the requests and checks behind each step, then send a specific fix to your coding agent and review the result. For a fixed display, use its native viewport. You can explore the demos without an AI account.

To try a simulated dispatch journey with the application server turned off, run `node bin/clearview.mjs up -c examples/basic/fixture.config.mjs --no-deps` after installing the prerequisites below. The app runs in Chromium using local fixture responses, including the API response. Open **Journeys → Check dispatch queue** to inspect its steps.

![Home page of the bundled demo showing a page that scrolls horizontally and an About page returning HTTP 404](docs/assets/demo-overview.png)

The bundled demo has a deliberately wide table. Clear View shows how far it overflows and which capture it affected. Open that finding, choose **Request a fix**, and specify what success looks like in your own words. For example, “I should be able to read the page on my phone without scrolling the entire page sideways.”

## Try the demo

With Git, Node.js 22.13 or newer, and the repository’s pinned pnpm available, run:

```sh
git clone https://github.com/NoticedXAaryan/ClearView.git
cd ClearView
pnpm install --frozen-lockfile
pnpm exec playwright install chromium
pnpm run example:basic
node bin/clearview.mjs serve -c examples/basic/clearview.config.mjs
```

Open the local address printed by the server. Choose **Screens**, open **Wide table**, and inspect the desktop and phone captures. In **Changes**, open your fix request to see the same brief your connected agent can pick up. Press Ctrl+C in the terminal when finished.

## Understand a codebase first

```bash
clearview scan
clearview project impact packages/ui/src/Button.tsx
clearview serve
```

This works in any folder before setup. It reads files locally and runs nothing from the project. See [Understand a project](docs/explore.md).

## See every state behind one address

State checks inspect the live page even after the recording fills up. A step can pass without a saved observation. See [State recording](docs/states.md) for limits, masking and how to compare runs.

```bash
node bin/clearview.mjs flows --observe --flow "Fail and retry" --scenario busy -c examples/service-desk/clearview.config.mjs
node bin/clearview.mjs project diagnose fail-and-retry--busy --query continue -c examples/service-desk/clearview.config.mjs
```

The answer names the control, the state it was pressed in, the failed request, what changed and the next check. See [One address, many states](docs/states.md) and [what is verified on which platform](docs/compatibility.md).

## Review your own app

Start your app. In its project folder, install the release and its matching browser tooling, then capture your first review.

```sh
pnpm add -D https://github.com/NoticedXAaryan/ClearView/releases/download/v0.3.0/clear-view-0.3.0.tgz playwright@1.65.1
pnpm exec playwright install chromium
pnpm exec clearview setup
# Check the app URL in clearview.config.mjs.
pnpm exec clearview up
```

Use `setup --connect codex`, `setup --connect claude`, or `setup --connect cursor` to connect an existing agent. The review notes and task history live in `clearview-review/` inside your project. [Setup and sign-in guide](docs/getting-started.md)

## Reference lab and assets

Choose real section references, attach them to a screen, or request an image or 3D asset. Use the assigned agent, your local ComfyUI workflow, or a configured PNG/GLB generator. The gallery’s indigo and amber workspace has a desktop sidebar you can collapse, hide and restore. [Reference lab guide](docs/reference-lab.md)

## From finding to reviewed fix

Open a finding, choose **Request a fix**, and describe what should happen. Clear View records the observation, your acceptance check and a review-time screenshot. Open **View brief** in Changes to see exactly what your agent receives. Keep redesign experiments in a task-specific Git worktree and adopt selected commits after review.

Connect an existing client with `clearview setup --connect codex` (also Claude Code and Cursor). The workspace also reads native mobile JUnit results, public-page search signals and measured Google Search Console performance. [Project review guide](docs/project-review.md)

## Reviewing a change

Run `clearview watch src/settings.tsx --screen web/settings --device phone` while editing a screen. Clear View captures that screen on startup and after saves. A served Overview picks up the rebuilt gallery when idle. Agents can request a compact health summary and fetch details when investigating a finding.

For Android, open a screen on an authorized emulator or phone and run `clearview android <task-id>` to attach the display to a review task. You can also import an existing PNG. [Command reference](docs/cli.md)

## What you get

| | |
|---|---|
| **States** | One address can hold a form, a dialog, an error and a retry. See each one, what led to it and which control was pressed. [How it works](docs/states.md) |
| **Evidence path** | Follow a failed step from the screen to the request, handler and table. A missing link is shown as missing. |
| **Documents** | Read the project's own guides and see which instructions no longer match the source. |
| **Screens** | A picture of every page on every device, found automatically from your code (Next.js, React Router) plus any screens you list. Signs in with test accounts you provide. |
| **Point and note** | Click to drop a pin, drag to mark an area, write what should change. Paste Pinterest, Dribbble or any links as inspiration, or attach an image. No forms to fill in: Clear View guesses the type of change and who should do it, and you can change either with one click. |
| **Tasks for AI agents** | Every note is a task with a full brief: the screenshot, the exact spot, the live URL, the source file, your references and style direction. Codex and Claude Code get their next task with one command or through MCP. |
| **Device comparison** | Capture one page at a named device preset and compare two screenshots side by side. `clearview devices` lists the built-in presets. |
| **References** | Get source links for a concrete design question and create a research task tied to a screen. An agent with Lazyweb can search for real product patterns and return references for review. |
| **Settings** | Generate connection setup for Codex, Claude Code, Antigravity, Cursor or a compatible MCP client. Register a custom CLI agent and set the recommended owner by task type. |
| **Journeys** | Replay scripted walk-throughs and inspect the application requests each step started. See backend phase timings when your app reports them. |
| **Health** | One score and plain-language explanations: what works, what is slow, what fails on phones, accessibility problems (axe-core), security headers, cookies, secrets committed to the repo, vulnerable packages, broken links, pages nobody checked. |
| **Explore** | Ask who uses a file, what an edit can break and which test to run. Answers cite the line and say what is unknown. No config or browser needed. Follow page links, inspect services and database diagrams, and search environment variable names to find where they are declared and used. |
| **Agent index** | `.clearview/index.json` maps every screen to its route, source file, screenshot and findings, so agents find the right code immediately instead of searching. |
| **Simple mode** | On by default. Everything is explained in everyday words; switch it off for technical detail. Light, dark or match-your-system theme. |

## The Codex + Claude Code workflow

```
 you: click a screenshot → "new hero illustration, Pinterest worthy"
        │
        ▼
 Clear View: task (kind: image/icon → owner: Codex), with screenshot, spot, references, style brief
        │
        ▼
 Codex:  clearview tasks next --agent codex   → makes the asset → clearview tasks done <id> --output hero.svg
        │                                         (a follow-up task opens for Claude Code automatically)
        ▼
 Claude Code: clearview tasks next --agent claude → puts it in the page, recaptures → tasks done <id>
        │
        ▼
 you: Changes → "Ready to check" → Looks good, or Not yet + a reply
```

Compatible clients can also connect over MCP and call tools such as `clearview_next_task` directly. See [AI agents and integrations](docs/ai-agents.md).

## Documentation

- [Getting started](docs/getting-started.md): install, first run, signing in, common problems
- [Plain-language guide](docs/simple-guide.md): for anyone, no technical background needed
- [Using the gallery](docs/gallery.md): pages, notes, journeys, health, map, tasks
- [AI agents and the task pipeline](docs/ai-agents.md): Codex, Claude Code, MCP, briefs, roles
- [Configuration](docs/configuration.md): every option, with examples
- [Health checks](docs/health-checks.md): what is checked and how scores work
- [Maps](docs/maps.md): pages, infrastructure and databases
- [Plugins](docs/plugins.md): add checks, commands and integrations
- [Open Design export](docs/open-design.md)
- [Command reference](docs/cli.md)
- [FAQ](docs/faq.md)

Contributors and AI agents working **on** Clear View: start with [AGENTS.md](AGENTS.md) and [docs/internal/](docs/internal/README.md).

## Privacy and safety

- Screenshots, notes and tasks live on your machine. Dependency audits contact the package registry. Loading publisher previews or searching the WordPress directory makes an external request when you choose that action.
- It only reads pages; it does not submit forms unless a journey you wrote does.
- Passwords come from environment variables or a git-ignored `clearview.secrets.json`. Environment variable **values** are never read or stored, only their names.
- The review server listens on 127.0.0.1 only, and refuses cross-site requests.
- The load test refuses non-local hosts unless you pass `--allow-remote` for a system you own.

## Built with

Clear View stands on excellent open-source work: [Playwright](https://playwright.dev) (Apache-2.0) drives the browser, [Mermaid](https://mermaid.js.org) (MIT) draws the diagrams, [axe-core](https://github.com/dequelabs/axe-core) (MPL-2.0) checks accessibility, [yaml](https://eemeli.org/yaml) (ISC) reads Compose files and [node-postgres](https://node-postgres.com) (MIT) reads live schemas. Ideas are credited in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md); every dependency's licence is listed in [docs/licenses.md](docs/licenses.md).

## Licence

[MIT](LICENSE). Use it, change it, ship it.
