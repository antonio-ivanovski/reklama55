# Skills and definitions

Skills were searched before scaffolding. Project-local skills live in `.agents/skills/` and are locked in `skills-lock.json`.

## Installed project skills

| Skill | Source | Installs | Why |
| --- | --- | --- | --- |
| `workers-best-practices` | `cloudflare/skills` | ~176K | Official Workers guidance: current compatibility date, generated binding types, observability/logs/traces, no secrets in config, no module-level mutable request state. |
| `build-webmcp-tools` | `GoogleChromeLabs/webmcp-tools` | ~290 (official) | Authoritative WebMCP tool design workflow: `document.modelContext`, `use-webmcp-tool` in React, budgets, annotations, error handling, evals, security. |
| `web-design-guidelines` | `vercel-labs/agent-skills` | ~987K | UI compliance review checklist for accessibility, interaction, layout, and copy. |

## Available built-in skills used

| Skill | Use in this project |
| --- | --- |
| `tanstack-start-best-practices` | Server functions, input validation, SSR, middleware, auth/cookie rules, env separation. |
| `tanstack-query-best-practices` | Query key factories, staleTime choices, SSR dehydration/hydration, optimistic mutations and invalidation. |
| `frontend-design` | Distinct visual point of view, typography, palette, layout concept before coding UI. |
| `shadcn` | Component/API conventions and accessibility rules for UI primitives; consult before writing form/overlay components. |

## Searched but not installed

- **oxlint / oxfmt / tsrs skills**: search results had low installs and are not authoritative. Use official Oxc docs, installed CLI help, and tsrs README instead.
- **Bun skill**: `bun.sh@Bun` lookup through the skills CLI failed to resolve as a package. Use Bun 1.4 CLI and official docs.
- **React Testing Library skill**: candidates had modest installs; follow Testing Library queries and the project's minimal happy-path strategy instead.
- **Playwright skills**: excluded. Playwright is not part of v1.

## Non-negotiables carried into implementation

### WebMCP (`build-webmcp-tools`)

- Runs client-side in the browser tab on `document.modelContext`; React components use `useWebMCP` from `use-webmcp-tool`, not raw `registerTool` scattered through components.
- Tool/parameter names ≤ 30 chars; tool description ≤ 500 chars; parameter description ≤ 150 chars; output ≤ 1,500 chars and paginated.
- Descriptions state what the tool does and when to use it; do not restate schema fields or mention implementation jargon.
- Annotations are opt-in and only emitted when true:
  - `readOnlyHint: true` only for pure queries.
  - Navigation and `initiate_*` hand-offs omit `readOnlyHint`; they are not consequential.
  - `consequentialHint: true` only for significant, irreversible real-world actions.
  - `untrustedContentHint: true` whenever output contains user/third-party-authored text.
- Errors must reach the agent as structured `{ error, code, retryable }` results from native tools; rejections are opaque.
- Await UI/state updates before returning from a tool.
- For async tool setup, signal readiness with `document.modelContext.waitForToolsUntil(...)`.
- Design tool goals/starting states/role-plays before schemas and code; keep tool schemas + evals in `docs/` or tests.

Implementation (2026-12-16): tool strategy/schemas/evals live in `docs/agent-tools.md`, `docs/webmcp/schema.json` (9 public tools), and `docs/webmcp/evals.json` (14 eval cases); registry primitives live in `src/lib/agent/` (`defineTool`, budgets, `ToolError`, `useAgentTool`, `webmcp-env.ts`) with implementations in `src/features/agent/tools/*`. Accounts/writes are implemented in the same-origin account BFF (Gate A met); account read tools and `initiate_*` writes are not registered as WebMCP/MCP tools (9 public tools only). Eval gate status: **not run** — no LLM provider key (`GOOGLE_AI`, `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, or local Ollama) is configured in this environment; the decision and how to run later are recorded in `docs/agent-tools.md`.

### Workers (`workers-best-practices`)

- Keep `compatibility_date` current (`2026-12-15` on creation), include `nodejs_compat`.
- Generate binding types with `wrangler types`; never hand-write duplicate `Env`.
- Enable Workers Logs and Traces in `wrangler.jsonc`.
- Use Wrangler secrets for secrets; `.env` stays ignored.
- Use `crypto.getRandomValues()` / WebCrypto for secrets, not `Math.random()`.
- Do not keep request state at module scope; pass it explicitly.
- Await or `ctx.waitUntil()` background work.
- Structured JSON logs; `console.error` for failures.

### Testing strategy (user-adjusted)

- Minimal and regression-focused: happy paths and bug regressions, not exhaustive matrices.
- `bun test` + React Testing Library + `happy-dom` for component behavior.
- **No Playwright, no browser E2E, no visual regression suite in v1.**
- No Worker Cron Triggers in v1; background alert jobs and price snapshots are deferred.
- Current coverage is focused test files under `test/` (filters, search params, spec presentation, row components, local store, saved/compare, PWA, agent registry/tools/page, API, security, SEO, capabilities, shell, normalize, smart search); keep the suite minimal and add regressions only.

### UI review (`web-design-guidelines`)

Before shipping a UI slice, run its bundled checklist (`references/command.md`) against changed UI files and fix real issues. Keep accessibility floor: keyboard operation, visible focus, semantic labels, no layout overflow on mobile.
