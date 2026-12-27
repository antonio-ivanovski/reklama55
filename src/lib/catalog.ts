export type CategoryTone = 'butter' | 'sky' | 'mint' | 'peach' | 'lilac'

export const BROWSE_CATEGORY_SLUGS = {
  24: 'avtomobili',
  158: 'kuki-vili',
  159: 'stanovi',
  559: 'mobilni-telefoni',
  581: 'desktop-kompjuteri',
  582: 'laptopi',
  63: 'gumi',
} as const

export function browseCategorySlug(id: number): string | undefined {
  const slugs: Readonly<Partial<Record<number, string>>> = BROWSE_CATEGORY_SLUGS
  return slugs[id]
}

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
  | 'bike'
  | 'truck'
  | 'bus'
  | 'tractor'
  | 'trailer'
  | 'cog'
  | 'tyre'
  | 'house'
  | 'land'
  | 'parking'
  | 'door'
  | 'bed'
  | 'store'
  | 'tablet'
  | 'cpu'
  | 'hard-drive'
  | 'memory'
  | 'tv'
  | 'washing-machine'
  | 'refrigerator'
  | 'armchair'
  | 'lamp'
  | 'trees'
  | 'flower'
  | 'footprints'
  | 'gem'
  | 'hammer'
  | 'drill'
  | 'utensils'
  | 'baby'
  | 'book'
  | 'music'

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

interface CategoryKeywordRule {
  pattern: RegExp
  icon: CategoryIconName
}

/**
 * Ordered keyword fallback for the long tail of upstream categories (MK titles
 * plus common Latin/English terms). First match wins; specific branches come
 * before broader parent terms.
 */
const CATEGORY_KEYWORD_RULES: CategoryKeywordRule[] = [
  // Vehicles
  {
    pattern: /мотоцикл|мотопед|скутер|мото опрема|motorcycle|motorbike|scooter|moped/,
    icon: 'bike',
  },
  { pattern: /приколк|полуприколк|trailer|caravan/, icon: 'trailer' },
  { pattern: /трактор|земјодел|tractor|agricultur|farm/, icon: 'tractor' },
  { pattern: /автобус|\bbus\b/, icon: 'bus' },
  { pattern: /камион|товарн|truck|lorry/, icon: 'truck' },
  { pattern: /гуми|гума|tyre|tire|wheel/, icon: 'tyre' },
  {
    pattern:
      /авто ?делови|резервни делови|делови за (?:возил|автомобил)|опрема за возил|auto ?part|spare ?part|car ?part/,
    icon: 'cog',
  },
  { pattern: /автомобил|возило|\bcar\b|vehicle/, icon: 'car' },
  // Property
  { pattern: /земјиште|парцела|плац|\bland\b|plot/, icon: 'land' },
  { pattern: /гараж|паркинг|garage|parking/, icon: 'parking' },
  { pattern: /куќа|куќи|вила|house|villa/, icon: 'house' },
  {
    pattern: /канцелари|деловен простор|деловни простории|локал|дуќан|office|shop|commercial/,
    icon: 'store',
  },
  { pattern: /соба|соби|\broom\b/, icon: 'door' },
  {
    pattern: /стан|станови|зграда|apartment|flat|building|недвижнин|property/,
    icon: 'building',
  },
  // Electronics
  { pattern: /таблет|tablet|ipad/, icon: 'tablet' },
  { pattern: /телефон|phone|iphone|samsung|smartphone/, icon: 'smartphone' },
  { pattern: /хард диск|\bssd\b|hard ?drive/, icon: 'hard-drive' },
  { pattern: /меморија|\bram\b|memory/, icon: 'memory' },
  {
    pattern: /процесор|графичк|матичн|компонент|processor|graphic|component/,
    icon: 'cpu',
  },
  { pattern: /лаптоп|компјутер|laptop|computer|\bpc\b|macbook/, icon: 'laptop' },
  { pattern: /телевизор|\btv\b|television/, icon: 'tv' },
  { pattern: /фото|камера|фотоапарат|camera|photo/, icon: 'camera' },
  { pattern: /машина за перење|перил|washing/, icon: 'washing-machine' },
  { pattern: /фрижидер|ладилник|fridge|refrigerator/, icon: 'refrigerator' },
  { pattern: /бела техника|апарат|апарати|appliance/, icon: 'washing-machine' },
  // Home & garden
  { pattern: /софа|тросед|фотел|armchair/, icon: 'armchair' },
  { pattern: /мебел|furniture/, icon: 'sofa' },
  { pattern: /ламба|светил|осветлување|lamp|lighting/, icon: 'lamp' },
  { pattern: /градина|растени|цвеќе|садниц|garden|plant|flower/, icon: 'flower' },
  { pattern: /дрв|сад\b|tree|landscap/, icon: 'trees' },
  // Fashion
  { pattern: /обувк|чевли|патик|shoe|footwear/, icon: 'footprints' },
  { pattern: /накит|прстен|ѓердан|jewel|\bring\b/, icon: 'gem' },
  { pattern: /часовник|watch/, icon: 'watch' },
  { pattern: /облека|мода|гардероб|shirt|cloth|fashion|apparel/, icon: 'shirt' },
  // Sport
  { pattern: /велосипед|bicycle|\bbike\b|cycling/, icon: 'bike' },
  { pattern: /спорт|фитнес|теретана|sport|fitness|gym/, icon: 'dumbbell' },
  // Jobs, services & business
  { pattern: /вработување|работа|\bjob\b|employment/, icon: 'briefcase' },
  { pattern: /услуг|сервис|service/, icon: 'wrench' },
  { pattern: /градеж|construction|building ?work/, icon: 'hammer' },
  { pattern: /алат|\btool\b/, icon: 'drill' },
  { pattern: /бизнис|business/, icon: 'factory' },
  // Food
  { pattern: /храна|готвење|кујн|food|cook|kitchen/, icon: 'cooking-pot' },
  { pattern: /пијал|drink|beverage/, icon: 'utensils' },
  // Pets, kids, books & music
  { pattern: /животн|миленик|\bpet\b|animal/, icon: 'paw' },
  { pattern: /бебе|деца|детск|играчк|baby|\bkid\b|toy/, icon: 'baby' },
  { pattern: /музик|гитар|инструмент|music|guitar|instrument/, icon: 'music' },
  { pattern: /книг|\bbook\b/, icon: 'book' },
  { pattern: /останато|разно|\bother\b|\bmisc\b/, icon: 'shapes' },
]

