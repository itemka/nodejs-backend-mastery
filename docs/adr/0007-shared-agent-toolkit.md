# ADR-0007: Shared Agent Toolkit

- **Status:** Accepted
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
Codex roles, and links its always-on rules as the user-level `CLAUDE.md` and Codex `AGENTS.md`
when those files are missing or empty (otherwise it prints the line to add), so Claude Code and
Codex load them in every folder.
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

- **Boundary.** This repository keeps its project layer: `.agents/rules/repo-map.md`,
  `.agents/hooks/`, the `architecture-diagrams` skill and its Claude adapter, `.claude/rules/`,
  the tool settings and MCP config, `AGENTS.md`, and `CLAUDE.md`. Reusable skills, role specs,
  and checklists, with their Claude and Codex adapters, live only in agent-toolkit and are
  removed here.
- **References.** Entry points name toolkit skills by name and link to no path in a user's home
  folder. Other docs link to files and folders on agent-toolkit's `main` branch.
- **Names.** A project skill or subagent never takes a `kit-` name, the prefix of every toolkit
  skill and role.
- **Rules.** Since 2026-12-20 this repository keeps no copy of the toolkit's always-on rules.
  `project.md` and `change-discipline.md` were deleted, and their one project fact, the
  generated-files list, moved to `repo-map.md` § _Generated Files_. Before that, `AGENTS.md`
  linked both files (it did not import them), so an agent with the toolkit that followed the
  links read the same rules twice.
- **CI.** [claude.yml](../../.github/workflows/claude.yml) clones agent-toolkit at a pinned full
  commit SHA into the runner's temp folder and runs `install.sh --tool claude` before Claude
  starts ([PR 91](https://github.com/itemka/nodejs-backend-mastery/pull/91)). To update it,
  review the toolkit change and replace only `TOOLKIT_SHA`.
- **Cloud route: not adopted.** Claude cloud sessions, including the phone app, load the clone's
  `.claude/` files and the skills enabled on the claude.ai account, not `~/.claude/`. After this
  change they get this repository's repo map, hooks, project skill, and path-scoped rule, but no
  toolkit skills, roles, or always-on rules. Uploading the toolkit skills to the account was an
  optional later step; the owner dropped it on 2026-12-18.

## Consequences

- Each shared surface has one source. A toolkit change reaches every folder on an installed
  machine at once, through the links, and reaches the `@claude` installer when `TOOLKIT_SHA` moves.
- A fresh clone needs no toolkit to validate: `pnpm run validate:all` reads only this repository.
  A session without the toolkit has no shared skills or roles; install agent-toolkit to get them.
- Cloud and phone sessions on this repository lose the moved skills and roles until the cloud
  route is adopted. Accepted on 2026-12-14.
- Sessions without the toolkit (Claude cloud and phone sessions, Cursor, Copilot) get no generic
  always-on rules from this repository, only `repo-map.md` and the CI checks. Claude cloud sessions
  also get the hooks, the project skill, and the path-scoped rule. Accepted on 2026-12-20, so that
  sessions with the toolkit do not read the same rules twice.
- The moved files carried some wording and links from this repository. The toolkit's audits
  removed them by 2026-12-20; this repository did not edit them.
- Documentation links follow the latest toolkit changes without edits when the installer pin
  moves. They can describe a newer version than `@claude` installs. An upstream rename can
  break the next CI run even if this repository's docs have not changed.
- [ADR-0003](./0003-ai-agent-surface-promotion-bar.md) keeps governing this repository's own
  surfaces. Surfaces in agent-toolkit are decided there.
- Rollback: revert [PR 99](https://github.com/itemka/nodejs-backend-mastery/pull/99), which
  deleted the rule copies, and then the cutover PR
  ([PR 93](https://github.com/itemka/nodejs-backend-mastery/pull/93)) to restore the local layer.
  Uninstall the toolkit first, or its installed skills hide the restored project skills.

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
- A new reusable skill, role, or checklist goes to agent-toolkit. A project skill or subagent never
  takes a `kit-` name.
- `TOOLKIT_SHA` in `claude.yml` must be a full 40-character SHA; the workflow stops before Claude
  runs if it is not.
- `pnpm run check:toolkit-refs` fetches agent-toolkit's `main` once per CI run. It requires
  toolkit file and folder links to use the `https://github.com/itemka/agent-toolkit/blob/main/`
  or `/tree/main/` form and checks paths, anchors, `§` sections, and `kit-` names against the
  fetched commit. The network step stays outside `validate:all`.
- Revisit the cloud route when phone or cloud work on this repository needs the shared skills.
