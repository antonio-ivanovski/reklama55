/* oxlint-disable jsx-a11y/prefer-tag-over-role -- spec popover is positioned relative to the tile row */
import { useEffect, useRef, useState, type ReactNode } from 'react'

import { BrandLogo } from '#/components/BrandLogo'
import { bodyTypeIllustrationUrl } from '#/components/CategoryVisual'
import { SubjectVisual } from '#/components/SubjectVisual'
import { cn } from '#/lib/cn'
import type { AdSpec, Locale } from '#/lib/domain'
import { presentSpecs, type SpecTone } from '#/lib/spec-presentation'
import {
  buildSpecTokens,
  identityRepeatsTitle,
  type SpecFrame,
  type SpecIdentity,
  type SpecToken,
  type SpecVisual,
} from '#/lib/spec-visuals'

export const SPEC_TONE_CLASS: Record<SpecTone, string> = {
  neutral: 'border-ink/10 bg-canvas text-ink',
  cobalt: 'border-cobalt/15 bg-skyblock/55 text-ink',
  butter: 'border-ink/10 bg-butter/45 text-ink',
  mint: 'border-ink/10 bg-mintblock/60 text-ink',
  peach: 'border-ink/10 bg-peachblock/55 text-ink',
  lilac: 'border-ink/10 bg-lilacblock/55 text-ink',
  sky: 'border-ink/10 bg-skyblock/45 text-ink',
}

const FRAME_CLASS: Record<SpecFrame, string> = {
  plain: '',
  year: 'w-fit rounded-md border border-ink/15 bg-butter/40 px-1.5 py-0.5',
  odometer:
    'w-fit rounded-md border border-ink/10 bg-canvas px-1.5 py-0.5 font-mono tabular-nums tracking-tight',
  storage: 'w-fit rounded-md border border-ink/10 bg-canvas px-1.5 py-0.5 font-mono tabular-nums',
  diagonal: 'w-fit rounded-md border border-ink/10 bg-canvas px-1.5 py-0.5 tabular-nums',
  size: 'w-fit rounded-md border border-ink/20 bg-lilacblock/40 px-1.5 py-0.5 font-extrabold',
  registration: 'w-fit rounded-md border border-ink/15 bg-canvas px-1.5 py-0.5 tabular-nums',
  stamp:
    'w-fit rounded-md border border-ink/20 bg-butter/35 px-1.5 py-0.5 font-extrabold uppercase tracking-[0.04em]',
}

export type SpecTileVariant = 'row' | 'compact' | 'passport' | 'large'

function FloorStackVisual({ level, compact = false }: { level: number; compact?: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        'flex flex-col-reverse justify-between',
        compact ? 'h-3.5 w-3 gap-px' : 'h-6 w-4 gap-[2px]',
      )}
    >
      {[0, 1, 2, 3, 4].map((index) => (
        <span
          key={index}
          className={cn(
            'block w-full rounded-full border',
            compact ? 'h-[2px]' : 'h-[3px]',
            index === level ? 'border-ink bg-ink' : 'border-ink/25 bg-surface/85',
          )}
        />
      ))}
    </span>
  )
}

function TallyVisual({
  count,
  max,
  shape,
  compact = false,
}: {
  count: number
  max: number
  shape: 'block' | 'dot'
  compact?: boolean
}) {
  const filled = Math.max(1, Math.min(count, max))
  return (
    <span
      aria-hidden="true"
      className={cn(
        'flex content-center items-center justify-center',
        shape === 'dot'
          ? compact
            ? 'w-3.5 flex-wrap gap-[2px]'
            : 'w-5 flex-wrap gap-[3px]'
          : compact
            ? 'w-3.5 flex-wrap gap-[2px]'
            : 'w-4 flex-wrap gap-[2px]',
      )}
    >
      {Array.from({ length: filled }, (_, index) => (
        <span
          key={index}
          className={cn(
            'border-ink bg-ink block border',
            compact
              ? shape === 'dot'
                ? 'size-[4px] rounded-full'
                : 'size-[5px] rounded-[1px]'
              : shape === 'dot'
                ? 'size-[6px] rounded-full'
                : 'size-[7px] rounded-[2px]',
          )}
        />
      ))}
    </span>
  )
}

