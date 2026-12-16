import { CategoryIcon } from '#/components/CategoryIcon'
import { categoryIconFor, type CategoryIconName, type CategoryTone } from '#/lib/catalog'
import { categoryIllustrationUrl, getCategoryIllustrationSlug } from '#/lib/category-visuals'
import { cn } from '#/lib/cn'

export type CategoryVisualSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl'

const SIZE_CLASS: Record<CategoryVisualSize, string> = {
  xs: 'size-5',
  sm: 'size-6',
  md: 'size-8',
  lg: 'size-11',
  xl: 'size-16',
}

interface CategoryVisualProps {
  categoryId?: number | null
  title?: string | null
  /** Overrides the derived Lucide fallback glyph. */
  icon?: CategoryIconName
  tone?: CategoryTone
  size?: CategoryVisualSize
  className?: string
  /** Set true for above-the-fold art so the browser fetches it eagerly. */
  priority?: boolean
}

/**
 * Renders a custom ink+tone category illustration when one exists, otherwise
 * falls back to the shared Lucide category glyph. Always decorative: the
 * category label is rendered next to it by the caller.
 */
export function CategoryVisual({
  categoryId,
  title,
  icon,
  size = 'md',
  className,
  priority = false,
}: CategoryVisualProps) {
  const slug = getCategoryIllustrationSlug(categoryId, title)
  if (slug) {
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
  const resolved = categoryIconFor(categoryId, title)
  return (
    <CategoryIcon
      name={icon ?? resolved.icon}
      className={cn(SIZE_CLASS[size], 'shrink-0', className)}
    />
  )
}

/** Shared by hero/filter visuals that draw a body-type silhouette from static assets. */
export function bodyTypeIllustrationUrl(variant: string): string {
  return `/illustrations/body-types/${variant}.svg`
}
