import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'

import { getPriceGuideForSlug } from './services/price-guides.server'

const priceGuideInput = z.object({
  slug: z
    .string()
    .trim()
    .min(1)
    .max(80)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/i),
})

/**
 * Loads one static price guide by slug. The static registry is resolved inside
 * the service, so unknown slugs return `{ available: false }` without any
 * upstream work; the route loader also rejects unknown slugs with 404 first.
 */
export const getPriceGuidePageData = createServerFn({ method: 'GET' })
  .validator((data: unknown) => priceGuideInput.parse(data))
  .handler(async ({ data }) => getPriceGuideForSlug(data.slug))
