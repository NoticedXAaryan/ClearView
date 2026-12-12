# Roadmap

Updated 12 December 2026: understanding an unfamiliar project now comes before the review pilot. The source index, evidence path, sample states, safe claims and local guides are built and covered by tests. No outside developer has used them yet.

Next, in order: run the pilot below on the new first run; run the browser suite on Linux and macOS; try an Android emulator and an Electron test build; read Angular and Astro templates; add routers by how often real projects need them (Nuxt, SvelteKit, Astro, Remix); resolve dependency graphs for one ecosystem besides Node.

Proposed sequence from 2 December 2026. Timing assumes one maintainer and access to six pilot developers. Use the exit criteria to decide when to proceed. The [product plan](product-plan.md) defines the release and the [market review](market-review.md) explains the trade-offs.

The testing workspace now includes the fixture and live checkpoint paths, journey inspection, and in-session review updates. Use the first pilot to verify how readily developers can explain a failure, move from a fixture to a live check, and return to the evidence for an agent fix. Spend the next implementation slot on the largest observed gap. Likely candidates include more reusable fixture states, imported contract-test results and background-worker evidence from project-owned test runners.

| When | Focus and owner | Exit decision |
|---|---|---|
| Weeks 1–2 | Product lead observes current review habits and tests a walkthrough of the wide-table fix. Engineering checks which provenance and overflow fields survive capture, rebuild and preview import. | Identify where users lose evidence and confirm a candidate can be matched to its source. If developers routinely trust their existing workflow and cannot name a costly review problem, revise the premise before building. |
| Weeks 3–4 | Engineering ships the smallest pilot slice behind the served screen-task workflow. Persist attempts, recheck one overflow rule, show both images and record a human decision. Product edits demo and first-run language. | Demonstrate an accepted fix, a false fix sent back, a failed capture and an old task. Meet the feature acceptance criteria and run repository CI. |
| Weeks 5–6 | Product runs paired reviews and an own-app pilot. Engineering addresses the largest observed setup or trust failure. | Apply activation, review quality and repeat-use gates in the plan. Publish measured results with the sample size before expanding scope. |
| After the pilot | Add a second measured check only when recurring tasks can be matched reliably. Consider keyboard-accessible change highlighting if participants struggle to locate edits in paired images. | Each addition should improve decision accuracy or time on another observed task. Retest against the current workflow. |

## Where other requests go

- **First-run and framework support.** Prioritize installation or route discovery if it blocks real participants. Start with an explicit screen URL when source discovery cannot find their page.
- **Interactive states and shared-component watching.** Prioritize when repeated reviews need a menu, modal or multiple affected routes. Require a reproducible read-only state before reporting a comparable result.
- **Issue trackers and sharing.** Test a copyable decision summary first. Consider an opt-in GitHub integration when teams repeatedly move the same evidence by hand. Hosted review requires separate demand and privacy decisions.
- **Design reference providers, asset adapters, tracing, native journeys, expanded audits and brand artwork.** Maintain shipped capabilities. Revisit expansion when evidence ties it to a frequent target-user task. Keep Figma/Penpot comparisons and Lighthouse extensions in the longer-term backlog.
- **Product boundary.** Local operation and user-controlled data remain requirements. The proposed release introduces no hosted service, automatic external posting or background telemetry.
