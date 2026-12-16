/* oxlint-disable jsx-a11y/prefer-tag-over-role -- spec popover is positioned relative to the tile row */
import { Check, Sparkles } from 'lucide-react'
import { useEffect, useId, useRef, useState, type ReactNode } from 'react'

import { BrandLogo } from '#/components/BrandLogo'
import { bodyTypeIllustrationUrl } from '#/components/CategoryVisual'
import { SubjectVisual } from '#/components/SubjectVisual'
import {
  displaySimilarChoice,
  isSimilarChoiceBlocked,
  normalizeSimilarText,
  useSimilarMatchContext,
} from '#/features/ads/similar-match'
import { cn } from '#/lib/cn'
import type { AdSpec, Locale } from '#/lib/domain'
import type { SimilarChoice } from '#/lib/similar'
import { presentSpecs } from '#/lib/spec-presentation'
import {
  buildSpecTokens,
  identityRepeatsTitle,
  type SpecIdentity,
  type SpecToken,
  type SpecVisual,
} from '#/lib/spec-visuals'

export type SpecTileVariant = 'row' | 'compact' | 'passport' | 'detail'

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

interface SpecCellStyle {
  root: string
  label: string
  value: string
}

const SPEC_CELL_STYLE: Record<SpecTileVariant, SpecCellStyle> = {
  row: {
    root: 'min-w-0 py-1.5',
    label: 'text-[11.5px]',
    value: 'text-[13px]',
  },
  compact: {
    root: 'min-w-0 py-1',
    label: 'text-[10.5px]',
    value: 'text-[12px]',
  },
  passport: {
    root: 'border-ink/10 min-w-0 border-t pt-2.5 pb-3',
    label: 'text-[11.5px]',
    value: 'text-[13px]',
  },
  detail: {
    root: 'border-ink/10 relative min-w-0 border-t py-1.5 pl-8',
    label: 'text-xs',
    value: 'text-[15px]',
  },
}

function SpecCellVisual({ token }: { token: SpecToken }) {
  return (
    <span aria-hidden="true" className="inline-flex shrink-0 items-center">
      <SpecVisualSlot visual={token.visual} size="sm" />
    </span>
  )
}

function specCellLabelClass(variant: SpecTileVariant) {
  return cn('text-muted leading-snug font-semibold', SPEC_CELL_STYLE[variant].label)
}

function specCellValueClass(variant: SpecTileVariant) {
  return cn(
    'min-w-0 leading-snug font-bold break-words tabular-nums',
    SPEC_CELL_STYLE[variant].value,
  )
}

/** One flat value-aware spec cell: label above an inline visual and value. */
export function SpecTile({
  token,
  locale,
  variant = 'row',
}: {
  token: SpecToken
  locale: Locale
  variant?: Exclude<SpecTileVariant, 'detail'>
}) {
  const style = SPEC_CELL_STYLE[variant]
  return (
    <div
      title={`${token.label}: ${token.text}`}
      lang={token.fallback && locale === 'en' ? 'mk' : undefined}
      data-spec-cell={variant}
      className={cn('flex min-w-0 flex-col text-left', style.root)}
    >
      <span className={specCellLabelClass(variant)}>{token.label}</span>
      <span className="mt-1 flex items-start gap-2.5">
        <SpecCellVisual token={token} />
        <span className={specCellValueClass(variant)}>{token.text}</span>
      </span>
    </div>
  )
}

