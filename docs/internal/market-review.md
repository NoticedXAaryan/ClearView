# Where Clear View can compete

2 December 2026 · Decision input for the [product plan](product-plan.md). The product inventory is for v0.2.1. The market comparison uses current product documentation for capabilities and first-person reviews for experiences. We did not benchmark the competitors hands-on or interview Clear View users. The proposed audience and demand remain hypotheses.

## The choice buyers already have

| Alternative | When someone would choose it | Implication for Clear View |
|---|---|---|
| Agentation | A developer looking at a live interface can select an element and give an agent its selector, available component context and feedback through copy/paste or MCP. This is the closest substitute for a quick UI edit. [Product walkthrough](https://www.agentation.com/) | For “move this button,” its short path is attractive. Our strongest demo needs a second moment, when the developer comes back to judge the result on the affected device. |
| BugHerd | A team can take pinned client feedback through tasks and an agent-assisted fix with human approval. [MCP guide and skills](https://support.bugherd.com/en/articles/14835206-getting-started-with-the-bugherd-mcp-server) | Even human approval overlaps. Compete on how precisely someone can repeat a local check and recover the evidence behind a decision. |
| Marker.io | A web team wants stakeholder reports, automated site checks and delivery to people in its existing workflow. [Product overview](https://marker.io/) | Breadth of checks and another team inbox are weak reasons to switch. Keep the brief portable. |
| Jam | A tester caught an intermittent failure. A recording preserves events, console and network context, which the developer or agent can inspect. [Jam MCP](https://jam.dev/docs/jam-mcp) | A repeatable route and viewport suit Clear View. Someone who cannot reproduce the issue may get more value from the recording they already have. |
| Chromatic | A design-system team wants a visual changeset on a pull request, discussion and sign-off across stakeholders. [UI Review](https://www.chromatic.com/docs/review/) | Use its clear comparison as the quality bar. Our review unit should be one requested outcome on a running app. A PR-wide review suite would put us head-to-head with a mature workflow. |
| Playwright plus a screenshot in agent chat | An engineer with an existing test suite can author screenshot assertions and maintain expected images in the repository. A one-off request may only need two pasted images. [Playwright visual comparisons](https://playwright.dev/docs/test-snapshots) | This is the adoption hurdle even at zero licence cost. Clear View must save the person time reconstructing the request, test conditions and result. Existing tests remain valuable evidence. |

## What reviewers actually described

| First-person observation | Product consequence |
|---|---|
| Iole T., a PM director, valued letting nontechnical clients point directly at an issue. Bertus V., a senior engineer, disliked opening another window just to see the evidence. These are different users on opposite ends of one handoff. [BugHerd reviews, July 2024 and November 2023](https://www.capterra.com/p/224784/BugHerd/reviews/) | Keep the pin and the outcome in plain language. Put the original, candidate and decision together so the recipient can use the same context. |
| A mid-market Jam user described fewer reproduction questions when logs and browser details travelled with the report. QA engineer Stuti P. valued replay for elusive bugs and reported that her extension sometimes stopped working. [Jam reviews, July and May 2026](https://www.g2.com/products/jam-dev/reviews) | Collect relevant evidence once. An unsuccessful capture needs a visible failure and a retry. A blank or stale image cannot indicate success. |
| A small-business Chromatic user liked PR integration and incremental builds but reported review noise from dependency or config changes. Another reviewer wanted narrower runs as snapshot usage accumulated. [Chromatic reviews](https://www.g2.com/products/chromatic-chromatic/reviews) | Start with the reported screen and device. Show the measurement that answers the request before offering a broad visual comparison. |
| A Marker.io reviewer reported difficulty capturing a hover effect. Sara W. valued using her team’s existing Notion workflow. G2 flags her business relationship with the seller or a competitor. [Marker.io reviews](https://www.g2.com/products/marker-io/reviews) | Page identity alone cannot establish UI state. Defer hover-state automation until it can reproduce the state reliably. Test whether a portable brief is enough before building a tracker integration. |

These are selected accounts, including older and incentivized reviews. They identify failure modes and interview questions. They do not estimate how many buyers experience them. The strongest counterargument is that a developer can already assemble this workflow with two screenshots and a test. The pilot must compare against that habit on the developer’s own app.

## What the current product can substantiate

| Shipped surface | Decision |
|---|---|
| Route discovery, explicit screens, named device captures, findings and a single-file watcher | Keep capture as the entry point. Lead with one actionable finding on one device. Broader framework discovery earns investment when a pilot cannot reach a first capture. |
| Page and region notes, expected behaviour, optional acceptance check, shared task brief, CLI and MCP | Keep one task record. The agent should be able to take the same request from either interface. The handoff itself is already shipped. |
| Saved review-time baseline, staged preview import, side-by-side comparison, approve/reopen and separate Git promotion | Build here. The current comparison falls back to the latest gallery shot. Approval updates task status. Bind a particular recapture and check to the reviewer’s decision so later runs cannot change its meaning. |
| Journeys, accessibility and health findings, route and infrastructure maps | Use them when they explain a task. A journey can provide reproduction context and a check can supply evidence. An aggregate health score cannot establish that one request was satisfied. |
| Reference lab, local asset generation, native test imports, search visibility and process snapshots | Preserve these workflows for existing users. Keep them outside the first-run path. They serve different triggers and currently give new users several plausible answers to “what do I do here?” |

The README already describes a focused promise. The old roadmap gave visual identity, provider search, visual diffs and agent onboarding similar prominence. The alignment problem is the order in which the product asks for attention and the team spends its next release. Evidence for this inventory comes from the [current walkthrough](../project-review.md), [capture and note model](architecture.md), [comparison and decision controls](../../src/gallery/client/app.js), and [baseline storage](../../src/review/store.mjs).
