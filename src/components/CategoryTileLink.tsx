import { Link } from '@tanstack/react-router'
import { ArrowRight } from 'lucide-react'
import { useId, type Ref } from 'react'

import { CategoryVisual } from '#/components/CategoryVisual'
import { getCuratedCategory, TONE_CLASS, type CategoryTone } from '#/lib/catalog'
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

// Short labels only in the context of the parent card. Keep the source title on hover.
const shortcutLabels = new Map<string, string>([
  ['Мотори (над 50 cc)', 'Мотори над 50 cc'],
  ['Мобилни телефони', 'Телефони'],
  ['Додатоци за Мобилни телефони', 'Додатоци'],
  ['Паметни часовници - Smartwatch', 'Паметни часовници'],
  ['Лаптоп компјутери', 'Лаптопи'],
  ['Десктоп компјутери', 'Десктопи'],
  ['Телевизори / LCD / Плазма', 'Телевизори'],
  ['Галантерија за Фотоапарати', 'Фото додатоци'],
  ['Поправање и сервисери / Одржување', 'Поправки и одржување'],
  ['За Фризерски салони/Козметичка нега', 'Фризерски и козметички салони'],
  ['Делови за Велосипеди и додатоци', 'Делови и додатоци за велосипеди'],
])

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
  const hub = getCuratedCategory(categoryId)
  const count = shortcuts.length
  const directoryLabel =
    locale === 'mk'
      ? count === 1
        ? '1 поткатегорија'
        : `Сите ${count} поткатегории`
      : count === 1
        ? '1 subcategory'
        : `All ${count} subcategories`

  return (
    <article
      aria-labelledby={titleId}
      className={cn(
        'border-ink/10 text-ink hover:border-ink/25 hover:shadow-card focus-within:border-ink/25 relative flex h-full min-w-0 flex-col rounded-2xl border px-2.5 pt-2.5 pb-1 transition-[transform,border-color,box-shadow] duration-200 hover:-translate-y-0.5 sm:px-4 sm:pt-3',
        TONE_CLASS[tone].soft,
      )}
    >
      <h3 id={titleId} className={cn('min-w-0', !count && 'flex flex-1')}>
        <Link
          ref={titleLinkRef}
          to="/$locale/search"
          params={{ locale }}
          search={{ cat: categoryId }}
          className={cn(
            'group/title focus-visible:outline-ink flex min-h-11 w-full min-w-0 flex-wrap items-center justify-between gap-1 rounded-xl focus-visible:outline-2 focus-visible:outline-offset-2 sm:gap-2',
            !count && 'flex-col justify-center gap-3 pb-2 text-center',
          )}
        >
          <CategoryVisual
            categoryId={categoryId}
            title={title}
            size="xl"
            priority={priority}
            className={cn(
              'transition-transform duration-200 group-hover/title:-rotate-6',
              count
                ? 'size-12 sm:absolute sm:top-1/2 sm:right-2 sm:size-20 sm:-translate-y-1/2 lg:size-16 xl:size-24'
                : 'size-20 sm:size-28',
            )}
          />
          <span
            className={cn(
              'min-w-0 text-base leading-tight font-extrabold tracking-[-0.02em] text-balance break-words sm:text-lg',
              count && 'order-last basis-full sm:order-none sm:flex-1 sm:basis-0',
            )}
          >
            {title}
            <span className="sr-only"> — {allListingsLabel}</span>
          </span>
          <span
            className={cn(
              'bg-surface/70 group-hover/title:bg-surface grid size-7 shrink-0 place-items-center rounded-full',
              !count && 'absolute top-3 right-3',
            )}
          >
            <ArrowRight
              aria-hidden="true"
              className="size-4 -rotate-45 transition-transform group-hover/title:rotate-0"
            />
          </span>
        </Link>
      </h3>
      {visibleShortcuts.length > 0 && (
        <ul
          aria-label={locale === 'mk' ? `Поткатегории за ${title}` : `Subcategories for ${title}`}
          className="my-1 flex flex-1 flex-col justify-center sm:mr-20 lg:mr-16 xl:mr-24"
        >
          {visibleShortcuts.map((shortcut, index) => (
            <li key={shortcut.id} className={index === 2 ? 'hidden sm:block' : undefined}>
              <Link
                to="/$locale/search"
                params={{ locale }}
                search={{ cat: shortcut.id }}
                title={shortcut.title}
                className="hover:bg-surface/60 focus-visible:outline-ink -mx-1 flex min-h-11 items-center gap-1.5 rounded-lg px-1 py-1 text-[13px] leading-tight font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 sm:gap-2 sm:text-sm [@media(hover:hover)]:min-h-9"
              >
                <CategoryVisual
                  categoryId={shortcut.id}
                  title={shortcut.title}
                  size="xs"
                  className="sm:size-6"
                />
                <span className="min-w-0 break-words">
                  {shortcutLabels.get(shortcut.title) ?? shortcut.title}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {count > 0 && (
        <Link
          {...(hub
            ? {
                to: '/$locale/c/$slug' as const,
                params: { locale, slug: hub.slug },
                hash: 'category-hub-subcategories',
              }
            : { to: '/$locale/search' as const, params: { locale }, search: { cat: categoryId } })}
          className="border-ink/15 hover:text-cobalt focus-visible:outline-ink flex min-h-11 items-center justify-between gap-1 border-t py-1 text-xs leading-tight font-bold focus-visible:outline-2 sm:text-[13px]"
        >
          <span>
            {directoryLabel}
            <span className="sr-only"> — {title}</span>
          </span>
          <ArrowRight aria-hidden="true" className="size-4 shrink-0" />
        </Link>
      )}
    </article>
  )
}
