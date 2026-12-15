/* oxlint-disable jsx-a11y/prefer-tag-over-role -- spec popover is positioned relative to the pill row */
import {
  Building2,
  CalendarDays,
  Cog,
  Cpu,
  DoorOpen,
  Flame,
  Fuel,
  Gauge,
  HardDrive,
  Layers,
  MapPin,
  MemoryStick,
  Palette,
  Ruler,
  Smartphone,
  Sparkles,
  Tag,
  Zap,
  type LucideIcon,
} from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import { cn } from '#/lib/cn'
import type { AdSpec, Locale } from '#/lib/domain'
import {
  presentSpecs,
  type SpecIconName,
  type SpecPill,
  type SpecTone,
} from '#/lib/spec-presentation'

const ICONS: Record<SpecIconName, LucideIcon> = {
  calendar: CalendarDays,
  gauge: Gauge,
  zap: Zap,
  fuel: Fuel,
  cog: Cog,
  ruler: Ruler,
  door: DoorOpen,
  layers: Layers,
  flame: Flame,
  sparkles: Sparkles,
  palette: Palette,
  memory: MemoryStick,
  'hard-drive': HardDrive,
  cpu: Cpu,
  smartphone: Smartphone,
  tag: Tag,
  'map-pin': MapPin,
  building: Building2,
}

export const SPEC_TONE_CLASS: Record<SpecTone, string> = {
  neutral: 'border-ink/10 bg-canvas text-ink',
  cobalt: 'border-cobalt/15 bg-skyblock/55 text-ink',
  butter: 'border-ink/10 bg-butter/45 text-ink',
  mint: 'border-ink/10 bg-mintblock/60 text-ink',
  peach: 'border-ink/10 bg-peachblock/55 text-ink',
  lilac: 'border-ink/10 bg-lilacblock/55 text-ink',
  sky: 'border-ink/10 bg-skyblock/45 text-ink',
}

export function pillDisplayText(pill: SpecPill): string {
  return pill.labeled && pill.label ? `${pill.label}: ${pill.text}` : pill.text
}

export function SpecPillChip({
  pill,
  locale,
  className,
}: {
  pill: SpecPill
  locale: Locale
  className?: string
}) {
  const Icon = ICONS[pill.icon]
  const text = pillDisplayText(pill)
  return (
    <span
      title={`${pill.label}: ${pill.text}`}
      lang={pill.fallback && locale === 'en' ? 'mk' : undefined}
      className={cn(
        'inline-flex max-w-full items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-bold whitespace-nowrap',
        SPEC_TONE_CLASS[pill.tone],
        className,
      )}
    >
      {pill.swatch ? (
        <span
          aria-hidden="true"
          className="border-ink/35 size-3 shrink-0 rounded-full border"
          style={{ backgroundColor: pill.swatch }}
        />
      ) : (
        <Icon aria-hidden="true" className="text-ink/65 size-3.5 shrink-0" />
      )}
      <span className="truncate">{text}</span>
    </span>
  )
}

function AllSpecsPanel({
  pills,
  locale,
  onClose,
}: {
  pills: SpecPill[]
  locale: Locale
  onClose: () => void
}) {
  return (
    <div
      role="dialog"
      aria-label={locale === 'mk' ? 'Сите карактеристики' : 'All details'}
      className="border-ink/15 bg-surface shadow-lift absolute inset-x-0 top-full z-30 mt-2 max-h-72 overflow-auto rounded-2xl border p-4"
    >
      <div className="mb-2 flex items-center justify-between gap-2">
        <p className="text-xs font-extrabold tracking-[0.1em] uppercase">
          {locale === 'mk' ? 'Карактеристики' : 'Details'}
        </p>
        <button
          type="button"
          onClick={onClose}
          className="text-muted hover:text-ink text-xs font-bold underline underline-offset-2"
        >
          {locale === 'mk' ? 'Затвори' : 'Close'}
        </button>
      </div>
      <dl className="grid grid-cols-1 gap-x-5 gap-y-2 sm:grid-cols-2">
        {pills.map((pill) => (
          <div key={pill.key} className="flex min-w-0 items-start gap-2">
            <SpecPillIcon pill={pill} />
            <div className="min-w-0">
              <dt
                lang={pill.fallback && locale === 'en' ? 'mk' : undefined}
                className="text-muted text-[11px] font-semibold"
              >
                {pill.label}
              </dt>
              <dd
                lang={pill.fallback && locale === 'en' ? 'mk' : undefined}
                className="text-ink text-[13px] font-bold break-words"
              >
                {pill.text}
              </dd>
            </div>
          </div>
        ))}
      </dl>
    </div>
  )
}