function SpecDefinitionItem({
  token,
  locale,
  variant,
}: {
  token: SpecToken
  locale: Locale
  variant: 'passport' | 'detail'
}) {
  const style = SPEC_CELL_STYLE[variant]
  return (
    <div
      title={`${token.label}: ${token.text}`}
      lang={token.fallback && locale === 'en' ? 'mk' : undefined}
      data-spec-cell={variant}
      className={cn('flex min-w-0 flex-col text-left', style.root)}
    >
      <dt className={specCellLabelClass(variant)}>
        {variant === 'detail' && (
          <span
            aria-hidden="true"
            className="absolute inset-y-0 left-0 flex w-6 items-center justify-center"
          >
            <SpecVisualSlot visual={token.visual} size="sm" />
          </span>
        )}
        {token.label}
      </dt>
      <dd className={variant === 'passport' ? 'mt-1 flex items-start gap-2.5' : 'flex'}>
        {variant === 'passport' && <SpecCellVisual token={token} />}
        <span className={specCellValueClass(variant)}>{token.text}</span>
      </dd>
    </div>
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
      <span aria-hidden="true" className="text-ink inline-flex shrink-0 items-center">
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
 * boxes, slots, borders or uppercase micro-labels; the flat hairline cells
 * stay on the ad detail grid and inside the +N passport.
 */
export function SpecLine({
  identity,
  tokens,
  fullTokens,
  locale,
  title,
  max,
  singleLine = false,
  className,
}: {
  identity: SpecIdentity | null
  tokens: SpecToken[]
  /** All specs including identity for the +N passport; defaults to `tokens`. */
  fullTokens?: SpecToken[]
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
      {open && (
        <SpecPassport
          tokens={fullTokens ?? tokens}
          locale={locale}
          onClose={() => setOpen(false)}
        />
      )}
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
      <dl className="grid grid-cols-1 gap-x-5 sm:grid-cols-2">
        {tokens.map((token) => (
          <SpecDefinitionItem key={token.key} token={token} locale={locale} variant="passport" />
        ))}
      </dl>
    </div>
  )
}

/**
 * Flat value-aware spec cells with wrapping layout and an accessible "+N"
 * passport listing every spec in the same hairline grid.
 */
export function SpecTiles({
  tokens,
  fullTokens,
  locale,
  max,
  variant = 'row',
  className,
}: {
  tokens: SpecToken[]
  /** All specs including identity for the +N passport; defaults to `tokens`. */
  fullTokens?: SpecToken[]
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
      <div
        className={cn(
          'flex flex-wrap items-start gap-x-4 gap-y-1',
          variant === 'compact' && 'gap-x-3 gap-y-0.5',
        )}
      >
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
            className="text-muted hover:text-ink inline-flex h-6 shrink-0 items-center rounded px-1 text-[12px] font-bold underline decoration-dotted underline-offset-2 transition-colors focus-visible:outline-offset-2"
          >
            +{hidden.length}
          </button>
        )}
      </div>
      {open && (
        <SpecPassport
          tokens={fullTokens ?? tokens}
          locale={locale}
          onClose={() => setOpen(false)}
        />
      )}
    </div>
  )
}

function tokenPropertyId(token: SpecToken): number | null {
  const match = /-(\d+)-\d+$/.exec(token.key)
  if (!match?.[1]) return null
  const propertyId = Number(match[1])
  return Number.isSafeInteger(propertyId) ? propertyId : null
}

function choiceForToken(
  token: SpecToken,
  choices: SimilarChoice[],
  locale: Locale,
): SimilarChoice | null {
  const propertyId = tokenPropertyId(token)
  if (propertyId !== null) {
    const byProperty = choices.find((choice) => choice.propertyId === propertyId)
    if (byProperty) return byProperty
  }
  const label = normalizeSimilarText(token.label)
  const text = normalizeSimilarText(token.text)
  return (
    choices.find((choice) => {
      const display = displaySimilarChoice(choice, locale)
      return (
        normalizeSimilarText(display.label) === label &&
        normalizeSimilarText(display.value) === text
      )
    }) ?? null
  )
}

function SpecSelectableDefinitionItem({
  token,
  locale,
  selected,
  blocked,
  hintId,
  hintText,
  onToggle,
}: {
  token: SpecToken
  locale: Locale
  selected: boolean
  blocked: boolean
  hintId: string
  hintText: string | undefined
  onToggle: () => void
}) {
  const style = SPEC_CELL_STYLE.detail
  return (
    <div
      title={`${token.label}: ${token.text}`}
      lang={token.fallback && locale === 'en' ? 'mk' : undefined}
      data-spec-cell="detail"
      className={cn('flex min-w-0 flex-col text-left', style.root)}
    >
      <dt className={specCellLabelClass('detail')}>
        <span
          aria-hidden="true"
          className="absolute inset-y-0 left-0 flex w-6 items-center justify-center"
        >
          <SpecVisualSlot visual={token.visual} size="sm" />
        </span>
        {token.label}
      </dt>
      <dd className="flex">
        <button
          type="button"
          aria-label={`${token.label}: ${token.text}`}
          aria-pressed={selected}
          disabled={blocked}
          aria-describedby={blocked ? hintId : undefined}
          title={blocked ? hintText : undefined}
          onClick={onToggle}
          className={cn(
            'inline-flex min-h-9 max-w-full min-w-0 items-center gap-2 rounded-lg border px-2 py-0.5 text-left transition-colors focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-55',
            selected
              ? 'border-ink bg-butter text-ink'
              : blocked
                ? 'border-transparent bg-transparent text-ink/60'
                : 'border-line bg-surface text-ink hover:border-ink hover:bg-canvas',
          )}
        >
          <span
            aria-hidden="true"
            className={cn(
              'grid size-4 shrink-0 place-items-center rounded-full border',
              selected ? 'border-ink bg-ink text-surface' : 'border-ink/30 bg-surface',
            )}
          >
            {selected && <Check className="size-3" />}
          </span>
          <span className={specCellValueClass('detail')}>{token.text}</span>
        </button>
      </dd>
    </div>
  )
}

