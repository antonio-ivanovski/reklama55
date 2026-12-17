import { z } from 'zod'

export const shoppingQuestion = z.object({
  question: z.string().trim().min(2).max(180),
  options: z.array(z.string().trim().min(1).max(70)).min(2).max(6),
  multiple: z.boolean(),
})

export const SHOPPING_QUESTIONS_MAX = 4

/** One `ask_question` call batches every material buyer preference. */
export const shoppingQuestions = z.object({
  questions: z.array(shoppingQuestion).min(1).max(SHOPPING_QUESTIONS_MAX),
})

export type ShoppingQuestion = z.infer<typeof shoppingQuestion>
export type ShoppingQuestions = z.infer<typeof shoppingQuestions>

function clampQuestion(value: unknown): unknown {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return value
  const record: Record<string, unknown> = { ...value }
  if (typeof record.question === 'string') record.question = record.question.trim().slice(0, 180)
  if (Array.isArray(record.options)) {
    record.options = record.options
      .filter((option): option is string => typeof option === 'string' && option.trim() !== '')
      .map((option) => option.trim().slice(0, 70))
      .slice(0, 6)
  }
  if (record.multiple === undefined) record.multiple = false
  return record
}

/**
 * Normalizes model and stored inputs before validation, so a near-miss never
 * dead-ends the turn: some models send the `questions` array as a JSON string
 * or exceed the item/text bounds, and stored conversations may still hold the
 * legacy single-question input.
 */
export function normalizeAskQuestionInput(value: unknown): unknown {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return value
  const record: Record<string, unknown> = { ...value }
  if (typeof record.questions === 'string') {
    try {
      const questions: unknown = JSON.parse(record.questions)
      record.questions = questions
    } catch {
      return value
    }
  }
  if (record.questions === undefined && typeof record.question === 'string') {
    return { questions: [clampQuestion(record)] }
  }
  if (Array.isArray(record.questions)) {
    record.questions = record.questions.slice(0, SHOPPING_QUESTIONS_MAX).map(clampQuestion)
  }
  return record
}

export function parseAskQuestionInput(input: unknown): ShoppingQuestion[] | null {
  const parsed = shoppingQuestions.safeParse(normalizeAskQuestionInput(input))
  return parsed.success ? parsed.data.questions : null
}

export const SHOW_RESULTS_NOW = { mk: 'Прикажи резултати веднаш', en: 'Show results now' } as const
export const SKIP_ANSWER = { mk: 'Прескокни', en: 'Skip' } as const

/** True when the buyer's last answer line asks to stop questions and see results. */
export function asksToShowResultsNow(text: string): boolean {
  const lastLine = (text.trim().split('\n').at(-1) ?? '').trim().toLowerCase()
  return (
    lastLine === SHOW_RESULTS_NOW.en.toLowerCase() || lastLine === SHOW_RESULTS_NOW.mk.toLowerCase()
  )
}

export const productReference = z.object({
  url: z
    .string()
    .max(320)
    .url()
    .refine((value) => {
      if (!URL.canParse(value)) return false
      const url = new URL(value)
      return (
        url.protocol === 'https:' &&
        !url.username &&
        !url.password &&
        !url.port &&
        !url.search &&
        !url.hash &&
        /^[a-z0-9.-]+\.[a-z]{2,}$/i.test(url.hostname) &&
        !/\.(?:local|internal|localhost)$/i.test(url.hostname)
      )
    }),
  excerpt: z.string().min(1).max(550),
})

export const researchResult = z.object({
  product: z.string().max(75),
  sources: z.array(productReference).max(4),
})
