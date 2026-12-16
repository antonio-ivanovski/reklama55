import { describe, expect, test } from 'bun:test'

import { boundedToolResult, shrinkLookupTitles } from '#/server/api/mcp'

describe('MCP outputSchema-safe shrinking', () => {
  test('never removes the required lookup title and stops at the schema minimum', () => {
    const short = { id: 1, status: 'ok', title: 'Short', price: '100 EUR', url: '/mk/ad/1' }
    expect(shrinkLookupTitles([short])).toBe(false)
    expect(short.title).toBe('Short')

    const long = {
      id: 2,
      status: 'ok',
      title: 'x'.repeat(100),
      price: '100 EUR',
      url: '/mk/ad/2',
    }
    expect(shrinkLookupTitles([long])).toBe(true)
    expect(typeof long.title).toBe('string')
    expect(long.title.length).toBe(60)
    expect(long).toMatchObject({ id: 2, status: 'ok' })
  })

  test('returns OUTPUT_TOO_LARGE rather than dropping required fields', () => {
    const items: Array<Record<string, unknown>> = [
      { id: 1, status: 'ok', title: 'Short', price: '100 EUR', url: '/mk/ad/1' },
    ]
    const payload: Record<string, unknown> = {
      items,
      padding: 'x'.repeat(2000),
    }
    const result = boundedToolResult(payload, () => shrinkLookupTitles(items))
    expect(result.isError).toBe(true)
    const parsed = JSON.parse(result.content[0]?.text ?? '{}') as { code?: string }
    expect(parsed.code).toBe('OUTPUT_TOO_LARGE')
    expect(JSON.stringify(payload)).toContain('"title":"Short"')
  })
})
