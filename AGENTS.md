# AI Agent Entry Point

Project AI-agent material for Codex, Claude Code, and Cursor lives in [.agents/](.agents/). Shared skills, role specs, and checklists come from [agent-toolkit](https://github.com/itemka/agent-toolkit), which each user installs once; this repo keeps no copies.

Before working in this repo:

- Expect the toolkit's `kit-*` skills and roles and its always-on rules (its `AGENTS.md`) in every session. If they are missing, tell the user once and ask them to install agent-toolkit before non-trivial work. Claude cloud sessions do not load the toolkit (see [ADR-0007](docs/adr/0007-shared-agent-toolkit.md)); there, say so once and follow this repo's rules.
- Read the index in [.agents/README.md](.agents/README.md).
- Follow [.agents/rules/project.md](.agents/rules/project.md).
- Use [.agents/rules/repo-map.md](.agents/rules/repo-map.md) for repo orientation.
- Follow [.agents/rules/change-discipline.md](.agents/rules/change-discipline.md) when editing files.
- For non-trivial implementation, debugging, refactoring, or code review, use the toolkit's `kit-coding-discipline` skill.
