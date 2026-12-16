/**
 * Maps upstream category IDs to self-hosted ink+tone illustration slugs.
 * Every slug here has a matching file at `public/illustrations/categories/<slug>.svg`.
 * Long-tail categories fall back to the Lucide `CategoryIcon` visual.
 */
export const CATEGORY_ILLUSTRATIONS: Record<number, string> = {
  // Top-level categories (26)
  1: 'vehicles',
  157: 'property',
  189: 'home-garden',
  396: 'fashion',
  558: 'phones',
  580: 'computers',
  637: 'tv-photo',
  753: 'music-instruments',
  776: 'watches-jewelry',
  856: 'baby-kids',
  919: 'beauty-health',
  959: 'music-film',
  987: 'books',
  1019: 'office-supplies',
  1032: 'hobbies-pets',
  1063: 'sports',
  1193: 'antiques-art',
  1207: 'business-tools',
  1235: 'food-cooking',
  1254: 'shops',
  1255: 'services',
  1256: 'jobs',
  1257: 'events',
  1258: 'travel',
  1259: 'personal-contacts',
  1260: 'other',
  // Vehicles
  24: 'cars',
  23: 'motorcycles',
  34: 'auto-parts',
  // Property
  158: 'houses',
  159: 'apartments',
  160: 'rooms',
  167: 'shops',
  173: 'land',
  // Phones, computers, TV/photo
  559: 'phones',
  560: 'phone-accessories',
  10004: 'smartwatch',
  581: 'desktops',
  582: 'laptops',
  583: 'tablets',
  638: 'tvs',
  640: 'cameras',
  // Fashion, watches, hobbies, sports
  397: 'womens-clothing',
  398: 'mens-clothing',
  399: 'womens-shoes',
  400: 'mens-shoes',
  777: 'jewelry',
  1033: 'bicycles',
  1039: 'pets',
  // Home & garden
  190: 'living-room',
  193: 'kitchen',
  202: 'appliances',
  205: 'garden',
  // Food, baby, business, services
  1236: 'beverages',
  861: 'baby-gear',
  864: 'toys',
  1222: 'industrial-machines',
  1223: 'industrial-machines',
  1302: 'construction-services',
  1303: 'repair-services',
}

interface CategoryKeywordRule {
  pattern: RegExp
  slug: string
}

/** Conservative keyword fallback for closely related long-tail children. */
const CATEGORY_KEYWORD_RULES: CategoryKeywordRule[] = [
  { pattern: /автомобил|\bcars?\b/, slug: 'cars' },
  { pattern: /мотоцикл|motorcycle/, slug: 'motorcycles' },
  { pattern: /авто ?делови|auto ?parts?/, slug: 'auto-parts' },
  { pattern: /станови|апартман|apartments?/, slug: 'apartments' },
  { pattern: /куќ[аи]|вили|houses?|villas?/, slug: 'houses' },
  { pattern: /лаптоп|laptop/, slug: 'laptops' },
  { pattern: /телевизор|\btvs?\b/, slug: 'tvs' },
  { pattern: /велосипед|bicycles?|\bbikes?\b/, slug: 'bicycles' },
  { pattern: /миленик|животни|\bpets?\b|animals?/, slug: 'pets' },
  { pattern: /земјиште|плац|парцел|\bland\b/, slug: 'land' },
]

export function categoryIllustrationUrl(slug: string): string {
  return `/illustrations/categories/${slug}.svg`
}

export function getCategoryIllustrationSlug(
  categoryId: number | null | undefined,
  title?: string | null,
): string | null {
  if (categoryId != null) {
    const byId = CATEGORY_ILLUSTRATIONS[categoryId]
    if (byId) return byId
  }
  const haystack = (title ?? '').toLowerCase()
  if (!haystack) return null
  return CATEGORY_KEYWORD_RULES.find((rule) => rule.pattern.test(haystack))?.slug ?? null
}
