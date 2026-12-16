import { SubjectVisual } from '#/components/SubjectVisual'
import { cn } from '#/lib/cn'
import type { FilterControl } from '#/lib/filters'
import type { SubjectIconSlug } from '#/lib/subject-icons'

export type FilterIconTone = 'neutral' | 'cobalt' | 'butter' | 'mint' | 'peach' | 'lilac' | 'sky'

export interface FilterIconSubject {
  label: string
  labelEn?: string
  kind?: FilterControl['kind'] | 'core'
  key?: string
}

const TONE_CLASS: Record<FilterIconTone, string> = {
  neutral: 'border-ink/10 bg-canvas text-ink',
  cobalt: 'border-cobalt/15 bg-skyblock/55 text-ink',
  butter: 'border-ink/10 bg-butter/45 text-ink',
  mint: 'border-ink/10 bg-mintblock/60 text-ink',
  peach: 'border-ink/10 bg-peachblock/55 text-ink',
  lilac: 'border-ink/10 bg-lilacblock/55 text-ink',
  sky: 'border-ink/10 bg-skyblock/45 text-ink',
}

interface FilterIconRule {
  pattern: RegExp
  slug: SubjectIconSlug
  tone: FilterIconTone
}

/** Specific control keys whose generic labels need a clearer glyph. */
const KEY_RULES: Record<string, { slug: SubjectIconSlug; tone: FilterIconTone }> = {
  f185: { slug: 'screen', tone: 'sky' },
}

const RULES: FilterIconRule[] = [
  {
    pattern: /бренд|марка|производител|manufacturer|\bbrand\b|\bmake\b/,
    slug: 'brand',
    tone: 'cobalt',
  },
  { pattern: /хард диск|hard ?drive|\bssd\b|\bhdd\b/, slug: 'hard-drive', tone: 'neutral' },
  { pattern: /мемориј|\bram\b|memory|storage|складиш/, slug: 'memory', tone: 'lilac' },
  { pattern: /процесор|processor|\bcpu\b/, slug: 'cpu', tone: 'cobalt' },
  { pattern: /резолуциј|resolution|мегапиксел|megapixel/, slug: 'resolution', tone: 'sky' },
  {
    pattern: /големина на екран|екран|\bscreen\b|display|дисплеј/,
    slug: 'screen',
    tone: 'sky',
  },
  { pattern: /модел|\bmodel\b/, slug: 'model', tone: 'cobalt' },
  { pattern: /годин|\byear\b/, slug: 'year', tone: 'cobalt' },
  { pattern: /километр|поминат|mileage|\bkm\b|км/, slug: 'mileage', tone: 'cobalt' },
  {
    pattern: /моќност|снага|сила на мотор|power|\bkw\b|(?:^|\s)кв(?:\s|$)|horse|коњск/,
    slug: 'power',
    tone: 'butter',
  },
  { pattern: /гориво|fuel/, slug: 'fuel', tone: 'peach' },
  { pattern: /менувач|transmission|gearbox/, slug: 'transmission', tone: 'cobalt' },
  { pattern: /боја|color|colour/, slug: 'color', tone: 'sky' },
  { pattern: /емисиј|emission|еколошк|euro|еуро/, slug: 'emissions', tone: 'mint' },
  { pattern: /регистрац|registration/, slug: 'registration', tone: 'neutral' },
  { pattern: /каросериј|\bbody\b/, slug: 'body', tone: 'cobalt' },
  {
    pattern: /површин|\barea\b|m²|m2|квадрат|изградена/,
    slug: 'area',
    tone: 'mint',
  },
  { pattern: /соби|rooms?|соба/, slug: 'rooms', tone: 'mint' },
  { pattern: /спрат|\bfloor\b|кат(?:\s|$)/, slug: 'floor', tone: 'lilac' },
  { pattern: /греењ|heating|парно/, slug: 'heating', tone: 'peach' },
  { pattern: /состојб|condition/, slug: 'condition', tone: 'butter' },
  {
    pattern: /опрема|furnishing|equipment|намест|мебел/,
    slug: 'furnishing',
    tone: 'lilac',
  },
  {
    pattern: /тип на (?:дом|стан|објект)|house type|apartment type/,
    slug: 'house-type',
    tone: 'sky',
  },
  { pattern: /бањ|bathroom|\bwc\b/, slug: 'bathroom', tone: 'sky' },
  { pattern: /паркинг|parking|гараж/, slug: 'parking', tone: 'neutral' },
  { pattern: /ориентаци|orientation/, slug: 'orientation', tone: 'neutral' },
  { pattern: /парцел|\bplot\b|земјиште/, slug: 'plot', tone: 'mint' },
  { pattern: /седишт|\bseats?\b/, slug: 'seats', tone: 'lilac' },
  { pattern: /гаранци|warranty/, slug: 'warranty', tone: 'mint' },
  {
    pattern: /мотор|engine|цилиндр|cylinder|волумен/,
    slug: 'engine',
    tone: 'neutral',
  },
  { pattern: /цена|\bprice\b/, slug: 'price', tone: 'butter' },
  { pattern: /возачка дозвола|driving licen[cs]e/, slug: 'license', tone: 'butter' },
  { pattern: /познавање на јазици|languages?/, slug: 'languages', tone: 'sky' },
  { pattern: /компјутерски вештини|computer skills/, slug: 'laptop', tone: 'cobalt' },
  { pattern: /образование|education/, slug: 'education', tone: 'butter' },
  {
    pattern: /(?:^|\s)пол(?:\s|$)|gender/,
    slug: 'person',
    tone: 'lilac',
  },
  { pattern: /производ|\bproduct\b/, slug: 'screen', tone: 'sky' },
  {
    pattern: /(?:^|\s)вид(?:\s|$)|вид на|(?:^|\s)тип(?:\s|$)|тип на|\btype\b|категориј|category/,
    slug: 'tag',
    tone: 'neutral',
  },
  { pattern: /големина|\bsize\b|тркало/, slug: 'area', tone: 'mint' },
  { pattern: /клуч[а-я]* збор|keyword|search|пребарај|query/, slug: 'search', tone: 'cobalt' },
  { pattern: /локација|location|град|\bcity\b/, slug: 'map-pin', tone: 'mint' },
]

