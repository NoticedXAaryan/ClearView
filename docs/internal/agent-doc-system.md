# The agent doc system

Clear View is built by people and AI agents (mostly Claude Code and Codex) working in turns. Agents start every session with no memory of the last one, so the repository itself has to carry the context: what the project is, how it is built, what was decided and what is happening now. This page explains how that is organised and how to keep it honest.

## Two audiences, two places

| | External (users) | Internal (builders) |
|---|---|---|
| Where | `README.md`, `docs/*.md` | `AGENTS.md`, `CLAUDE.md`, `docs/internal/*.md` |
| Who | Anyone using Clear View on their project, including non-technical people | People and agents changing Clear View |
| Tone | Task-focused, plain words, no internals | Precise, technical, includes the why |
| Changes when | Behaviour a user can see changes | Code, design or plans change |

External docs never link into `docs/internal/` except from the README's contributor line. Internal docs may link anywhere.

## The layers

1. **Entry points** — `AGENTS.md` (shared by every agent) and `CLAUDE.md` (a one-line pointer so Claude Code finds the same file). Kept short: rules, commands, map of the code, definition of done.
2. **Reference** — `architecture.md`, `design-system.md`, `testing.md`, `release.md`. Describe how things are now. Updated in the same change that alters them.
3. **Decisions** — `decisions.md`, an append-only log of numbered records (context, decision, consequences). Never rewrite an old record; add a new one that supersedes it.
4. **State** — `worklog.md`, newest first. Each task adds an entry at the start (what and why) and closes it at the end (what changed, how it was verified, anything left). This is how the next agent knows what just happened.
5. **Direction** — `roadmap.md`, the short list of what is next and what is explicitly not planned.

## Rules for agents

- Read `AGENTS.md`, `docs/internal/README.md` and the latest `worklog.md` entries before editing.
- Write a worklog entry before you start, in one or two lines. Close it when you finish.
- If you change behaviour, update the reference page and the user doc in the same change. If a reference page is wrong, fix it; do not work around it.
- If you make a choice future contributors might question (a dependency, a format, a trade-off), add a decision record.
- Prefer editing an existing page to adding a new one. If you add one, list it in `docs/internal/README.md`.
- Facts beat memory: when a page and the code disagree, the code is the truth; correct the page.

## How this connects to Clear View's own features

Clear View offers the same idea to its users: `clearview setup --agents` writes a small marked block into the user's `AGENTS.md` and `CLAUDE.md` telling their agents how to read `.clearview/index.json`, get tasks and hand work back. We use the same pattern here, and Clear View's own gallery can be reviewed with Clear View (see `AGENTS.md`).

## Handing work between Claude Code and Codex

When both agents work on this repository:

- Codex owns visual assets (logo, icons, illustrations, Lottie files) and puts them in `assets/` with a note in the worklog.
- Claude Code owns code and integrates assets.
- Use Clear View's own task pipeline on `examples/basic` (or a GitHub issue) to pass work; never leave half-finished work unrecorded.
