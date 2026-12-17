import { Info, Search, Sparkles, type LucideIcon } from 'lucide-react'

import type { Locale } from '#/lib/domain'
import { classifyPriceFamily } from '#/lib/price-plausibility'

export type AgentListingTopic = 'cars' | 'property' | 'electronics' | 'phone' | 'laptop' | 'other'

/** Minimal listing metadata used only by assistant UI, never sent to the model or URLs. */
export interface AgentListingInfo {
  id: number
  title: string
  topic: AgentListingTopic
}

export interface AgentPromptSuggestion {
  id: string
  icon: LucideIcon
  tone: string
  text: string
}

interface LocalizedPrompt {
  mk: string
  en: string
}

const CAR_CATEGORY_ID = 24
const PROMPT_TONES = ['bg-butter/70', 'bg-skyblock/70', 'bg-mintblock/70'] as const
const PROMPT_ICONS: LucideIcon[] = [Sparkles, Info, Search]

const TOPIC_PROMPTS: Record<
  AgentListingTopic,
  readonly [LocalizedPrompt, LocalizedPrompt, LocalizedPrompt]
> = {
  cars: [
    { mk: 'Дали цената е реална?', en: 'Is the price fair?' },
    { mk: 'На што да внимавам кај овој модел?', en: 'What should I check on this model?' },
    { mk: 'Најди ми слични автомобили.', en: 'Find me similar cars.' },
  ],
  property: [
    { mk: 'Колку чини квадратен метар?', en: 'How much is it per square metre?' },
    {
      mk: 'Како се споредува со слични имоти?',
      en: 'How does it compare with similar properties?',
    },
    { mk: 'Што да прашам пред разгледување?', en: 'What should I ask before viewing?' },
  ],
  electronics: [
    { mk: 'Дали вреди за оваа цена?', en: 'Is it worth this price?' },
    { mk: 'Што да проверам пред купување?', en: 'What should I check before buying?' },
    { mk: 'Кои се подобрите алтернативи?', en: 'What are the better alternatives?' },
  ],
  phone: [
    {
      mk: 'До кога ќе добива безбедносни ажурирања?',
      en: 'How long will it receive security updates?',
    },
    { mk: 'Што да проверам пред купување?', en: 'What should I check before buying?' },
    { mk: 'Спореди го со понов модел.', en: 'Compare it with a newer model.' },
  ],
  laptop: [
    { mk: 'Дали ми одговара овој лаптоп?', en: 'Would this laptop suit my needs?' },
    { mk: 'Може ли да се надгради меморијата?', en: 'Can I upgrade the RAM?' },
    { mk: 'Најди подобар лаптоп за оваа цена.', en: 'Find a better laptop for this price.' },
  ],
  other: [
    { mk: 'Дали цената е реална?', en: 'Is the price fair?' },
    { mk: 'Што да проверам кај продавачот?', en: 'What should I check with the seller?' },
    { mk: 'Најди ми слични огласи.', en: 'Find me similar listings.' },
  ],
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function positiveInt(value: unknown): number | null {
  return typeof value === 'number' && Number.isInteger(value) && value > 0 ? value : null
}

function classifyTopic(
  categoryIds: readonly number[],
  categoryNames: readonly string[],
): AgentListingTopic {
  const family = classifyPriceFamily({
    categoryIds,
    categoryId: categoryIds.at(-1) ?? null,
    categoryNames,
  })
  if (family === 'real_estate') return 'property'
  if (categoryIds.includes(582) || categoryNames.some((n) => /лаптоп|laptops?/i.test(n)))
    return 'laptop'
  if (
    categoryNames.some((n) => /мобилни телефони|mobile phones?|smartphones?/i.test(n)) &&
    !categoryNames.some((n) => /додатоци|опрема|accessories|parts/i.test(n))
  )
    return 'phone'
  if (family === 'electronics') return 'electronics'
  if (family === 'vehicles' || categoryIds.includes(CAR_CATEGORY_ID)) {
    const haystack = categoryNames.join(' ').toLocaleLowerCase('mk-MK')
    const isCar = categoryIds.includes(CAR_CATEGORY_ID) || /автомобил|\bcars?\b/.test(haystack)
    return isCar ? 'cars' : 'other'
  }
  return 'other'
}

function buildListingInfo(
  expectedAdId: number,
  ad: Record<string, unknown>,
  pathIds: readonly number[],
  pathNames: readonly string[],
): AgentListingInfo | null {
  const id = positiveInt(ad.id)
  const title = typeof ad.title === 'string' ? ad.title.trim() : ''
  if (id === null || id !== expectedAdId || !title) return null
  const categoryIds = [...pathIds]
  const adCategoryId = positiveInt(ad.categoryId)
  if (adCategoryId !== null && !categoryIds.includes(adCategoryId)) categoryIds.push(adCategoryId)
  const categoryNames = [...pathNames]
  if (typeof ad.categoryName === 'string' && ad.categoryName) categoryNames.push(ad.categoryName)
  if (typeof ad.categoryText === 'string' && ad.categoryText) categoryNames.push(ad.categoryText)
  return { id, title, topic: classifyTopic(categoryIds, categoryNames) }
}

function parseCategoryPath(raw: unknown): { ids: number[]; names: string[] } {
  const ids: number[] = []
  const names: string[] = []
  if (!Array.isArray(raw)) return { ids, names }
  for (const item of raw) {
    if (!isRecord(item)) continue
    const id = positiveInt(item.id)
    if (id !== null) ids.push(id)
    if (typeof item.title === 'string' && item.title) names.push(item.title)
  }
  return { ids, names }
}

/** Reads listing metadata from the ad route loader payload (`{ ad, categoryPath }`). */
export function agentListingFromLoaderData(
  data: unknown,
  expectedAdId: number,
): AgentListingInfo | null {
  if (!isRecord(data) || !isRecord(data.ad)) return null
  const path = parseCategoryPath(data.categoryPath)
  return buildListingInfo(expectedAdId, data.ad, path.ids, path.names)
}

/** Reads listing metadata from the public `GET /api/v1/ads/{id}` payload (`{ ad }`). */
export function agentListingFromApiPayload(
  payload: unknown,
  expectedAdId: number,
): AgentListingInfo | null {
  if (!isRecord(payload) || !isRecord(payload.ad)) return null
  return buildListingInfo(expectedAdId, payload.ad, [], [])
}

/** Extracts matching listing metadata from the active router matches by ad id. */
export function agentListingFromRouteMatches(
  matches: readonly unknown[],
  expectedAdId: number,
): AgentListingInfo | null {
  for (const match of matches) {
    if (!isRecord(match)) continue
    const routeId = typeof match.routeId === 'string' ? match.routeId : ''
    if (!routeId.endsWith('/ad/$adId')) continue
    const listing = agentListingFromLoaderData(match.loaderData, expectedAdId)
    if (listing) return listing
  }
  return null
}

/**
 * Existing public listing read (seller contact stripped, short HTTP cache) for
 * direct full-chat links where no route loader metadata is available.
 */
export async function fetchAgentListingInfo(
  adId: number,
  signal?: AbortSignal,
): Promise<AgentListingInfo | null> {
  try {
    const response = await fetch(`/api/v1/ads/${adId}`, {
      headers: { Accept: 'application/json' },
      credentials: 'same-origin',
      signal,
    })
    if (!response.ok) return null
    return agentListingFromApiPayload(await response.json(), adId)
  } catch {
    return null
  }
}

/** Returns the listing only when its id matches the active context id. */
export function matchingListing(
  listing: AgentListingInfo | null | undefined,
  adId: number | undefined,
): AgentListingInfo | null {
  return listing && adId !== undefined && listing.id === adId && listing.title ? listing : null
}

/** Keep suggestions listing-specific even while metadata is loading. */
export function agentListingPrompts(
  locale: Locale,
  adId: number | undefined,
  listing: AgentListingInfo | null | undefined,
): AgentPromptSuggestion[] | null {
  if (adId === undefined) return null
  const topic = matchingListing(listing, adId)?.topic ?? 'other'
  const mk = locale === 'mk'
  return TOPIC_PROMPTS[topic].map((entry, index) => ({
    id: `${topic}-${index}`,
    icon: PROMPT_ICONS[index] ?? Sparkles,
    tone: PROMPT_TONES[index] ?? 'bg-butter/70',
    text: mk ? entry.mk : entry.en,
  }))
}

const SEARCH_PROMPTS: readonly ((q: string | undefined) => LocalizedPrompt)[] = [
  (q) =>
    q
      ? { mk: `Што има во понуда за „${q}“?`, en: `What’s on offer for “${q}”?` }
      : { mk: 'Што има во понуда тука?', en: 'What’s on offer here?' },
  (q) =>
    q
      ? { mk: `Најди ја најдобрата вредност за „${q}“.`, en: `Find the best value for “${q}”.` }
      : { mk: 'Најди ја најдобрата вредност.', en: 'Find the best value.' },
  () => ({ mk: 'На што да внимавам при купување?', en: 'What should I check before buying?' }),
  () => ({
    mk: 'Помогни ми да го стеснам изборот според моите потреби.',
    en: 'Help me narrow it down to my needs.',
  }),
]

/**
 * Search-page suggestions. Assistant context carries only keyword, category,
 * city and price (not property filters or sort), so prompts speak about the
 * search topic rather than the exact visible result set.
 */
export function agentSearchPrompts(
  locale: Locale,
  search: { q?: string } | undefined,
): AgentPromptSuggestion[] | null {
  if (!search) return null
  const q = search.q?.trim().slice(0, 60) || undefined
  const mk = locale === 'mk'
  return SEARCH_PROMPTS.map((build, index) => {
    const entry = build(q)
    return {
      id: `search-${index}`,
      icon: PROMPT_ICONS[index % PROMPT_ICONS.length] ?? Sparkles,
      tone: PROMPT_TONES[index % PROMPT_TONES.length] ?? 'bg-butter/70',
      text: mk ? entry.mk : entry.en,
    }
  })
}
