#!/usr/bin/env bun
import * as ai from 'ai'
export type BenchFetch = (url: string, init?: RequestInit) => Promise<Response>
type FetchFn = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>
type Check = (value: Record<string, unknown>) => boolean
type Scenario = { id: string; locale: 'en' | 'mk'; prompt: string; ok?: [string, Check, Check] }
type Transport = ai.DefaultChatTransport<ai.UIMessage>
const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]'])
const ENDPOINT = '/api/agent/chat'
const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)
const record = (v: unknown): Record<string, unknown> => (isRecord(v) ? v : {})
const safeTool = (name: string): string => (/^[a-z][a-z0-9_]{0,29}$/.test(name) ? name : 'other')
const hasText = (v: unknown, needle: string): boolean =>
  typeof v === 'string' && v.toLowerCase().includes(needle)
const hasKeys = (v: unknown): boolean => isRecord(v) && Object.keys(v).length > 0
const searchOk = (o: Record<string, unknown>, check: Check): boolean =>
  Array.isArray(o.items) && typeof o.total === 'number' && check(record(o.applied))
const isSkopje = (v: unknown): boolean => v === 1 || hasText(v, 'skopje') || hasText(v, 'скопје')
export const SCENARIOS: readonly Scenario[] = [
  {
    id: 'en-price-constraint',
    locale: 'en',
    prompt: 'Find a Volkswagen Passat under €10,000 in Skopje.',
    ok: [
      'search_ads',
      (a) => a.priceTo === 10000 && isSkopje(a.cityId ?? a.city) && hasText(a.query, 'passat'),
      (o) =>
        searchOk(
          o,
          (a) => a.priceTo === 10000 && isSkopje(a.cityId ?? a.city) && hasText(a.query, 'passat'),
        ),
    ],
  },
  {
    id: 'mk-structured-search',
    locale: 'mk',
    prompt: 'Прикажи станови во Скопје со барем 2 соби',
    ok: [
      'search_ads',
      (a) =>
        (a.categoryId === 159 || typeof a.category === 'string') &&
        isSkopje(a.cityId ?? a.city) &&
        hasKeys(a.filters),
      (o) =>
        searchOk(
          o,
          (a) =>
            a.categoryId === 159 &&
            Number(a.cityId) === 1 &&
            Array.isArray(a.filters) &&
            a.filters.length > 0,
        ),
    ],
  },
  { id: 'en-clarification', locale: 'en', prompt: 'I need something good for my family.' },
  { id: 'mk-clarification', locale: 'mk', prompt: 'Ми треба нешто добро за семејството.' },
]
const stable = (v: unknown): string =>
  JSON.stringify(v, (_key, value) =>
    // oxlint-disable-next-line typescript/require-array-sort-compare -- string keys sort deterministically.
    isRecord(value) ? Object.fromEntries(Object.entries(value).toSorted()) : value,
  ) ?? 'null'
const benchError = (code: string): Error =>
  Object.assign(new Error('bench_error'), { benchCode: code })
const errorCode = (e: unknown): string => {
  const c = isRecord(e) && typeof e.benchCode === 'string' ? e.benchCode : ''
  return c.length < 20 && /^[a-z0-9_]+$/.test(c) ? c : 'stream_error'
}
const normalizeBase = (raw: string): string | null => {
  try {
    const u = new URL(raw)
    const ok =
      /^https?:$/.test(u.protocol) && LOOPBACK.has(u.hostname) && !u.username && !u.password
    return ok && u.pathname === '/' && !u.search && !u.hash ? u.origin : null
  } catch {
    return null
  }
}
function guardedFetch(endpoint: string, optInLive: boolean, fetchImpl: BenchFetch): FetchFn {
  return async (input, init) => {
    if (!optInLive) throw benchError('opt_in_required')
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    const parsed = new URL(url)
    if (url !== endpoint || !LOOPBACK.has(parsed.hostname)) throw benchError('target')
    const timeout = AbortSignal.timeout(70_000)
    const headers = new Headers(init?.headers)
    headers.set('accept', 'text/event-stream')
    headers.set('origin', parsed.origin)
    headers.set('sec-fetch-site', 'same-origin')
    let response: Response
    try {
      response = await fetchImpl(url, {
        ...init,
        method: 'POST',
        headers,
        credentials: 'omit',
        redirect: 'error',
        signal: init?.signal ? AbortSignal.any([init.signal, timeout]) : timeout,
      })
    } catch {
      throw benchError(timeout.aborted ? 'timeout' : init?.signal?.aborted ? 'aborted' : 'fetch')
    }
    const redirect =
      response.redirected ||
      response.type === 'opaqueredirect' ||
      (response.status >= 300 && response.status < 400)
    const type = (response.headers.get('content-type') ?? '').split(';')[0]?.trim().toLowerCase()
    const code = redirect
      ? `redirect_${response.status}`
      : !response.ok
        ? `http_${response.status}`
        : type !== 'text/event-stream'
          ? 'content_type'
          : null
    if (code !== null) {
      void response.body?.cancel().catch(() => {})
      throw benchError(code)
    }
    return response
  }
}
const hasUseful = (parts: ai.UIMessage['parts'], tool?: string): boolean =>
  parts.some((part) =>
    tool
      ? ai.isToolUIPart(part) && ai.getToolName(part) === tool && part.state === 'output-available'
      : ai.isTextUIPart(part) && part.text.trim().length > 0,
  )
