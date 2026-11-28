# Health checks

Run with `clearview audit` (part of `clearview up`). Results: `.clearview/HEALTH.md`, `.clearview/health.json`, and the gallery's Health view. `clearview explain` prints a plain-language summary.

## On every page and device

| Finding | How it is detected |
|---|---|
| Page error | HTTP status 400 or higher |
| Shows an error message | Page text contains a known error phrase (configurable) |
| Did not load | Navigation timed out or failed |
| Sign-in problem | Sign-in failed, or the page redirected to the sign-in page |
| Sends you elsewhere | Final URL differs from the requested one (info) |
| Wider than the screen | Document scrolls horizontally; the widest elements are listed |
| Code crashed / console errors | Uncaught exceptions and `console.error` messages |
| Something failed to load | Same-origin requests with status 400+ or network failures |
| Slow to show up | Largest Contentful Paint over 2.5 s, or load over `checks.slowMs` |
| Content jumps around | Cumulative Layout Shift over 0.1 |
| Heavy page | More than `checks.heavyKb` downloaded (info) |
| Hard to use for some people | axe-core WCAG 2.0/2.1 A and AA violations of serious or critical impact |
| Page basics missing | No title, no language, no mobile viewport tag |

Plugins can add their own findings ([plugins](plugins.md)).

## Across the project

- **Security headers and cookies** for each app: Content-Security-Policy, X-Content-Type-Options, frame protection, Referrer-Policy, HSTS on HTTPS, technology disclosure, and cookie flags (HttpOnly, Secure, SameSite). Local dev servers often lack headers that production adds; check staging or production too.
- **Secrets in committed files**: AWS keys, private keys, GitHub, Slack, Stripe live, Google and OpenAI/Anthropic keys, database URLs with passwords, hard-coded `password = "…"` style values, and committed `.env` files. Only tracked files are scanned; results are masked.
- **Packages with known problems**: `pnpm audit`, `npm audit` or `yarn npm audit`, depending on your lockfile. Skip with `--no-deps`.
- **Broken links**: internal links found on captured pages that return 404/410/5xx. Sign-out links are never followed.
- **Not checked yet**: routes found in code without a capture, with the reason.
- **Load test** (`clearview stress`): typical and slowest-5% response times and errors under concurrent requests to public pages.

## Scores

Each is 0–100: **Pages work** (pages without errors), **Fits phones** (phone captures without sideways scroll), **Speed**, **Accessibility**, **Security** (deductions for secrets, vulnerable packages and missing protections), **Checked** (route coverage). The overall score averages measured areas. An empty capture has no overall score. Missing speed readings, accessibility runs and mobile overflow checks appear as **Unmeasured** (`null` in JSON). Recapture older phone screenshots to record whether overflow was checked. The security score reflects the available header, dependency and repository checks.
