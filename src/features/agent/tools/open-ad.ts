import { z } from 'zod'

import { defineTool } from '#/lib/agent/define-tool'
import { ToolError, toolError } from '#/lib/agent/format'
import type { Locale } from '#/lib/domain'

import { isValidId, type AdLookup, type AdNavigate } from './shared'

const openAdInput = z.object({
  ad_id: z
    .number()
    .int()
    .describe(
      'Listing id from search results, saved listings, comparison results, or the current page.',
    ),
})

export interface OpenAdToolDeps {
  locale: Locale
  navigate: AdNavigate
  getAdPageData?: AdLookup
}

export function createOpenAdTool(deps: OpenAdToolDeps) {
  const { locale } = deps
  return defineTool({
    name: 'open_ad',
    description:
      "Opens a listing's detail page using an id from earlier results, the saved list, or comparison. Use when the user wants to inspect one specific listing, read its full description, or move to its page before further actions.",
    input: openAdInput,
    execute: async (input, context) => {
      const adId = input.ad_id
      const notFoundMessage = `Listing ${adId} was not found. Use an id from earlier results or search again.`
      if (!isValidId(adId)) {
        throw toolError(notFoundMessage, 'AD_NOT_FOUND', false)
      }

      if (deps.getAdPageData) {
        let adPresent = false
        try {
          const data = await deps.getAdPageData(adId, context)
          adPresent = data.ad !== null
        } catch (error) {
          if (error instanceof ToolError) throw error
          throw new ToolError(
            `Listing ${adId} could not be loaded right now. Try again shortly or search again.`,
            { code: 'AD_UNAVAILABLE', retryable: true, cause: error },
          )
        }
        if (!adPresent) {
          throw toolError(notFoundMessage, 'AD_NOT_FOUND', false)
        }
      }

      await deps.navigate({
        to: '/$locale/ad/$adId',
        params: { locale, adId: String(adId) },
      })
      await Promise.resolve()
      return { status: 'opened', ad_id: adId, url: `/${locale}/ad/${adId}` }
    },
  })
}
