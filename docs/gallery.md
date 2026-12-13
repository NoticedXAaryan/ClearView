# Using the gallery

Open it with `clearview serve` (or `clearview up`). It runs at http://localhost:6450 on your machine only.

## Home

Select **View all** to expand a long queue without leaving Home. For a short queue, desktop users can open nearby journey steps directly from the preview. Recent screens are ordered by capture time. The [public demo](https://noticedxaaryan.github.io/ClearView/) uses synthetic examples and keeps notes in your browser.

**Home** lists what needs attention, most urgent first: failed journeys, findings and fixes waiting for you. Select a row to see its saved screen, then use the button beside it. With nothing captured yet, Home offers **Scan project**. You can browse the source straight away and set up captures later.

## Search

Press `/` or choose **Search** on any page. It finds screens, routes, endpoints, files, symbols, packages, tables, tasks and guides. Press Enter to open the first match or use the arrow keys. If nothing matches in one app, search all apps from the same panel. In a saved copy opened as a file, search covers screens, journeys, packages and tasks.

## Explore

**Apps and code** shows each app, service and library. Choose one to see what uses it, what an edit could affect, and what it needs to run. Solid facts and likely matches are labelled apart, and **Not known** lists the gaps. See [Understand a project](explore.md). The other tabs hold page links, infrastructure, settings and databases. In **Settings**, search a variable by name to see where it is declared and used. Drag diagrams to pan, then use the zoom buttons or Ctrl/⌘ + scroll. See [maps](maps.md).

## Screens

Switch between **Grid view** for visual comparison and **List view** for scanning many routes. The view choice stays in this browser. When a search returns no matches, **Clear filters** resets the search and status together.

- **Screens** is a searchable screenshot library. Filter by **Needs review** or **With notes**. Open a screen to use **Capture**, **Compare** or **Checks**. Use the sidebar to move to another page.
- In **Capture**, choose a device and click **Capture screen** if it has no saved image. The gallery checks and saves that viewport. Named presets include MacBooks, iPhone, Galaxy, Pixel, foldables and tablets. They emulate viewport and input settings in the capture browser.
- **States and devices** shows each sample state on each device. Choose a cell to open the saved screen, or capture a missing one. See [simulating journeys](simulation.md).
- In **Compare**, select two devices to see their saved layouts side by side. In **Checks**, click a finding to see what it means and why it matters.
- **Open live page** visits the app. **Download** saves the selected capture.
- Apps with a fixed viewport use their configured resolution. The viewer scales captures to fit while preserving their proportions.
- **Checks** shows automated accessibility rule totals and a guided screen reader walkthrough. Review asset size and SVG complexity hints, and open **Request improvement** to turn a specific observation into an editable brief. On public screens, AI search readiness counts observed technical signals with missing evidence marked unknown. Use actual search results or reporting to measure visibility.
- Repeated exceptions show the first and last observed times and how often they occurred. Times are relative to the start of the capture.

## Pointing at things

- Use **Add note** for feedback about the whole page. Click the screenshot to drop a numbered pin or drag to mark an area.
- Write what should change. Clear View guesses the type and owner. Open **Type, references and attachments** to select another type, add links or attach images. Add `@codex` or `@claude` to choose who does it, or `#asset`, `#motion`, `#design`, `#fix`, `#copy`, `#idea` to set the type.
- Paste reference links (Pinterest, Dribbble, Behance, Figma, Mobbin or any site) in the note or the links field. Phrases such as "make it Pinterest worthy", "premium", "minimal" or "playful" add a concrete style brief for the agent.
- Attach or paste images (PNG, JPEG, WebP, GIF, up to 8 MB).
- `Ctrl/⌘ + Enter` saves, `Esc` cancels.

## Notes panel

Each note shows its number, who owns it, its type and its state. Buttons: **Mark done**, **Reply**, delete. Notes in "Ready to check" show **Looks good** and **Not yet**.

## Journeys

Choose **First failure** to open the evidence for the earliest failed check. The filmstrip shows check outcomes for each recorded step.

In the served gallery, **Ready to run** lists configured journeys awaiting their first recording. Choose **Run journey** on a recorded journey to run it again. Clear View replaces the previous recording and opens the first failed check, or the first step if all checks succeeded.

The summary shows where the journey began, where it ended and how many steps and checks ran. Select a step to inspect its expected and observed results. **Request a fix** attaches a failed check to that step. **Add step note** lets you describe a change from the keyboard. You can also pin feedback to the image. Expand **Browser resources** for estimated JavaScript heap and origin storage when available.

In **Recording**, choose a playback speed from 0.1× through 4×. Selecting a primary-page step seeks the video near that capture. Steps captured on another page have their own screenshot. The recording keeps its original aspect ratio. In **Requests**, see which scripted click happened, which page or API requests started, and how long they took. Expand **Backend timings** when the application reports configured timing phases.

**States** lists every state the journey showed, in order, even when the address never changed. Choose one to see its image, what led to it and what changed. Use the arrow keys to move between states. **Inspect element** lists the controls; point at one or find it by name to see its source, its history and why it is disabled. A note left on a control keeps its state and follows it into later recordings when its identity is certain. **Compare with the recording before** lists controls that were added, removed or changed, and lets you mark the result as **Intended**, **Needs work** or **Decide later**. The tab appears on screens too. See [One address, many states](states.md).

**Suggested journeys from captured links** shows up to eight connected paths, prioritizing longer paths and omitting repeated menu links. Open the screens to review a candidate path before recording it. These suggestions establish that links were present when captured. Configure and run a journey to confirm that the actions work for your intended device and account.

**Evidence** explains the selected step in a sentence and links it to source: screen, request, handler and table. A dotted line names what is missing. **Outline and runs** lists the steps in words, lets you add a step the recording misses, and compares a failure with the last run that worked.

Re-record older journeys to collect request metadata. Route names come from project route patterns or the journey configuration. The request inspector stores methods, statuses and durations. It omits request bodies, query values and dynamic path values.

## Health

Open Health from Home or Explore. **What to look at** groups repeated findings within each app and suggests a first step. Mark a finding as expected with a reason to move it out of the way. The finding is kept, and the decision is due for another look when the source changes. Below it are imported test results, the overall score, six area scores, findings by type, slowest pages, security, broken links and pages not yet checked. See [health checks](health-checks.md).

## Changes

**Changes** lists every task by state: To do, In progress, Ready to check and Done. Switch to **Board** if you prefer columns. **Waiting for me** shows fixes to check and your own tasks. **Blocked** shows tasks that wait for another one. A task in progress shows who holds it and until when.

For a fix on a served screen, **Check the fix** captures it again and places the two images side by side. They scroll together. You can slide between them or show the changed pixels, and drag over the image to ignore an area such as a timestamp. Clear View says when the two captures are not like for like. If a button, column or heading is no longer visible, it is listed, and accepting the fix needs a reason.

## Documents

**Documents** shows the README, contributing guide and docs folder from your project. Links, file names, routes and script names are checked against the current source, and pages that may be out of date are marked. **Copy a suggested edit** gives you a small patch when there is one clear replacement. Private, hidden and ignored files are not listed. Raw HTML and remote images are not shown.

## Settings

Register an agent, choose your default owner for each task type and copy MCP connection information. See [AI agents and integrations](ai-agents.md) for Antigravity, Lazyweb and CLI examples.

Open **Reference lab** from Settings or Changes to type a design question, open search links or create a research task.

## Preferences and keys

The gear menu holds the theme (Light, Dark, Match system) and Simple mode. Keys: `←` `→` previous/next, `1`–`9` device, `/` search everything, `T` theme, `S` Simple mode, `?` help, `Esc` close.

Opened as a file (without `clearview serve`), notes stay in the browser. Export them from Changes and run `clearview review import <file>`.
