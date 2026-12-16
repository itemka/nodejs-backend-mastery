# AI Agent Entry Point

Project AI-agent material for Codex, Claude Code, and Cursor lives in [.agents/](.agents/). Shared skills, role specs, and checklists come from [agent-toolkit](https://github.com/itemka/agent-toolkit), which each user installs once; this repo keeps no copies.

Before working in this repo:

- Use the toolkit's `kit-*` skills and roles and its always-on rules (its `AGENTS.md`) first. If they are not loaded, for example in a Claude cloud session (see [ADR-0007](docs/adr/0007-shared-agent-toolkit.md)), use what this repo has and go on. Do not ask the user to install agent-toolkit.
- Read the index in [.agents/README.md](.agents/README.md).
- Follow [.agents/rules/project.md](.agents/rules/project.md).
- Use [.agents/rules/repo-map.md](.agents/rules/repo-map.md) for repo orientation.
- Follow [.agents/rules/change-discipline.md](.agents/rules/change-discipline.md) when editing files.
- For non-trivial implementation, debugging, refactoring, or code review, use the toolkit's `kit-coding-discipline` skill.
