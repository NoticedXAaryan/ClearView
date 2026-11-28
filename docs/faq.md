# FAQ

**Does Clear View send my screenshots or code anywhere?**
No. It runs on your machine and only talks to the apps you configure (and npm when auditing packages). There is no telemetry.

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
