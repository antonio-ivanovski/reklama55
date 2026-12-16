import { afterEach, beforeEach, describe, expect, test } from 'bun:test'

import { render, screen } from '@testing-library/react'

import { AgentToolResult } from '#/features/agent/AgentToolViews'
import { executeAgentChatAction, type AgentChatActionDeps } from '#/features/agent/chat-actions'
import type { AdDetail, AdSummary } from '#/lib/domain'
import {
  addSavedAd,
  ensureLocalStoreHydrated,
  flushLocalStoreWrites,
  getLocalSnapshot,
  resetLocalStoreForTests,
  toggleCompare,
} from '#/lib/local-store'
import type { SearchUrlState } from '#/lib/search-params'
import { buildAgentSystemPrompt } from '#/server/agent/prompt.server'

function makeAd(id: number): AdSummary {
  return {
    id,
    title: `Ad ${id}`,
    price: { kind: 'fixed', amount: 1000, currency: 'EUR', previousAmount: null },
    imageUrl: null,
    imageCount: 0,
    images: [],
    cityId: 1,
    cityName: 'Skopje',
    categoryId: 24,
    categoryName: 'Cars',
    publishedAt: '2026-01-01T00:00:00.000Z',
    dateLabel: 'today',
    specs: ['2020'],
    badges: { promoted: false, highlighted: false, company: false, isNew: false, urgent: false },
  }
}

function makeAdDetail(id: number): AdDetail {
  return {
    ...makeAd(id),
    specs: [{ propertyId: null, label: 'Year', value: '2020' }],
    images: [],
    description: 'Clean car',
    latitude: null,
    longitude: null,
    locationText: null,
    categoryText: null,
    seller: null,
    originalUrl: `https://reklama5.mk/AdDetails?ad=${id}`,
    videoUrl: null,
    adType: null,
  }
}

interface FetchCall {
  url: string
  method: string
}

const originalFetch = globalThis.fetch

function installFetch(calls: FetchCall[], respond?: (url: string) => Response | null): void {
  globalThis.fetch = Object.assign(
    async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      calls.push({ url, method: init?.method ?? 'GET' })
      const response = respond?.(url) ?? null
      if (response) return response
      throw new Error(`Unexpected fetch: ${url}`)
    },
    { preconnect: () => undefined },
  ) as unknown as typeof fetch
}

type NavigationEvent = { kind: 'search'; search: SearchUrlState } | { kind: 'ad'; adId: number }

function createDeps(overrides: Partial<AgentChatActionDeps> = {}) {
  const navigations: NavigationEvent[] = []
  const deps: AgentChatActionDeps = {
    locale: 'en',
    authenticated: false,
    scheduleNavigation: (run) => {
      run()
    },
    navigateToSearch: (search) => {
      navigations.push({ kind: 'search', search })
    },
    navigateToAd: (adId) => {
      navigations.push({ kind: 'ad', adId })
    },
    ...overrides,
  }
  return { deps, navigations }
}

beforeEach(async () => {
  await resetLocalStoreForTests()
  window.localStorage.clear()
})

afterEach(async () => {
  globalThis.fetch = originalFetch
  await flushLocalStoreWrites()
})

