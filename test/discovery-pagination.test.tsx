import { describe, expect, test } from 'bun:test'

import { render, screen, within } from '@testing-library/react'

import { DiscoveryPagination, DiscoveryResultsPagination } from '#/components/DiscoveryPagination'
import {
  discoveryBrowseState,
  discoveryFirstPagePath,
  discoveryNextPagePath,
  discoveryPreviousPagePath,
  discoveryResultsPath,
  isDiscoveryBrowseState,
  legacySearchPageParam,
  parseDiscoveryResultsPage,
} from '#/lib/discovery-pagination'

describe('discovery pagination helpers', () => {
  test('accepts only clean base/category/city/both states', () => {
    expect(discoveryBrowseState({})).toEqual({})
    expect(discoveryBrowseState({ cat: 24 })).toEqual({ cat: 24 })
    expect(discoveryBrowseState({ city: 1 })).toEqual({ city: 1 })
    expect(discoveryBrowseState({ cat: 24, city: 1 })).toEqual({ cat: 24, city: 1 })
    expect(discoveryBrowseState({ cat: 24, city: undefined })).toEqual({ cat: 24 })
    expect(discoveryBrowseState({ cat: 24, view: 'grid' })).toEqual({ cat: 24 })
    expect(discoveryBrowseState({ city: 1, sort: 'newest' })).toEqual({ city: 1 })
    expect(discoveryBrowseState({ cat: 24, f31: '' })).toEqual({ cat: 24 })
    expect(isDiscoveryBrowseState({ cat: 24, city: 1 })).toBe(true)

    for (const state of [
      { q: 'bmw' },
      { priceFrom: 1000 },
      { priceTo: 10000 },
      { sort: 'price_asc' as const },
      { f31: '84' },
      { cat: 0 },
      { city: -1 },
    ]) {
      expect(discoveryBrowseState(state)).toBeNull()
    }
  })

  test('strictly parses continuation pages 2 through 4', () => {
    expect(parseDiscoveryResultsPage('2')).toBe(2)
    expect(parseDiscoveryResultsPage('3')).toBe(3)
    expect(parseDiscoveryResultsPage('4')).toBe(4)
    for (const invalid of ['1', '5', '0', '02', '2.5', 'abc', '', null, undefined, 1, 5]) {
      expect(parseDiscoveryResultsPage(invalid)).toBeNull()
    }
  })

  test('builds canonical page URLs and bounded previous/next links', () => {
    expect(discoveryResultsPath('mk', 2, { cat: 24, city: 1 })).toBe('/mk/results/2?cat=24&city=1')
    expect(discoveryResultsPath('en', 4, {})).toBe('/en/results/4')
    expect(discoveryFirstPagePath('mk', { cat: 24, city: 1 })).toBe('/mk/search?cat=24&city=1')
    expect(discoveryPreviousPagePath('mk', 2, { cat: 24, city: 1 })).toBe(
      '/mk/search?cat=24&city=1&mode=all',
    )
    expect(discoveryPreviousPagePath('mk', 3, { city: 1 })).toBe('/mk/results/2?city=1')
    expect(discoveryPreviousPagePath('mk', 4, { city: 1 })).toBe('/mk/results/3?city=1')
    expect(discoveryNextPagePath('mk', 2, { city: 1 }, true)).toBe('/mk/results/3?city=1')
    expect(discoveryNextPagePath('mk', 3, { city: 1 }, true)).toBe('/mk/results/4?city=1')
    expect(discoveryNextPagePath('mk', 4, { city: 1 }, true)).toBeNull()
    expect(discoveryNextPagePath('mk', 2, { city: 1 }, false)).toBeNull()
    expect(() => discoveryResultsPath('mk', 2, { q: 'bmw' })).toThrow(RangeError)
  })

  test('detects legacy page query values only when present', () => {
    expect(legacySearchPageParam('?cat=24&page=2')).toBe('2')
    expect(legacySearchPageParam('page=3')).toBe('3')
    expect(legacySearchPageParam('?cat=24')).toBeNull()
    expect(legacySearchPageParam('')).toBeNull()
  })
})

describe('DiscoveryPagination', () => {
  test('enhances the crawlable link with inline Load more', () => {
    let clicks = 0
    render(
      <DiscoveryPagination
        locale="en"
        state={{ cat: 24 }}
        hasNext
        onLoadMore={() => {
          clicks += 1
        }}
      />,
    )
    const link = screen.getByRole('link', { name: 'Load more' })
    expect(link.getAttribute('href')).toBe('/en/results/2?cat=24')
    link.click()
    expect(clicks).toBe(1)
  })

  test('renders a crawlable next link to page 2 for clean discovery results', () => {
    const { rerender } = render(
      <DiscoveryPagination locale="en" state={{ cat: 24, city: 1 }} hasNext />,
    )
    const nav = screen.getByRole('navigation', { name: 'Result pages' })
    const next = within(nav).getByRole('link', { name: 'Next page' })
    expect(next.getAttribute('href')).toBe('/en/results/2?cat=24&city=1')
    expect(next.getAttribute('rel')).toBe('next')

    rerender(<DiscoveryPagination locale="mk" state={{ cat: 24 }} hasNext />)
    const mkNav = screen.getByRole('navigation', { name: 'Страници со резултати' })
    expect(within(mkNav).getByRole('link', { name: 'Следна страница' }).getAttribute('href')).toBe(
      '/mk/results/2?cat=24',
    )

    rerender(<DiscoveryPagination locale="en" state={{ cat: 24 }} hasNext={false} />)
    expect(screen.queryByRole('navigation', { name: 'Result pages' })).toBeNull()

    rerender(<DiscoveryPagination locale="en" state={{ q: 'bmw' }} hasNext />)
    expect(screen.queryByRole('navigation', { name: 'Result pages' })).toBeNull()
  })
})

describe('DiscoveryResultsPagination', () => {
  test('renders previous and next links and stops at page 4', () => {
    const { rerender } = render(
      <DiscoveryResultsPagination locale="mk" state={{ city: 1 }} page={3} hasNext />,
    )
    const nav = screen.getByRole('navigation', { name: 'Страници со резултати' })
    const previous = within(nav).getByRole('link', { name: 'Претходна страница' })
    const next = within(nav).getByRole('link', { name: 'Следна страница' })
    expect(previous.getAttribute('href')).toBe('/mk/results/2?city=1')
    expect(previous.getAttribute('rel')).toBe('prev')
    expect(next.getAttribute('href')).toBe('/mk/results/4?city=1')
    expect(next.getAttribute('rel')).toBe('next')

    rerender(
      <DiscoveryResultsPagination locale="en" state={{ city: 1 }} page={2} hasNext={false} />,
    )
    const enNav = screen.getByRole('navigation', { name: 'Result pages' })
    expect(within(enNav).getByRole('link', { name: 'Previous page' }).getAttribute('href')).toBe(
      '/en/search?city=1&mode=all',
    )
    expect(within(enNav).queryByRole('link', { name: 'Next page' })).toBeNull()

    rerender(<DiscoveryResultsPagination locale="en" state={{ cat: 24 }} page={4} hasNext />)
    const page4Nav = screen.getByRole('navigation', { name: 'Result pages' })
    expect(within(page4Nav).getByRole('link', { name: 'Previous page' }).getAttribute('href')).toBe(
      '/en/results/3?cat=24',
    )
    expect(within(page4Nav).queryByRole('link', { name: 'Next page' })).toBeNull()
  })
})