async function runScenario(scenario: Scenario, transport: Transport) {
  const startedAt = performance.now()
  const chatId = `bench-${scenario.id}-${crypto.randomUUID()}`.slice(0, 64)
  let parts: ai.UIMessage['parts'] = []
  let useful: number | null = null
  let transportError: string | null = null
  let streamError: string | null = null
  let reading = false
  try {
    const stream = await transport.sendMessages({
      trigger: 'submit-message',
      chatId,
      messageId: undefined,
      abortSignal: undefined,
      body: { conversationId: chatId, locale: scenario.locale },
      messages: [{ id: 'user', role: 'user', parts: [{ type: 'text', text: scenario.prompt }] }],
    })
    reading = true
    for await (const snapshot of ai.readUIMessageStream({
      stream,
      terminateOnError: true,
    })) {
      parts = snapshot.parts
      if (useful === null && hasUseful(parts, scenario.ok?.[0])) {
        useful = Math.max(0, performance.now() - startedAt)
      }
    }
  } catch (error) {
    if (reading) streamError = errorCode(error)
    else transportError = errorCode(error)
  }
  const toolParts = parts.filter(ai.isToolUIPart)
  const calls = toolParts.map((part) => ({
    tool: ai.getToolName(part),
    input: 'input' in part ? part.input : undefined,
    output: 'output' in part ? part.output : undefined,
    ok: part.state === 'output-available',
    bad: part.state === 'output-error' || part.state === 'output-denied',
  }))
  const keys = calls.map((call) => `${call.tool}\u0000${stable(call.input)}`)
  const duplicates = keys.length - new Set(keys).size
  const byTool: Record<string, number> = {}
  for (const call of calls) {
    const name = safeTool(call.tool)
    byTool[name] = (byTool[name] ?? 0) + 1
  }
  const failed = calls.filter((call) => call.bad).length
  const tool = scenario.ok?.[0]
  const [, okInput, okOutput] = scenario.ok ?? []
  const checks: Record<string, boolean> = {
    transport: transportError === null,
    stream:
      transportError === null &&
      streamError === null &&
      parts.some((part) => ai.isTextUIPart(part) && part.state === 'done'),
    duplicateCalls: duplicates === 0,
  }
  if (tool) {
    const matching = calls.filter(
      (call) => call.tool === tool && isRecord(call.input) && okInput?.(call.input),
    )
    checks.toolCalled = calls.some((call) => call.tool === tool)
    checks.toolArgs = matching.length > 0
    checks.toolResult = matching.some(
      (call) => call.ok && isRecord(call.output) && okOutput?.(call.output),
    )
  } else checks.noToolCalls = calls.length === 0
  const lastBreak = parts.findLastIndex((p) => p.type === 'step-start' || ai.isToolUIPart(p))
  const answer = parts
    .slice(lastBreak + 1)
    .map((part) => (ai.isTextUIPart(part) ? part.text : ''))
    .join('')
    .trim()
  checks.finalAnswer = answer.length > 0 && (!!tool || answer.includes('?'))
  const values = Object.values(checks)
  return {
    id: scenario.id,
    locale: scenario.locale,
    passed: values.every(Boolean),
    score: Math.round((values.filter(Boolean).length / values.length) * 100),
    checks,
    metrics: {
      timeToFirstUsefulResultMs: useful === null ? null : Math.round(useful),
      totalTimeMs: Math.round(Math.max(0, performance.now() - startedAt)),
      tokens: 'unavailable' as const,
      toolCalls: { failed, duplicates, byTool },
      stream: { error: transportError ?? streamError },
    },
  }
}
export async function runAgentBenchmark(options: {
  baseUrl: string
  optInLive: boolean
  fetchImpl?: BenchFetch
  scenarios?: readonly Scenario[]
}) {
  const baseUrl = normalizeBase(options.baseUrl)
  if (baseUrl === null) throw new Error('Loopback localhost target required.')
  const endpoint = `${baseUrl}${ENDPOINT}`
  const fetchImpl = guardedFetch(
    endpoint,
    options.optInLive,
    options.fetchImpl ?? ((url, init) => fetch(url, init)),
  )
  const tf = Object.assign(fetchImpl, { preconnect: fetch.preconnect })
  const transport = new ai.DefaultChatTransport<ai.UIMessage>({ api: endpoint, fetch: tf })
  const results = []
  for (const scenario of options.scenarios ?? SCENARIOS) {
    // oxlint-disable-next-line eslint/no-await-in-loop -- bounded scenarios run sequentially.
    results.push(await runScenario(scenario, transport))
  }
  const passed = results.filter((result) => result.passed).length
  return {
    target: baseUrl,
    scenarios: results,
    summary: {
      total: results.length,
      passed,
      failed: results.length - passed,
      tokens: 'unavailable' as const,
    },
  }
}
const USAGE = `Usage: bun scripts/agent-bench.ts --opt-in-live --url http://127.0.0.1:3000
Runs four bounded EN/MK chat scenarios against a loopback local Worker at ${ENDPOINT}.
No secrets, cookies or auth; refuses redirects and off-loopback targets; prints metadata only.
Exit codes: 0 all passed, 1 failures/run error, 2 usage/opt-in error.`
if (import.meta.main) {
  const args = process.argv.slice(2)
  const url =
    args.length === 3 && args[0] === '--opt-in-live' && args[1] === '--url'
      ? normalizeBase(args[2] ?? '')
      : null
  if (args.includes('--help') || args.includes('-h')) console.log(USAGE)
  else if (!url) {
    console.error('agent-bench: pass --opt-in-live --url <loopback-url> (see --help).')
    process.exitCode = 2
  } else {
    try {
      const report = await runAgentBenchmark({ baseUrl: url, optInLive: true })
      console.log(JSON.stringify(report, null, 2))
      process.exitCode = report.summary.failed > 0 ? 1 : 0
    } catch {
      console.error('agent-bench: benchmark run failed')
      process.exitCode = 1
    }
  }
}
