import { adDetailToSummary } from '#/components/AdActions'
import {
  AGENT_MAX_COMPARE_IDS,
  agentAdIdInputSchema,
  agentApplySearchInputSchema,
  agentCompareAdsInputSchema,
  type AgentApplySearchResult,
  type AgentCompareResult,
  type AgentOpenAdResult,
  type AgentToggleSavedResult,
} from '#/lib/agent/chat'
import type { AdDetail, AdSummary, Locale } from '#/lib/domain'
import {
  clearCompare,
  ensureLocalStoreHydrated,
  flushLocalStoreWrites,
  getLocalSnapshot,
  toggleCompare,
  toggleSavedAd,
} from '#/lib/local-store'
import { buildSearchQueryString, cleanSearchState, type SearchUrlState } from '#/lib/search-params'

export interface AgentChatActionDeps {
  locale: Locale
  /** Session state from the account query: only explicit `false` is a guest. */
  authenticated: boolean | undefined
  scheduleNavigation: (run: () => void) => void
  navigateToSearch: (search: SearchUrlState) => void
  navigateToAd: (adId: number) => void
}

export interface AgentManualSaveHandoff {
  adId: number
  status: 'manual_action_required'
  requiresManualAction: true
  url: string
  message: string
}

export type AgentChatActionResult =
  | AgentApplySearchResult
  | AgentOpenAdResult
  | AgentToggleSavedResult
  | AgentManualSaveHandoff
  | AgentCompareResult

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isAgentListingLike(value: unknown): value is AdSummary {
  return (
    isRecord(value) &&
    typeof value.id === 'number' &&
    typeof value.title === 'string' &&
    isRecord(value.price)
  )
}

async function fetchAdSummary(adId: number): Promise<AdSummary> {
  const response = await fetch(`/api/v1/ads/${adId}`, {
    headers: { Accept: 'application/json' },
    credentials: 'same-origin',
  })
  if (!response.ok) {
    throw new Error(`Listing ${adId} could not be loaded.`)
  }
  const body: unknown = await response.json().catch(() => null)
  if (!isRecord(body) || !isRecord(body.ad)) {
    throw new Error(`Listing ${adId} was not found.`)
  }
  const ad = body.ad
  if (!isAgentListingLike(ad)) {
    throw new Error(`Listing ${adId} was not found.`)
  }
  return adDetailToSummary(ad as unknown as AdDetail)
}

function findLocalSummary(adId: number): AdSummary | null {
  const snapshot = getLocalSnapshot()
  const saved = snapshot.savedAds[String(adId)]
  if (saved) return saved.ad
  const compared = snapshot.compare.find((entry) => entry.id === adId)
  if (compared) return compared.ad
  const recent = snapshot.recentlyViewed.find((entry) => entry.ad.id === adId)
  if (recent) return recent.ad
  return null
}

function manualSaveHandoff(adId: number, locale: Locale): AgentManualSaveHandoff {
  const url = `/${locale}/ad/${adId}`
  return {
    adId,
    status: 'manual_action_required',
    requiresManualAction: true,
    url,
    message:
      locale === 'mk'
        ? `Отвори ${url} и користи го копчето „Зачувај оглас“ на страницата на огласот за рачно да го зачуваш или отстраниш; ништо не е сменето автоматски.`
        : `Open ${url} and use the Save button on the listing page to save or remove this listing manually; nothing was changed automatically.`,
  }
}

export async function executeAgentChatAction(
  toolName: string,
  rawInput: unknown,
  deps: AgentChatActionDeps,
): Promise<AgentChatActionResult> {
  if (toolName === 'apply_search') {
    const parsed = agentApplySearchInputSchema.safeParse(rawInput)
    if (!parsed.success) throw new Error('Invalid search criteria.')
    const state: SearchUrlState = {}
    if (parsed.data.query) state.q = parsed.data.query
    if (parsed.data.categoryId !== undefined) state.cat = parsed.data.categoryId
    if (parsed.data.cityId !== undefined) state.city = parsed.data.cityId
    if (parsed.data.priceFrom !== undefined) state.priceFrom = parsed.data.priceFrom
    if (parsed.data.priceTo !== undefined) state.priceTo = parsed.data.priceTo
    if (parsed.data.sort === 'price_asc') state.sort = 'price_asc'
    if (parsed.data.filters) {
      for (const [key, value] of Object.entries(parsed.data.filters)) {
        const text = String(value).trim()
        if (text) Reflect.set(state, key, text)
      }
    }
    const clean = cleanSearchState(state)
    const url = `/${deps.locale}/search${buildSearchQueryString(clean)}`
    deps.scheduleNavigation(() => deps.navigateToSearch(clean))
    return { applied: true, url }
  }
  if (toolName === 'open_ad') {
    const parsed = agentAdIdInputSchema.safeParse(rawInput)
    if (!parsed.success) throw new Error('Invalid listing id.')
    const url = `/${deps.locale}/ad/${parsed.data.adId}`
    deps.scheduleNavigation(() => deps.navigateToAd(parsed.data.adId))
    return { opened: true, url }
  }
  if (toolName === 'toggle_saved_ad') {
    const parsed = agentAdIdInputSchema.safeParse(rawInput)
    if (!parsed.success) throw new Error('Invalid listing id.')
    const adId = parsed.data.adId
    if (deps.authenticated !== false) {
      return manualSaveHandoff(adId, deps.locale)
    }
    await ensureLocalStoreHydrated()
    const snapshot = getLocalSnapshot()
    if (!snapshot.hydrated) throw new Error('Saved listings are not ready yet. Try again.')
    const previousEntry = snapshot.savedAds[String(adId)]
    const summary = previousEntry?.ad ?? (await fetchAdSummary(adId))
    const saved = toggleSavedAd(summary)
    await flushLocalStoreWrites()
    return { adId, saved }
  }
  if (toolName === 'compare_ads') {
    const parsed = agentCompareAdsInputSchema.safeParse(rawInput)
    if (!parsed.success) throw new Error('Choose 1-4 listing ids to compare.')
    const uniqueIds: number[] = []
    for (const id of parsed.data.adIds) {
      if (!uniqueIds.includes(id)) uniqueIds.push(id)
    }
    if (uniqueIds.length > AGENT_MAX_COMPARE_IDS) {
      throw new Error(`Comparison holds at most ${AGENT_MAX_COMPARE_IDS} listings.`)
    }
    await ensureLocalStoreHydrated()
    const snapshot = getLocalSnapshot()
    if (!snapshot.hydrated) throw new Error('Comparison is not ready yet. Try again.')
    const summaries = await Promise.all(
      uniqueIds.map(async (adId) => findLocalSummary(adId) ?? (await fetchAdSummary(adId))),
    )
    clearCompare()
    for (const summary of summaries) {
      const result = toggleCompare(summary)
      if (result.full) {
        throw new Error(`Comparison holds at most ${AGENT_MAX_COMPARE_IDS} listings.`)
      }
    }
    await flushLocalStoreWrites()
    return {
      adIds: uniqueIds,
      url: `/${deps.locale}/compare?ids=${uniqueIds.join(',')}`,
    }
  }
  throw new Error('Unknown assistant action.')
}
