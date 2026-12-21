# Repo Map

Project-specific orientation for AI agents.

## Shape

- Package manager: `pnpm`.
- Runtime: Node.js `>=24`.
- Monorepo workspaces are declared in `pnpm-workspace.yaml`.
- Apps live under `workspaces/apps/*`.
- AI engineering learning examples live under `workspaces/ai-engineering/*`.
- Shared packages live under `workspaces/packages/*`.
- Docs live under `docs/*`. The repository-wide Structurizr C4 model lives in
  `docs/architecture/`; Mermaid workflow diagrams live with their owning
  workspace under `workspaces/**/docs/`. Conventions are in
  `docs/architecture/README.md`.
- Architecture decision records live under `docs/adr/`. Read
  `docs/adr/README.md` before recording a decision; it owns the numbering,
  required sections, and status lifecycle.
- Project AI-agent material lives under `.agents/*`; shared skills, role specs, checklists, and the generic always-on rules come from agent-toolkit ([ADR-0007](../../docs/adr/0007-shared-agent-toolkit.md)). Tool-specific adapters live under `.claude/`, `.codex/`, `.cursor/`, or `.github/` and should stay thin (see [.agents/README.md](../README.md) for design rules).

## Context Loading Policy

Use the smallest context set that can answer the task safely.

- **Always loaded:** repo entry rules, safety rules, this repo shape, current
  task, and changed-file summary.
- **Loaded on demand:** task-specific skills, target source files, nearby tests,
  package manifests, relevant docs, and imported shared packages.
- **Avoid unless explicitly needed:** historical handoff logs, generated output,
  `docs/_todo/**`, dependency folders, binary or sample assets, broad roadmap
  docs, and secret-bearing local config.

For code tasks, inspect the target workspace, nearby tests, package manifest,
and imported shared packages before broad docs. Prefer `git ls-files`,
`git status --short <path>`, and focused `rg --files <path>` over broad `find`
or unscoped status output.

Load avoid-tier sources only when the task explicitly targets them. For Claude,
use a subagent for broad independent research or verbose output, especially when
more than a few file reads are needed. For Codex, keep broad shell output short
and path-scoped because raw output stays in the conversation transcript.

## Apps

- `workspaces/apps/shop-mvc-express`: Express backend app.
- `workspaces/apps/local-llm-playground`: Express backend with a Vite/React client and shared schemas.
- `workspaces/apps/notion-backup-automation`: independent Notion export/Drive backup worker, cron, MCP server, and authenticated Telegram hub integration.
- `workspaces/apps/telegram-webhook-hub`: independently deployed universal bot webhook, integration routing, messaging, and bot setup; owns all Telegram Bot API access.
- `workspaces/apps/interview-lab`: NestJS interview-practice workspace (`GET /health` bootstrap, Vitest + SWC) with a production Dockerfile, optional PostgreSQL/Redis Compose profiles, and Docker/AWS practice guides; individual labs are added per study topic.
- README-only app scaffolds are not production-ready and are not expected to build unless their package config says otherwise.
- Anything under `_todo`, scratch, or placeholder areas should not be treated as production-ready.

## AI Engineering

- `workspaces/ai-engineering/claude-capabilities-lab`: argument-driven CLI lab for manually testing Claude-specific capabilities (extended thinking, images, PDFs, files, prompt caching, citations, code execution) on top of `@workspaces/llm-client` and the Anthropic SDK; live runs need `ANTHROPIC_API_KEY`, tests use mocks.
- `workspaces/ai-engineering/llm-chat`: interactive LLM chat CLI built on `@workspaces/llm-client`.
- `workspaces/ai-engineering/mcp-chat`: document-focused MCP server + CLI MCP client/chatbot using the MCP TypeScript SDK V2 alpha. In-memory documents, streaming chat, `@doc_name` mentions, MCP-prompt slash commands.
- `workspaces/ai-engineering/prompt-eval-lab`: automated prompt-evaluation CLI (dataset → render → run → grade) on top of `@workspaces/llm-client`.
- `workspaces/ai-engineering/rag-pipeline`: Express RAG retrieval service with VoyageAI embeddings, in-memory vector index, BM25 lexical index, and hybrid RRF retrieval. Consumed by `llm-chat` over HTTP through the optional `search_docs` tool.

## Packages

- `workspaces/packages/cli-output`: shared terminal color theme (semantic
  helpers such as `heading`, `success`, `warn`, `error`, `muted`, `accent`,
  `ok`, `fail`, plus a `symbols` map). Imported as `@workspaces/cli-output`.
  Plain ESM JS + hand-written `index.d.ts` (no build step) so it resolves under
  both plain `node` scripts and the TS toolchain; wraps `chalk@^5` and relies on
  its `NO_COLOR`/TTY detection. Use it for human-facing CLI output only — never
  for JSON loggers or machine-consumed streams.