/** Renders the value portrait that belongs to a spec token. */
export function SpecVisualSlot({
  visual,
  size = 'sm',
}: {
  visual: SpecVisual
  size?: 'inline' | 'sm' | 'md'
}) {
  switch (visual.kind) {
    case 'brand':
      return (
        <BrandLogo
          name={visual.logoName}
          size="sm"
          className={cn('text-ink', size === 'inline' && 'size-3.5', size === 'md' && 'size-6')}
        />
      )
    case 'glyph':
      return (
        <SubjectVisual
          slug={visual.slug}
          size="sm"
          className={cn(size === 'inline' && 'size-3.5', size === 'md' && 'size-7')}
        />
      )
    case 'body':
      return (
        <img
          src={bodyTypeIllustrationUrl(visual.variant)}
          alt=""
          aria-hidden="true"
          loading="lazy"
          decoding="async"
          draggable={false}
          className={cn(
            'h-auto object-contain select-none',
            size === 'inline' && 'w-5',
            size === 'sm' && 'w-6',
            size === 'md' && 'w-8',
          )}
        />
      )
    case 'swatch':
      return (
        <span
          aria-hidden="true"
          data-spec-swatch={visual.hex}
          className={cn(
            'border-ink/35 block rounded-full border',
            size === 'inline' && 'size-3',
            size === 'sm' && 'size-4',
            size === 'md' && 'size-6',
          )}
          style={{ backgroundColor: visual.hex }}
        />
      )
    case 'floor':
      return <FloorStackVisual level={visual.level} compact={size === 'inline'} />
    case 'tally':
      return (
        <TallyVisual
          count={visual.count}
          max={visual.max}
          shape={visual.shape}
          compact={size === 'inline'}
        />
      )
  }
}

interface TileStyle {
  root: string
  slot: string
  label: string
  value: string
}

const TILE_STYLE: Record<SpecTileVariant, TileStyle> = {
  row: {
    root: 'min-h-[44px] gap-2 rounded-xl px-2.5 py-1.5',
    slot: 'size-8 rounded-lg',
    label: 'text-[9.5px]',
    value: 'text-[12.5px]',
  },
  compact: {
    root: 'min-h-[40px] gap-1.5 rounded-lg px-2 py-1.5',
    slot: 'size-7 rounded-md',
    label: 'text-[8.5px] tracking-[0.06em]',
    value: 'text-[11.5px]',
  },
  passport: {
    root: 'w-full gap-2 rounded-xl px-2.5 py-2',
    slot: 'size-8 rounded-lg',
    label: 'text-[9.5px]',
    value: 'text-[12.5px]',
  },
  large: {
    root: 'w-full min-h-[64px] gap-3 rounded-2xl px-3.5 py-3',
    slot: 'size-10 rounded-xl',
    label: 'text-[10.5px]',
    value: 'text-sm',
  },
}

/** One value-aware spec tile: visual portrait, micro-label and strong value. */
export function SpecTile({
  token,
  locale,
  variant = 'row',
}: {
  token: SpecToken
  locale: Locale
  variant?: SpecTileVariant
}) {
  const style = TILE_STYLE[variant]
  return (
    <span
      title={`${token.label}: ${token.text}`}
      lang={token.fallback && locale === 'en' ? 'mk' : undefined}
      data-spec-tile={variant}
      className={cn(
        'border-ink/10 bg-surface inline-flex min-w-0 items-center border text-left',
        style.root,
      )}
    >
      <span
        className={cn(
          'grid shrink-0 place-items-center border',
          style.slot,
          SPEC_TONE_CLASS[token.tone],
        )}
      >
        <SpecVisualSlot visual={token.visual} size={variant === 'large' ? 'md' : 'sm'} />
      </span>
      <span className="flex min-w-0 flex-col">
        <span
          className={cn(
            'text-muted truncate leading-none font-bold tracking-[0.08em] uppercase',
            style.label,
          )}
        >
          {token.label}
        </span>
        <span
          className={cn(
            'text-ink mt-1 leading-tight font-bold break-words tabular-nums',
            style.value,
            FRAME_CLASS[token.frame],
          )}
        >
          {token.text}
        </span>
      </span>
    </span>
  )
}

