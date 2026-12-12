# FAQ

**Does Clear View send my screenshots or code anywhere?**
The gallery and saved captures are local. There is no telemetry. Live capture contacts your configured apps, and dependency audits can contact package registries. Optional features such as [online reference previews](reference-lab.md) contact external providers. Check the provider and what you choose to send before using an integration.

**Setup found the wrong apps or ports. Can I still use it?**
Yes. Edit the app list, assign each app a unique ID and check each running URL. List individual pages in [configuration](configuration.md) if route discovery misses them. Preview the plan with `pnpm exec clearview discover`.

**The backend is down. What can I inspect?**
Open saved captures or use a [fixture journey](simulation.md). A passing fixture shows how the page handles sample data. Verify the live service separately when it becomes available.

**Will it change data in my app?**
Capturing only opens pages. Journeys can click and type because you write them; point them at a test environment.

**Which frameworks are discovered automatically?**
Next.js (App Router and Pages Router) and React Router route objects. Anything else works by listing screens in the config; plugins can add discovery.

**Can I use it on a live site?**
Yes for capture and audit (use read-only test accounts). `clearview stress` refuses non-local hosts unless you pass `--allow-remote` for a system you own.

**Do I have to use Codex and Claude Code?**
No. Owners are just names. Change `agents.roles` and call `clearview tasks next --agent <anyone>`, or work through the notes yourself.

**Can Clear View copy a design from Pinterest or Dribbble?**
No, and it should not. Links are labelled as inspiration in the agent's brief, which asks for original work in that direction.

**Where are my notes?**
`clearview-review/comments.json`, with readable copies in `REVIEW.md` and `TASKS.md`. Commit that folder.

**What should be committed?**
`clearview.config.mjs` and `clearview-review/`. Never `.clearview/` (generated, may contain personal data from your app) or `clearview.secrets.json`.

**Is this related to Clearview AI?**
No. Clear View is an independent open-source project with no connection to that company.
