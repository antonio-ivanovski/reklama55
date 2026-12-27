import { CategoryVisualTile } from '#/components/CategoryVisual'
import { SubjectVisual } from '#/components/SubjectVisual'
import type { BrowseCategorySeed, BrowseCitySeed } from '#/lib/browse'
import { TONE_CLASS } from '#/lib/catalog'
import { cn } from '#/lib/cn'
import type { Locale } from '#/lib/domain'

export function BrowseCategoryTile({
  category,
  locale,
  className,
  visualSize = 'lg',
}: {
  category: BrowseCategorySeed
  locale: Locale
  className?: string
  visualSize?: '2xs' | 'xs' | 'sm' | 'md' | 'lg' | 'xl'
}) {
  return (
    <CategoryVisualTile
      categoryId={category.id}
      title={locale === 'mk' ? category.mk : category.en}
      tone={category.tone}
      visualSize={visualSize}
      className={className}
    />
  )
}

export function BrowseCityTile({
  city,
  size = 'md',
}: {
  city: BrowseCitySeed
  size?: 'sm' | 'md' | 'lg'
}) {
  const tileSize = size === 'lg' ? 'size-14 sm:size-16' : size === 'md' ? 'size-11' : 'size-9'
  const iconSize = size === 'lg' ? 'lg' : size === 'md' ? 'md' : 'sm'
  return (
    <span
      aria-hidden="true"
      className={cn(
        'border-line grid shrink-0 place-items-center rounded-xl border',
        TONE_CLASS[city.tone].soft,
        tileSize,
      )}
    >
      <SubjectVisual slug="map-pin" size={iconSize} />
    </span>
  )
}
