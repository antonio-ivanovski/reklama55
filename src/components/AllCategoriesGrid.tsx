import { Link } from '@tanstack/react-router'
import { ArrowUpRight, ChevronDown, LayoutGrid } from 'lucide-react'
import { useId, useState } from 'react'

import { CategoryVisual } from '#/components/CategoryVisual'
import { CURATED_CATEGORIES, TONE_CLASS, categoryIconFor } from '#/lib/catalog'
import { categoryOptionLabel, topLevelCategories } from '#/lib/categories'
import { cn } from '#/lib/cn'
import type { Category, Locale, Taxonomy } from '#/lib/domain'

interface AllCategoriesGridProps {
  locale: Locale
  taxonomy: Taxonomy
}

const CURATED_IDS = new Set(CURATED_CATEGORIES.map((category) => category.id))

function RemainingCategoryTile({ category, locale }: { category: Category; locale: Locale }) {
  const tone = TONE_CLASS[categoryIconFor(category.id, category.title).tone]
  const label = categoryOptionLabel(locale, category)
  return (
    <Link
      to="/$locale/search"
      params={{ locale }}
      search={{ cat: category.id }}
      className={cn(
        'group relative flex min-h-[104px] min-w-0 flex-col justify-between gap-2 overflow-hidden rounded-[18px] border border-ink/10 p-3.5 transition-[transform,box-shadow,border-color] duration-300 hover:-translate-y-1 hover:border-ink hover:shadow-card sm:min-h-[112px]',
        tone.bg,
      )}
    >
      <span
        aria-hidden="true"
        className="border-ink/[0.05] absolute -right-6 -bottom-8 size-24 rounded-full border-[14px] transition-transform duration-500 group-hover:scale-110"
      />
      <div className="relative flex items-start justify-between gap-2">
        <span className="bg-surface/45 text-ink group-hover:bg-surface/75 grid size-11 shrink-0 place-items-center rounded-[14px] transition-colors">
          <CategoryVisual categoryId={category.id} title={category.title} size="lg" />
        </span>
        <span className="border-ink/15 bg-surface/45 text-ink group-hover:bg-ink group-hover:text-surface grid size-7 shrink-0 place-items-center rounded-full border transition-[background-color,color,transform] duration-300 group-hover:rotate-45">
          <ArrowUpRight aria-hidden="true" className="size-3.5" />
        </span>
      </div>
      <p className="text-ink relative line-clamp-2 max-w-[16ch] text-[13px] leading-tight font-extrabold tracking-[-0.02em] sm:text-[14px]">
        {label}
      </p>
    </Link>
  )
}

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
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 sm:gap-3 lg:grid-cols-4 xl:grid-cols-5">
          {remaining.map((category) => (
            <RemainingCategoryTile key={category.id} category={category} locale={locale} />
          ))}
        </div>
      </div>
    </div>
  )
}
