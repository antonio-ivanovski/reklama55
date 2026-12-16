# Skills and engineering guidelines

reklama55 is an independent, non-commercial experiment; these notes describe the tooling and
engineering conventions used while exploring it. Project-local skills live in `.agents/skills/` and
are locked in `skills-lock.json`.

## Installed project skills

| Skill | Source | Why |
| --- | --- | --- |
| `workers-best-practices` | `cloudflare/skills` | Official Workers guidance: current compatibility date, generated binding types, observability/logs/traces, no secrets in config, no module-level mutable request state. |
| `build-webmcp-tools` | `GoogleChromeLabs/webmcp-tools` | Authoritative WebMCP tool design workflow: `document.modelContext`, `use-webmcp-tool` in React, budgets, annotations, error handling, evals, security. |
| `web-design-guidelines` | `vercel-labs/agent-skills` | UI compliance review checklist for accessibility, interaction, layout, and copy. |

## Available built-in skills used

| Skill | Use in this project |
| --- | --- |
| `tanstack-start-best-practices` | Server functions, input validation, SSR, middleware, auth/cookie rules, env separation. |
| `tanstack-query-best-practices` | Query key factories, staleTime choices, SSR dehydration/hydration, optimistic mutations and invalidation. |
| `frontend-design` | Distinct visual point of view, typography, palette, layout concept before coding UI. |
| `shadcn` | Component/API conventions and accessibility rules for UI primitives; consult before writing form/overlay components. |

## Not installed

- **oxlint / oxfmt / tsrs skills**: use official Oxc docs, installed CLI help, and the tsrs README
  instead.
- **Bun skill**: use the Bun CLI and official docs.
- **React Testing Library skill**: follow Testing Library queries and the project's minimal
  happy-path strategy.
- **Playwright skills**: excluded. Playwright is not part of the current test setup.

## Non-negotiables carried into implementation

### WebMCP (`build-webmcp-tools`)

- Runs client-side in the browser tab on `document.modelContext`; React components use `useWebMCP`
  from `use-webmcp-tool`, not raw `registerTool` scattered through components.
- Tool/parameter names ≤ 30 chars; tool description ≤ 500 chars; parameter description ≤ 150 chars;
  output ≤ 1,500 chars and paginated.
- Descriptions state what the tool does and when to use it; do not restate schema fields or mention
  implementation jargon.
- Annotations are opt-in and only emitted when true:
  - `readOnlyHint: true` only for pure queries.
  - Navigation and `initiate_*` hand-offs omit `readOnlyHint`; they are not consequential.
  - `consequentialHint: true` only for significant, irreversible real-world actions.
  - `untrustedContentHint: true` whenever output contains user/third-party-authored text.
- Errors must reach the agent as structured `{ error, code, retryable }` results from native tools;
  rejections are opaque.
- Await UI/state updates before returning from a tool.
- For async tool setup, signal readiness with `document.modelContext.waitForToolsUntil(...)`.
- Design tool goals/starting states/role-plays before schemas and code; keep tool schemas + evals
  in `docs/` or tests.

Tool strategy, schemas and evaluation cases live in `docs/agent-tools.md`,
`docs/webmcp/schema.json` and `docs/webmcp/evals.json`. Registry primitives live in
`src/lib/agent/` (`defineTool`, budgets, `ToolError`, `useAgentTool`, `webmcp-env.ts`) with
implementations in `src/features/agent/tools/*`. Account reads and `initiate_*` writes are not
registered as WebMCP/MCP tools; account and write actions live in the same-origin server BFF.
Evaluation cases are included for an external evaluation setup and are not run in CI.

### Workers (`workers-best-practices`)

- Keep `compatibility_date` current, include `nodejs_compat`.
- Generate binding types with `wrangler types`; never hand-write duplicate `Env`.
- Enable Workers Logs and Traces in `wrangler.jsonc`.
- Use Wrangler secrets for secrets; `.dev.vars` and `.env` stay ignored. Committed configuration
  uses placeholders for deployment-specific site URLs and D1 database ids.
- Use `crypto.getRandomValues()` / WebCrypto for secrets, not `Math.random()`.
- Do not keep request state at module scope; pass it explicitly.
- Await or `ctx.waitUntil()` background work.
- Structured JSON logs; `console.error` for failures, without secrets or personal data.

### Testing strategy

- Minimal and regression-focused: happy paths and bug regressions, not exhaustive matrices.
- `bun test` + React Testing Library + `happy-dom` for component behavior.
- No Playwright, no browser E2E, no visual regression suite currently.
- Limit Worker Cron Triggers to opt-in alert monitoring, delivery and cleanup. No price history.
- Focused test files live under `test/` (filters, search params, spec presentation, row components,
  visual assets, local store, saved/compare, PWA, agent registry/tools/page, API, security, SEO,
  capabilities, shell, normalize, filter/search state). Keep the suite minimal and add regressions only.

### UI review (`web-design-guidelines`)

Before shipping a UI slice, run the bundled checklist
(`.agents/skills/web-design-guidelines/references/command.md`) against changed UI files and fix
real issues. Keep the accessibility floor: keyboard operation, visible focus, semantic labels, no
layout overflow on mobile, and respect the public experiment/non-commercial positioning copy in
`NOTICE.md`.

### Public repository hygiene

- Do not commit personal deployment URLs, account/resource ids, real secrets, private session
  material or local paths. Use placeholders, environment variables and ignored local files.
- Keep user-facing and public-doc wording respectful and consistent with the independent,
  non-commercial experiment positioning: with thanks to the Reklama5 team, no affiliation or
  endorsement, and no monetization.
