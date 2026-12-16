import { z } from 'zod'

import { redactAgentContactDetails } from '#/lib/agent/chat'
import { defineTool } from '#/lib/agent/define-tool'
import { OUTPUT_BUDGET, measureOutput, toolError, truncateText } from '#/lib/agent/format'
import type { Locale } from '#/lib/domain'
import { formatPrice } from '#/lib/format'
import type { LocalSnapshot, SavedAd, SavedSearch } from '#/lib/local-store'
import { buildSearchQueryString, cleanSearchState, parseSearchUrl } from '#/lib/search-params'
import { foldText } from '#/lib/search-text'
import { toPlainLine } from '#/lib/text'

import { SAVED_PAGE_SIZE, type SearchNavigate } from './shared'

const listSavedAdsInput = z.object({
  page: z
    .number()
    .int()
    .min(1)
    .describe(
      'Saved listings page to list, starting at 1; each page contains up to 8 compact items.',
    )
    .optional(),
  collection: z
    .string()
    .describe(
      'Named collection to filter by, as shown on the Saved page; omit to list all saved listings.',
    )
    .optional(),
})

const savedItemOutput = z.object({
  id: z.number().int().describe('Listing id passed to open_ad, toggle_saved_ad, or compare_ads'),
  title: z.string().describe('Listing title'),
  price: z.string().describe('Formatted price text'),
  location: z.string().describe('City or place text'),
  note: z.string().describe('User note for this saved listing').optional(),
  collections: z.array(z.string()).describe('Named collections containing this listing').optional(),
})

const listSavedAdsOutput = z.object({
  total_count: z.number().int().describe('Total saved listings matching the request'),
  page: z.number().int().describe('Current page, starting at 1'),
  page_size: z.number().int().describe('Maximum saved listings included per page'),
  total_pages: z.number().int().describe('Total pages available'),
  items: z.array(savedItemOutput),
  url: z.string().describe('Relative URL of the Saved page'),
})

const runSavedSearchInput = z.object({
  saved_search: z
    .string()
    .describe(
      'Saved search id or label as shown on the Saved page; partial labels are accepted when unambiguous.',
    ),
})

type SavedItemOutput = z.infer<typeof savedItemOutput>

export interface ListSavedAdsToolDeps {
  locale: Locale
  getSnapshot: () => LocalSnapshot
}

export interface RunSavedSearchToolDeps {
  locale: Locale
  getSnapshot: () => LocalSnapshot
  navigate: SearchNavigate
}

interface SavedItemCaps {
  title: number
  location: number
  note: number
  collectionCount: number
  collectionName: number
}

function clippedText(value: string | null | undefined, maxChars: number): string {
  return truncateText(redactAgentContactDetails(toPlainLine(value)), maxChars)
}

export function createListSavedAdsTool(deps: ListSavedAdsToolDeps) {
  const { locale } = deps
  return defineTool({
    name: 'list_saved_ads',
    description:
      'Lists the listings the user has saved, including any notes and named-list memberships. Use when the user wants to review saved listings, check what is on their shortlist, or find a saved listing to open or compare.',
    input: listSavedAdsInput,
    output: listSavedAdsOutput,
    annotations: { readOnlyHint: true, untrustedContentHint: true },
    execute: async (input) => {
      const snapshot = deps.getSnapshot()
      if (!snapshot.hydrated) {
        throw toolError(
          'Saved listings are not available right now. Try again.',
          'SAVED_STORE_UNAVAILABLE',
          true,
        )
      }

      const allCollections = Object.values(snapshot.collections).toSorted((a, b) =>
        a.name.localeCompare(b.name, 'mk'),
      )
      let collectionIds: Set<string> | null = null
      const rawCollection = (input.collection ?? '').trim()
      if (rawCollection) {
        const folded = foldText(rawCollection)
        const matches = allCollections.filter((collection) => foldText(collection.name) === folded)
        if (matches.length === 0) {
          const names = allCollections
            .slice(0, 5)
            .map((collection) => `'${clippedText(collection.name, 40)}'`)
            .join(', ')
          const available = names
            ? ` Available collections: ${names}.`
            : ' There are no saved collections yet.'
          throw toolError(
            `No saved collection named '${truncateText(rawCollection, 60)}'. Omit the collection to list all saved listings.${available}`,
            'COLLECTION_NOT_FOUND',
            false,
          )
        }
        collectionIds = new Set(matches.map((collection) => collection.id))
      }

      const entries = Object.values(snapshot.savedAds)
        .filter(
          (entry) =>
            collectionIds === null || entry.collectionIds.some((id) => collectionIds.has(id)),
        )
        .toSorted((a, b) => b.savedAt.localeCompare(a.savedAt) || b.ad.id - a.ad.id)

      const page = input.page ?? 1
      const totalCount = entries.length
      const totalPages = totalCount === 0 ? 0 : Math.ceil(totalCount / SAVED_PAGE_SIZE)
      if (page > 1 && page > totalPages) {
        throw toolError(
          `Page ${page} is beyond the ${totalPages} available saved page(s).`,
          'SAVED_PAGE_OUT_OF_RANGE',
          false,
        )
      }
      const pageEntries = entries.slice((page - 1) * SAVED_PAGE_SIZE, page * SAVED_PAGE_SIZE)
      const url = `/${locale}/saved`

      const collectionNamesOf = (entry: SavedAd): string[] => {
        const names: string[] = []
        for (const id of entry.collectionIds) {
          const collection = snapshot.collections[id]
          if (collection && collection.name) names.push(collection.name)
        }
        return names
      }

      const build = (caps: SavedItemCaps) => {
        const items: SavedItemOutput[] = pageEntries.map((entry) => {
          const item: SavedItemOutput = {
            id: entry.ad.id,
            title: clippedText(entry.ad.title, caps.title),
            price: truncateText(formatPrice(entry.ad.price, locale), 16),
            location: clippedText(entry.ad.cityName ?? '', caps.location),
          }
          if (caps.note > 0) {
            const note = clippedText(entry.note, caps.note)
            if (note) item.note = note
          }
          if (caps.collectionCount > 0) {
            const collections = collectionNamesOf(entry)
              .slice(0, caps.collectionCount)
              .map((name) => clippedText(name, caps.collectionName))
              .filter(Boolean)
            if (collections.length > 0) item.collections = collections
          }
          return item
        })
        return {
          total_count: totalCount,
          page,
          page_size: SAVED_PAGE_SIZE,
          total_pages: totalPages,
          items,
          url,
        }
      }

      const baseCaps: SavedItemCaps = {
        title: 60,
        location: 30,
        note: 80,
        collectionCount: 3,
        collectionName: 24,
      }
      let payload = build(baseCaps)
      if (measureOutput(payload) > OUTPUT_BUDGET) {
        const fallbacks: SavedItemCaps[] = [
          { title: 60, location: 30, note: 40, collectionCount: 1, collectionName: 16 },
          { title: 60, location: 30, note: 60, collectionCount: 0, collectionName: 0 },
          { title: 60, location: 30, note: 30, collectionCount: 0, collectionName: 0 },
          { title: 60, location: 30, note: 0, collectionCount: 0, collectionName: 0 },
          { title: 40, location: 20, note: 0, collectionCount: 0, collectionName: 0 },
          { title: 30, location: 12, note: 0, collectionCount: 0, collectionName: 0 },
        ]
        for (const caps of fallbacks) {
          if (measureOutput(payload) <= OUTPUT_BUDGET) break
          payload = build(caps)
        }
      }
      if (measureOutput(payload) > OUTPUT_BUDGET) {
        throw toolError(
          'Saved listings are too large to return. Try a smaller page or filter by collection.',
          'OUTPUT_BUDGET_EXCEEDED',
          false,
        )
      }
      return payload
    },
  })
}

