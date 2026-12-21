# Node.js Backend Mastery

A practical, structured workspace for building scalable, secure, and maintainable backend systems with Node.js. The repo pairs a topic-by-topic learning roadmap with real apps that exercise the patterns end to end.

## Purpose

A personal reference for senior-level Node.js backend engineering: real apps over slides, production patterns over toy snippets, and notes that grow alongside the code rather than after it.

## Topics In Scope

The full topic tree, status, and per-topic notes live in [docs/README.md](docs/README.md). Areas covered include:

- Core Node.js: event loop, streams, child processes
- Frameworks: Express, Fastify, NestJS
- API design: REST, WebSockets, GraphQL, gRPC
- Architecture: MVC, feature-based, hexagonal, clean, DDD, CQRS
- Auth & security: sessions, JWT, OAuth/OIDC, RBAC/ABAC, rate limiting, secrets
- Data storage: PostgreSQL, Redis, DynamoDB, MongoDB
- Async processing: event-driven, BullMQ, scheduled jobs
- Microservices: API gateway, Kafka, idempotency, sagas
- Cloud: AWS (ECS, Lambda, S3/CloudFront), GCP, Azure
- DevOps: Docker, GitHub Actions, Terraform, Kubernetes
- Observability: Pino logging, Prometheus, OpenTelemetry, Grafana
- Testing & quality: Vitest/Jest units, integration, contract, mutation, static analysis

Most topics are still `todo` or `partial`; flip status in the same PR as the code.

## Repository Layout

- [docs/](docs/) — learning roadmap and per-topic notes; start at [docs/README.md](docs/README.md).
- [workspaces/apps/](workspaces/apps/) — runnable apps that exercise the patterns. Active: [shop-mvc-express](workspaces/apps/shop-mvc-express/), [local-llm-playground](workspaces/apps/local-llm-playground/), [notion-backup-automation](workspaces/apps/notion-backup-automation/) (independent backup worker and MCP service), [telegram-webhook-hub](workspaces/apps/telegram-webhook-hub/) (universal bot webhook, routing and messaging, deployed as its own Vercel project), and [interview-lab](workspaces/apps/interview-lab/) (NestJS workspace for small interview experiments, with Docker and AWS practice guides). Other folders (and anything under `_todo/`) are scaffolds.
- [workspaces/ai-engineering/](workspaces/ai-engineering/) — small runnable Claude/MCP/RAG examples: [llm-chat](workspaces/ai-engineering/llm-chat/) (interactive chat CLI with tool use), [mcp-chat](workspaces/ai-engineering/mcp-chat/) (MCP server + CLI client), [prompt-eval-lab](workspaces/ai-engineering/prompt-eval-lab/) (dataset-driven prompt evaluation CLI), [rag-pipeline](workspaces/ai-engineering/rag-pipeline/) (retrieval service with hybrid search), [claude-capabilities-lab](workspaces/ai-engineering/claude-capabilities-lab/) (scenario CLI for Claude-specific capabilities).
- [workspaces/packages/](workspaces/packages/) — shared libraries: [cli-output](workspaces/packages/cli-output/) (semantic terminal theme), [config](workspaces/packages/config/) (Zod env loader), [errors](workspaces/packages/errors/) (HTTP error hierarchy), [telegram-contracts](workspaces/packages/telegram-contracts/) (validated HTTP contracts between the hub and its integrations), [llm-client](workspaces/packages/llm-client/) (provider-neutral LLM client with an Anthropic adapter, consumed by the AI engineering examples).
- [.agents/](.agents/) — this repository's agent layer: its repo map, hooks, and the `architecture-diagrams` skill. Shared skills and roles come from [agent-toolkit](https://github.com/itemka/agent-toolkit). Entry point: [AGENTS.md](AGENTS.md).

## Tooling

- Package manager: `pnpm@12.30.1`
- Runtime: Node.js `>=24` (see [.nvmrc](.nvmrc))
- Workspaces: declared in [pnpm-workspace.yaml](pnpm-workspace.yaml)

Common root scripts:

```bash
pnpm install
pnpm run lint
pnpm run format:check
pnpm run typecheck
pnpm run test
pnpm run build
pnpm run validate          # lint + format:check + typecheck + test
pnpm run validate:all      # validate + check:secrets + check:adapters + check:mcp + build
pnpm run validate:changed  # scoped checks for changed workspaces
pnpm run check:secrets     # scan staged/tracked files for secret patterns
pnpm run check:adapters    # verify agent adapters, path-scoped rules, and relative doc links
pnpm run check:mcp         # verify .codex/config.toml matches .mcp.json
pnpm run check:toolkit-refs # verify links and names against agent-toolkit's main branch
```

Use pnpm filters for app-specific work, for example `pnpm --filter local-llm-playground dev`.
