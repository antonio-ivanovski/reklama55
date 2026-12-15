import {
  ArrowDownUp,
  Armchair,
  Badge,
  Banknote,
  Bath,
  CalendarDays,
  Car,
  CarFront,
  Cog,
  Compass,
  Cpu,
  DoorOpen,
  FileBadge,
  Flame,
  Fuel,
  Gauge,
  HardDrive,
  House,
  LandPlot,
  Layers,
  Leaf,
  MemoryStick,
  Palette,
  Ruler,
  ShieldCheck,
  SlidersHorizontal,
  Smartphone,
  Sofa,
  Sparkles,
  SquareParking,
  Zap,
  type LucideIcon,
} from 'lucide-react'

import { cn } from '#/lib/cn'
import type { FilterControl } from '#/lib/filters'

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
  icon: LucideIcon
  tone: FilterIconTone
}

const RULES: FilterIconRule[] = [
  { pattern: /бренд|марка|\bbrand\b|\bmake\b/, icon: Badge, tone: 'cobalt' },
  { pattern: /модел|\bmodel\b/, icon: Car, tone: 'cobalt' },
  { pattern: /годин|\byear\b/, icon: CalendarDays, tone: 'cobalt' },
  { pattern: /километр|поминат|mileage|\bkm\b|км/, icon: Gauge, tone: 'cobalt' },
  {
    pattern: /моќност|снага|сила на мотор|power|\bkw\b|\bкв\b|horse|коњск/,
    icon: Zap,
    tone: 'butter',
  },
  { pattern: /гориво|fuel/, icon: Fuel, tone: 'peach' },
  { pattern: /менувач|transmission|gearbox/, icon: Cog, tone: 'cobalt' },
  { pattern: /боја|color|colour/, icon: Palette, tone: 'sky' },
  { pattern: /емисиј|emission|еколошк|euro|еуро/, icon: Leaf, tone: 'mint' },
  { pattern: /регистрац|registration/, icon: FileBadge, tone: 'neutral' },
  { pattern: /каросериј|\bbody\b/, icon: CarFront, tone: 'cobalt' },
  { pattern: /површин|\barea\b|m²|m2|квадрат|изградена/, icon: Ruler, tone: 'mint' },
  { pattern: /соби|rooms?|соба/, icon: DoorOpen, tone: 'mint' },
  { pattern: /спрат|\bfloor\b|\bкат\b/, icon: Layers, tone: 'lilac' },
  { pattern: /греењ|heating|парно/, icon: Flame, tone: 'peach' },
  { pattern: /состојб|condition/, icon: Sparkles, tone: 'butter' },
  {
    pattern: /опрема|furnishing|equipment|намест|мебел/,
    icon: Sofa,
    tone: 'lilac',
  },
  { pattern: /тип на (?:дом|стан|објект)|house type|apartment type/, icon: House, tone: 'sky' },
  { pattern: /хард диск|hard ?drive|\bssd\b/, icon: HardDrive, tone: 'neutral' },
  {
    pattern: /меморија|\bram\b|memory|storage|складиш/,
    icon: MemoryStick,
    tone: 'lilac',
  },
  { pattern: /процесор|processor|\bcpu\b/, icon: Cpu, tone: 'cobalt' },
  { pattern: /екран|\bscreen\b|display|дисплеј/, icon: Smartphone, tone: 'sky' },
  { pattern: /бањ|bathroom|\bwc\b/, icon: Bath, tone: 'sky' },
  { pattern: /паркинг|parking|гараж/, icon: SquareParking, tone: 'neutral' },
  { pattern: /ориентаци|orientation/, icon: Compass, tone: 'neutral' },
  { pattern: /парцел|\bplot\b|земјиште/, icon: LandPlot, tone: 'mint' },
  { pattern: /седишт|\bseats?\b/, icon: Armchair, tone: 'lilac' },
  { pattern: /гаранци|warranty/, icon: ShieldCheck, tone: 'mint' },
  {
    pattern: /мотор|engine|цилиндр|cylinder|волумен/,
    icon: Cog,
    tone: 'neutral',
  },
  { pattern: /цена|\bprice\b/, icon: Banknote, tone: 'butter' },
]

/** Maps a filter control (or a core field label) to a fitting Lucide icon + tone. */
export function filterIconFor(subject: FilterIconSubject): {
  icon: LucideIcon
  tone: FilterIconTone
} {
  if (subject.kind === 'unknown') return { icon: SlidersHorizontal, tone: 'neutral' }
  const haystack = `${subject.label} ${subject.labelEn ?? ''} ${subject.key ?? ''}`.toLowerCase()
  const matched = RULES.find((rule) => rule.pattern.test(haystack))
  if (matched) return { icon: matched.icon, tone: matched.tone }
  if (subject.kind === 'range') return { icon: ArrowDownUp, tone: 'neutral' }
  return { icon: SlidersHorizontal, tone: 'neutral' }
}

export function FilterIconChip({
  icon: Icon,
  tone = 'cobalt',
  size = 'md',
  className,
}: {
  icon: LucideIcon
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
      <Icon strokeWidth={1.75} className={size === 'sm' ? 'size-3.5' : 'size-4'} />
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
  const { icon: Icon } = filterIconFor(control)
  return <Icon aria-hidden="true" strokeWidth={1.75} className={className} />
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
  const { icon, tone } = filterIconFor(control)
  return <FilterIconChip icon={icon} tone={tone} size={size} className={className} />
}
