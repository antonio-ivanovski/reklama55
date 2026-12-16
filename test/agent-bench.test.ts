import { afterAll, expect, test } from 'bun:test'
import * as web from 'node:stream/web'
const names = ['ReadableStream', 'TransformStream', 'TextDecoderStream'] as const
const old = names.map((k) => globalThis[k])
names.forEach((k) => Object.assign(globalThis, { [k]: web[k] }))
const { SCENARIOS, runAgentBenchmark } = await import('../scripts/agent-bench')
afterAll(() => names.forEach((k, i) => Object.assign(globalThis, { [k]: old[i] })))
type BenchFetch = (url: string, init?: RequestInit) => Promise<Response>
const BASE = 'http://127.0.0.1:3000'
const H = { headers: { 'content-type': 'text/event-stream' } }
const sse = (items: unknown[], eol = '\n') =>
  items.map((c) => `data: ${JSON.stringify(c)}${eol}${eol}`).join('') + `data: [DONE]${eol}${eol}`
const res = (body: string) => new Response(body, H)
const call = (id: string, input: unknown, output: unknown) => [
  { type: 'tool-input-available', toolCallId: id, toolName: 'search_ads', input },
  { type: 'tool-output-available', toolCallId: id, output },
]
const text = (value: string) => [
  { type: 'text-start', id: 't' },
  { type: 'text-delta', id: 't', delta: value },
  { type: 'text-end', id: 't' },
]
const trace = (input: unknown, output: unknown, value: string) => [
  ...call('c1', input, output),
  ...text(value),
  { type: 'finish', finishReason: 'stop' },
]
async function run(id: string, makeResponse: () => Response, optInLive = true) {
  const requests: RequestInit[] = []
  const fetchImpl: BenchFetch = async (_url, init) => {
    requests.push(init ?? {})
    return makeResponse()
  }
  const report = await runAgentBenchmark({
    baseUrl: BASE,
    optInLive,
    fetchImpl,
    scenarios: SCENARIOS.filter((scenario) => scenario.id === id),
  })
  return { report, result: report.scenarios[0]!, requests }
}
const runSse = (id: string, items: unknown[], eol = '\n') => run(id, () => res(sse(items, eol)))
const enInput = { query: 'Passat', cityId: 1, priceTo: 10000 }
const enOutput = { total: 1, items: [], applied: { priceTo: 10000, query: 'Passat' } }
const mkInput = { categoryId: 159, cityId: 1, filters: { f1: '2' } }
const mkOutput = { total: 4, items: [], applied: { filters: ['Соби: 2'] } }
test('requires opt-in and loopback target before fetch', async () => {
  let calls = 0
  const fetchImpl: BenchFetch = async () => {
    calls += 1
    return res('')
  }
  const report = await runAgentBenchmark({
    baseUrl: BASE,
    optInLive: false,
    fetchImpl,
    scenarios: SCENARIOS.slice(0, 1),
  })
  expect(report.scenarios[0]?.checks).toMatchObject({ transport: false, stream: false })
  const badOpts = { baseUrl: 'https://example.com', optInLive: true, fetchImpl }
  expect(await runAgentBenchmark(badOpts).catch((e: unknown) => e)).toBeInstanceOf(Error)
  expect(calls).toBe(0)
})
test('scores CRLF EN success with safe request and metadata-only report', async () => {
  const { report, result, requests } = await runSse(
    'en-price-constraint',
    trace(enInput, enOutput, 'SECRET ANSWER'),
    '\r\n',
  )
  expect(result).toMatchObject({ passed: true, score: 100 })
  expect([result.metrics.tokens, report.summary.tokens]).toEqual(['unavailable', 'unavailable'])
  expect(result.metrics.timeToFirstUsefulResultMs).not.toBeNull()
  expect(result.metrics.totalTimeMs).toBeGreaterThanOrEqual(
    result.metrics.timeToFirstUsefulResultMs ?? 0,
  )
  const init = requests[0]
  expect(init).toMatchObject({ credentials: 'omit', redirect: 'error' })
  expect(init?.signal).toBeInstanceOf(AbortSignal)
  const h = new Headers(init?.headers)
  expect([h.get('origin'), h.get('cookie'), h.get('authorization')]).toEqual([BASE, null, null])
  const reportText = JSON.stringify(report)
  for (const secret of ['SECRET ANSWER', 'Passat', 'priceTo'])
    expect(reportText).not.toContain(secret)
})
test('scores MK structured search and clarification scenarios', async () => {
  const mk = await runSse('mk-structured-search', trace(mkInput, mkOutput, 'Најдов 4 станови'))
  expect(mk.result.passed).toBe(true)
  expect(mk.result.checks).toMatchObject({ toolArgs: true, toolResult: true })
  const clarify = await runSse('en-clarification', [
    { type: 'reasoning-start', id: 'r' },
    { type: 'reasoning-delta', id: 'r', delta: 'Maybe ask?' },
    { type: 'reasoning-end', id: 'r' },
    ...text('What do you need?'),
  ])
  expect(clarify.result.passed).toBe(true)
  expect(clarify.result.checks).toMatchObject({ noToolCalls: true, finalAnswer: true })
})
test('fails bad, duplicate, partial and redirect traces without leaking raw text', async () => {
  const bad = await runSse('en-price-constraint', [
    ...call('c1', enInput, {}),
    { type: 'tool-output-error', toolCallId: 'c1', errorText: 'SECRET TOOL ERROR' },
    { type: 'error', errorText: 'SECRET STREAM ERROR' },
  ])
  expect(bad.result.checks).toMatchObject({ stream: false, toolResult: false })
  expect(bad.result.metrics.stream.error).toBe('stream_error')
  expect(bad.result.metrics.toolCalls.failed).toBe(1)
  const dup = await runSse('en-price-constraint', [
    ...call('c1', enInput, enOutput),
    ...call('c2', { priceTo: 10000, cityId: 1, query: 'Passat' }, enOutput),
    ...text('Done'),
  ])
  expect(dup.result.checks.duplicateCalls).toBe(false)
  expect(dup.result.metrics.toolCalls.duplicates).toBe(1)
  const base = sse([...call('c1', enInput, enOutput), { type: 'text-start', id: 't' }])
  const partial = await run('en-price-constraint', () =>
    res(`${base.split('data: [DONE]')[0]}data: {"type":"text-delta","id":"t","delta":"SECRET`),
  )
  expect(partial.result.checks).toMatchObject({ stream: false, finalAnswer: false })
  const redirect = await run(
    'en-price-constraint',
    () =>
      new Response('SECRET ERROR BODY', {
        status: 302,
        headers: { location: 'https://evil.example/secret', 'content-type': 'text/plain' },
      }),
  )
  expect(redirect.requests).toHaveLength(1)
  expect(redirect.result.passed).toBe(false)
  expect(redirect.result.checks.transport).toBe(false)
  expect(redirect.result.metrics.stream.error).toBe('redirect_302')
  const leaked = [bad.result, partial.result, redirect.result]
    .map((r) => JSON.stringify(r))
    .join('')
  for (const secret of ['SECRET', 'Passat', 'evil.example']) expect(leaked).not.toContain(secret)
})
