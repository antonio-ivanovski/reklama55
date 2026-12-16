import { Link } from '@tanstack/react-router'
import { ArrowRight } from 'lucide-react'
import { useId, type Ref } from 'react'

import { CategoryVisual } from '#/components/CategoryVisual'
import { TONE_CLASS, type CategoryTone } from '#/lib/catalog'
import { cn } from '#/lib/cn'
import type { Locale } from '#/lib/domain'

export interface CategoryShortcut {
  id: number
  title: string
}

interface CategoryTileLinkProps {
  categoryId: number
  title: string
  tone: CategoryTone
  locale: Locale
  priority?: boolean
  shortcuts?: readonly CategoryShortcut[]
  titleLinkRef?: Ref<HTMLAnchorElement>
}

const MAX_SHORTCUTS = 3
const NO_SHORTCUTS: readonly CategoryShortcut[] = []

export function CategoryTileLink({
  categoryId,
  title,
  tone,
  locale,
  priority = false,
  shortcuts = NO_SHORTCUTS,
  titleLinkRef,
}: CategoryTileLinkProps) {
  const titleId = useId()
  const visibleShortcuts = shortcuts.slice(0, MAX_SHORTCUTS)
  const allListingsLabel = locale === 'mk' ? 'сите огласи' : 'all listings'

  return (
    <article
      aria-labelledby={titleId}
      className={cn(
        'border-ink/10 text-ink hover:border-ink/25 hover:shadow-card focus-within:border-ink/25 flex h-full min-w-0 flex-col rounded-2xl border p-3 transition-[transform,border-color,box-shadow] duration-200 hover:-translate-y-0.5 sm:p-4',
        TONE_CLASS[tone].soft,
      )}
    >
      <h3 id={titleId} className="min-w-0">
        <Link
          ref={titleLinkRef}
          to="/$locale/search"
          params={{ locale }}
          search={{ cat: categoryId }}
          className="group/title focus-visible:outline-ink relative flex min-w-0 flex-col gap-2 rounded-xl focus-visible:outline-2 focus-visible:outline-offset-2 sm:flex-row sm:items-center sm:gap-2.5 sm:pr-5"
        >
          <span className="shrink-0">
            <span
              aria-hidden="true"
              className="bg-surface/75 group-hover/title:bg-surface grid size-11 shrink-0 place-items-center rounded-2xl transition-colors duration-200 sm:size-14"
            >
              <CategoryVisual
                categoryId={categoryId}
                title={title}
                size="lg"
                priority={priority}
                className="size-11 sm:size-14"
              />
            </span>
            <ArrowRight
              aria-hidden="true"
              className="text-ink/55 group-hover/title:text-ink absolute top-0.5 right-0 size-4 transition-[transform,color] duration-200 group-hover/title:translate-x-0.5 sm:top-1/2 sm:-translate-y-1/2"
            />
          </span>
          <span className="block min-w-0 text-base leading-tight font-extrabold tracking-[-0.02em] text-balance break-words sm:text-[17px]">
            {title}
            <span className="sr-only"> — {allListingsLabel}</span>
          </span>
        </Link>
      </h3>
      {visibleShortcuts.length > 0 && (
        <ul
          aria-label={locale === 'mk' ? `Поткатегории за ${title}` : `Subcategories for ${title}`}
          className="border-ink/10 mt-2 flex flex-wrap gap-x-3 border-t pt-1 sm:mt-3 sm:pt-2"
        >
          {visibleShortcuts.map((shortcut, index) => (
            <li
              key={shortcut.id}
              className={cn('max-w-full min-w-0', index === 2 && 'hidden sm:block')}
            >
              <Link
                to="/$locale/search"
                params={{ locale }}
                search={{ cat: shortcut.id }}
                className="text-ink/80 hover:text-cobalt focus-visible:outline-ink inline-flex min-h-11 max-w-full min-w-11 items-center rounded-sm py-1 text-[13px] leading-tight font-semibold underline-offset-4 transition-colors hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 [@media(hover:hover)]:min-h-8"
              >
                <span className="min-w-0 break-words">{shortcut.title}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </article>
  )
}