describe('agent chat client actions', () => {
  test('guest toggle_saved_ad updates the local saved list without touching account routes', async () => {
    const calls: FetchCall[] = []
    installFetch(calls, (url) => {
      if (url !== '/api/v1/ads/501') return null
      return new Response(JSON.stringify({ ad: makeAdDetail(501) }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    })
    const { deps } = createDeps({ authenticated: false })

    const added = await executeAgentChatAction('toggle_saved_ad', { adId: 501 }, deps)
    expect(added).toEqual({ adId: 501, saved: true })
    expect(getLocalSnapshot().savedAds['501']?.ad.id).toBe(501)
    expect(calls).toEqual([{ url: '/api/v1/ads/501', method: 'GET' }])
    expect(calls.some((call) => call.url.includes('/account/'))).toBe(false)

    const removed = await executeAgentChatAction('toggle_saved_ad', { adId: 501 }, deps)
    expect(removed).toEqual({ adId: 501, saved: false })
    expect(getLocalSnapshot().savedAds['501']).toBeUndefined()
    expect(calls).toHaveLength(1)
  })

  test('non-guest toggle_saved_ad states return a neutral localized handoff without writes', async () => {
    await ensureLocalStoreHydrated()
    addSavedAd(makeAd(777))
    await flushLocalStoreWrites()
    const savedBefore = JSON.stringify(getLocalSnapshot().savedAds)
    const calls: FetchCall[] = []
    installFetch(calls)

    for (const authenticated of [true, undefined] as const) {
      const { deps, navigations } = createDeps({ authenticated })
      const handoff = await executeAgentChatAction('toggle_saved_ad', { adId: 777 }, deps)
      expect(handoff).toMatchObject({
        adId: 777,
        status: 'manual_action_required',
        requiresManualAction: true,
        url: '/en/ad/777',
      })
      expect(handoff).not.toHaveProperty('saved')
      const message = 'message' in handoff ? handoff.message : ''
      expect(message).toMatch(/\/en\/ad\/777.*Save button/)
      expect(message).not.toMatch(/signed[- ]?in|account|најавен|сметка/i)
      expect(JSON.stringify(getLocalSnapshot().savedAds)).toBe(savedBefore)
      expect(calls).toEqual([])
      expect(navigations).toEqual([])
    }

    const { deps: mkDeps } = createDeps({ locale: 'mk', authenticated: undefined })
    const mkHandoff = await executeAgentChatAction('toggle_saved_ad', { adId: 778 }, mkDeps)
    expect(mkHandoff).toMatchObject({
      adId: 778,
      status: 'manual_action_required',
      requiresManualAction: true,
      url: '/mk/ad/778',
    })
    expect(mkHandoff).not.toHaveProperty('saved')
    const mkMessage = 'message' in mkHandoff ? mkHandoff.message : ''
    expect(mkMessage).toMatch(/\/mk\/ad\/778.*Зачувај оглас/)
    expect(mkMessage).not.toMatch(/signed[- ]?in|account|најавен|сметка/i)
    expect(JSON.stringify(getLocalSnapshot().savedAds)).toBe(savedBefore)
    expect(calls).toEqual([])
  })

  test('manual handoff renders a safe localized listing link', () => {
    const handoff = {
      adId: 777,
      status: 'manual_action_required' as const,
      requiresManualAction: true as const,
      url: '/en/ad/777',
      message: 'neutral',
    }
    const { rerender } = render(
      <AgentToolResult
        toolName="toggle_saved_ad"
        output={handoff}
        locale="en"
        displayCurrency="EUR"
      />,
    )
    expect(
      screen.getByRole('link', { name: 'Open listing to save manually' }).getAttribute('href'),
    ).toBe('/en/ad/777')
    expect(screen.queryByText(/Saved to your list|Removed from saved/)).toBeNull()

    rerender(
      <AgentToolResult
        toolName="toggle_saved_ad"
        output={{ ...handoff, url: '/mk/ad/777' }}
        locale="mk"
        displayCurrency="EUR"
      />,
    )
    expect(
      screen.getByRole('link', { name: 'Отвори оглас и зачувај рачно' }).getAttribute('href'),
    ).toBe('/mk/ad/777')

    rerender(
      <AgentToolResult
        toolName="toggle_saved_ad"
        output={{ ...handoff, url: 'https://evil.example/en/ad/777' }}
        locale="en"
        displayCurrency="EUR"
      />,
    )
    expect(screen.queryByRole('link')).toBeNull()
  })

  test('system prompt forbids claiming a manual saved handoff succeeded', () => {
    const prompt = buildAgentSystemPrompt({ locale: 'en' })
    expect(prompt).toContain('manual_action_required')
    expect(prompt).toMatch(/do not claim the listing was saved or removed/i)
  })

  test('unknown actions are rejected and never fall through to compare_ads', async () => {
    await ensureLocalStoreHydrated()
    toggleCompare(makeAd(9))
    await flushLocalStoreWrites()
    const compareBefore = getLocalSnapshot().compare.map((entry) => entry.id)
    const calls: FetchCall[] = []
    installFetch(calls)
    const { deps, navigations } = createDeps({ authenticated: false })

    const failure = await executeAgentChatAction(
      'future_account_write',
      { adIds: [1, 2] },
      deps,
    ).catch((error: unknown) => error)
    expect(failure).toEqual(new Error('Unknown assistant action.'))
    expect(getLocalSnapshot().compare.map((entry) => entry.id)).toEqual(compareBefore)
    expect(calls).toEqual([])
    expect(navigations).toEqual([])
  })

  test('known navigation and compare actions keep their existing behavior', async () => {
    await ensureLocalStoreHydrated()
    addSavedAd(makeAd(31))
    await flushLocalStoreWrites()
    const calls: FetchCall[] = []
    installFetch(calls)
    const { deps, navigations } = createDeps({ locale: 'mk' })

    const compared = await executeAgentChatAction('compare_ads', { adIds: [31, 31] }, deps)
    expect(compared).toEqual({ adIds: [31], url: '/mk/compare?ids=31' })
    expect(getLocalSnapshot().compare.map((entry) => entry.id)).toEqual([31])

    const applied = await executeAgentChatAction(
      'apply_search',
      { query: 'Passat', categoryId: 24, priceTo: 10000 },
      deps,
    )
    expect(applied).toEqual({ applied: true, url: '/mk/search?q=Passat&cat=24&priceTo=10000' })

    const opened = await executeAgentChatAction('open_ad', { adId: 88 }, deps)
    expect(opened).toEqual({ opened: true, url: '/mk/ad/88' })
    expect(navigations).toEqual([
      { kind: 'search', search: { q: 'Passat', cat: 24, priceTo: 10000 } },
      { kind: 'ad', adId: 88 },
    ])
    expect(calls).toEqual([])
  })
})
