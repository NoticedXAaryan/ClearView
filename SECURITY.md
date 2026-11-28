# Security

## Reporting a vulnerability

Please do not open a public issue. Use GitHub's private reporting: **Security → Report a vulnerability** on this repository. Include what you found, how to reproduce it and what an attacker could do. We aim to reply within a week.

## What Clear View does to stay safe

- **Local only.** The review server binds to 127.0.0.1, only answers to `localhost`-style host names (blocking DNS rebinding) and refuses cross-origin write requests.
- **No secret values.** Environment variables are recorded by name only. Passwords for test sign-ins are resolved at run time from environment variables or a git-ignored file, and never written to `.clearview/` or `clearview-review/`. The secret scan masks what it finds.
- **Read-only database access.** Live Postgres schemas are read from catalog views in a read-only session; table contents are never queried.
- **Contained file serving.** The gallery server resolves every path inside its own folders.
- **Attachments are images only** (PNG, JPEG, WebP, GIF), size-limited to 8 MB.
- **Polite load tests.** `clearview stress` sends GET requests only and refuses non-local hosts unless you pass `--allow-remote`.

## Your responsibilities

- Use test accounts, not real ones, for sign-in.
- Keep `clearview.secrets.json` out of git (`clearview setup` adds it to `.gitignore`).
- Only point Clear View, and especially `clearview stress`, at systems you own or are allowed to test.
- Screenshots can contain personal data shown by your app. `.clearview/` is git-ignored; think before sharing exported images or PDFs.

## Supported versions

Clear View is pre-1.0. Security fixes go into the latest release.