function SpecPillIcon({ pill }: { pill: SpecPill }) {
  const Icon = ICONS[pill.icon]
  return (
    <span
      className={cn(
        'grid size-7 shrink-0 place-items-center rounded-lg border',
        SPEC_TONE_CLASS[pill.tone],
      )}
    >
      {pill.swatch ? (
        <span
          aria-hidden="true"
          className="border-ink/35 size-3.5 rounded-full border"
          style={{ backgroundColor: pill.swatch }}
        />
      ) : (
        <Icon aria-hidden="true" className="text-ink/70 size-3.5" />
      )}
    </span>
  )
}

export function SpecPills({
  pills,
  locale,
  max = 4,
  className,
}: {
  pills: SpecPill[]
  locale: Locale
  max?: number
  className?: string
}) {
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement | null>(null)
  const triggerRef = useRef<HTMLButtonElement | null>(null)

  useEffect(() => {
    if (!open) return
    function handlePointer(event: MouseEvent) {
      if (event.target instanceof Node && !rootRef.current?.contains(event.target)) setOpen(false)
    }
    function handleKey(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setOpen(false)
        triggerRef.current?.focus()
      }
    }
    document.addEventListener('mousedown', handlePointer)
    document.addEventListener('keydown', handleKey)
    return () => {
      document.removeEventListener('mousedown', handlePointer)
      document.removeEventListener('keydown', handleKey)
    }
  }, [open])

  if (pills.length === 0) return null
  const visible = pills.slice(0, max)
  const hidden = pills.slice(max)

  return (
    <div ref={rootRef} className={cn('relative min-h-[30px] min-w-0', className)}>
      <div className="flex flex-wrap items-center gap-1.5 md:flex-nowrap md:overflow-visible">
        {visible.map((pill) => (
          <SpecPillChip key={pill.key} pill={pill} locale={locale} />
        ))}
        {hidden.length > 0 && (
          <button
            ref={triggerRef}
            type="button"
            aria-expanded={open}
            aria-haspopup="dialog"
            onClick={() => setOpen((value) => !value)}
            className="border-ink/20 bg-surface text-ink hover:border-ink inline-flex shrink-0 items-center rounded-full border px-2.5 py-1 text-xs font-extrabold transition-colors"
          >
            +{hidden.length}
          </button>
        )}
      </div>
      {open && <AllSpecsPanel pills={pills} locale={locale} onClose={() => setOpen(false)} />}
    </div>
  )
}

/** Rich spec grid used on ad detail pages, matching the row pill presentation. */
export function SpecGrid({ specs, locale }: { specs: AdSpec[]; locale: Locale }) {
  const pills = presentSpecs(specs, locale)
  if (pills.length === 0) return null
  return (
    <dl className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2 xl:grid-cols-3">
      {pills.map((pill) => (
        <div
          key={pill.key}
          className="border-line/80 bg-canvas/55 flex min-w-0 items-start gap-3 rounded-xl border px-4 py-3"
        >
          <SpecPillIcon pill={pill} />
          <div className="min-w-0 flex-1">
            <dt
              lang={pill.fallback && locale === 'en' ? 'mk' : undefined}
              className="text-muted text-[11px] font-bold tracking-wide uppercase"
            >
              {pill.label}
            </dt>
            <dd
              lang={pill.fallback && locale === 'en' ? 'mk' : undefined}
              className="text-ink mt-0.5 text-sm font-bold break-words"
            >
              {pill.text}
            </dd>
          </div>
        </div>
      ))}
    </dl>
  )
}
