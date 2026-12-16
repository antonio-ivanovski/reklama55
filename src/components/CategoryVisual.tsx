import { TONE_CLASS, type CategoryTone } from '#/lib/catalog'
import { categoryIllustrationUrl, getCategoryIllustrationSlug } from '#/lib/category-visuals'
import { cn } from '#/lib/cn'

export type CategoryVisualSize = '2xs' | 'xs' | 'sm' | 'md' | 'lg' | 'xl'

const SIZE_CLASS: Record<CategoryVisualSize, string> = {
  '2xs': 'size-4',
  xs: 'size-5',
  sm: 'size-6',
  md: 'size-8',
  lg: 'size-11',
  xl: 'size-16',
}

interface CategoryVisualProps {
  categoryId?: number | null
  title?: string | null
  size?: CategoryVisualSize
  className?: string
  /** Set true for above-the-fold art so the browser fetches it eagerly. */
  priority?: boolean
}

/**
 * Renders the custom ink+tone category illustration for any upstream category.
 * Always decorative: the category label is rendered next to it by the caller.
 */
export function CategoryVisual({
  categoryId,
  title,
  size = 'md',
  className,
  priority = false,
}: CategoryVisualProps) {
  const slug = getCategoryIllustrationSlug(categoryId, title)
  return (
    <img
      src={categoryIllustrationUrl(slug)}
      alt=""
      aria-hidden="true"
      loading={priority ? 'eager' : 'lazy'}
      decoding="async"
      draggable={false}
      className={cn(SIZE_CLASS[size], 'shrink-0 object-contain select-none', className)}
    />
  )
}

/** Shared by hero/filter visuals that draw a body-type silhouette from static assets. */
export function bodyTypeIllustrationUrl(variant: string): string {
  return `/illustrations/body-types/${variant}.svg`
}

/** Compact tone-tinted tile for category chips in pickers, lists and hubs. */
export function CategoryVisualTile({
  categoryId,
  title,
  tone,
  className,
  visualSize = 'xs',
}: {
  categoryId?: number | null
  title?: string | null
  tone: CategoryTone
  className?: string
  visualSize?: CategoryVisualSize
}) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        'border-ink/10 grid size-8 shrink-0 place-items-center rounded-xl border',
        TONE_CLASS[tone].soft,
        className,
      )}
    >
      <CategoryVisual categoryId={categoryId} title={title} size={visualSize} />
    </span>
  )
}