/** Calm hairline spec grid used on ad detail pages. */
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
  const similar = useSimilarMatchContext()
  const [selectionMode, setSelectionMode] = useState(false)
  const selectionHintId = useId()
  if (tokens.length === 0) return null

  const choices = similar?.choices ?? []
  const hasChoices = Boolean(similar && !similar.failed && choices.length > 0)
  const selectedSet = new Set(similar?.selected ?? [])
  const matched = tokens.map((token) => ({
    token,
    choice: hasChoices ? choiceForToken(token, choices, locale) : null,
  }))
  const activeSelection = selectionMode && hasChoices
  const labelsByKey = new Map(
    choices.map((choice) => [choice.key, displaySimilarChoice(choice, locale).label]),
  )
  const blockedParents: string[] = []
  if (activeSelection) {
    for (const item of matched) {
      if (!item.choice || !isSimilarChoiceBlocked(item.choice, selectedSet)) continue
      const parent = labelsByKey.get(item.choice.parentKey ?? '') ?? item.choice.parentKey ?? ''
      if (parent && !blockedParents.includes(parent)) blockedParents.push(parent)
    }
  }
  const selectedCount =
    similar && hasChoices
      ? similar.selected.filter((key) => choices.some((choice) => choice.key === key)).length
      : 0

  const grid = (
    <dl data-spec-grid className="mt-2 grid grid-cols-1 gap-x-8 sm:grid-cols-2 xl:grid-cols-3">
      {matched.map(({ token, choice }) => {
        if (activeSelection && choice && similar) {
          const parent = labelsByKey.get(choice.parentKey ?? '') ?? choice.parentKey ?? ''
          const blocked = isSimilarChoiceBlocked(choice, selectedSet)
          const hintText = blocked
            ? locale === 'mk'
              ? `Прво избери ${parent}`
              : `Choose ${parent} first`
            : undefined
          return (
            <SpecSelectableDefinitionItem
              key={token.key}
              token={token}
              locale={locale}
              selected={selectedSet.has(choice.key)}
              blocked={blocked}
              hintId={selectionHintId}
              hintText={hintText}
              onToggle={() => similar.onToggleChoice(choice.key)}
            />
          )
        }
        return <SpecDefinitionItem key={token.key} token={token} locale={locale} variant="detail" />
      })}
    </dl>
  )

  if (!hasChoices || !similar) return grid

  return (
    <div className="min-w-0">
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          aria-pressed={selectionMode}
          onClick={() => setSelectionMode((value) => !value)}
          className={cn(
            'inline-flex min-h-10 items-center gap-2 rounded-full border px-3.5 text-[12.5px] font-bold transition-colors focus-visible:outline-offset-2',
            selectionMode
              ? 'border-ink bg-ink text-surface'
              : 'border-line bg-surface text-ink hover:border-ink hover:bg-canvas',
          )}
        >
          <Sparkles aria-hidden="true" className="size-4 shrink-0" />
          {locale === 'mk' ? 'Најди слични' : 'Find similar'}
          {selectedCount > 0 && (
            <span
              aria-hidden="true"
              className={cn(
                'rounded-full px-1.5 py-0.5 text-[11px] font-extrabold tabular-nums',
                selectionMode ? 'bg-surface/20 text-surface' : 'bg-canvas text-muted',
              )}
            >
              {selectedCount}
            </span>
          )}
        </button>
        {selectionMode && (
          <p className="text-muted text-xs leading-relaxed font-semibold">
            {locale === 'mk'
              ? 'Избери карактеристики за совпаѓање; резултатите се ажурираат подолу.'
              : 'Select details to match; results update below.'}
          </p>
        )}
      </div>
      {activeSelection && blockedParents.length > 0 && (
        <p id={selectionHintId} className="text-muted mt-2 text-xs leading-relaxed font-semibold">
          {locale === 'mk'
            ? `Прво избери ${blockedParents.join(', ')} за зависните карактеристики.`
            : `Choose ${blockedParents.join(', ')} first for dependent details.`}
        </p>
      )}
      {grid}
    </div>
  )
}
