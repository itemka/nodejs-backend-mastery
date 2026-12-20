# ADR-0007: Shared Agent Toolkit

- **Status:** Proposed
- **Decision date:** 2026-12-14
- **Recorded:** 2026-12-14. Partly retrospective: the toolkit was planned from 2026-11-12 and
  was built and tested before this record.

## Context

Until this change, [`.agents/`](../../.agents/README.md) held every AI-agent surface of this
repository: 22 skills, 11 role specs, 6 checklists, 3 always-on rules, and the hook scripts, with
thin adapters in `.claude/` and `.codex/`. Only sessions opened in this repository could use them.
Other folders had none of it, and the old reuse advice was to copy `.agents/` into each
repository, which makes copies that drift apart.

The reusable part now lives in [agent-toolkit](https://github.com/itemka/agent-toolkit). It was
extracted with its Git history from commit `4af76fd`: 21 skills, 11 role specs, 6 checklists,
`rules/project.md`, `rules/change-discipline.md`, and their Claude and Codex adapters, 88 files
in all. Its `install.sh` links the skills and Claude roles into the user's home folder, copies the
Codex roles, and adds its always-on rules, so Claude Code and Codex load them in every folder.
This was checked on the owner's laptop with Claude Code 2.1.314 (desktop app 2.1.345) and Codex
0.177.4. On 2026-12-14 all 88 files still matched: 45 byte for byte, and 43 adapters differ only
in the path they point to.

Two copies of the same surface do not work well. Claude Code ranks a personal skill above a
project skill with the same name, and a project subagent above a personal one
([skills](https://code.claude.com/docs/en/skills#resolve-skills-that-share-a-name),
[subagents](https://code.claude.com/docs/en/subagents#choose-the-subagent-scope)); Codex lists
both skills. On the laptop, the toolkit `plan` skill replaced the project copy, while the project
`repo-plan` subagent hid the toolkit one. The toolkit has since renamed its `plan` skill and `repo-plan` subagent to `kit-plan`.

## Decision

- **Boundary.** This repository keeps its project layer: `.agents/rules/` (`project.md`,
  `change-discipline.md`, `repo-map.md`), `.agents/hooks/`, the `architecture-diagrams` skill and
  its Claude adapter, `.claude/rules/`, the tool settings and MCP config, `AGENTS.md`, and
  `CLAUDE.md`. Reusable skills, role specs, and checklists, with their Claude and Codex adapters,
  live only in agent-toolkit and are removed here.
- **References.** Entry points name toolkit skills by name and link to no path in a user's home
  folder. Other docs link to a moved file by its URL in agent-toolkit, with the link text
  unchanged. Since 2026-12-20 that URL names the commit in `TOOLKIT_SHA` (see CI), not `main`.
- **Names.** A project skill or subagent does not reuse a toolkit name.
- **Rules.** `project.md` and `change-discipline.md` stay here unchanged, except that `project.md`
  now names the toolkit's `kit-plan` skill. A session without the toolkit still gets them.
- **CI.** [claude.yml](../../.github/workflows/claude.yml) clones agent-toolkit at a pinned full
  commit SHA into the runner's temp folder and runs `install.sh --tool claude` before Claude
  starts ([PR 91](https://github.com/itemka/nodejs-backend-mastery/pull/91)). To update it,
  review the toolkit change and replace `TOOLKIT_SHA` and the commit in the toolkit links.
- **Cloud route: not adopted.** Claude cloud sessions, including the phone app, load the clone's
  `.claude/` files and the skills enabled on the claude.ai account, not `~/.claude/`. After this
  change they get this repository's rules, hooks, and project skill, but no toolkit skills or
  roles. Uploading the toolkit skills to the account is an optional later step.

## Consequences

- Each shared surface has one source. A toolkit change reaches every folder on an installed
  machine at once, through the links, and reaches CI when `TOOLKIT_SHA` moves.
- A fresh clone needs no toolkit to validate: `pnpm run validate:all` reads only this repository.
  A session without the toolkit has no shared skills or roles; install agent-toolkit to get them.
- Cloud and phone sessions on this repository lose the moved skills and roles until the cloud
  route is adopted. Accepted on 2026-12-14.
- With the toolkit installed, a Claude session loads two copies of `project.md` and
  `change-discipline.md`: the toolkit's through the user-level `CLAUDE.md`, and this repository's
  through `AGENTS.md`. They match today, except for the plan-skill link in `project.md`, and may drift after the toolkit's own cleanup.
  Accepted.
- The moved files still carry some wording and links from this repository. The toolkit's own
  audit removes them; this repository does not edit them.
- Links to moved files name the commit in `TOOLKIT_SHA`, so they show what CI installs, not the
  newest toolkit, until the pin moves. `check:toolkit-refs` fails when one of them, a `§` section,
  or a `kit-` name does not exist at that commit. It fetches the commit from GitHub, so it runs in
  CI and not in `validate:all`.
- [ADR-0003](./0003-ai-agent-surface-promotion-bar.md) keeps governing this repository's own
  surfaces. Surfaces in agent-toolkit are decided there.
- Rollback: revert the cutover PR to restore the local layer. Uninstall the toolkit first, or its
  installed skills hide the restored project skills.

## Alternatives

- **Keep both copies:** rejected; the copies drift, and in Claude Code one copy always hides the
  other (see Context).
- **Copy `.agents/` into each repository** (the previous reuse steps): rejected for the same
  drift, and folders outside a repository would still have nothing.
- **Commit the toolkit skills into `.claude/skills/` here so cloud sessions get them:** rejected;
  it brings back the copies this change removes.
- **Git submodule, Claude Code plugin, or package:** not pursued. The installer covers Claude Code
  and Codex with per-entry links and adds no step to cloning this repository.
- **Attach agent-toolkit as a second repository in cloud sessions:** an open option, not adopted.
  It needs a layout change in the toolkit, and role loading from a second repository is untested.

## Compliance

- `pnpm run check:adapters` runs in CI, in `validate:all`, and in the AI pre-commit hook. It
  checks the remaining skill adapter and the path-scoped rules, and fails on any relative Markdown
  link in `AGENTS.md`, `CLAUDE.md`, `.agents/`, `.claude/`, or `docs/` (except `docs/plan-*`)
  whose target is missing.
- A new reusable skill, role, or checklist goes to agent-toolkit. A project-only skill gets a name
  the toolkit does not use.
- `TOOLKIT_SHA` in `claude.yml` must be a full 40-character SHA; the workflow stops before Claude
  runs if it is not.
- `pnpm run check:toolkit-refs` runs in CI. It fails when a toolkit link names another commit than
  `TOOLKIT_SHA`, or when a toolkit path, anchor, `§` section, or `kit-` name does not exist at that
  commit.
- Revisit the cloud route when phone or cloud work on this repository needs the shared skills.
