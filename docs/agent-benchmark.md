# Agent chat live benchmark

`scripts/agent-bench.ts` is a small opt-in benchmark for the assistant chat endpoint
(`POST /api/agent/chat`). It uses the AI SDK `DefaultChatTransport` and
`readUIMessageStream` instead of a bespoke SSE parser. It is an independent, non-commercial
experiment maintenance tool, not part of the site, public API, CI or deployment path. WebMCP
evaluation cases in [`docs/webmcp/evals.json`](./webmcp/evals.json) remain separate.

## Run

Start the local Worker with `OPENCODE_API_KEY` configured in the ignored `.dev.vars`, then:

```bash
bun scripts/agent-bench.ts --opt-in-live --url http://127.0.0.1:3000
```

`--url` accepts only loopback Workers (`localhost`, `127.0.0.1`, `[::1]`) with no path, query,
hash or credentials. Both `--opt-in-live` and `--url` are required; `--help` prints usage. Exit
codes: `0` all scenarios passed, `1` scenario failures or run error, `2` usage/opt-in error.

A custom fetch wrapper around `DefaultChatTransport` enforces explicit opt-in, loopback-only
targets, `credentials: "omit"`, `redirect: "error"`, a 70 s timeout and same-origin headers
(`Origin`, `Sec-Fetch-Site: same-origin`, `Accept: text/event-stream`). It reads no `.dev.vars` or
env secrets, sends no auth/cookies, refuses redirects, non-2xx responses and non-event-stream
content without reading or logging bodies, and never logs raw errors.

## Scenarios and scoring

Four bounded scenarios run sequentially (within the chat rate limit):

| Scenario | Locale | Prompt | Expectation |
| --- | --- | --- | --- |
| `en-price-constraint` | `en` | Find a Volkswagen Passat under €10,000 in Skopje. | `search_ads` with `priceTo: 10000`, Skopje (`cityId: 1` or bilingual `city` name), `query` containing Passat; applied criteria/items/total; final answer. |
| `mk-structured-search` | `mk` | Прикажи станови во Скопје со барем 2 соби | `search_ads` resolving category id `159`, Skopje `cityId: 1` and non-empty `filters`; result applied filters/items/total; final answer. |
| `en-clarification` | `en` | I need something good for my family. | No tools; non-empty final answer containing `?`. |
| `mk-clarification` | `mk` | Ми треба нешто добро за семејството. | No tools; non-empty final answer containing `?`. |

Checks are recorded per scenario in `checks`: `transport`, `stream` (transport ok, stream read ok
and a completed final text part), `duplicateCalls` (canonical JSON of tool name + arguments),
`toolCalled` / `toolArgs` / `toolResult` for search scenarios or `noToolCalls` for
clarification, and `finalAnswer`. `passed` requires every check; `score` is the rounded
percentage of passed checks. Final answers come from text parts after the last tool/step
boundary; reasoning deltas are ignored.

Per-scenario metrics include `timeToFirstUsefulResultMs` (first expected tool output, or first
non-whitespace text for clarification), `totalTimeMs`, `toolCalls` (`failed`, `duplicates`,
`byTool` with tool names constrained to short snake_case or `other`), `stream.error` (static
code such as `stream_error`, `redirect_302`, `http_503`, `timeout`, `opt_in_required`) and
`tokens: "unavailable"`. The chat UI message stream exposes no numeric token usage, so both
per-scenario and summary tokens are reported explicitly as unavailable with no estimates.

## Privacy, tests and limits

Output is a metadata-only JSON report: no prompts, queries, tool arguments/results, listings,
answers, raw SSE payloads, response bodies, locations, cookies or error text.

```bash
bun test test/agent-bench.test.ts
```

Offline tests use fake fetch responses with synthetic SSE via `DefaultChatTransport` and
`readUIMessageStream`, covering opt-in/loopback guards, CRLF success, MK structured search,
clarification with reasoning, failed/duplicate/partial/redirect traces and no raw-text leakage.
They never send live requests. (`test/setup.ts` registers happy-dom and keeps standards-compliant
`node:stream/web` stream globals so AI SDK stream parsers behave the same as in Workers.)

Limits: single request per scenario (no multi-turn client-action loop or browser), live results
are non-deterministic and never run in CI, token/cost usage is unavailable, and scenario IDs
(`cityId: 1`, `categoryId: 159`) follow the observed taxonomy.
