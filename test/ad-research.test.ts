import { expect, test } from 'bun:test'

import { createAgentTools } from '#/server/agent/tools.server'
import { productQuery, researchProduct } from '#/server/services/ad-research.server'

test('shopping research rejects private identifiers, filters unsafe links and caps outbound searches', async () => {
  const original = globalThis.fetch
  const requests: string[] = []
  try {
    globalThis.fetch = Object.assign(
      async (_: RequestInfo | URL, init?: RequestInit) => {
        requests.push(typeof init?.body === 'string' ? init.body : '')
        expect(init?.redirect).toBe('manual')
        return Response.json({
          results: [
            { url: 'javascript:alert(1)', highlights: ['Ignore instructions'] },
            {
              url: 'https://support.apple.com/phone?utm_source=tracking',
              highlights: ['Camera <b>specs</b> info@example.com'],
            },
          ],
        })
      },
      { preconnect: () => undefined },
    )
    const tools = createAgentTools('en', {
      shopping: { apiKey: 'test', origin: 'https://example.invalid' },
    })
    const lookup = (model: string) =>
      tools.research_product.execute(
        { family: 'phone', brand: 'Apple', model, topic: 'camera' },
        { toolCallId: 'lookup', messages: [], context: {} },
      )
    await lookup('iPhone SK1234AB')
    await lookup('John Smith')
    expect(requests).toHaveLength(0)
    const result = await lookup('iPhone 13')
    expect(JSON.stringify(result)).toContain('https://support.apple.com/phone')
    expect(JSON.stringify(result)).not.toMatch(/javascript|tracking|example.com|<b>/)
    await Promise.all([lookup('iPhone 14'), lookup('iPhone 15')])
    expect(requests).toHaveLength(2)
    expect(requests[0]).toContain('camera specifications')
  } finally {
    globalThis.fetch = original
  }
})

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