function describeSavedSearch(entry: SavedSearch): string {
  return `'${truncateText(entry.label, 60)}' (id ${truncateText(entry.id, 20)})`
}

export function createRunSavedSearchTool(deps: RunSavedSearchToolDeps) {
  const { locale } = deps
  return defineTool({
    name: 'run_saved_search',
    description:
      "Opens a saved search from the user's saved list and updates the visible search results. Use when the user wants to reopen or rerun a search they saved earlier.",
    input: runSavedSearchInput,
    annotations: { untrustedContentHint: true },
    execute: async (input) => {
      const snapshot = deps.getSnapshot()
      if (!snapshot.hydrated) {
        throw toolError(
          'Saved searches are not available right now. Try again.',
          'SAVED_STORE_UNAVAILABLE',
          true,
        )
      }

      const raw = input.saved_search.trim()
      const entries = Object.values(snapshot.savedSearches).toSorted(
        (a, b) => b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id),
      )

      let match: SavedSearch | null = null
      if (raw) {
        const byId = entries.find((entry) => entry.id === raw)
        if (byId) {
          match = byId
        } else {
          const folded = foldText(raw)
          const exact = entries.filter((entry) => foldText(entry.label) === folded)
          if (exact.length === 1) {
            match = exact[0] ?? null
          } else if (exact.length > 1) {
            throw toolError(
              `Multiple saved searches match '${truncateText(raw, 60)}': ${exact
                .slice(0, 5)
                .map(describeSavedSearch)
                .join(', ')}. Ask which one or pass its id.`,
              'SAVED_SEARCH_AMBIGUOUS',
              false,
            )
          } else {
            const partial = entries.filter((entry) => foldText(entry.label).includes(folded))
            if (partial.length === 1) {
              match = partial[0] ?? null
            } else if (partial.length > 1) {
              throw toolError(
                `Multiple saved searches match '${truncateText(raw, 60)}': ${partial
                  .slice(0, 5)
                  .map(describeSavedSearch)
                  .join(', ')}. Ask which one or pass its id.`,
                'SAVED_SEARCH_AMBIGUOUS',
                false,
              )
            }
          }
        }
      }

      if (!match) {
        const available =
          entries.length > 0
            ? ` Available saved searches: ${entries.slice(0, 3).map(describeSavedSearch).join(', ')}.`
            : ' There are no saved searches yet; save one from the search page first.'
        const target = raw ? `'${truncateText(raw, 60)}'` : 'the given name'
        throw toolError(
          `No saved search matches ${target}. Ask the user or check the Searches tab.${available}`,
          'SAVED_SEARCH_NOT_FOUND',
          false,
        )
      }

      const search = cleanSearchState(parseSearchUrl(match.search))
      await deps.navigate({
        to: '/$locale/search',
        params: { locale },
        search,
      })
      await Promise.resolve()
      const url = `/${locale}/search${buildSearchQueryString(search)}`
      return { status: 'opened', url }
    },
  })
}
