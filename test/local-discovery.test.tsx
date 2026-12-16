import { afterEach, beforeEach, describe, expect, test } from 'bun:test'

import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import { CurrencyToggle } from '#/components/CurrencyToggle'
import {
  RECENT_SEARCH_SETTLE_MS,
  RecentSearchRecorder,
} from '#/features/search/RecentSearchRecorder'
import type { Taxonomy } from '#/lib/domain'
import {
  ensureLocalStoreHydrated,
  flushLocalStoreWrites,
  getLocalSnapshot,
  resetLocalStoreForTests,
} from '#/lib/local-store'

const taxonomy: Taxonomy = {
  categories: [{ id: 24, parentId: 1, title: 'Автомобили', rank: 1, level: 2, hasChildren: false }],
  cities: [
    { id: 1, parentId: null, name: 'Скопје', latitude: null, longitude: null, hasChildren: false },
  ],
}

beforeEach(async () => {
  await resetLocalStoreForTests()
  window.localStorage.clear()
})

afterEach(async () => {
  await flushLocalStoreWrites()
})

describe('CurrencyToggle', () => {
  test('stays disabled until hydrated, then toggles the stored display currency', async () => {
    const user = userEvent.setup()
    render(<CurrencyToggle locale="mk" />)
    const eur = screen.getByRole<HTMLButtonElement>('button', { name: 'Прикажи цени во евра' })
    const mkd = screen.getByRole<HTMLButtonElement>('button', { name: 'Прикажи цени во денари' })
    expect(eur.disabled).toBe(true)
    expect(mkd.disabled).toBe(true)

    await waitFor(() => {
      expect(eur.disabled).toBe(false)
      expect(mkd.disabled).toBe(false)
    })
    expect(eur.getAttribute('aria-pressed')).toBe('true')
    expect(mkd.getAttribute('aria-pressed')).toBe('false')

    await user.click(mkd)
    expect(getLocalSnapshot().displayCurrency).toBe('MKD')
    expect(mkd.getAttribute('aria-pressed')).toBe('true')
    expect(eur.getAttribute('aria-pressed')).toBe('false')
  })
})

describe('RecentSearchRecorder', () => {
  test('records a labeled search once per canonical query and ignores empty searches', async () => {
    await ensureLocalStoreHydrated()
    const wait = { timeout: RECENT_SEARCH_SETTLE_MS + 1500 }
    const { rerender } = render(
      <RecentSearchRecorder
        locale="mk"
        state={{ q: 'bmw', cat: 24, city: 1, priceTo: 15000 }}
        taxonomy={taxonomy}
      />,
    )
    await waitFor(() => {
      expect(getLocalSnapshot().recentSearches).toHaveLength(1)
    }, wait)
    const first = getLocalSnapshot().recentSearches[0]
    expect(first?.label).toBe('„bmw“ · Автомобили · Скопје · ≤ €15.000')
    expect(first?.search).toEqual({ q: 'bmw', cat: 24, city: 1, priceTo: 15000 })

    // Paging/view changes share the same canonical key and must not re-record.
    rerender(
      <RecentSearchRecorder
        locale="mk"
        state={{ q: 'bmw', cat: 24, city: 1, priceTo: 15000, page: 3, view: 'grid' }}
        taxonomy={taxonomy}
      />,
    )
    expect(getLocalSnapshot().recentSearches).toHaveLength(1)
    expect(getLocalSnapshot().recentSearches[0]?.id).toBe(first?.id)

    // An empty search state is not recorded.
    rerender(<RecentSearchRecorder locale="mk" state={{}} taxonomy={taxonomy} />)
    expect(getLocalSnapshot().recentSearches).toHaveLength(1)

    rerender(<RecentSearchRecorder locale="mk" state={{ q: 'audi' }} taxonomy={taxonomy} />)
    await waitFor(() => {
      expect(getLocalSnapshot().recentSearches).toHaveLength(2)
    }, wait)
    expect(getLocalSnapshot().recentSearches[0]?.label).toBe('„audi“')
  })

  test('waits for the URL to settle and records only the finished search', async () => {
    await ensureLocalStoreHydrated()
    const wait = { timeout: RECENT_SEARCH_SETTLE_MS + 1500 }
    const { rerender, unmount } = render(
      <RecentSearchRecorder locale="mk" state={{ q: 'b' }} taxonomy={taxonomy} />,
    )
    rerender(<RecentSearchRecorder locale="mk" state={{ q: 'bm' }} taxonomy={taxonomy} />)
    rerender(<RecentSearchRecorder locale="mk" state={{ q: 'bmw' }} taxonomy={taxonomy} />)

    await waitFor(() => {
      expect(getLocalSnapshot().recentSearches).toHaveLength(1)
    }, wait)
    expect(getLocalSnapshot().recentSearches[0]?.label).toBe('„bmw“')
    expect(getLocalSnapshot().recentSearches.map((entry) => entry.search.q)).toEqual(['bmw'])

    await new Promise((resolve) => {
      setTimeout(resolve, RECENT_SEARCH_SETTLE_MS + 100)
    })
    expect(getLocalSnapshot().recentSearches).toHaveLength(1)

    // Clearing or replacing a query before it settles cancels the pending record.
    rerender(<RecentSearchRecorder locale="mk" state={{ q: 'audi' }} taxonomy={taxonomy} />)
    rerender(<RecentSearchRecorder locale="mk" state={{}} taxonomy={taxonomy} />)
    await new Promise((resolve) => {
      setTimeout(resolve, RECENT_SEARCH_SETTLE_MS + 100)
    })
    expect(getLocalSnapshot().recentSearches).toHaveLength(1)
    unmount()
  })
})
