# Open Design export

`clearview export open-design` writes one self-contained HTML page per screen (desktop and phone pictures, findings, open notes) to `.clearview/export/open-design/` and adds each one to an [Open Design](https://open-design.ai) project with its CLI: `od artifacts create --name <app>/<screen>.html --input <file> --project <id>`.

```bash
clearview export open-design --project my-project      # create artifacts
clearview export open-design --dry-run                  # only write the HTML files
```

## Telling Clear View how to run `od`

```js
openDesign: {
  project: 'my-project',
  cli: 'C:/Users/<you>/AppData/Local/Programs/Open Design/resources/app/prebundled/daemon/daemon-cli.mjs',
  electron: 'C:/Users/<you>/AppData/Local/Programs/Open Design/Open Design.exe',
  daemonUrl: 'http://127.0.0.1:7456',
}
```

- If `od` is on your PATH, leave `cli` and `electron` out.
- If only `cli` is set, Clear View runs it with Node.
- If both are set, Clear View runs the desktop app's bundled CLI headless with `ELECTRON_RUN_AS_NODE=1`. The same values can come from `OD_BIN`, `OD_ELECTRON` and `OD_DAEMON_URL`.

## Running the Open Design service headless

If the desktop app cannot start its own background service, start the daemon yourself:

```powershell
$env:ELECTRON_RUN_AS_NODE = "1"
$env:OD_DATA_DIR = "$env:APPDATA\Open Design\namespaces\release-stable-win\data"
& "$env:LOCALAPPDATA\Programs\Open Design\Open Design.exe" "$env:LOCALAPPDATA\Programs\Open Design\resources\app\prebundled\daemon\daemon-cli.mjs" --no-open --port 7456
```

List projects with `od project list` (same `ELECTRON_RUN_AS_NODE` trick), then pass the id as `--project`. Artifact names must be new: Open Design rejects existing paths, so use a fresh project or prefix for repeat exports.
