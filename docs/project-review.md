# Reviewing a project with Clear View

Start with the outcome you want a person to experience. A capture shows what happened on a particular device, at a particular time. A reviewer decides whether that behaviour is intentional and describes what should happen instead.

## From a finding to a fix

1. Open an affected screen from Home. Select the finding and choose **Request a fix**.
2. Describe the expected behaviour. Add an acceptance check if the request needs one, then confirm the task owner. Clear View records the observation separately and saves the review-time screenshot for a served screen note.
3. Open **Changes → View brief** to read or copy the same brief available to the CLI and MCP client. It includes the request, available evidence, recent replies, acceptance check and scoped verification step. You can add project-specific instructions through `agents.briefGuidance`.
4. When the agent returns a served screen task, choose **Check the fix** in Changes. This recaptures the task’s screen and device. If you imported a worktree preview, **Check staged preview** selects that saved image and records its branch.
5. Open **Compare captures** to see the original and checked image. Comparable captures show the change in page overflow. Read the acceptance check and inspect the result yourself, then choose **Accept fix** or give a reason and **Request changes**. For example, a table can fit the screen because its last column disappeared.

**Check history** preserves each candidate and its decision even after another run. Image files are deduplicated in the local output directory. Clearing it removes the images while the task retains its history. Older screenshots may lack viewport or measurement details. In that case describe how you checked the candidate manually. Notes created in a static, offline gallery can be exported for import into the project.

For a question about system design, security controls or processes, use **Changes → Project review**, or open a file in **Explore** and choose **Create task**. Name the boundary or behaviour to inspect. For changes to the tool’s own checks, use **Settings → Request a settings change**. These create tasks. The connected client runs them under its own project permissions.

## Set up the agent and tools

Run `clearview setup --connect codex`, `--connect claude` or `--connect cursor` from the target project. This creates a project-scoped client file with the local stdio command. If the file already exists, setup prints the entry for you to merge. Open the project in the client and enable or trust the server there. You can test the connection by asking that client to run `clearview_overview`. Clear View itself makes no model calls. The generated configuration references the installed CLI on the current machine.

**Settings → Tools used by this project** lists the built-in and optional utilities and the configured plugins. Use `checks.a11y`, `checks.slowMs`, `checks.heavyKb` and `checks.overflow` for browser checks. Add project-specific screen checks or commands through the plugin interface. [Plugin examples](plugins.md)

## Prototype and adopt selected changes

From the original repository, start a preview for a task. The separate Git worktree starts at the current branch’s **committed** version. Local edits, untracked secrets, dependencies and running services belong to the original checkout. Configure the preview’s test data and port separately before running it.

```sh
clearview prototype start <task-id>
clearview prototype compare <task-id>
clearview prototype inspect <task-id>
clearview prototype apply <task-id> <commit-hash>
clearview prototype apply <task-id> all
```

Use the printed directory for the agent’s changes. Make independently reviewable changes in separate commits. Within the preview, run the project’s tests and capture the relevant screens against its URL. For screen tasks, compare imports the matching device screenshot from the preview gallery into the original task. On a returned task choose **Check staged preview** to compare and record that version. Inspect lists commits and their changed files. Apply a selected commit using its hash, or merge the entire preview with `all`. Run apply from the original branch with tracked changes committed or set aside. Git reports conflicts in the original checkout for normal resolution. **Accept fix** records the review decision separately from Git promotion. Remove the preview using `git worktree remove <directory>` when you have finished with its files.

## Search and AI visibility

Open a public screen’s **Checks → Search visibility** for its observed response status, title, rendered text, canonical declaration and indexing directives. Review the deployed public URL before changing an exclusion on staging. Links, crawl permissions, useful visible content and eligibility for a search snippet matter for Google’s AI features. Search Console reports AI feature traffic within Web search totals. [Google’s guidance](https://developers.google.com/search/docs/appearance/ai-features)

To see measured performance, export the English **Pages.csv** from Search Console. Supply the report period. For a local capture set the app’s `publicOrigin` to its production origin, for example `https://example.com`.

```sh
clearview search-performance Pages.csv --app web --from 2026-11-01 --to 2026-11-25
```

Clear View matches exact public page URLs to captured screens and displays clicks, impressions and average position for that period. It skips private screens, URLs with query strings, unmatched rows and queries. A successful import replaces the selected app’s previous report. Agents can read one screen with `clearview_visibility`. Search placement and citations in other AI products require evidence from those services.

To inspect crawler policy, run `clearview crawler-policy robots.txt --app web` with a copy of the production file. The Checks tab shows whether that supplied file permits Googlebot and OAI-SearchBot on each public capture, with the matching rule line when present. Production firewalls, actual crawling and citations require separate verification. [OpenAI crawler documentation](https://developers.openai.com/api/docs/bots)

## Android and iOS tests

Run your own test flow against a test installation using Maestro. Projects using Appium or another runner can supply the same JUnit format.

```sh
maestro test --format junit --output report.xml ./e2e
```

In the served gallery, open **Journeys → Mobile test runs**, select the tested platform, and import the XML. Only case names and outcomes are retained. The timestamp is the import time. Failed cases offer **Request a fix**. The latest import for each platform replaces its previous results. [Maestro reports](https://docs.maestro.dev/maestro-flows/workspace-management/test-reports-and-artifacts)

Attach visual evidence with `clearview ios <task-id> --png settings.png` or the Android equivalent. On macOS with Xcode and a booted simulator, `clearview ios <task-id> --serial <UDID>` captures the display. For Android, select an authorized ADB device. App compilation, installation and test execution belong to your project’s toolchain.

## Inspect background processes

Run `clearview processes <pid>` for an indented snapshot of an app and its descendants with resident memory per process. Add `--json` for the timestamp, names, parent/child IDs and resident bytes. Compare snapshots around a single start or stop. Processes can share resident pages, so adding their readings can count some memory twice. Multiple processes can be expected browser workers or development helpers. Attribute each extra process to its parent and verify its lifetime before requesting a fix.

## Desktop use

The served workspace includes a standalone web app manifest. Browsers that offer an install or app-window action can open it in its own window. Keep the local Clear View server running for saved reviews, imports and briefs.
