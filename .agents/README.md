# AI Agents

Project AI-agent layer for Codex, Claude Code, Cursor, and any other tool that
honors `AGENTS.md`. Reusable skills, role specs, and checklists live in the
shared [agent-toolkit](https://github.com/itemka/agent-toolkit), which each user
installs once. Keep only what belongs to this repository here. Add
tool-specific adapters under `.codex/`, `.claude/`, `.cursor/`, or `.github/`
only when a tool needs its own file format.

Root entry points stay thin:

- [../AGENTS.md](../AGENTS.md) points agents into this folder.
- [../CLAUDE.md](../CLAUDE.md) imports `AGENTS.md` for Claude Code.

## What Belongs Here

- Always-on rules that only this repository needs, such as its repo map.
- Hook scripts run by AI tool lifecycle events.
- Skills that only make sense in this repository, such as
  `architecture-diagrams`.

Reusable workflows, role specs, and checklists belong in agent-toolkit. The
boundary and its trade-offs are recorded in
[ADR-0007](../docs/adr/0007-shared-agent-toolkit.md).

Progress and handoff state for work in flight belongs in the file-backed plan
(see the toolkit's `kit-plan` skill § _Plan Artifact Policy_), not in a separate
session-tracking file. Which artifact a given task needs — in-session notes, a
handoff summary, or that plan file — is decided by the toolkit's
`kit-coding-discipline` skill § _Working Notes_.

## What Does Not Belong Here

- Secrets, tokens, API keys, credentials, private URLs, or machine-specific paths.
- Product or learning docs — use [../docs/](../docs/).
- Long duplicated tool configs — keep adapters short and link back here.
- Temporary scratch plans that should live in an issue, PR, or local note.
- Copies of toolkit skills, role specs, or checklists.

## Folder Map

- [rules/](./rules/) — [repo-map.md](./rules/repo-map.md): this repository's
  layout, commands, and generated files. The generic always-on rules come from
  agent-toolkit's `AGENTS.md`; this repository keeps no copy of them.
- [skills/](./skills/) — Skills that depend on this repository. Today only
  [architecture-diagrams](./skills/architecture-diagrams/SKILL.md), which
  follows this repository's Structurizr model and Mermaid conventions.
- [hooks/](./hooks/) — Portable Node.js hook scripts invoked by AI tool
  lifecycle events (PostToolUse format/lint, Stop typecheck, etc.). Wired up
  by `.claude/settings.json` and `.codex/hooks.json`. Design guidance lives
  in the toolkit's `kit-designing-hooks` skill; operational details live in
  [hooks/README.md](./hooks/README.md).

Claude-native path-scoped rules live in `.claude/rules/` and are a time-boxed pilot governed by
[ADR-0004](../docs/adr/0004-path-scoped-claude-rules.md): each file declares `paths` globs, holds
Claude Code product behavior only, and carries nothing another tool must also know.

The [kit-grill-me](https://github.com/itemka/agent-toolkit/blob/main/skills/kit-grill-me/SKILL.md) skill is a permanent, one-time exception to
[ADR-0003](../docs/adr/0003-ai-agent-surface-promotion-bar.md)'s repetition requirement, approved
by the repository owner on **2026-10-20**: it was added before the usual 2–3 prompted runs. The
exception does not change the ADR's bar for other surfaces.

## AI-Agent Guidance Rule

`.agents/skills/` holds this repository's own skills. Reusable skills, role
specs, and checklists live in agent-toolkit; change them there, not here.
Tool-specific adapters under `.claude/`, `.codex/`, `.cursor/`, and `.github/`
stay thin and link back to the portable source.

When a workflow lives inside a tool adapter, move the durable content into the
matching skill first and make the adapter point to it.

When adding or renaming a project skill, keep the folder name equal to the
frontmatter `name`, update this index, and add the thin Claude adapter
`.claude/skills/<name>/SKILL.md`. Do not reuse a toolkit skill or role name: in
Claude Code an installed skill wins over a project skill with the same name and
a project subagent hides the installed one, and Codex lists both skills.

Which surface a new instruction belongs on — always-on rule, path-scoped rule,
skill, or hook — is decided by the toolkit's `kit-maintain-agent-docs` skill
§ _Instruction Surface Selection_. Hook and MCP guidance lives in the toolkit's
`kit-designing-hooks` and `kit-configuring-mcp` skills.

## Tool Adapter Map

- **Codex** — root `AGENTS.md` is the project instruction surface; project-
  scoped Codex config (hooks, MCP) lives under `.codex/`. Toolkit roles are
  installed for the user, not here.
- **Claude Code** — `CLAUDE.md` imports `AGENTS.md`; the thin skill adapter lives under
  `.claude/skills/<name>/SKILL.md`; path-scoped rules live under
  `.claude/rules/*.md` (pilot, see [ADR-0004](../docs/adr/0004-path-scoped-claude-rules.md)).
  Toolkit skills and `kit-*` subagents are installed for the user, not here.
- **GitHub Copilot** — `AGENTS.md` is supported as repo instructions; Copilot-
  specific prompts and agents belong under `.github/`.
- **Cursor** — `AGENTS.md` is supported as plain instructions; scoped rules,
  commands, and MCP config belong under `.cursor/`.

Treat tool-specific adapters as thin pointers into `.agents/`. Do not copy
skill bodies into adapter files.

## Shared Toolkit

- Install it once per machine: clone agent-toolkit and run its `install.sh`.
  Its skills and roles then load in every folder; its README says how its
  always-on rules join an existing user-level `CLAUDE.md` or `AGENTS.md`.
- After a toolkit change, run `git pull` and rerun `./install.sh` in the toolkit folder with the
  same `--tool` option you used the first time. A renamed skill or role needs it. Its README has
  the steps
  ([Update or remove](https://github.com/itemka/agent-toolkit/blob/main/README.md#update-or-remove)).
- Link to toolkit files on `main`. Run `pnpm run check:toolkit-refs` to verify them.
- The `@claude` workflow installs a reviewed commit. To update it, change only
  `TOOLKIT_SHA` in [claude.yml](../.github/workflows/claude.yml).
- Claude cloud sessions, including the phone app, do not load the toolkit. They
  get this repository's repo map, hooks, and project skill only, without the
  toolkit's always-on rules.
- A fresh clone validates without the toolkit: `pnpm run validate:all` does not
  read it.

## Source Priority

Use official product docs as the source of truth for tool-specific file
locations and behavior:

- Agent Skills open standard: <https://agentskills.io/specification>
- Agent Skills best practices (open spec): <https://agentskills.io/skill-creation/best-practices>
- Claude Code: <https://code.claude.com/docs>
- Claude Code skills: <https://code.claude.com/docs/en/skills>
- Claude Code subagents: <https://code.claude.com/docs/en/subagents>
- Claude Skill authoring best practices (vendor): <https://platform.claude.com/docs/en/agents-and-tools/agent-skills/best-practices>
- OpenAI Codex: <https://developers.openai.com/codex>
- Cursor rules and AGENTS.md: <https://cursor.com/docs/context/rules>
- AGENTS.md standard: <https://agents.md>

When refreshing AI-agent guidance, also scan official changelogs, release
notes, and dated best-practice pages. The recency-window rule and structural
review for that refresh are owned by the toolkit's `kit-maintain-agent-docs` skill;
do not duplicate them elsewhere.

### Secondary Skill-Guidance Sources

Use these when the recency scan is insufficient, or when reviewing skill
structure, best practices, or agent patterns more broadly. Treat the Agent
Skills open standard as a portable-format reference; treat community examples
as secondary context. Cross-check any guidance against official vendor docs
before adopting it.

- Agent Skills open standard best practices: <https://agentskills.io/skill-creation/best-practices>
- Community examples: <https://github.com/obra/superpowers/tree/main>
- Community examples: <https://github.com/addyosmani/agent-skills/>
- Community directories: <https://skills.sh/>
- Community directories: <https://mcp.directory/skills>

## Reuse In Another Project

1. Install agent-toolkit for the user. It brings the skills, roles,
   checklists, and generic always-on rules.
2. Add a thin root `AGENTS.md` that links to the project's rule files.
3. Write a `rules/repo-map.md` for that repo's layout, commands, and production
   boundaries.
4. Add project-only skills, hooks, and tool adapters only when needed.

Keep project-specific details in `rules/repo-map.md`. Keep reusable workflows
in agent-toolkit.
