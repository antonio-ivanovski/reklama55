import { z } from 'zod'

import { defineTool } from '#/lib/agent/define-tool'
import { ToolError, toolError } from '#/lib/agent/format'
import type { AdDetail, AdSummary, Locale } from '#/lib/domain'
import type { LocalSnapshot } from '#/lib/local-store'

import {
  MAX_COMPARE_IDS,
  isSchemaRecord,
  isValidId,
  type AdLookup,
  type CompareNavigate,
} from './shared'

const adIdInput = z.object({
  ad_id: z
    .number()
    .int()
    .describe('Listing id from search results, the open listing, or the saved list.'),
})

const compareAdsInput = z.object({
  ad_ids: z
    .array(z.number().int())
    .describe(
      'Listing ids to compare, in display order; use ids from search results, saved listings, or the open listing.',
    ),
})

export interface ToggleSavedAdToolDeps {
  locale: Locale
  getSnapshot: () => LocalSnapshot
  toggleSavedAd: (ad: AdSummary) => boolean
  flushWrites: () => Promise<void>
  getAdPageData: AdLookup
  toSummary: (ad: AdDetail) => AdSummary
  syncUi?: () => Promise<void> | void
}

function findStoredSummary(snapshot: LocalSnapshot, id: number): AdSummary | null {
  const saved = snapshot.savedAds[String(id)]
  if (saved) return saved.ad
  const compared = snapshot.compare.find((entry) => entry.id === id || entry.ad.id === id)
  if (compared) return compared.ad
  return null
}

function storeError(message: string, cause: unknown): ToolError {
  if (cause instanceof ToolError) return cause
  return new ToolError(message, {
    code: 'SAVED_STORE_UNAVAILABLE',
    retryable: true,
    cause,
  })
}

export function createToggleSavedAdTool(deps: ToggleSavedAdToolDeps) {
  return defineTool({
    name: 'toggle_saved_ad',
    description:
      "Saves or unsaves a listing in the user's saved list and updates the visible controls. Use when the user asks to save, bookmark, shortlist, or remove a listing they have seen in results, on a listing page, or in saved items.",
    input: adIdInput,
    execute: async (input, context) => {
      const adId = input.ad_id
      const notFoundMessage = `Listing ${adId} was not found. Use an id from results, the open listing, or saved items.`
      if (!isValidId(adId)) {
        throw toolError(notFoundMessage, 'AD_NOT_FOUND', false)
      }

      const snapshot = deps.getSnapshot()
      let summary = findStoredSummary(snapshot, adId)
      if (!summary) {
        let ad: AdDetail | null
        try {
          ad = (await deps.getAdPageData(adId, context)).ad
        } catch (error) {
          throw storeError('Could not update saved listings. Try again.', error)
        }
        if (!ad) {
          throw toolError(notFoundMessage, 'AD_NOT_FOUND', false)
        }
        summary = deps.toSummary(ad)
      }

      let nowSaved: boolean
      try {
        nowSaved = deps.toggleSavedAd(summary)
      } catch (error) {
        throw storeError('Could not update saved listings. Try again.', error)
      }
      try {
        await deps.flushWrites()
        if (deps.syncUi) await deps.syncUi()
        await Promise.resolve()
      } catch (error) {
        throw storeError('Could not update saved listings. Try again.', error)
      }

      return {
        status: nowSaved ? 'saved' : 'removed',
        ad_id: adId,
        saved: nowSaved,
      }
    },
  })
}

export interface CompareAdsToolDeps {
  locale: Locale
  navigate: CompareNavigate
  getSnapshot: () => LocalSnapshot
  getAdPageData: AdLookup
  toSummary: (ad: AdDetail) => AdSummary
  clearCompare: () => void
  toggleCompare: (ad: AdSummary) => { added: boolean; full: boolean }
  flushWrites: () => Promise<void>
  syncUi?: () => Promise<void> | void
}

