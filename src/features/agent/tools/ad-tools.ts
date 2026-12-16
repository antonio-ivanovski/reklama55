import { z } from 'zod'

import { redactAgentContactDetails } from '#/lib/agent/chat'
import { defineTool } from '#/lib/agent/define-tool'
import { OUTPUT_BUDGET, measureOutput, toolError, truncateText } from '#/lib/agent/format'
import type { AdDetail, Locale } from '#/lib/domain'
import { formatPrice } from '#/lib/format'
import type { LocalSnapshot } from '#/lib/local-store'
import { stripHtml, toExcerpt, toPlainLine } from '#/lib/text'

const emptyInput = z.object({})

function clippedText(value: string | null | undefined, maxChars: number): string {
  return truncateText(redactAgentContactDetails(toPlainLine(value)), maxChars)
}

const adSpecOutput = z.object({
  label: z.string().describe('Specification name'),
  value: z.string().describe('Specification value'),
})

const currentAdOutput = z.object({
  id: z.number().int().describe('Listing id passed to toggle_saved_ad or compare_ads'),
  title: z.string().describe('Listing title'),
  url: z.string().describe('Relative URL of this listing page'),
  price: z.string().describe('Formatted price text'),
  location: z.string().describe('City or place text'),
  category: z.string().describe('Category label'),
  posted_at: z.string().nullable().describe('ISO publish date, or null when unknown'),
  specs: z.array(adSpecOutput).describe('Key specifications shown on the listing'),
  description: z.string().describe('Plain-text description excerpt'),
  seller_name: z.string().nullable().describe('Seller display name, never phone or email'),
  contact_available: z.boolean().describe('Whether the seller card has a phone or email to reveal'),
  saved: z.boolean().describe('Whether the listing is in the local saved list'),
  in_compare: z.boolean().describe('Whether the listing is in the comparison list'),
})

type CurrentAdOutput = z.infer<typeof currentAdOutput>

export interface GetCurrentAdToolDeps {
  locale: Locale
  ad: AdDetail
  getSnapshot: () => LocalSnapshot
}

export interface RevealSellerContactToolDeps {
  ad: AdDetail
  revealContact: () => Promise<void> | void
}

interface PayloadCaps {
  description: number
  specs: number
  title: number
  location: number
  category: number
}

export function createGetCurrentAdTool(deps: GetCurrentAdToolDeps) {
  const { locale, ad } = deps
  return defineTool({
    name: 'get_current_ad',
    description:
      'Returns the listing open on the current detail page, including its main facts, specifications, description excerpt, and seller display name, with contact details redacted from text. Use when the user asks about the listing they are viewing, its details, or whether it is saved.',
    input: emptyInput,
    output: currentAdOutput,
    annotations: { readOnlyHint: true, untrustedContentHint: true },
    execute: async () => {
      const snapshot = deps.getSnapshot()
      if (!snapshot.hydrated) {
        throw toolError(
          'Saved and comparison state is not available right now. Try again.',
          'SAVED_STORE_UNAVAILABLE',
          true,
        )
      }
      const saved = Boolean(snapshot.savedAds[String(ad.id)])
      const inCompare = snapshot.compare.some(
        (entry) => entry.id === ad.id || entry.ad.id === ad.id,
      )
      const sellerPhone = ad.seller?.phone?.trim() ?? ''
      const sellerEmail = ad.seller?.email?.trim() ?? ''
      const contactAvailable = sellerPhone.length > 0 || sellerEmail.length > 0
      const normalizedDescription = redactAgentContactDetails(stripHtml(ad.description))

      const build = (caps: PayloadCaps): CurrentAdOutput => {
        const description =
          caps.description > 0 ? (toExcerpt(normalizedDescription, caps.description) ?? '') : ''
        const specs =
          caps.specs > 0
            ? ad.specs
                .map((spec) => {
                  const label = clippedText(spec.label, 30)
                  const value = clippedText(spec.value, 50)
                  return { label, value }
                })
                .filter((spec) => spec.label.length > 0 && spec.value.length > 0)
                .slice(0, caps.specs)
            : []
        const sellerName = ad.seller?.name ? clippedText(ad.seller.name, 60) : null
        return {
          id: ad.id,
          title: clippedText(ad.title, caps.title),
          url: `/${locale}/ad/${ad.id}`,
          price: truncateText(formatPrice(ad.price, locale), 24),
          location: clippedText(ad.locationText ?? ad.cityName ?? '', caps.location),
          category: clippedText(ad.categoryText ?? ad.categoryName ?? '', caps.category),
          posted_at: ad.publishedAt ?? null,
          specs,
          description,
          seller_name: sellerName && sellerName.length > 0 ? sellerName : null,
          contact_available: contactAvailable,
          saved,
          in_compare: inCompare,
        }
      }

      const baseCaps: PayloadCaps = {
        description: 360,
        specs: 8,
        title: 80,
        location: 60,
        category: 40,
      }
      let payload = build(baseCaps)
      if (measureOutput(payload) > OUTPUT_BUDGET) {
        const fallbacks: PayloadCaps[] = [
          { description: 280, specs: 8, title: 80, location: 60, category: 40 },
          { description: 200, specs: 8, title: 80, location: 60, category: 40 },
          { description: 160, specs: 6, title: 80, location: 60, category: 40 },
          { description: 120, specs: 5, title: 80, location: 60, category: 40 },
          { description: 90, specs: 4, title: 80, location: 60, category: 40 },
          { description: 60, specs: 3, title: 60, location: 40, category: 30 },
          { description: 0, specs: 2, title: 60, location: 40, category: 24 },
          { description: 0, specs: 0, title: 50, location: 30, category: 20 },
        ]
        for (const caps of fallbacks) {
          if (measureOutput(payload) <= OUTPUT_BUDGET) break
          payload = build(caps)
        }
      }
      if (measureOutput(payload) > OUTPUT_BUDGET) {
        throw toolError(
          'Listing details are too large to return. Open the listing page directly to read it.',
          'OUTPUT_BUDGET_EXCEEDED',
          false,
        )
      }
      return payload
    },
  })
}

export function createRevealSellerContactTool(deps: RevealSellerContactToolDeps) {
  const { ad } = deps
  return defineTool({
    name: 'reveal_seller_contact',
    description:
      "Reveals the seller's phone number and email in the current listing's seller card. Use only when the user explicitly asks to see the seller's contact details for the open listing. The tool updates the page UI and returns only a reveal status, never phone or email values.",
    input: emptyInput,
    execute: async () => {
      const phone = ad.seller?.phone?.trim() ?? ''
      const email = ad.seller?.email?.trim() ?? ''
      if (!phone && !email) {
        throw toolError(
          'This listing has no phone number or email to reveal. View the original listing for contact options.',
          'CONTACT_UNAVAILABLE',
          false,
        )
      }
      await deps.revealContact()
      await Promise.resolve()
      return { status: 'revealed' as const }
    },
  })
}
