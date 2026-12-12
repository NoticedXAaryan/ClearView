# AI agents and the task pipeline

Every note in Clear View is a task. Each task has:

- a **kind**: `fix`, `design`, `asset` (images, icons, illustrations), `motion` (animation), `copy` (words) or `idea`;
- an **owner**: by default `asset` and `motion` go to **codex**, `fix`, `design` and `copy` to **claude**, `idea` to **human** (you);
- a **state**: `todo` → `doing` → `review` → `done`.

## The flow

1. You leave a note in the gallery.
2. The owning agent asks for its next task and gets a **brief**: your words, the screen, the exact spot (pin or area as percentages), the screenshot path, the live URL, the route, the source file, attached images, reference links (Pinterest, Dribbble… marked as such), a style direction if you asked for one, and the exact command to hand the work back.
3. **Codex** saves assets in `clearview-review/assets/<task-id>/` and finishes with `--output`. Clear View marks the asset task done and opens a follow-up task for **Claude Code** that lists the delivered files.
4. **Claude Code** changes the code, recaptures the screen and finishes. Code tasks move to **review**.
5. You check it under **Changes → Ready to check**: **Looks good** closes it; **Not yet** reopens it with your reply.

## With the CLI

```bash
clearview tasks                              # everything, by state
clearview tasks next --agent codex           # print the next Codex brief and mark it started
clearview tasks next --agent claude
clearview tasks brief c_abc123               # print one brief without changing it
clearview tasks done c_abc123 --agent codex --output clearview-review/assets/c_abc123/hero.svg --note "Hero illustration"
clearview tasks done c_def456 --agent claude --note "Wired the hero image into app/page.tsx"
clearview tasks approve c_def456             # you, after checking
clearview tasks reopen c_def456 --note "Still too small on phones"
clearview tasks assign c_def456 --to codex
clearview review reply c_def456 --text "Which colour should the border be?"
```

A simple prompt for each agent:

- **Codex:** "Run `pnpm exec clearview tasks next --agent codex`, do exactly what the brief says, then run the `done` command it gives you. Repeat until there is nothing waiting."
- **Claude Code:** "Run `pnpm exec clearview tasks next --agent claude`, implement the brief, verify with `pnpm exec clearview capture --only "<screen>"`, then run the `done` command. Repeat until there is nothing waiting."

## With MCP

Clear View includes a Model Context Protocol server, so agents can call it as tools.

Open **Settings** and choose your client to copy a project-specific snippet, or run `clearview connect <client>`. Supported recipes are Codex, Claude Code, Antigravity and Cursor. The generic MCP recipe works with compatible clients that can start a local stdio server. Merge the `clearview` entry into your existing client configuration.

For Antigravity, use its MCP settings and claim tasks as `antigravity`. For any custom client, register an ID and use it with `clearview_next_task` or `clearview tasks next --agent <id>`. [Google Antigravity MCP setup](https://antigravity.google/docs/mcp)

**Claude Code**

```bash
claude mcp add clearview -- pnpm exec clearview mcp -c /full/path/to/clearview.config.mjs
```

**Codex** (`~/.codex/config.toml`)

```toml
[mcp_servers.clearview]
command = "pnpm"
args = ["exec", "clearview", "mcp", "-c", "/full/path/to/clearview.config.mjs"]
```

For questions about the code, use `clearview_project`. It is read-only, cites `path:line`, lists what is unknown and keeps each answer within a token budget. `clearview_rescan` refreshes the index after edits. `clearview_claim` claims, renews or releases one task.

For a recorded failure, start with `op: "diagnose"` and the journey name. It returns the control, the state it was pressed in, what changed, the request and the next check, usually in under 600 tokens. `states`, `elements`, `transitions` and `compare` go further. These work without a source index. Treat `sourceCandidates` as leads: only `source` is confirmed. To follow a list, pass `nextCursor` back as `cursor`.

Other tools: `clearview_overview`, `clearview_find_screen`, `clearview_screen_findings`, `clearview_list_tasks`, `clearview_next_task`, `clearview_task_brief`, `clearview_complete_task`, `clearview_reply`, `clearview_add_note`, `clearview_health`.

Use `clearview_journey_trace` to inspect a recorded click and request timing. Use `clearview_project_settings` to locate environment variable names in the project. The same metadata is available from `clearview trace` and `clearview settings`.

## Changing who does what

Change the default owner by work type in **Settings**. The choice is saved to `clearview-review/agents.json` and used by the browser, CLI and MCP. Existing tasks keep their assigned owner and can be reassigned from the board.

```bash
clearview agents add studio-reviewer "Studio reviewer" --note "Component and accessibility review"
clearview agents route design --to studio-reviewer
clearview agents list
```

```js
// clearview.config.mjs
agents: {
  roles: { design: 'codex', motion: 'codex', asset: 'codex', fix: 'claude', copy: 'claude', idea: 'human' },
  integrateAssetsWith: 'claude',          // set to null to skip the automatic follow-up
}
```

Mention a registered owner with `@agent-id` in a note to override the default. Routing recommends an owner by note type. Each client claims its own work through the CLI or MCP.

## Sharing work safely

- **Looking does not claim.** `tasks brief`, `project context --task <id>` and the MCP read tools change nothing. `tasks next` and `clearview_next_task` claim.
- **One holder at a time.** A claim lasts two hours and can be renewed. Another agent is refused until it is released or expires. Reassigning a task changes who is recommended, not who holds it.
- **Late results are refused.** If a claim expired and someone else took over, the first agent's result is not recorded. Nothing is half saved.
- **Retries are safe.** Pass your own `request` ID and repeat the call.
- **Order.** `--after <task>` makes a task wait until the other is ready to check.

Claims cover processes that share one `clearview-review/` folder. Separate Git worktrees have separate folders, so agree on ownership before splitting work across them.

A useful prompt for a question: "Use `clearview project find` and `project impact` before opening files. Give the file and line, what is uncertain and one test to run. Do not claim a task."

## Helping agents find code fast

`.clearview/index.json` and `.clearview/AGENT_INDEX.md` list every screen with its route, source file, screenshot, findings and open tasks, plus database tables and services. `clearview setup --agents` adds a section to your `AGENTS.md` and `CLAUDE.md` that points agents at these files.

## Inspiration references

Pinterest, Dribbble, Behance, Awwwards, Mobbin and Figma links are recognised and labelled in briefs. Clear View does not download or copy anything from those sites; agents are told to use references for direction and to create original work.

Use **Reference lab** to type a design question and create a research brief for a specific screen. To use Lazyweb, add the MCP URL from `clearview connect lazyweb` to your agent and sign in through the provider. The agent can search for examples, cite originals in its reply and recommend a change for your review. Clear View also offers an [Open Design export](open-design.md) for sharing captured context. [Lazyweb connection instructions](https://design.lazyweb.com/connect)

The MCP tool clearview_health returns the audit timestamp, scores and finding counts by default. Pass { "full": true } for individual findings and report details.
# Session updates

On a served gallery, **Edit request** and **Reply** update the shared task. The gallery refreshes changes from other clients while idle. An MCP client that supports resource subscriptions can subscribe to `clearview://review/tasks`, read its task IDs and update times, and fetch the latest brief with `clearview_task_brief`. The connected agent session decides when to act and can use `clearview_next_task` to claim queued requests. For clients that do not consume subscriptions, ask the agent to check the queue or refresh the brief in the same session.
