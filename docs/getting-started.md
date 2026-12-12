# Getting started

## 1. Requirements

- [Node.js](https://nodejs.org) 22.13 or newer (`node -v` to check).
- For a live capture, start your web app on your computer, for example with `pnpm run dev`. To explore a recorded scenario without the backend, see [Simulating journeys](simulation.md).

## 2. Set up

In your project folder:

```bash
pnpm add -D https://github.com/NoticedXAaryan/ClearView/releases/download/v0.2.1/clear-view-0.2.1.tgz playwright@1.65.1
pnpm exec playwright install chromium
pnpm exec clearview setup
```

`setup` looks through your project for web apps (Next.js, Vite, Astro, SvelteKit, Nuxt, Remix), their ports, database schema files and deploy files, and writes `clearview.config.mjs`. Run `setup --preview` first to see this without writing anything. It also adds `.clearview/` and `clearview.secrets.json` to `.gitignore`. Add `--agents` to also write a short Clear View section into `AGENTS.md` and `CLAUDE.md` for your AI agents.

### Check what setup found

Open `clearview.config.mjs` before running a capture. In a repository with several packages, check each web app's unique ID, source directory and actual running URL. Remove entries for libraries. If two apps declare the same port, setup keeps both and adds a comment. Check which one is running. A port that no file declares is marked as a framework default.

Run `pnpm exec clearview discover` to preview the planned pages. Automatic route discovery supports Next.js, React Router and Vue Router. A detected build tool such as Vite does not identify your router. If pages are missing, add explicit [screens and route parameters](configuration.md). Run `pnpm exec clearview doctor` to check the setup before capture.

## 3. Pages behind a sign-in

Create a test account in your app, then tell Clear View how to sign in:

```js
// clearview.config.mjs
apps: [{ name: 'Web', baseUrl: 'http://localhost:3000', discover: { dir: '.' }, auth: 'user', public: ['/', '/login'] }],
auth: {
  user: { type: 'form', loginUrl: 'http://localhost:3000/login', username: { env: 'CLEARVIEW_USER' }, password: { env: 'CLEARVIEW_PASSWORD' } },
},
```

Set the variables before running (PowerShell: `$env:CLEARVIEW_USER="test@example.com"`), or put them in `clearview.secrets.json` (git-ignored) and use `{ file: 'clearview.secrets.json', key: 'user.password' }`.

## 4. Run

```bash
pnpm exec clearview up
```

Clear View captures every page, records your journeys, maps your system, checks health and opens the gallery at http://localhost:6450. Next time, `pnpm exec clearview up` is all you need. `pnpm exec clearview explain` prints a plain-language summary.

## 5. Leave notes

Click any screenshot, write what should change, save. Notes are stored in `clearview-review/` in your project; commit that folder so your team and your AI agents see them. See [AI agents](ai-agents.md) for handing them to Codex and Claude Code.

## Common problems

| You see | Do this |
|---|---|
| `browser: Executable doesn't exist` | Run `npx playwright install chromium`. |
| `… is not running` in `clearview doctor` | Start your app first, or add a `webServer` entry so Clear View starts it. |
| "Sign-in problem" on every page | Check the credentials and `loginUrl`; run `clearview doctor`. For unusual sign-in pages, use a `script` auth profile ([configuration](configuration.md#sign-in)). |
| A dynamic page (like `/items/[id]`) is "not checked" | Add `params: { id: '1' }` to the app. |
| Pages look half-loaded | Raise `capture.settleMs`, or add `waitFor: '<css selector>'` to that screen. |
| Notes say "kept in this browser" | You opened `index.html` directly. Run `clearview serve` to save notes into the project. |