/** Identity line: brand logo or subject glyph plus consolidated identity. */
export function SpecIdentityLine({
  identity,
  className,
  compact = false,
}: {
  identity: SpecIdentity | null
  className?: string
  compact?: boolean
}) {
  if (!identity) return null
  return (
    <div className={cn('flex min-w-0 items-center gap-2', className)}>
      <span
        aria-hidden="true"
        className={cn(
          'border-ink/10 bg-canvas text-ink grid shrink-0 place-items-center border',
          compact ? 'size-6 rounded-md' : 'size-7 rounded-lg',
        )}
      >
        {identity.kind === 'brand' ? (
          <BrandLogo name={identity.logoName} size="sm" className={compact ? 'size-4' : 'size-5'} />
        ) : (
          <SubjectVisual slug={identity.slug} size="sm" className={compact ? 'size-4' : 'size-5'} />
        )}
      </span>
      <span
        className={cn(
          'text-ink line-clamp-2 min-w-0 leading-snug font-extrabold break-words',
          compact ? 'text-[13px]' : 'text-[14.5px]',
        )}
      >
        {identity.text}
      </span>
    </div>
  )
}

/**
 * Compact single-line metadata row for listing rows and grid cards: identity
 * visual (brand logo or subject glyph) plus tiny inline value visuals. No
 * boxes, slots, borders or uppercase micro-labels; the full visual tiles stay
 * on the ad detail grid and inside the +N passport.
 */
