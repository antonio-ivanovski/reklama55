import { CategoryVisual } from '#/components/CategoryVisual'
import { SubjectVisual } from '#/components/SubjectVisual'
import { TONE_CLASS, categoryIconFor } from '#/lib/catalog'
import { cn } from '#/lib/cn'
import type { Locale } from '#/lib/domain'

/**
 * Honest no-photo surface for listing galleries, cards and thumbnails. Uses
 * the listing's category illustration on a soft category tone instead of a
 * generic grid placeholder.
 */
export function ListingFallback({
  categoryId,
  categoryName,
  locale,
  variant = 'card',
  className,
}: {
  categoryId?: number | null
  categoryName?: string | null
  locale: Locale
  variant?: 'card' | 'compact'
  className?: string
}) {
  const tone = TONE_CLASS[categoryIconFor(categoryId, categoryName).tone]
  const hasCategory = Boolean(categoryId || categoryName)

  if (variant === 'compact') {
    return (
      <span
        aria-hidden="true"
        className={cn('grid size-full place-items-center', tone.soft, className)}
      >
        {hasCategory ? (
          <CategoryVisual categoryId={categoryId} title={categoryName} size="xs" />
        ) : (
          <SubjectVisual slug="all-categories" size="xs" />
        )}
      </span>
    )
  }

  return (
    <span
      className={cn(
        'relative flex size-full flex-col items-center justify-center gap-2.5 overflow-hidden',
        tone.soft,
        className,
      )}
    >
      <span
        aria-hidden="true"
        className="border-ink/10 bg-surface/85 grid size-16 place-items-center rounded-xl border"
      >
        {hasCategory ? (
          <CategoryVisual categoryId={categoryId} title={categoryName} size="lg" />
        ) : (
          <SubjectVisual slug="all-categories" size="lg" />
        )}
      </span>
      <span className="text-muted text-[11px] font-bold tracking-[0.08em] uppercase">
        {locale === 'mk' ? 'Нема слика' : 'No photo'}
      </span>
    </span>
  )
}