/** Maps a filter control (or a core field label) to a custom subject glyph + tone. */
export function filterIconFor(subject: FilterIconSubject): {
  slug: SubjectIconSlug
  tone: FilterIconTone
} {
  if (subject.kind === 'unknown') return { slug: 'unknown', tone: 'neutral' }
  const keyRule = subject.key ? KEY_RULES[subject.key] : undefined
  if (keyRule) return keyRule
  const haystack = `${subject.label} ${subject.labelEn ?? ''} ${subject.key ?? ''}`.toLowerCase()
  const matched = RULES.find((rule) => rule.pattern.test(haystack))
  if (matched) return { slug: matched.slug, tone: matched.tone }
  if (subject.kind === 'range') return { slug: 'range', tone: 'neutral' }
  return { slug: 'unknown', tone: 'neutral' }
}

export function FilterIconChip({
  slug,
  tone = 'cobalt',
  size = 'md',
  className,
}: {
  slug: SubjectIconSlug
  tone?: FilterIconTone
  size?: 'sm' | 'md'
  className?: string
}) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        'grid shrink-0 place-items-center rounded-lg border',
        size === 'sm' ? 'size-6' : 'size-7',
        TONE_CLASS[tone],
        className,
      )}
    >
      <SubjectVisual slug={slug} size={size === 'sm' ? '2xs' : 'xs'} />
    </span>
  )
}

export function FilterIcon({
  control,
  className,
}: {
  control: FilterIconSubject
  className?: string
}) {
  const { slug } = filterIconFor(control)
  return <SubjectVisual slug={slug} size="2xs" className={cn('shrink-0', className)} />
}

export function FilterIconTile({
  control,
  size = 'md',
  className,
}: {
  control: FilterIconSubject
  size?: 'sm' | 'md'
  className?: string
}) {
  const { slug, tone } = filterIconFor(control)
  return <FilterIconChip slug={slug} tone={tone} size={size} className={className} />
}