export function SpecLine({
  identity,
  tokens,
  locale,
  title,
  max,
  singleLine = false,
  className,
}: {
  identity: SpecIdentity | null
  tokens: SpecToken[]
  locale: Locale
  /** Listing title, used to skip repeating an identity already stated there. */
  title?: string | null
  max?: number
  /** Keeps grid cards to one stable line height instead of wrapping tokens. */
  singleLine?: boolean
  className?: string
}) {
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement | null>(null)
  const triggerRef = useRef<HTMLButtonElement | null>(null)

  useEffect(() => {
    if (!open) return undefined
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

  const hideIdentityText = identityRepeatsTitle(identity, title ?? '')
  const showIdentityText = Boolean(identity && !hideIdentityText)
  const showLeadingVisual = Boolean(identity)
  const hasAnything = showLeadingVisual || tokens.length > 0
  if (!hasAnything) return null
  const visible = max ? tokens.slice(0, max) : tokens
  const hidden = max ? tokens.slice(max) : []
  const mk = locale === 'mk'
  const nowrap = singleLine

  const pieces: Array<{ key: string; node: ReactNode }> = []
  if (identity && showIdentityText) {
    pieces.push({
      key: 'identity',
      node: (
        <span className="inline-flex min-w-0 items-center gap-1.5">
          {identity.kind === 'brand' ? (
            <BrandLogo name={identity.logoName} size="sm" className="text-ink size-3.5" />
          ) : (
            <SubjectVisual slug={identity.slug} size="sm" className="size-3.5" />
          )}
          <span
            className={cn(
              'text-ink/85 min-w-0 leading-snug font-bold',
              nowrap ? 'truncate whitespace-nowrap' : 'break-words',
            )}
          >
            {identity.text}
          </span>
        </span>
      ),
    })
  } else if (identity) {
    pieces.push({
      key: 'identity-visual',
      node: (
        <span
          className="text-ink inline-flex shrink-0 items-center"
          title={identity.text}
          aria-label={identity.text}
          role="img"
        >
          {identity.kind === 'brand' ? (
            <BrandLogo name={identity.logoName} size="sm" className="size-4" />
          ) : (
            <SubjectVisual slug={identity.slug} size="sm" className="size-4" />
          )}
        </span>
      ),
    })
  }
  for (const token of visible) {
    pieces.push({
      key: token.key,
      node: (
        <span
          title={`${token.label}: ${token.text}`}
          lang={token.fallback && locale === 'en' ? 'mk' : undefined}
          className="inline-flex min-w-0 items-center gap-1.5"
        >
          <span aria-hidden="true" className="inline-flex shrink-0 items-center">
            <SpecVisualSlot visual={token.visual} size="inline" />
          </span>
          <span
            className={cn(
              'min-w-0 leading-snug',
              nowrap ? 'truncate whitespace-nowrap' : 'break-words',
            )}
          >
            <span className="sr-only">{token.label}: </span>
            {token.text}
          </span>
        </span>
      ),
    })
  }

  return (
    <div ref={rootRef} className={cn('relative min-w-0', className)}>
      <div
        data-spec-line
        data-single-line={nowrap ? 'true' : undefined}
        className={cn(
          'text-ink/85 flex min-w-0 items-center gap-x-2 text-[12.5px] leading-snug font-semibold',
          nowrap ? 'min-h-6 flex-nowrap overflow-hidden' : 'flex-wrap gap-y-1',
        )}
      >
        {pieces.map((piece, index) => (
          <span key={piece.key} className="inline-flex min-w-0 items-center gap-x-2">
            {index > 0 && (
              <span aria-hidden="true" className="text-ink/25 shrink-0 select-none">
                ·
              </span>
            )}
            {piece.node}
          </span>
        ))}
        {hidden.length > 0 && (
          <button
            ref={triggerRef}
            type="button"
            aria-expanded={open}
            aria-haspopup="dialog"
            title={
              mk
                ? `Прикажи уште ${hidden.length} карактеристики`
                : `Show ${hidden.length} more details`
            }
            onClick={() => setOpen((value) => !value)}
            className="text-muted hover:text-ink inline-flex h-6 shrink-0 items-center rounded px-1 text-[12px] font-bold underline decoration-dotted underline-offset-2 transition-colors focus-visible:outline-offset-2"
          >
            +{hidden.length}
          </button>
        )}
      </div>
      {open && <SpecPassport tokens={tokens} locale={locale} onClose={() => setOpen(false)} />}
    </div>
  )
}

function SpecPassport({
  tokens,
  locale,
  onClose,
}: {
  tokens: SpecToken[]
  locale: Locale
  onClose: () => void
}) {
  return (
    <div
      role="dialog"
      aria-label={locale === 'mk' ? 'Карактеристики' : 'All details'}
      className="border-ink/15 bg-surface shadow-lift absolute inset-x-0 top-full z-30 mt-2 max-h-80 overflow-auto rounded-2xl border p-4"
    >
      <div className="mb-2.5 flex items-center justify-between gap-2">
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
      <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
        {tokens.map((token) => (
          <SpecTile key={token.key} token={token} locale={locale} variant="passport" />
        ))}
      </div>
    </div>
  )
}

/**
 * Visual spec tiles with wrapping layout and an accessible "+N" passport
 * listing every spec with the same value portraits.
 */
export function SpecTiles({
  tokens,
  locale,
  max,
  variant = 'row',
  className,
}: {
  tokens: SpecToken[]
  locale: Locale
  max?: number
  variant?: 'row' | 'compact'
  className?: string
}) {
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement | null>(null)
  const triggerRef = useRef<HTMLButtonElement | null>(null)

  useEffect(() => {
    if (!open) return undefined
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

  if (tokens.length === 0) return null
  const visible = max ? tokens.slice(0, max) : tokens
  const hidden = max ? tokens.slice(max) : []

  return (
    <div ref={rootRef} className={cn('relative min-w-0', className)}>
      <div className={cn('flex flex-wrap items-center gap-1.5', variant === 'compact' && 'gap-1')}>
        {visible.map((token) => (
          <SpecTile key={token.key} token={token} locale={locale} variant={variant} />
        ))}
        {hidden.length > 0 && (
          <button
            ref={triggerRef}
            type="button"
            aria-expanded={open}
            aria-haspopup="dialog"
            title={
              locale === 'mk'
                ? `Прикажи уште ${hidden.length} карактеристики`
                : `Show ${hidden.length} more details`
            }
            onClick={() => setOpen((value) => !value)}
            className="border-ink/20 bg-canvas/60 text-ink hover:border-ink inline-flex h-9 shrink-0 items-center rounded-xl border border-dashed px-2.5 text-xs font-extrabold transition-colors"
          >
            +{hidden.length}
          </button>
        )}
      </div>
      {open && <SpecPassport tokens={tokens} locale={locale} onClose={() => setOpen(false)} />}
    </div>
  )
}

/** Rich visual spec grid used on ad detail pages. */
export function SpecGrid({
  specs,
  locale,
  categoryId,
  categoryName,
}: {
  specs: AdSpec[]
  locale: Locale
  categoryId?: number | null
  categoryName?: string | null
}) {
  const tokens = buildSpecTokens(presentSpecs(specs, locale), categoryId, categoryName)
  if (tokens.length === 0) return null
  return (
    <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2 xl:grid-cols-3">
      {tokens.map((token) => (
        <SpecTile key={token.key} token={token} locale={locale} variant="large" />
      ))}
    </div>
  )
}
