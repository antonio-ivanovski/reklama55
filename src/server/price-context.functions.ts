import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'

import { getAdById } from './services/ads.server'
import { getPriceContextForAd } from './services/price-context.server'

const priceContextInput = z.object({
  id: z.coerce.number().int().positive(),
})

export const getPriceContextData = createServerFn({ method: 'GET' })
  .validator((data: unknown) => priceContextInput.parse(data))
  .handler(async ({ data }) => {
    const ad = await getAdById(data.id)
    if (!ad) return { context: null }
    try {
      return { context: await getPriceContextForAd(ad) }
    } catch (error) {
      console.error(
        JSON.stringify({
          message: 'price context failed',
          adId: data.id,
          error: error instanceof Error ? error.message : String(error),
        }),
      )
      return { context: null }
    }
  })
