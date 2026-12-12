# Compatibility

What has been tested, what is built but untested, and what is not supported. Run `clearview capabilities` for the same list and what this computer can do now.

- **Verified**: a test passed on the machine named in the evidence.
- **Untested**: the code exists, but no run on that platform proves it.
- **No**: Clear View does not do this.

The columns are separate. Reading a saved screen from Android does not mean Clear View can watch an Android app.

| Surface | Source reading | Saved recordings | Elements | Live watching | Sample-data runs | Evidence and limits |
| --- | --- | --- | --- | --- | --- | --- |
| Windows 11 x64 | Verified | Verified | Verified | Verified | Verified | Full test suite, Node 22.21 |
| Linux x64 (Ubuntu, WSL2) | Verified | Untested | Untested | Untested | Untested | Tests that need no browser, Node 22.21. Browsers could not start on the test machine because system libraries were missing, so browser runs are unverified |
| macOS | Untested | Untested | Untested | Untested | Untested | Not run. No machine was available |
| Chromium | No | Verified | Verified | Verified | Verified | test/states.test.mjs, test/engines.test.mjs |
| Firefox | No | Verified | Verified | No | Verified | test/engines.test.mjs on Windows. No attach to a running window. Main-content timing is not measured |
| WebKit | No | Verified | Verified | No | Verified | test/engines.test.mjs on Windows. This is Playwright’s WebKit, not Safari on a Mac or iPhone. No attach to a running window |
| Plain JavaScript and server-rendered HTML | Verified | Verified | Verified | Verified | Verified | examples/service-desk |
| React 18 | Verified | Verified | Verified | Verified | Verified | test/engines.test.mjs: portal, hydration, development source locations. React 19 removed the location hint, so source files become candidates |
| Vue 3 | Verified | Verified | Verified | Verified | Verified | test/engines.test.mjs: teleport, development source files |
| Next.js | Verified | Untested | Untested | Untested | Untested | Route and state reading from fixtures. Not run against a Next.js server for this release |
| Svelte | Verified | Untested | Untested | Untested | Untested | Template conditions from fixtures. Runtime not exercised |
| Angular, Nuxt, Astro, SvelteKit | Untested | Untested | Untested | Untested | Untested | Package recognition only. Template states are not read. Add data-cv-state markers to name states |
| Electron, WebView2 and other Chromium shells | Verified | Untested | Untested | Untested | No | Attaching is verified against Chromium’s debugging port only. Native menus and dialogs are outside the page |
| Android | No | Verified | Untested | No | No | UI Automator files from a synthetic fixture. No device or emulator was used. Web content inside an app is a boundary |
| iOS | No | Verified | Untested | No | No | Page-source files from a synthetic fixture. No device or simulator was used |
| Flutter, React Native and native desktop | No | Untested | Untested | No | No | Portable screen format with synthetic Windows, macOS and Linux files. The format is verified. Their runtimes are not |
| APIs, queues, workers, command-line tools and libraries | Verified | Verified | No | No | No | test/project.test.mjs, imported traces |

## Choose a browser

```js
export default { browser: { engine: 'firefox' } }; // chromium (default), firefox or webkit
```

Clear View never downloads a browser. If the chosen one is missing, the message gives the install command. Source questions, saved recordings, imports and notes work without any browser.

## Watch a running test app

```sh
clearview observe "Try the form" --connect http://127.0.0.1:9222 --app desk
```

Start the test app with `--remote-debugging-port=9222` first. Clear View accepts addresses on this computer only, presses nothing, and leaves the app running. A debugging port gives full control of the app to anything on the computer, so use a test build and test data.

## Import a screen

```sh
clearview import-view window.xml --scale 3 --app desk
clearview import-view settings.json --png settings.png
```

Clear View reads Android UI Automator XML, iOS page-source XML and its own JSON format. Field contents and password fields are left out. An image is left out when the screen marks anything private. Imported screens are always labelled as imported.

The JSON format:

```json
{
  "format": "clearview-view", "version": 1, "name": "Settings",
  "platform": { "host": "windows", "runtime": "native" },
  "views": [{
    "state": "ready", "viewport": { "width": 800, "height": 600 }, "scale": 1.25,
    "nodes": [{ "id": "save", "role": "button", "key": "save", "name": "Save", "box": [20, 500, 120, 40], "flags": { "disabled": false } }]
  }]
}
```
