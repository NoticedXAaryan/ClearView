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
5. You check it under **Agent board → Ready to check**: **Looks good** closes it; **Not yet** reopens it with your reply.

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

- **Codex:** "Run `npx clear-view tasks next --agent codex`, do exactly what the brief says, then run the `done` command it gives you. Repeat until there is nothing waiting."
- **Claude Code:** "Run `npx clear-view tasks next --agent claude`, implement the brief, verify with `npx clear-view capture --only "<screen>"`, then run the `done` command. Repeat until there is nothing waiting."

## With MCP

Clear View includes a Model Context Protocol server, so agents can call it as tools.

**Claude Code**

```bash
claude mcp add clearview -- npx clear-view mcp -c /full/path/to/clearview.config.mjs
```

**Codex** (`~/.codex/config.toml`)

```toml
[mcp_servers.clearview]
command = "npx"
args = ["clear-view", "mcp", "-c", "/full/path/to/clearview.config.mjs"]
```

Tools: `clearview_overview`, `clearview_find_screen`, `clearview_screen_findings`, `clearview_list_tasks`, `clearview_next_task`, `clearview_task_brief`, `clearview_complete_task`, `clearview_reply`, `clearview_add_note`, `clearview_health`.

## Changing who does what

```js
// clearview.config.mjs
agents: {
  roles: { design: 'codex', motion: 'codex', asset: 'codex', fix: 'claude', copy: 'claude', idea: 'human' },
  integrateAssetsWith: 'claude',          // set to null to skip the automatic follow-up
}
```

Owners are plain names, so you can use any agent (`'cursor'`, `'gemini'`, `'designer'`) and call `clearview tasks next --agent <name>`.

## Helping agents find code fast

`.clearview/index.json` and `.clearview/AGENT_INDEX.md` list every screen with its route, source file, screenshot, findings and open tasks, plus database tables and services. `clearview setup --agents` adds a section to your `AGENTS.md` and `CLAUDE.md` that points agents at these files.

## Inspiration references

Pinterest, Dribbble, Behance, Awwwards, Mobbin and Figma links are recognised and labelled in briefs. Clear View does not download or copy anything from those sites; agents are told to use references for direction and to create original work.