export function createCompareAdsTool(deps: CompareAdsToolDeps) {
  const { locale } = deps
  const tool = defineTool({
    name: 'compare_ads',
    description:
      'Sets the comparison list to the chosen listings and opens the side-by-side comparison page. Use when the user wants to compare specific listings they have seen in results, saved items, or the open listing.',
    input: compareAdsInput,
    execute: async (input, context) => {
      if (input.ad_ids.length === 0) {
        throw toolError('Choose at least one listing to compare.', 'COMPARE_EMPTY', false)
      }
      const uniqueIds: number[] = []
      for (const id of input.ad_ids) {
        if (!uniqueIds.includes(id)) uniqueIds.push(id)
      }
      if (uniqueIds.length > MAX_COMPARE_IDS) {
        throw toolError(
          `The comparison view holds at most ${MAX_COMPARE_IDS} listings. Remove one or more ids and try again.`,
          'COMPARE_LIMIT',
          false,
        )
      }

      const snapshot = deps.getSnapshot()
      const results = await Promise.all(
        uniqueIds.map(async (id) => {
          const stored = isValidId(id) ? findStoredSummary(snapshot, id) : null
          if (stored) return { id, ad: stored }
          if (!isValidId(id)) return { id, ad: null }
          try {
            const { ad } = await deps.getAdPageData(id, context)
            return { id, ad: ad ? deps.toSummary(ad) : null }
          } catch (error) {
            if (error instanceof ToolError) throw error
            throw new ToolError(`Listing ${id} could not be loaded right now. Try again shortly.`, {
              code: 'SAVED_STORE_UNAVAILABLE',
              retryable: true,
              cause: error,
            })
          }
        }),
      )

      const missing = results.filter((result) => result.ad === null).map((result) => result.id)
      if (missing.length > 0) {
        const message =
          missing.length === 1
            ? `Listing ${missing[0]} was not found. Use ids from search results, saved items, or the open listing.`
            : `Listings ${missing.join(', ')} were not found. Use ids from search results, saved items, or the open listing.`
        throw toolError(message, 'COMPARE_UNKNOWN_AD', false)
      }
      const summaries: AdSummary[] = []
      for (const result of results) {
        if (result.ad) summaries.push(result.ad)
      }

      try {
        deps.clearCompare()
        for (const summary of summaries) {
          const outcome = deps.toggleCompare(summary)
          if (outcome.full) {
            throw toolError(
              `The comparison view holds at most ${MAX_COMPARE_IDS} listings. Remove one or more ids and try again.`,
              'COMPARE_LIMIT',
              false,
            )
          }
          if (!outcome.added) {
            throw toolError(
              'Could not update the comparison list. Try again.',
              'SAVED_STORE_UNAVAILABLE',
              true,
            )
          }
        }
        await deps.flushWrites()
        if (deps.syncUi) await deps.syncUi()
        await Promise.resolve()
      } catch (error) {
        throw storeError('Could not update the comparison list. Try again.', error)
      }

      const idsParam = uniqueIds.join(',')
      await deps.navigate({
        to: '/$locale/compare',
        params: { locale },
        search: { ids: idsParam },
      })
      await Promise.resolve()
      return {
        status: 'opened',
        ad_ids: uniqueIds,
        url: `/${locale}/compare?ids=${idsParam}`,
      }
    },
  })
  const inputSchema = tool.inputSchema
  if (!inputSchema) return tool
  const properties = inputSchema.properties
  const adIdsSchema = isSchemaRecord(properties) ? properties.ad_ids : undefined
  if (!isSchemaRecord(properties) || !isSchemaRecord(adIdsSchema)) return tool
  return {
    ...tool,
    inputSchema: {
      ...inputSchema,
      properties: {
        ...properties,
        ad_ids: {
          ...adIdsSchema,
          minItems: 1,
          maxItems: MAX_COMPARE_IDS,
        },
      },
    },
  }
}
