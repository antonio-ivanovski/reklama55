import { Link } from '@tanstack/react-router'

import { CategoryVisual } from '#/components/CategoryVisual'
import { TONE_CLASS, type CategoryTone } from '#/lib/catalog'
import { cn } from '#/lib/cn'
import type { Locale } from '#/lib/domain'

interface CategoryTileLinkProps {
  categoryId: number
  title: string
  tone: CategoryTone
  locale: Locale
  priority?: boolean
}

export function CategoryTileLink({
  categoryId,
  title,
  tone,
  locale,
  priority = false,
}: CategoryTileLinkProps) {
  return (
    <Link
      to="/$locale/search"
      params={{ locale }}
      search={{ cat: categoryId }}
      title={title}
      className="group border-ink/10 bg-surface hover:border-ink/30 hover:shadow-card focus-visible:outline-ink flex min-h-12 min-w-0 items-center gap-2.5 rounded-2xl border px-2.5 py-1.5 transition-[transform,border-color,box-shadow] duration-200 hover:-translate-y-0.5 focus-visible:outline-2 focus-visible:outline-offset-2"
    >
      <span
        aria-hidden="true"
        className={cn(
          'grid size-7 shrink-0 place-items-center rounded-lg transition-transform duration-200 group-hover:scale-105',
          TONE_CLASS[tone].soft,
        )}
      >
        <CategoryVisual categoryId={categoryId} title={title} size="xs" priority={priority} />
      </span>
      <span className="text-ink min-w-0 flex-1 truncate text-[13px] leading-tight font-bold tracking-[-0.01em]">
        {title}
      </span>
    </Link>
  )
}
