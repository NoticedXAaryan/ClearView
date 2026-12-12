# Understand a project

**What is in this repository, who uses this file, and what should I test?** Clear View answers from a local index of your source. You need no config, browser, running app or AI subscription.

```bash
clearview scan
clearview project impact packages/ui/src/Button.tsx
```

The second command prints the files that use the button, the apps they belong to, and a test command to copy. Stop there if that answers your question.

## Ask a question

| You want to know | Command |
|---|---|
| What is here | `clearview project summary` |
| Where something is | `clearview project find "order status"` |
| What uses it and what it uses | `clearview project explain <file, name or ID>` |
| What an edit can break | `clearview project impact <file or symbol>` |
| The same for your uncommitted changes | `clearview project impact --changed` |
| How a page reaches its data | `clearview project path --from "/orders/:id" --to orders` |
| Why a package is installed | `clearview project why <dependency>` |
| What an app needs before it runs | `clearview project runbook <app>` (`--check` connects to local addresses) |
| Which guide is out of date | `clearview project docs` |
| What changed since a scan | `clearview project changes --since <snapshot>` |
| What went wrong in a recording | `clearview project diagnose <journey>` |
| Which states and controls it showed | `clearview project states <journey>`, `elements`, `transitions`, `compare` |

Add `--root <dir>` to read another folder, `--json` for a script, and `--budget <tokens>` to limit the answer. `clearview project help` lists everything. The first question scans the project for you. Later scans read only changed files.

In the gallery, open **Explore** for the same answers or press `/` to search. `clearview serve` works before setup, so you can browse a folder first and configure captures later.

## Read the answer

Every connection says what it rests on:

| Label | Meaning |
|---|---|
| In source | Read from an import, call or registration |
| Declared | Written in a manifest or config |
| Likely | The pieces match, but no run confirmed it |
| Sample data | Seen in a run with fixture responses |
| Seen in trace | A correlated trace shows that the service ran |

**Not known** lists what Clear View could not work out, such as an import chosen at run time. Nothing listed as used does not prove that a file is unused. Plugins and config files can load it without an import.

A query in source shows that code may read a table. A database driver shows only that an app can connect.

## How current is the answer

`impact` reads changed files first. Other questions answer from the saved index and say when it was made. If a saved index has no match, Clear View checks the current files before saying so.

- `--saved` answers at once from the saved index.
- `--refresh` reads the current files first.
- `--snapshot <id>` asks an older index.

An answer marked **provisional** was given while the project was still being read. Long answers give a cursor. Following it continues the same answer and never skips a result.

## Fix a wrong detection

```bash
clearview project correct "target:apps/store#web" --url http://localhost:5174
```

Corrections are saved in `clearview-review/project.json` and survive new scans. If the app moves, Clear View reports the correction as unmatched instead of attaching it to another app.

Two apps can declare the same port. Both are shown with a warning. Clear View does not start either one or choose a new port.

## What is read

| Capability | Covered | Limits |
|---|---|---|
| Workspaces | pnpm, npm, Yarn and Bun declarations, exclusions, nested workspaces | Nx, Turborepo and Lerna files are listed as evidence only |
| Imports and symbols | JavaScript, TypeScript, JSX, Vue, Svelte, Astro scripts, Python, CSS imports | Imports built at run time are shown as gaps |
| Page routes | Next.js folders, React Router, Vue Router | Other routers need pages listed in the config |
| Endpoints | Express-style routers, Fastify, Hono, Next.js route files, Node `pathname` checks, FastAPI, Flask | Custom frameworks are not read |
| Data | SQL text and migrations, Prisma, Drizzle | Possible access only |
| Installed versions | pnpm and npm lockfiles | Other lockfiles are listed |
| Other ecosystems | Go, Rust, Maven, Gradle, .NET, PHP, Ruby and Dart manifests | Name and purpose only, no dependency graph |

Files that can hold secrets, such as `.env` and private keys, are listed by name and never opened. `.gitignore` is respected. Links and nested repositories are not followed. The index holds names, paths and line numbers, not source text or setting values.

The index lives in `.clearview/project/`. You can delete it at any time. Notes and corrections are stored elsewhere.

## Follow a request into the service

Open a journey and choose **Evidence**. The path runs from the screen to the request, handler and table. A dotted break names what is missing. To confirm that the service ran, return a correlation header from your service and import a trace:

```js
trace: { routes: ['/api/orders/:id'], correlation: 'x-trace-id' }
```

```bash
clearview project import-trace traces/order-24.json
```

The file is either `{ "traceId": "…", "spans": [{ "id", "parent", "service", "name", "startMs", "durationMs", "outcome" }] }` or an OTLP JSON export. Attributes and payloads are dropped. Only a digest of the trace ID is kept. Traces join by that ID, never by name or time.

Try it with the bundled example:

```bash
node bin/clearview.mjs flows -c examples/orders/clearview.config.mjs
node bin/clearview.mjs project import-trace examples/orders/traces/order-24.json -c examples/orders/clearview.config.mjs
node bin/clearview.mjs serve -c examples/orders/clearview.config.mjs
```

Two of its journeys fail on purpose.

## Bring in test results

`clearview project import-tests report.xml` reads JUnit XML, an Istanbul `coverage-summary.json`, or a contract comparison. Logs and local folders are dropped. An imported pass is history: it never replaces a newer failure, and it is marked out of date once the code changes. `clearview project report` prints a summary of your changes to paste wherever you need it.

## If something is missing

- **An app is not listed.** Check its `package.json`. A framework listed only as a development tool does not make an app. Correct the kind, or add the app to your config.
- **The scan says partial.** It reached the file limit. Scan a smaller folder with `--root`, or exclude folders with `project: { exclude: ['generated/'] }`.
- **A file shows no symbols.** Its language may not be supported, or it failed to parse. The rest of the project is unaffected.
