import { jsonSchema, tool, type UIMessage } from 'ai'
import { z } from 'zod'

import {
  asksToShowResultsNow,
  normalizeAskQuestionInput,
  shoppingQuestions,
  type ShoppingQuestions,
} from '#/lib/agent/shopping'
import { brandLogoSlug, normalizeBrandName } from '#/lib/brand-logos'
import { lookupReferences, productIdentity } from '#/server/services/ad-research.server'
import type { getFilterSchema } from '#/server/services/filters.server'

const topics = {
  specifications: 'official technical specifications model differences',
  camera: 'camera specifications rear front lens aperture sensor video stabilization',
  battery: 'battery capacity charging endurance specifications',
  engine: 'engine options performance fuel consumption reliability',
  compatibility: 'manufacturer manual compatibility supported upgrades memory display ports',
  support: 'manufacturer software updates security support lifecycle',
  inspection: 'used buying guide common issues reliability inspection checklist',
}

const researchInput = z.object({
  family: z.enum(['vehicle', 'computer', 'phone', 'camera', 'tool', 'appliance', 'console']),
  brand: z.string().trim().min(2).max(32),
  model: z.string().trim().min(1).max(42),
  year: z.number().int().min(1950).max(2030).optional(),
  topic: z.enum([
    'specifications',
    'camera',
    'battery',
    'engine',
    'compatibility',
    'support',
    'inspection',
  ]),
})

export interface ShoppingConfig {
  apiKey: string
  origin: string
}

async function identify(input: z.infer<typeof researchInput>, load: typeof getFilterSchema) {
  const { family, brand, model } = input
  if (family !== 'vehicle')
    return /^[a-z0-9 -]+$/i.test(brand) ? productIdentity(family, brand, [model], false, []) : null
  const { controls } = await load(24)
  const makes = controls.find((c) => c.kind === 'select' && c.propertyId === 31)
  const models = controls.find((c) => c.kind === 'select' && c.propertyId === 32)
  if (makes?.kind !== 'select' || models?.kind !== 'select') return null
  const slug = brandLogoSlug(brand)
  const make = makes.options.find(
    (o) =>
      (slug && brandLogoSlug(o.label) === slug) ||
      normalizeBrandName(o.label) === normalizeBrandName(brand),
  )
  if (!make) return null
  const match = models.options.find(
    (o) =>
      o.parentValue === make.value && normalizeBrandName(o.label) === normalizeBrandName(model),
  )
  if (!match) return null
  return productIdentity(family, make.label, [match.label], true, [match.label])
}

/**
 * The model sees a plain object schema (no top-level union). Validation is
 * tolerant of stringified `questions` arrays and the legacy single-question
 * input, so stored threads still replay through `safeValidateUIMessages`.
 */
const askQuestionSchema = jsonSchema<ShoppingQuestions>(
  () => z.toJSONSchema(shoppingQuestions, { target: 'draft-7' }),
  {
    validate: (value) => {
      const parsed = shoppingQuestions.safeParse(normalizeAskQuestionInput(value))
      return parsed.success
        ? { success: true, value: parsed.data }
        : { success: false, error: parsed.error }
    },
  },
)

/** Guided shopping asks at most one batched round plus one follow-up round. */
export const SHOPPING_QUESTION_ROUNDS = 2

export function questionLimitReached(messages: UIMessage[]) {
  const latest = messages.at(-1)
  if (
    latest?.role === 'user' &&
    latest.parts.some((p) => p.type === 'text' && asksToShowResultsNow(p.text))
  )
    return true
  let count = 0
  for (const message of messages.toReversed()) {
    if (message.role !== 'assistant') continue
    if (!message.parts.some((p) => p.type === 'tool-ask_question')) break
    if (++count === SHOPPING_QUESTION_ROUNDS) return true
  }
  return false
}

export function shoppingTools(load: typeof getFilterSchema, config?: ShoppingConfig) {
  let remaining = 2
  const seen = new Set<string>()
  return {
    ask_question: tool({
      description:
        'Pause once to ask every material, unknown buyer preference together: 1–4 questions in one call, each with 2–6 short distinct choices, without Skip or Other. Call alone. The buyer answers all at once and can always type instead.',
      inputSchema: askQuestionSchema,
      execute: () => ({ status: 'awaiting_answer' }),
    }),
    research_product: tool({
      description:
        'Check one public product against external sources. Use a canonical brand and bare model (Volkswagen / Golf, Apple / iPhone 15 Pro, Lenovo / ThinkPad T480). No trim, serial, seller, contact or free-form query. Optional release year.',
      inputSchema: researchInput,
      execute: async (input, { abortSignal }) => {
        if (!config || remaining <= 0) return { sources: [] }
        try {
          const identity = await identify(input, load)
          if (!identity) return { sources: [] }
          const query = [identity, input.year, topics[input.topic]].filter(Boolean).join(' ')
          if (seen.size >= 2 || seen.has(query)) return { sources: [] }
          seen.add(query)
          const references = await lookupReferences(
            query,
            config.apiKey,
            abortSignal ?? new AbortController().signal,
            config.origin,
            'shopping',
            () => remaining-- > 0,
          )
          const product = `${input.brand} ${input.model}`
          const sources = []
          for (const reference of references) {
            if (JSON.stringify({ product, sources: [...sources, reference] }).length > 4000) break
            sources.push(reference)
          }
          return { product, sources }
        } catch {
          return { sources: [] }
        }
      },
    }),
  }
}
