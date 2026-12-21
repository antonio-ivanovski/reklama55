import { ChevronDown, ChevronUp } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'

import { CategoryTileLink } from '#/components/CategoryTileLink'
import { SubjectVisual } from '#/components/SubjectVisual'
import { CURATED_CATEGORIES, curatedCategoryTitle } from '#/lib/catalog'
import { categoryOptionLabel, topLevelCategories } from '#/lib/categories'
import type { Locale, Taxonomy } from '#/lib/domain'

interface AllCategoriesGridProps {
  locale: Locale
  taxonomy: Taxonomy
}

const SHORTCUT_COUNT = 5
const SHORTCUT_CATEGORIES = CURATED_CATEGORIES.slice(0, SHORTCUT_COUNT)
const SHORTCUT_IDS = new Set(SHORTCUT_CATEGORIES.map((category) => category.id))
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

  const remainingCurated = CURATED_CATEGORIES.filter((category) => !SHORTCUT_IDS.has(category.id))
  const remainingTaxonomy = topLevelCategories(taxonomy).filter(
    (category) => !CURATED_IDS.has(category.id),
  )
  const remainingCount = remainingCurated.length + remainingTaxonomy.length
  const allLabel = locale === 'mk' ? 'Сите категории' : 'All categories'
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
    <nav aria-label={locale === 'mk' ? 'Категории' : 'Categories'}>
      <div id={gridId} className="grid grid-cols-2 gap-1.5 sm:grid-cols-3 sm:gap-2 lg:grid-cols-6">
        {SHORTCUT_CATEGORIES.map((category, index) => (
          <CategoryTileLink
            key={category.id}
            categoryId={category.id}
            title={curatedCategoryTitle(category, locale)}
            locale={locale}
            priority={index < 5}
          />
        ))}
        {!expanded && remainingCount > 0 && (
          <button
            ref={toggleRef}
            type="button"
            aria-expanded={false}
            aria-controls={gridId}
            onClick={expand}
            className="border-line bg-surface text-ink hover:border-ink hover:bg-canvas/60 focus-visible:outline-ink group rounded-card flex h-full min-h-11 w-full min-w-0 items-center gap-2 border px-2.5 py-2 text-left text-[13px] leading-tight font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2"
          >
            <SubjectVisual slug="all-categories" size="sm" />
            <span className="min-w-0 flex-1 break-words">{allLabel}</span>
            <ChevronDown
              aria-hidden="true"
              className="text-muted group-hover:text-ink size-4 shrink-0 transition-colors"
            />
          </button>
        )}
        {expanded && (
          <>
            {remainingCurated.map((category, index) => (
              <CategoryTileLink
                key={category.id}
                categoryId={category.id}
                title={curatedCategoryTitle(category, locale)}
                locale={locale}
                titleLinkRef={index === 0 ? firstRemainingRef : undefined}
              />
            ))}
            {remainingTaxonomy.map((category) => (
              <CategoryTileLink
                key={category.id}
                categoryId={category.id}
                title={categoryOptionLabel(locale, category)}
                locale={locale}
              />
            ))}
          </>
        )}
      </div>
      {expanded && (
        <div className="mt-3">
          <button
            type="button"
            aria-expanded={true}
            aria-controls={gridId}
            onClick={collapse}
            className="border-line bg-surface text-ink/80 hover:border-ink hover:text-ink focus-visible:outline-ink inline-flex min-h-11 items-center gap-1.5 rounded-full border px-3.5 text-[12.5px] font-bold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 md:min-h-9"
          >
            <ChevronUp aria-hidden="true" className="text-muted size-4 shrink-0" />
            {collapseLabel}
          </button>
        </div>
      )}
    </nav>
  )
}
