import { ChevronDown, LayoutGrid } from 'lucide-react'
import { useId, useState } from 'react'

import { CategoryTileLink } from '#/components/CategoryTileLink'
import { CURATED_CATEGORIES, categoryIconFor } from '#/lib/catalog'
import { categoryOptionLabel, topLevelCategories } from '#/lib/categories'
import { cn } from '#/lib/cn'
import type { Locale, Taxonomy } from '#/lib/domain'

interface AllCategoriesGridProps {
  locale: Locale
  taxonomy: Taxonomy
}

const CURATED_IDS = new Set(CURATED_CATEGORIES.map((category) => category.id))

export function AllCategoriesGrid({ locale, taxonomy }: AllCategoriesGridProps) {
  const [expanded, setExpanded] = useState(false)
  const panelId = useId()
  const remaining = topLevelCategories(taxonomy).filter((category) => !CURATED_IDS.has(category.id))
  if (remaining.length === 0) return null
  const count = remaining.length
  const toggleLabel = expanded
    ? locale === 'mk'
      ? 'Прикажи помалку'
      : 'Show fewer'
    : locale === 'mk'
      ? `Уште ${count} ${count === 1 ? 'категорија' : 'категории'}`
      : `${count} more ${count === 1 ? 'category' : 'categories'}`

  return (
    <div className="mt-3 sm:mt-4">
      <button
        type="button"
        aria-expanded={expanded}
        aria-controls={panelId}
        onClick={() => setExpanded((value) => !value)}
        className="border-line bg-surface/80 text-ink/80 hover:border-ink hover:bg-surface hover:text-ink focus-visible:outline-ink inline-flex items-center gap-2 rounded-full border px-3.5 py-2 text-[13px] font-bold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2"
      >
        <LayoutGrid aria-hidden="true" className="text-muted size-3.5 shrink-0" />
        {toggleLabel}
        <ChevronDown
          aria-hidden="true"
          className={cn(
            'size-4 shrink-0 transition-transform duration-200',
            expanded && 'rotate-180',
          )}
        />
      </button>
      <div id={panelId} hidden={!expanded} className="mt-2.5 sm:mt-3">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-2.5 lg:grid-cols-5">
          {remaining.map((category) => (
            <CategoryTileLink
              key={category.id}
              categoryId={category.id}
              title={categoryOptionLabel(locale, category)}
              tone={categoryIconFor(category.id, category.title).tone}
              locale={locale}
            />
          ))}
        </div>
      </div>
    </div>
  )
}
