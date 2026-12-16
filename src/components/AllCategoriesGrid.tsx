import { ChevronDown, ChevronUp } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'

import { CategoryTileLink, type CategoryShortcut } from '#/components/CategoryTileLink'
import { SubjectVisual } from '#/components/SubjectVisual'
import { CURATED_CATEGORIES, categoryIconFor, curatedCategoryTitle } from '#/lib/catalog'
import { categoryChildren, categoryOptionLabel, topLevelCategories } from '#/lib/categories'
import type { Locale, Taxonomy } from '#/lib/domain'

interface AllCategoriesGridProps {
  locale: Locale
  taxonomy: Taxonomy
}

const CURATED_IDS = new Set(CURATED_CATEGORIES.map((category) => category.id))

export function AllCategoriesGrid({ locale, taxonomy }: AllCategoriesGridProps) {
  const [expanded, setExpanded] = useState(false)
  const gridId = useId()
  const toggleRef = useRef<HTMLButtonElement>(null)
  const firstRemainingRef = useRef<HTMLAnchorElement>(null)
  const focusTargetRef = useRef<'first' | 'toggle' | null>(null)

  useEffect(() => {
    const target = focusTargetRef.current
    if (!target) return
    focusTargetRef.current = null
    if (target === 'toggle' && !expanded) {
      toggleRef.current?.focus()
    } else if (target === 'first' && expanded) {
      firstRemainingRef.current?.focus()
    }
  }, [expanded])

  const remaining = topLevelCategories(taxonomy).filter((category) => !CURATED_IDS.has(category.id))
  const shortcutsFor = (categoryId: number): CategoryShortcut[] =>
    categoryChildren(taxonomy.categories, categoryId)
      .map((child) => ({ id: child.id, title: categoryOptionLabel(locale, child) }))
      .filter((child) => child.title.trim().length > 0)

  const count = remaining.length
  const toggleLabel =
    locale === 'mk'
      ? `Уште ${count} ${count === 1 ? 'категорија' : 'категории'}`
      : `${count} more ${count === 1 ? 'category' : 'categories'}`
  const showLabel = locale === 'mk' ? 'Прикажи' : 'Show'
  const collapseLabel = locale === 'mk' ? 'Прикажи помалку' : 'Show fewer'

  const expand = () => {
    focusTargetRef.current = 'first'
    setExpanded(true)
  }

  const collapse = () => {
    focusTargetRef.current = 'toggle'
    setExpanded(false)
  }

  return (
    <>
      <div id={gridId} className="grid grid-cols-2 gap-2.5 sm:gap-3 lg:grid-cols-4 lg:gap-4">
        {CURATED_CATEGORIES.map((category, index) => (
          <CategoryTileLink
            key={category.id}
            categoryId={category.id}
            title={curatedCategoryTitle(category, locale)}
            tone={category.tone}
            locale={locale}
            priority={index < 4}
            shortcuts={shortcutsFor(category.id)}
          />
        ))}
        {count > 0 && !expanded && (
          <button
            ref={toggleRef}
            type="button"
            aria-expanded={false}
            aria-controls={gridId}
            onClick={expand}
            className="group border-ink/20 bg-surface/80 text-ink hover:border-ink/45 hover:bg-surface hover:shadow-card focus-visible:outline-ink flex h-full w-full min-w-0 flex-col gap-2 rounded-2xl border-2 border-dashed p-3 text-left transition-[transform,border-color,box-shadow,background-color] duration-200 hover:-translate-y-0.5 focus-visible:outline-2 focus-visible:outline-offset-2 sm:gap-2.5 sm:p-4"
          >
            <span className="flex w-full items-start justify-between gap-2">
              <span
                aria-hidden="true"
                className="bg-butter/50 grid size-11 shrink-0 place-items-center rounded-2xl sm:size-14"
              >
                <SubjectVisual slug="all-categories" size="xl" className="size-11 sm:size-14" />
              </span>
              <ChevronDown
                aria-hidden="true"
                className="text-ink/55 group-hover:text-ink mt-0.5 size-4 shrink-0 transition-[transform,color] duration-200 group-hover:translate-y-0.5"
              />
            </span>
            <span className="font-display block min-w-0 text-base leading-[1.15] font-bold tracking-[-0.025em] text-balance break-words sm:text-[17px]">
              {toggleLabel}
            </span>
            <span className="text-ink/60 group-hover:text-ink mt-auto inline-flex items-center text-[13px] leading-tight font-bold transition-colors">
              {showLabel}
            </span>
          </button>
        )}
        {expanded &&
          remaining.map((category, index) => (
            <CategoryTileLink
              key={category.id}
              categoryId={category.id}
              title={categoryOptionLabel(locale, category)}
              tone={categoryIconFor(category.id, category.title).tone}
              locale={locale}
              shortcuts={shortcutsFor(category.id)}
              titleLinkRef={index === 0 ? firstRemainingRef : undefined}
            />
          ))}
      </div>
      {count > 0 && expanded && (
        <div className="mt-4 flex justify-center sm:mt-5">
          <button
            type="button"
            aria-expanded={true}
            aria-controls={gridId}
            onClick={collapse}
            className="border-line bg-surface text-ink/80 hover:border-ink hover:text-ink focus-visible:outline-ink inline-flex min-h-11 items-center gap-2 rounded-full border px-4 text-[13px] font-bold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 [@media(hover:hover)]:min-h-10"
          >
            <ChevronUp aria-hidden="true" className="text-muted size-4 shrink-0" />
            {collapseLabel}
          </button>
        </div>
      )}
    </>
  )
}
