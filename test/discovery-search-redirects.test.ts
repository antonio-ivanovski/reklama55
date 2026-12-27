import { describe, expect, test } from 'bun:test'

import { isNotFound } from '@tanstack/react-router'

import type { SearchUrlState } from '#/lib/search-params'
import { Route as ResultsRoute } from '#/routes/$locale.results.$page'
import { Route as SearchRoute } from '#/routes/$locale.search'

async function searchRedirect(deps: SearchUrlState, searchStr: string): Promise<Response> {
  const loader = SearchRoute.options.loader
  if (typeof loader !== 'function') throw new Error('search loader is unavailable')
  const context = {
    deps,
    params: { locale: 'mk' },
    location: { searchStr, search: deps },
  } as unknown as Parameters<typeof loader>[0]
  try {
    await loader(context)
  } catch (error) {
    if (error instanceof Response) return error
    throw error
  }
  throw new Error('expected a redirect response')
}

describe('search discovery redirects', () => {
  test('301-redirects legacy pagination on clean supported searches to results pages', async () => {
    const base = await searchRedirect({}, '?page=2')
    expect(base.status).toBe(301)
    expect(base.headers.get('Location')).toBe('/mk/results/2')

    const combo = await searchRedirect({ cat: 24, city: 1 }, '?cat=24&city=1&page=3')
    expect(combo.status).toBe(301)
    expect(combo.headers.get('Location')).toBe('/mk/results/3?cat=24&city=1')

    const subcategory = await searchRedirect({ cat: 24 }, '?cat=24&page=4')
    expect(subcategory.status).toBe(301)
    expect(subcategory.headers.get('Location')).toBe('/mk/results/4?cat=24')
  })

  test('301-redirects clean curated city, subcategory and combo searches to browse landings', async () => {
    const city = await searchRedirect({ city: 1 }, '?city=1')
    expect(city.status).toBe(301)
    expect(city.headers.get('Location')).toBe('/mk/browse/skopje')

    const subcategory = await searchRedirect({ cat: 24 }, '?cat=24')
    expect(subcategory.status).toBe(301)
    expect(subcategory.headers.get('Location')).toBe('/mk/browse/avtomobili')

    const combo = await searchRedirect({ cat: 24, city: 1 }, '?cat=24&city=1')
    expect(combo.status).toBe(301)
    expect(combo.headers.get('Location')).toBe('/mk/browse/skopje-avtomobili')
  })

  test('canonicalizes unsupported legacy page values on clean searches', async () => {
    const base = await searchRedirect({}, '?page=5')
    expect(base.status).toBe(301)
    expect(base.headers.get('Location')).toBe('/mk/search')

    const city = await searchRedirect({ city: 1 }, '?city=1&page=1')
    expect(city.status).toBe(301)
    expect(city.headers.get('Location')).toBe('/mk/browse/skopje')
  })
})

async function resultsGuard(page: string, deps: SearchUrlState): Promise<unknown> {
  const loader = ResultsRoute.options.loader
  if (typeof loader !== 'function') throw new Error('results loader is unavailable')
  const context = {
    deps,
    params: { locale: 'mk', page },
    location: { searchStr: '', search: deps },
  } as unknown as Parameters<typeof loader>[0]
  return await loader(context)
}

describe('results route guards', () => {
  test('404s invalid pages and non-clean criteria before server work', async () => {
    for (const [page, deps] of [
      ['1', {}],
      ['5', {}],
      ['abc', {}],
      ['2', { q: 'bmw' }],
      ['2', { cat: 24, priceFrom: 1000 }],
      ['2', { cat: 24, f31: '84' }],
      ['2', { cat: 24, sort: 'price_asc' as const }],
    ] as const) {
      let caught: unknown
      try {
        await resultsGuard(page, deps)
      } catch (error) {
        caught = error
      }
      expect(isNotFound(caught)).toBe(true)
    }
  })
})
