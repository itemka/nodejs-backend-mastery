# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

@AGENTS.md

## Claude Code Notes

`AGENTS.md`, imported above, is the entry point for every AI agent. It links [.agents/rules/repo-map.md](.agents/rules/repo-map.md) for repo layout, commands, and generated files; the always-on rules come from agent-toolkit's `AGENTS.md`. Do not duplicate their content here.

### Where to find things

- Commands and checks: [.agents/rules/repo-map.md](.agents/rules/repo-map.md) § _Commands And Checks_.
- Workspace layout (apps, AI engineering examples, shared packages): same file, § _Apps_, _AI Engineering_, _Packages_.
- Context-loading policy (what to load eagerly vs. on demand): same file, § _Context Loading Policy_.
- Progress and handoff state for work in flight lives in the file-backed plan: the toolkit's `kit-plan` skill § _Plan Artifact Policy_.

### Shared toolkit

Shared skills (such as `kit-plan`, `kit-code-review`, and `kit-commit-preparation`) and the `kit-*` subagents come from [agent-toolkit](https://github.com/itemka/agent-toolkit), installed for the user. This repo keeps no copies. Do not add a project skill or subagent with a toolkit name: an installed skill wins over a project skill, and a project subagent hides the installed one. Claude cloud sessions do not load the toolkit; see [ADR-0007](docs/adr/0007-shared-agent-toolkit.md).

### Claude-specific adapters (thin pointers into `.agents/`)

- `.claude/skills/architecture-diagrams/SKILL.md` — the only project skill adapter; its body lives in `.agents/skills/architecture-diagrams/SKILL.md`.
- `.claude/rules/*.md` — path-scoped rules (pilot, [ADR-0004](docs/adr/0004-path-scoped-claude-rules.md)).
- `.claude/settings.json` — permissions allowlist and hook wiring.

When editing the project skill or rules, follow the design rule in [.agents/README.md](.agents/README.md): keep adapters thin and link back to `.agents/`. Run `pnpm run check:adapters` to verify the adapter map, the path-scoped rules, that every subagent still satisfies Claude Code's discovery contract, and that relative Markdown links in the agent docs and `docs/` resolve.

### Lifecycle hooks

`.claude/settings.json` wires Node scripts under [.agents/hooks/](.agents/hooks/) to Claude Code events:

- `PreToolUse` (Bash) → `before-bash.mjs` → denies destructive shell, runs pre-commit guardrails for `git commit`.
- `PostToolUse` (Edit/Write) → `after-edit.mjs` → Prettier + ESLint fix, then scoped tests when a test/spec file changes.
- `UserPromptSubmit` → `inject-git-context.mjs` → injects a small git-status header.
- `Stop` → `stop-checks.mjs` → scoped typecheck on changed workspaces, then scoped tests.

Hook map and smoke-test snippets: [.agents/hooks/README.md](.agents/hooks/README.md). Design guidance: the toolkit's `kit-designing-hooks` skill.

### MCP

Project MCP config is in `.mcp.json`, which is tracked and contains no credentials. `pnpm run sync-mcp` generates the tracked `.codex/config.toml`; `pnpm run check:mcp` fails on stale output in CI and before a commit. Credential values live in the untracked `.mcp.env`; GitHub MCP loads them at server startup, while other clients can use `pnpm mcp:run <command>`. Configuration guidance: the toolkit's `kit-configuring-mcp` skill.

Approved servers and access postures are documented in [docs/mcp-servers.md](docs/mcp-servers.md).
