# Releasing

1. `pnpm ci` passes on a clean checkout.
2. Move "Unreleased" items in `CHANGELOG.md` under the new version with today's date; bump `version` in `package.json` (semver: breaking config or file-format changes bump the minor while pre-1.0).
3. Regenerate licences: `node scripts/licenses.mjs --write`; review new entries.
4. Check the package contents: `npm pack --dry-run` (only `bin/`, `src/`, README, LICENSE, notices).
5. Commit `Release vX.Y.Z`, tag `vX.Y.Z`, push with tags.
6. Publish: `npm publish --access public` (package name `clear-view`). Needs the maintainer's npm account and 2FA; agents never publish on their own.
7. Create a GitHub release from the tag with the changelog section.
8. Add a worklog entry.
