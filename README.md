# Clear View

**See every screen of your product. Point at what should change. Let your AI agents do it.**

Clear View opens your web app in a real browser, takes a picture of every page on desktop and phone, and checks each one for problems: errors, pages wider than a phone, slow loading, accessibility issues and missing security settings. It draws a map of how your pages, servers and database fit together. Then you click on any screenshot, say what you want ("make this heading bigger", "new hero illustration, Pinterest worthy"), and each note becomes a task that an AI agent can pick up with everything it needs to do the work.

It works with the agents you already use. By default **Codex** takes images, icons and animation assets, **Claude Code** takes code, and **you** check the result. You can change who does what.

> Status: early (0.1). It works end to end and is tested on real products; expect rough edges. Issues and pull requests welcome.

---

## Start in one minute

You need [Node.js](https://nodejs.org) 20 or newer, and your app running locally (for example `npm run dev`).

```bash
# in your project folder
npx clear-view@latest            # first run: looks at your project and writes clearview.config.mjs
npx playwright install chromium  # once per machine: the browser Clear View drives
npx clear-view up                # captures, checks, maps, then opens the gallery
```

Prefer to install from GitHub instead of npm?

```bash
npm install -g github:NoticedXAaryan/ClearView
clearview up
```

The gallery opens at http://localhost:6450. Use **Add note** for page feedback or click a screenshot to pin a note. Follow progress in **Agent board**. Notes are saved in `clearview-review/` in your project, so they travel with your code.

**Using an AI agent to set it up?** Tell it: *"Set up Clear View in this project: run `npx clear-view setup --agents`, start the app, then run `npx clear-view up --no-serve` and summarise `.clearview/HEALTH.md`."* The `--agents` flag adds a short Clear View section to your `AGENTS.md` and `CLAUDE.md` so every agent knows how to use it.

## What you get

| | |
|---|---|
| **Pages** | A picture of every page on every device, found automatically from your code (Next.js, React Router) plus any screens you list. Signs in with test accounts you provide. |
| **Point and note** | Click to drop a pin, drag to mark an area, write what should change. Paste Pinterest, Dribbble or any links as inspiration, or attach an image. No forms to fill in: Clear View guesses the type of change and who should do it, and you can change either with one click. |
| **Tasks for AI agents** | Every note is a task with a full brief: the screenshot, the exact spot, the live URL, the source file, your references and style direction. Codex and Claude Code get their next task with one command or through MCP. |
| **Journeys** | Scripted walk-throughs (sign up, checkout) recorded as step pictures and a video, so animation and motion are visible. |
| **Health** | One score and plain-language explanations: what works, what is slow, what fails on phones, accessibility problems (axe-core), security headers, cookies, secrets committed to the repo, vulnerable packages, broken links, pages nobody checked. |
| **Map** | How pages link to each other; your servers, ports, proxies, schedules and settings (names only, never values); and database diagrams from Postgres, Prisma, Drizzle or SQL migrations. |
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
 you: Agent board → "Ready to check" → Looks good, or Not yet + a reply
```

Both agents can also connect over MCP and call tools such as `clearview_next_task` directly. See [docs/ai-agents.md](docs/ai-agents.md).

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

- Clear View runs on your machine. It sends nothing anywhere except to the apps you point it at.
- It only reads pages; it does not submit forms unless a journey you wrote does.
- Passwords come from environment variables or a git-ignored `clearview.secrets.json`. Environment variable **values** are never read or stored, only their names.
- The review server listens on 127.0.0.1 only, and refuses cross-site requests.
- The load test refuses non-local hosts unless you pass `--allow-remote` for a system you own.

## Built with

Clear View stands on excellent open-source work: [Playwright](https://playwright.dev) (Apache-2.0) drives the browser, [Mermaid](https://mermaid.js.org) (MIT) draws the diagrams, [axe-core](https://github.com/dequelabs/axe-core) (MPL-2.0) checks accessibility, [yaml](https://eemeli.org/yaml) (ISC) reads Compose files and [node-postgres](https://node-postgres.com) (MIT) reads live schemas. Ideas are credited in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md); every dependency's licence is listed in [docs/licenses.md](docs/licenses.md).

## Licence

[MIT](LICENSE). Use it, change it, ship it.
