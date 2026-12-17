import { expect, test } from 'bun:test'

import { productQuery, researchProduct } from '#/server/services/ad-research.server'

test('only sends public product identifiers and falls back on a search outage', async () => {
  const query = productQuery(
    'vehicle',
    'Suzuki',
    ['Vitara', 'S-Cross', 'SK1234AB', 'John', '070123456'],
    true,
    ['Vitara', 'S-Cross'],
  )
  expect(query).toStartWith('Suzuki Vitara vs S-Cross')
  expect(query).not.toMatch(/1234|John/)
  expect(productQuery('phone', 'Apple', ['John Smith'], false, [])).toBeNull()
  const original = globalThis.fetch
  const requests: string[] = []
  try {
    globalThis.fetch = Object.assign(
      async (_: RequestInfo | URL, init?: RequestInit) => {
        requests.push(typeof init?.body === 'string' ? init.body : '')
        if (requests.length === 1) return Response.json({ results: [] })
        if (requests.length === 2)
          return Response.json({
            results: [
              { url: 'https://example.org/models', highlights: ['<p>Distinctive grille</p>'] },
            ],
          })
        return new Response(null, { status: 503 })
      },
      { preconnect: () => undefined },
    )
    const lookup = () =>
      researchProduct(
        query ?? '',
        'fake-key',
        new AbortController().signal,
        'https://example.invalid',
      )
    expect(await lookup()).toBe('example.org: Distinctive grille')
    expect(requests[0]).toContain('"lite"')
    expect(requests[1]).toContain('"auto"')
    expect(await lookup()).toBe('')
  } finally {
    globalThis.fetch = original
  }
})
