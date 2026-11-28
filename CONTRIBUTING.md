# Contributing to Clear View

Thanks for helping. Clear View is meant to be useful to people with no technical background as well as to developers and AI agents, so clarity matters as much as code.

## Ways to help

- **Report a bug** with the [bug template](.github/ISSUE_TEMPLATE/bug_report.md): what you ran, what you expected, what happened, and your OS and Node version. Screenshots of the gallery help a lot.
- **Suggest a feature** with the [feature template](.github/ISSUE_TEMPLATE/feature_request.md). Say what problem it solves before how.
- **Improve the docs**, especially the [plain-language guide](docs/simple-guide.md).
- **Write a plugin** ([docs/plugins.md](docs/plugins.md)) for a framework, check or integration we do not cover.
- **Send a pull request.**

## Set up

```bash
git clone https://github.com/NoticedXAaryan/ClearView.git
cd ClearView
pnpm install                      # npm install also works
npx playwright install chromium   # for the end-to-end test and real runs
pnpm test                         # unit tests (fast, no browser)
pnpm ci                           # everything CI runs: lint, unit + e2e tests, licences, package contents
pnpm example:basic                # full run against the demo product in examples/basic
```

Requires Node.js 22.13 or newer (the pnpm version this repo pins needs it).

## How we work

1. Read [AGENTS.md](AGENTS.md) and the relevant page in [docs/internal/](docs/internal/README.md). They describe the architecture, the rules and how the docs are kept up to date. They apply to people and AI agents alike.
2. Keep changes focused: one problem per pull request.
3. Add or update tests. Every module in `src/` has tests in `test/`; anything that touches the browser is covered by `test/e2e.test.mjs`.
4. Update the docs in the same pull request: user-facing changes in `docs/` and `README.md`, design decisions in `docs/internal/decisions.md`, and a line in `CHANGELOG.md` under "Unreleased".
5. Run `pnpm ci` before you push. GitHub Actions runs the same checks.

## Rules that keep Clear View trustworthy

- **Never read or store secret values.** Environment variables are recorded by name only. Passwords are resolved at run time and never written to output files.
- **Read-only by default.** Capturing must not submit forms or change data. Anything that writes belongs in a journey the user writes themselves.
- **Local first.** No network calls except to the user's own apps and the package registry. No telemetry.
- **Plain words.** Every new finding needs an entry in `src/explain.mjs` that a non-technical person can understand.
- **Accessible UI.** Keyboard-reachable controls, visible focus, labels on icon buttons, and support for `prefers-reduced-motion` and both themes.
- **Licences.** New dependencies must be on the allow-list in `scripts/licenses.mjs` (MIT, ISC, BSD, Apache-2.0, MPL-2.0 and similar). Say why a dependency is worth adding; we prefer few.

## Commit messages

Use a short imperative summary (`Add Remix route discovery`, `Fix pin position on zoomed screenshots`), then a blank line and the why if it is not obvious.

## Code of conduct

Be kind and assume good intent. See [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md).

By contributing you agree that your contributions are licensed under the [MIT licence](LICENSE).
