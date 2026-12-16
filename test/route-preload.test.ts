import { describe, expect, test } from 'bun:test'

import { getRouter } from '#/router'
import { Route as AdRoute } from '#/routes/$locale.ad.$adId'
import { Route as BrandHubRoute } from '#/routes/$locale.b.$slug'
import { Route as CategoryHubRoute } from '#/routes/$locale.c.$slug'
import { Route as SearchRoute } from '#/routes/$locale.search'

describe('router preload policy', () => {
  test('keeps intent preloads fresh long enough to avoid click reload duplication', () => {
    const router = getRouter()
    expect(router.options.defaultPreload).toBe('intent')
    expect(router.options.defaultPreloadStaleTime).toBeGreaterThanOrEqual(30_000)
    expect(router.options.defaultPreloadDelay).toBeGreaterThan(0)
  })

  test('heavy search, ad and hub routes skip loader preloading', () => {
    expect(SearchRoute.options.preload).toBe(false)
    expect(AdRoute.options.preload).toBe(false)
    expect(CategoryHubRoute.options.preload).toBe(false)
    expect(BrandHubRoute.options.preload).toBe(false)
  })
})
