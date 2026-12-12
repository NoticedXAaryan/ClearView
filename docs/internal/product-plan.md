# Product direction and next release

Proposal for the release following v0.2.1 · 2 December 2026. See the [market and review evidence](market-review.md) and [delivery sequence](roadmap.md).

## Testing workspace direction

The workspace starts with a test and ends with a decision. A developer can inspect one screen, work through a recorded journey, or pick up a result waiting for review. Reproduce a scenario with fixture responses when the backend is unavailable. Use a live run with declared expectations when the decision depends on a real API or instrumented background step. Capture source, step count and comparison evidence travel with the review.

Evaluate the original fix-review pilot alongside a second scenario. Give a participant the simulated dispatch flow and ask them to identify the first failed checkpoint, explain what the fixture run established, and choose the live check needed for the backend. Include an uncalled request and a request with the wrong HTTP status. Record how long diagnosis takes and whether users can make that distinction unaided.

## Who should reach for Clear View?

Start with a developer or product engineer on a small web team who uses a coding agent, can run the app locally, and personally decides whether to keep its UI changes. A designer or PM can specify the expected result. The developer owns setup and can complete the whole loop alone. The trigger is the moment an agent says a visible problem is fixed and someone has to check.

**Positioning:** Clear View is a local review workspace for UI fixes made with coding agents. Point to the problem, say what should happen, and see the result on the same screen and device before accepting the change.

The first demonstration should be the bundled wide table. On a phone, content pushes the entire page sideways. The developer asks for the table to remain readable without page-wide scrolling. After the change, Clear View shows both phone captures and whether page overflow remains. The reviewer can still send it back if the agent “fixed” overflow by hiding the last column. That distinction gives the human a reason to open Clear View a second time.

Keep the winged-eye identity. Lead the README, demo and Overview with this one review. Use **Request a fix**, **Check the fix**, and **Accept fix** consistently for the three actions. Screens and tasks belong in the primary path. Surface journeys, health and maps when they explain the selected task. Keep reference search, assets and project inspection reachable through secondary navigation. Pilot the ordering before changing existing navigation.

## Proposed feature update — Check the fix

**User story.** When a screen task comes back for review, I can recapture the affected screen, understand what changed against my request and record exactly what I accepted or sent back.

| Stage | Behaviour in the proposed release |
|---|---|
| Request | Reuse the existing task, pin, observation, expected outcome, baseline and brief. For a page-overflow finding, record the original numeric measurement with viewport dimensions and capture identity. Show typed expectations as human checks. |
| Return | On the existing review card, **Check the fix** runs the existing scoped capture for the original app, screen, auth profile and device. Offer the existing staged preview source explicitly. Display source, dimensions and time. A preview review records the preview identity separately from any later Git adoption. |
| Compare | Freeze the candidate for this attempt. Display original and candidate beside the request with measured overflow before and after. Report whether the original page-overflow check still fires, using the same configured rule. Other findings and free-text requests can use human-only comparison in this release. |
| Decide | The reviewer accepts or requests another change and can leave a reason. Store decision, time and exact evidence references on the task. Reopening preserves previous attempts. CLI and MCP can read the same result. An agent returning work for review cannot label its own output human-approved. |

**Scope and engineering fit.** Extend the existing review record with optional attempts. Reuse local snapshot deduplication, single-screen capture, the existing finding rule and the review board. Keep review decisions separate from Git operations. Prioritize matching and retaining evidence ahead of pixel overlays. The first release covers served web screen tasks. Static exports, native imports and journey-only notes retain their existing workflows.

**Acceptance criteria**

1. On the bundled phone demo, the reviewer can request the overflow fix, see a fresh same-device result, read the measured change and accept or return it from the task. The desktop screenshot never substitutes for the phone result.
2. A sign-in redirect, changed viewport or check configuration, missing file, failed navigation or absent measurement produces an explicit reason the check could not be compared. Offer retry or manual review with a reason. Missing evidence never produces a passing check.
3. A later watcher run, gallery rebuild or duplicate click cannot replace a decided candidate or create two decisions for one attempt. A concurrent stale approval asks the reviewer to reopen the current attempt. A fresh capture with identical pixels is valid and carries its own capture identity.
4. An accepted measurement and the human decision can disagree. The clipped-column example must support “overflow cleared” alongside “changes requested.” Historical tasks without evidence open normally. If local output was cleared, the task retains the decision and explains the missing images.
5. A clean project can complete the demo without an AI account. One connected agent can retrieve the brief and return work through the existing CLI or MCP. Capturing stays local and read-only. Test the served workflow, keyboard use, phone width, both themes, reduced motion and existing task compatibility in CI and browser checks.

## How we will decide whether to invest further

Proposed pilot, not measured results. Recruit six developers who used an agent on a web UI change in the past fortnight. Have each demonstrate their last fix using their usual tools. Counterbalance two comparable review tasks between their usual workflow and Clear View. Record setup time separately from repeat review time. Include a plausible but incomplete fix. Ask what they would trust enough to approve and which evidence they actually looked at.

| Decision signal | Proposed threshold | What to do if it misses |
|---|---|---|
| First-use comprehension and activation | At least 5 of 6 can explain the purpose and complete one review unaided on the demo within 10 minutes after prerequisites are installed. Record prerequisite failures separately. | Observe the first failed step. Fix installation, terminology or sequencing before increasing feature scope. |
| Review quality and effort | At least 5 of 6 reject the incomplete fix. Median repeat review time is shorter than each participant’s usual workflow across paired trials. | If people accept the wrong result, redesign the evidence. If accuracy holds but review takes longer, remove steps and retest. |
| Repeat use on a real app | At least 3 of 6 independently use it for a second real task within 14 days. Count all six in the denominator and record reasons for non-use. | Interview non-returners. If review is too rare, revisit the target user before funding integrations. |

Use consented observations, voluntary follow-ups and participant-supplied local task summaries. No background telemetry. These small-sample thresholds guide the next iteration. They do not establish market size, retention at scale or willingness to pay.
