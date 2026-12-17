import { z } from 'zod'

export const shoppingQuestion = z.object({
  question: z.string().trim().min(2).max(180),
  options: z.array(z.string().trim().min(1).max(70)).min(2).max(6),
  multiple: z.boolean(),
})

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
