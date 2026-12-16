import { CATEGORY_ICON_SLUGS, CATEGORY_PRIMARY_SLUGS } from './category-icon-map'

export { CATEGORY_ICON_SLUGS, CATEGORY_PRIMARY_SLUGS }

const FALLBACK_SLUG = 'other'

interface CategoryKeywordRule {
  pattern: RegExp
  slug: string
}

/**
 * Conservative fallback for newly added upstream categories that are not yet in
 * the generated ID manifest. Every target is a same-family custom glyph; unknown
 * titles fall back to the dedicated "other" illustration (never to a Lucide icon).
 */
const CATEGORY_KEYWORD_RULES: CategoryKeywordRule[] = [
  { pattern: /лаптоп|laptop/, slug: 'laptops' },
  { pattern: /компјутер|computer|\bpc\b/, slug: 'computers' },
  { pattern: /телефон|\bphones?\b/, slug: 'phones' },
  { pattern: /автомобил|\bcars?\b/, slug: 'cars' },
  { pattern: /мотоцикл|motorcycle/, slug: 'motorcycles' },
  { pattern: /велосипед|bicycle|\bbikes?\b/, slug: 'bicycles' },
  { pattern: /апартман|станови|apartment|\bflat\b/, slug: 'apartments' },
  { pattern: /куќ|вил|house|villa/, slug: 'houses' },
  { pattern: /земјиште|плац|парцел|\bland\b/, slug: 'land' },
  { pattern: /книг|\bbook/, slug: 'books' },
  { pattern: /облека|обувк|мода|fashion|clothing|shoes?/, slug: 'fashion' },
  { pattern: /храна|готвење|food|cook/, slug: 'food-cooking' },
  { pattern: /работа|вработување|\bjob/, slug: 'jobs' },
  { pattern: /услуг|сервис|service/, slug: 'services' },
  { pattern: /играчк|\btoy/, slug: 'toys' },
  { pattern: /бебе|детск|baby|\bkid/, slug: 'baby-kids' },
  { pattern: /миленик|животни|\bpets?\b|animal/, slug: 'pets' },
  { pattern: /спорт|sport/, slug: 'sports' },
  { pattern: /часовник|накит|watch|jewel/, slug: 'watches-jewelry' },
  { pattern: /музик|music|instrument/, slug: 'music-instruments' },
  { pattern: /останато|разно|\bother\b|\bmisc\b/, slug: 'other' },
]

export function categoryIllustrationUrl(slug: string): string {
  return `/illustrations/categories/${slug}.svg`
}

/**
 * Resolves any upstream category (levels 1-4) to a custom icon slug. The
 * generated ID manifest covers the full live taxonomy; keyword rules and the
 * dedicated "other" glyph keep future upstream additions inside the same family.
 */
export function getCategoryIllustrationSlug(
  categoryId: number | null | undefined,
  title?: string | null,
): string {
  if (categoryId != null) {
    const mapped = CATEGORY_ICON_SLUGS[categoryId]
    if (mapped) return mapped
  }
  const haystack = (title ?? '').toLowerCase()
  if (haystack) {
    const matched = CATEGORY_KEYWORD_RULES.find((rule) => rule.pattern.test(haystack))
    if (matched) return matched.slug
  }
  return FALLBACK_SLUG
}
