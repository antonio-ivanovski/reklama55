import { Link } from '@tanstack/react-router'
import type { Ref } from 'react'

import { CategoryVisual } from '#/components/CategoryVisual'
import { getCategoryHubSlug } from '#/lib/category-hubs'
import { cn } from '#/lib/cn'
import type { Locale } from '#/lib/domain'

interface CategoryTileLinkProps {
  categoryId: number
  title: string
  locale: Locale
  priority?: boolean
  titleLinkRef?: Ref<HTMLAnchorElement>
  className?: string
}

/**
 * Compact illustrated category shortcut. The artwork stays decorative while
 * the visible category label (plus a screen-reader listing suffix) names the link.
 */
export function CategoryTileLink({
  categoryId,
  title,
  locale,
  priority = false,
  titleLinkRef,
  className,
}: CategoryTileLinkProps) {
  const allListingsLabel = locale === 'mk' ? 'сите огласи' : 'all listings'
  const linkClass = cn(
    'border-line bg-surface text-ink hover:border-ink hover:bg-canvas/60 focus-visible:outline-ink group flex h-full min-h-11 min-w-0 items-center gap-2 rounded-card border px-2.5 py-2 text-left text-[13px] leading-tight font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2',
    className,
  )
  const content = (
    <>
      <CategoryVisual categoryId={categoryId} title={title} size="sm" priority={priority} />
      <span className="min-w-0 break-words">
        {title}
        <span className="sr-only"> — {allListingsLabel}</span>
      </span>
    </>
  )
  const hubSlug = getCategoryHubSlug(categoryId)
  if (hubSlug) {
    return (
      <Link
        ref={titleLinkRef}
        to="/$locale/c/$slug"
        params={{ locale, slug: hubSlug }}
        className={linkClass}
      >
        {content}
      </Link>
    )
  }
  return (
    <Link
      ref={titleLinkRef}
      to="/$locale/search"
      params={{ locale }}
      search={{ cat: categoryId }}
      className={linkClass}
    >
      {content}
    </Link>
  )
}
