export type CategoryTone = 'butter' | 'sky' | 'mint' | 'peach' | 'lilac'

export type CategoryIconName =
  | 'car'
  | 'building'
  | 'smartphone'
  | 'laptop'
  | 'sofa'
  | 'shirt'
  | 'camera'
  | 'dumbbell'
  | 'briefcase'
  | 'wrench'
  | 'factory'
  | 'watch'
  | 'paw'
  | 'cooking-pot'
  | 'shapes'

export interface CuratedCategory {
  id: number
  slug: string
  mk: string
  en: string
  icon: CategoryIconName
  tone: CategoryTone
  featured: boolean
}

/**
 * Curated top-level categories. Titles mirror the upstream category names but
 * slugs and toned poster tiles are ours; all other categories still work via IDs.
 */
export const CURATED_CATEGORIES: CuratedCategory[] = [
  {
    id: 1,
    slug: 'vozila',
    mk: 'Моторни возила',
    en: 'Vehicles',
    icon: 'car',
    tone: 'butter',
    featured: true,
  },
  {
    id: 157,
    slug: 'nedviznini',
    mk: 'Недвижности',
    en: 'Property',
    icon: 'building',
    tone: 'sky',
    featured: true,
  },
  {
    id: 558,
    slug: 'telefoni',
    mk: 'Мобилни телефони',
    en: 'Phones',
    icon: 'smartphone',
    tone: 'mint',
    featured: true,
  },
  {
    id: 580,
    slug: 'kompjuteri',
    mk: 'Компјутери',
    en: 'Computers',
    icon: 'laptop',
    tone: 'peach',
    featured: true,
  },
  {
    id: 189,
    slug: 'dom',
    mk: 'Дом и градина',
    en: 'Home & Garden',
    icon: 'sofa',
    tone: 'lilac',
    featured: true,
  },
  {
    id: 396,
    slug: 'moda',
    mk: 'Мода и облека',
    en: 'Fashion',
    icon: 'shirt',
    tone: 'butter',
    featured: true,
  },
  {
    id: 637,
    slug: 'multimedia',
    mk: 'ТВ, фото и видео',
    en: 'TV & Photo',
    icon: 'camera',
    tone: 'sky',
    featured: true,
  },
  {
    id: 1063,
    slug: 'sport',
    mk: 'Спорт и рекреација',
    en: 'Sports',
    icon: 'dumbbell',
    tone: 'mint',
    featured: true,
  },
  {
    id: 1256,
    slug: 'vrabotuvanje',
    mk: 'Вработување',
    en: 'Jobs',
    icon: 'briefcase',
    tone: 'peach',
    featured: true,
  },
  {
    id: 1255,
    slug: 'uslugi',
    mk: 'Услуги и сервиси',
    en: 'Services',
    icon: 'wrench',
    tone: 'lilac',
    featured: true,
  },
  {
    id: 1207,
    slug: 'biznis',
    mk: 'Бизнис и алати',
    en: 'Business & Tools',
    icon: 'factory',
    tone: 'butter',
    featured: true,
  },
  {
    id: 776,
    slug: 'nakit',
    mk: 'Часовници и накит',
    en: 'Watches & Jewelry',
    icon: 'watch',
    tone: 'sky',
    featured: true,
  },
  {
    id: 1032,
    slug: 'hobi',
    mk: 'Хоби и животни',
    en: 'Hobbies & Pets',
    icon: 'paw',
    tone: 'mint',
    featured: false,
  },
  {
    id: 1235,
    slug: 'hrana',
    mk: 'Храна и готвење',
    en: 'Food & Cooking',
    icon: 'cooking-pot',
    tone: 'peach',
    featured: false,
  },
  {
    id: 1260,
    slug: 'ostanato',
    mk: 'Останато',
    en: 'Other',
    icon: 'shapes',
    tone: 'lilac',
    featured: false,
  },
]

const BY_ID = new Map(CURATED_CATEGORIES.map((category) => [category.id, category]))
const BY_SLUG = new Map(CURATED_CATEGORIES.map((category) => [category.slug, category]))

export function getCuratedCategory(id: number | null | undefined): CuratedCategory | null {
  if (id == null) return null
  return BY_ID.get(id) ?? null
}

export function getCuratedCategoryBySlug(slug: string): CuratedCategory | null {
  return BY_SLUG.get(slug) ?? null
}

export function curatedCategoryTitle(category: CuratedCategory, locale: 'mk' | 'en'): string {
  return locale === 'mk' ? category.mk : category.en
}

export const TONE_CLASS: Record<CategoryTone, { bg: string; soft: string; ring: string }> = {
  butter: { bg: 'bg-butter', soft: 'bg-butter/35', ring: 'ring-butter/60' },
  sky: { bg: 'bg-skyblock', soft: 'bg-skyblock/45', ring: 'ring-skyblock/60' },
  mint: { bg: 'bg-mintblock', soft: 'bg-mintblock/45', ring: 'ring-mintblock/60' },
  peach: { bg: 'bg-peachblock', soft: 'bg-peachblock/45', ring: 'ring-peachblock/60' },
  lilac: { bg: 'bg-lilacblock', soft: 'bg-lilacblock/45', ring: 'ring-lilacblock/60' },
}