- `workspaces/packages/config`: shared env/schema config helpers.
- `workspaces/packages/errors`: shared error types.
- `workspaces/packages/telegram-contracts`: validated HTTP message and update contracts shared by the Telegram hub and its integrations.
- `workspaces/packages/llm-client`: provider-neutral LLM client with an Anthropic adapter (source-only, no build step; consumed via `tsconfig` `paths` plus a `workspace:*` dep).
- Prefer importing shared packages by package name when the package exposes one.

## Commands And Checks

- Root scripts are defined in `package.json`.
- Common root checks: `pnpm run lint`, `pnpm run format:check`, `pnpm run typecheck`, `pnpm run test`, `pnpm run build`.
- Aggregate gates: `pnpm run validate` (lint + format:check + typecheck + test) and
  `pnpm run validate:all` (adds `check:secrets`, `check:adapters`, `check:mcp`, and
  `build`).
  Use `pnpm run validate:changed` for the scoped, hook-driven path.
- `pnpm run check:toolkit-refs` fetches agent-toolkit’s `main` branch once and checks links,
  sections, and `kit-` names against that commit. CI runs it outside `validate:all`. To run
  offline, set `AGENT_TOOLKIT_DIR` to a toolkit clone. The check reads its local `main`
  branch, which may lag behind GitHub.
- Codex sandbox note: `pnpm` is Corepack-backed here and may stall before
  failing when sandboxed network access prevents Corepack from verifying the
  pinned package manager. Prefer direct Node entry points for package scripts
  that only wrap local scripts, for example `node scripts/check-adapters.mjs`
  instead of `pnpm run check:adapters`. For real package-manager commands
  (`pnpm install --lockfile-only`, filtered workspace checks, audit, build,
  lint, typecheck, test), run with escalation as soon as sandboxed `pnpm` or
  `pnpm --version` waits and reports `[ERROR] fetch failed`; do not retry the
  same sandboxed `pnpm` command repeatedly. Do not use `pmOnFail=ignore` as a
  default workaround because it bypasses package-manager verification.
- Architecture model checks: `pnpm run arch:validate` and `pnpm run arch:export`
  (Docker-based; see `docs/architecture/README.md`). Not part of `pnpm run validate`.
- Use pnpm filters for package-specific work, for example `pnpm --filter local-llm-playground test`.
- `local-llm-playground` uses Vitest and has separate backend/client typecheck and build scripts.
- `shop-mvc-express` has build, typecheck, and test (Vitest) scripts.

## Generated Files

Do not edit these by hand. Change their sources, then run the owning command:

- `docs/architecture/generated/**`: `pnpm run arch:export`.
- `workspaces/apps/shop-mvc-express/docs/openapi.json`:
  `pnpm --filter shop-mvc-express openapi:generate`.
- `pnpm-lock.yaml`: pnpm commands.

## Config And CI

- TypeScript base config: `tsconfig.base.json`.
- ESLint config: `eslint.config.mjs`.
- GitHub workflows: `.github/workflows/ci.yml`, `.github/workflows/claude.yml`,
  `.github/workflows/docs-architecture.yml` (path-scoped to `docs/architecture/**` and the
  workflow itself: validates the Structurizr DSL and diffs the committed generated Mermaid
  output), `.github/workflows/interview-lab-container.yml` (path-scoped: builds the
  interview-lab image and smoke-tests its Compose API, non-root user, PostgreSQL and Redis), and
  `.github/workflows/vercel-deployment-cleanup.yml` (on push to `main`: trims old Vercel
  deployments of the Notion backup and Telegram hub apps).
- Dependabot: `.github/dependabot.yml` opens one grouped `ci(deps)` PR per quarter for
  GitHub Actions updates. Dependabot runs get no Actions secrets, so SonarCloud skips its scan
  on those PRs.
- CI runs lint, format check, typecheck, tests, and per-workspace builds for directly changed
  workspaces; a change under `workspaces/packages/**` (or a root config file) also triggers the
  all-workspace `root-build` job, since a shared-package change can break a consumer's build
  even when the package's own checks pass. CI also runs audit (Dependency Review), secret
  scanning (Gitleaks), and SonarCloud when available (token/fork conditions apply).
- A docs-only change (only Markdown files or files under `docs/`) skips lint, typecheck, tests,
  and builds. Gitleaks and SonarCloud still run, so every required check reports on PRs from
  this repository.
- When `.agents/skills/` changes, keep [.agents/README.md](../README.md) and tool-specific skill adapters in sync.