const CATEGORY_TONE_CYCLE: CategoryTone[] = ['butter', 'sky', 'mint', 'peach', 'lilac']

/**
 * Resolves deterministic tone metadata (plus the legacy icon-name field) for any
 * category, curated or long-tail. Visual rendering always goes through
 * `CategoryVisual` / `getCategoryIllustrationSlug`; tones drive tinted tiles.
 * Non-curated tones cycle deterministically by id so tiles stay varied but stable.
 */
export function categoryIconFor(
  id: number | null | undefined,
  title?: string | null,
): { icon: CategoryIconName; tone: CategoryTone } {
  const curated = getCuratedCategory(id)
  if (curated) return { icon: curated.icon, tone: curated.tone }
  const haystack = (title ?? '').toLowerCase()
  const matched = haystack
    ? CATEGORY_KEYWORD_RULES.find((rule) => rule.pattern.test(haystack))
    : undefined
  const safeId = typeof id === 'number' && Number.isFinite(id) ? Math.abs(Math.trunc(id)) : 0
  const tone = CATEGORY_TONE_CYCLE[safeId % CATEGORY_TONE_CYCLE.length] ?? 'lilac'
  return { icon: matched?.icon ?? 'shapes', tone }
}

export const TONE_CLASS: Record<CategoryTone, { bg: string; soft: string; ring: string }> = {
  butter: { bg: 'bg-butter', soft: 'bg-butter/15', ring: 'ring-butter/60' },
  sky: { bg: 'bg-skyblock', soft: 'bg-skyblock/15', ring: 'ring-skyblock/60' },
  mint: { bg: 'bg-mintblock', soft: 'bg-mintblock/15', ring: 'ring-mintblock/60' },
  peach: { bg: 'bg-peachblock', soft: 'bg-peachblock/15', ring: 'ring-peachblock/60' },
  lilac: { bg: 'bg-lilacblock', soft: 'bg-lilacblock/15', ring: 'ring-lilacblock/60' },
}
