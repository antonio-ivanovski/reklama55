import { Link } from '@tanstack/react-router'
import {
  ArrowRight,
  ChevronDown,
  ChevronRight,
  Clock,
  Database,
  House,
  Inbox,
  Info,
  LayoutGrid,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
} from 'lucide-react'
import { useId, useState } from 'react'

import { CategoryVisual, CategoryVisualTile } from '#/components/CategoryVisual'
import { ResultCard } from '#/features/search/ResultCard'
import { RowEnrichmentProvider } from '#/features/search/row-enrichment-provider'
import {
  CURATED_CATEGORIES,
  TONE_CLASS,
  categoryIconFor,
  curatedCategoryTitle,
  type CuratedCategory,
} from '#/lib/catalog'
import { categoryChildren, categoryOptionLabel } from '#/lib/categories'
import { cn } from '#/lib/cn'
import type { Category, Locale, SearchHubResult, Taxonomy } from '#/lib/domain'
import { formatNumber } from '#/lib/format'
import { t } from '#/lib/i18n'
import type { SearchUrlState } from '#/lib/search-params'
import { visibleSearchAds } from '#/lib/seo'

interface CategoryHubPageProps {
  locale: Locale
  category: CuratedCategory
  result: SearchHubResult
  taxonomy: Taxonomy
  state: SearchUrlState
}

const SUBCATEGORY_PREVIEW_COUNT = 12
const MAX_LISTINGS = 12

export function CategoryHubPage({
  locale,
  category,
  result,
  taxonomy,
  state,
}: CategoryHubPageProps) {
  const title = curatedCategoryTitle(category, locale)
  const tone = TONE_CLASS[category.tone]
  const totalLabel = formatNumber(result.total, locale)
  const children = categoryChildren(taxonomy.categories, category.id)
  const listings = visibleSearchAds(result, MAX_LISTINGS)
  const related = CURATED_CATEGORIES.filter((item) => item.id !== category.id)
  const searchLabel = t(locale, 'nav.search')
  const filtersLabel = locale === 'mk' ? 'Отвори ги сите филтри' : 'Open all filters'
  const allListingsLabel = locale === 'mk' ? 'Пребарај низ сите огласи' : 'Search all listings'

  return (
    <RowEnrichmentProvider>
      <div className="mx-auto w-full max-w-[1320px] px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
        <nav aria-label={locale === 'mk' ? 'Патека' : 'Breadcrumb'}>
          <ol className="text-muted flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[13px] font-semibold">
            <li>
              <Link
                to="/$locale"
                params={{ locale }}
                className="hover:text-cobalt inline-flex items-center gap-1.5 transition-colors"
              >
                <House aria-hidden="true" className="size-3.5 shrink-0" />
                {t(locale, 'nav.home')}
              </Link>
            </li>
            <li aria-hidden="true">
              <ChevronRight className="size-3.5 shrink-0" />
            </li>
            <li>
              <Link
                to="/$locale/search"
                params={{ locale }}
                search={{}}
                className="hover:text-cobalt inline-flex items-center gap-1.5 transition-colors"
              >
                <Search aria-hidden="true" className="size-3.5 shrink-0" />
                {searchLabel}
              </Link>
            </li>
            <li aria-hidden="true">
              <ChevronRight className="size-3.5 shrink-0" />
            </li>
            <li aria-current="page">
              <span className="text-ink inline-flex items-center gap-1.5">
                <CategoryVisual
                  categoryId={category.id}
                  title={title}
                  size="2xs"
                  className="shrink-0"
                />
                {title}
              </span>
            </li>
          </ol>
        </nav>

        <section
          aria-labelledby="category-hub-title"
          className={cn(
            'relative mt-5 overflow-hidden rounded-[28px] border border-ink/10 p-6 sm:p-8',
            tone.soft,
          )}
        >
          <span
            aria-hidden="true"
            className="border-ink/[0.06] pointer-events-none absolute -right-12 -bottom-20 size-64 rounded-full border-[30px]"
          />
          <div className="relative grid gap-6 lg:grid-cols-[1.4fr_0.6fr] lg:items-center">
            <div className="min-w-0">
              <p className="text-ink/70 inline-flex items-center gap-1.5 text-xs font-bold tracking-[0.14em] uppercase">
                <Sparkles aria-hidden="true" className="size-3.5 shrink-0" />
                {locale === 'mk' ? 'Категорија' : 'Category'}
              </p>

              <div className="mt-4 flex items-start gap-4">
                <span
                  className={cn(
                    'bg-surface/80 grid size-14 shrink-0 place-items-center rounded-2xl border border-ink/10 sm:size-16',
                  )}
                >
                  <CategoryVisual categoryId={category.id} title={title} size="lg" />
                </span>
                <h1
                  id="category-hub-title"
                  className="font-display text-ink text-[clamp(1.95rem,4.4vw,3.5rem)] leading-[1.05] font-extrabold tracking-[-0.045em] text-balance"
                >
                  {title}
                </h1>
              </div>

              <p className="text-ink/75 mt-4 max-w-[60ch] text-[15px] leading-relaxed sm:text-base">
                {locale === 'mk'
                  ? `${totalLabel} активни огласи во ${title}. Прегледај ги најновите понуди, спореди цени и отвори ги сите филтри за да најдеш точно што бараш.`
                  : `${totalLabel} active listings in ${title}. Browse the latest offers, compare prices and open all filters to find exactly what you need.`}
              </p>

              <div className="mt-6 flex flex-wrap items-center gap-2.5">
                <Link
                  to="/$locale/search"
                  params={{ locale }}
                  search={state}
                  className="bg-cobalt text-surface hover:bg-cobalt-deep inline-flex h-11 items-center gap-2 rounded-full px-5 text-sm font-extrabold transition-colors"
                >
                  <SlidersHorizontal aria-hidden="true" className="size-4 shrink-0" />
                  {filtersLabel}
                </Link>
                <Link
                  to="/$locale/search"
                  params={{ locale }}
                  search={{}}
                  className="border-ink/15 bg-surface/80 text-ink hover:border-ink hover:bg-surface inline-flex h-11 items-center gap-2 rounded-full border px-5 text-sm font-bold transition-colors"
                >
                  <Search aria-hidden="true" className="size-4 shrink-0" />
                  {allListingsLabel}
                </Link>
              </div>
            </div>

            <aside
              aria-label={locale === 'mk' ? 'Статистика за категоријата' : 'Category stats'}
              className="hidden lg:block"
            >
              <div className="border-ink bg-surface shadow-card relative rotate-[1.4deg] rounded-[24px] border-2 p-6">
                <span className="rounded-tag border-ink bg-surface shadow-tag absolute -top-3 right-5 inline-flex -rotate-3 items-center gap-1.5 border-2 px-3 py-1.5 text-[11px] font-extrabold tracking-[0.1em] uppercase">
                  <Database aria-hidden="true" className="size-3.5 shrink-0" />
                  {t(locale, 'home.trust.source')}
                </span>
                <p className="text-ink/65 mt-1 text-[11px] font-extrabold tracking-[0.16em] uppercase">
                  {locale === 'mk' ? 'Активни огласи' : 'Active listings'}
                </p>
                <p className="font-display text-ink mt-2 text-[clamp(2.4rem,3.6vw,3.3rem)] leading-none font-extrabold tracking-[-0.06em] tabular-nums">
                  {totalLabel}
                </p>
                <dl className="border-ink/25 mt-5 grid grid-cols-2 gap-4 border-t-2 border-dashed pt-4 text-sm">
                  <div>
                    <dt className="text-ink/60 inline-flex items-center gap-1.5 font-semibold">
                      <LayoutGrid aria-hidden="true" className="size-3.5 shrink-0" />
                      {locale === 'mk' ? 'Поткатегории' : 'Subcategories'}
                    </dt>
                    <dd className="font-display mt-1 text-xl font-extrabold tabular-nums">
                      {formatNumber(children.length, locale)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-ink/60 inline-flex items-center gap-1.5 font-semibold">
                      <Clock aria-hidden="true" className="size-3.5 shrink-0" />
                      {locale === 'mk' ? 'Подредено' : 'Sorted'}
                    </dt>
                    <dd className="mt-1 text-sm leading-snug font-bold">
                      {locale === 'mk' ? 'Најнови прво' : 'Newest first'}
                    </dd>
                  </div>
                </dl>
              </div>
            </aside>
          </div>
        </section>

        {children.length > 0 && (
          <SubcategoryDirectory key={category.id} locale={locale} items={children} />
        )}

        <section aria-labelledby="category-hub-listings" className="mt-12 sm:mt-16">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="text-cobalt inline-flex items-center gap-2 text-xs font-bold tracking-[0.14em] uppercase">
                <Clock aria-hidden="true" className="size-3.5 shrink-0" />
                {locale === 'mk' ? 'Свежо во категоријата' : 'Fresh in this category'}
              </p>
              <h2
                id="category-hub-listings"
                className="font-display mt-2 flex flex-wrap items-center gap-3 text-[clamp(1.55rem,2.8vw,2.35rem)] leading-tight font-extrabold tracking-[-0.04em]"
              >
                {locale === 'mk' ? 'Најнови огласи' : 'Latest listings'}
                <span className="border-ink/15 bg-surface text-muted rounded-full border px-2.5 py-1 text-xs font-extrabold tabular-nums">
                  {totalLabel}
                </span>
              </h2>
            </div>
            {listings.length > 0 && (
              <Link
                to="/$locale/search"
                params={{ locale }}
                search={state}
                className="text-ink hover:text-cobalt inline-flex shrink-0 items-center gap-1.5 text-sm font-bold transition-colors"
              >
                {locale === 'mk' ? 'Види ги сите' : 'See all'}
                <ArrowRight aria-hidden="true" className="size-4 shrink-0" />
              </Link>
            )}
          </div>

          {listings.length > 0 ? (
            <>
              <div className="mt-6 grid grid-cols-1 gap-x-5 gap-y-8 sm:grid-cols-2 xl:grid-cols-3">
                {listings.map((ad, index) => (
                  <ResultCard key={ad.id} ad={ad} locale={locale} priority={index < 3} />
                ))}
              </div>
              <div className="mt-9 flex justify-center">
                <Link
                  to="/$locale/search"
                  params={{ locale }}
                  search={state}
                  className="border-ink bg-surface text-ink hover:bg-butter shadow-tag inline-flex h-11 items-center gap-2 rounded-full border-2 px-5 text-sm font-extrabold transition-colors"
                >
                  {locale === 'mk'
                    ? `Види ги сите ${totalLabel} огласи`
                    : `See all ${totalLabel} listings`}
                  <ArrowRight aria-hidden="true" className="size-4 shrink-0" />
                </Link>
              </div>
            </>
          ) : (
            <div className="rounded-card border-ink/20 bg-surface mt-6 flex flex-col items-center gap-4 border border-dashed px-6 py-14 text-center">
              <span className="border-ink bg-butter shadow-tag grid size-14 place-items-center rounded-2xl border-2">
                <Inbox aria-hidden="true" className="size-6" />
              </span>
              <div className="max-w-md">
                <h3 className="text-lg font-extrabold tracking-[-0.02em]">
                  {locale === 'mk'
                    ? 'Моментално нема активни огласи во оваа категорија.'
                    : 'No active listings in this category right now.'}
                </h3>
                <p className="text-muted mt-2 text-sm leading-relaxed">
                  {locale === 'mk'
                    ? 'Отвори ги сите огласи и постави филтри или разгледај поширока категорија.'
                    : 'Open all listings and set filters, or browse a broader category.'}
                </p>
              </div>
              <Link
                to="/$locale/search"
                params={{ locale }}
                search={{}}
                className="bg-cobalt text-surface hover:bg-cobalt-deep inline-flex h-11 items-center gap-2 rounded-full px-5 text-sm font-extrabold transition-colors"
              >
                <SlidersHorizontal aria-hidden="true" className="size-4 shrink-0" />
                {allListingsLabel}
              </Link>
            </div>
          )}
        </section>

        <section className="mt-14 grid gap-5 lg:grid-cols-[1.15fr_0.85fr]">
          <div className="border-ink/10 bg-surface rounded-[24px] border p-6 sm:p-7">
            <p className="text-cobalt inline-flex items-center gap-2 text-xs font-bold tracking-[0.14em] uppercase">
              <Info aria-hidden="true" className="size-3.5 shrink-0" />
              {locale === 'mk' ? 'За категоријата' : 'About this category'}
            </p>
            <h2 className="font-display mt-2 text-xl leading-tight font-extrabold tracking-[-0.03em] sm:text-2xl">
              {locale === 'mk' ? `${title} на reklama55` : `${title} on reklama55`}
            </h2>
            <p className="text-muted mt-3 max-w-[62ch] text-sm leading-relaxed">
              {locale === 'mk'
                ? `Оваа страница ги собира најновите активни огласи од категоријата ${title} достапни преку Reklama5. reklama55 е независен, некомерцијален експеримент: податоците доаѓаат од Reklama5, а промотивните огласи се означени одделно од органските. За да го стесниш изборот, отвори ги сите филтри или пребарај по клучни зборови, локација и цена.`
                : `This page gathers the latest active ${title} listings available through Reklama5. reklama55 is an independent, non-commercial experiment: data comes from Reklama5, and promoted listings are labelled separately from organic ones. To narrow things down, open all filters or search by keyword, location and price.`}
            </p>
            <ul className="mt-5 flex flex-wrap gap-2">
              {[
                { icon: Database, label: t(locale, 'home.trust.source') },
                { icon: Clock, label: locale === 'mk' ? 'Најнови прво' : 'Newest first' },
                {
                  icon: ShieldCheck,
                  label: locale === 'mk' ? 'Независен експеримент' : 'Independent experiment',
                },
              ].map((item) => {
                const Icon = item.icon
                return (
                  <li
                    key={item.label}
                    className="border-line bg-canvas text-ink/80 inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[13px] font-semibold"
                  >
                    <Icon aria-hidden="true" className="text-muted size-3.5 shrink-0" />
                    {item.label}
                  </li>
                )
              })}
            </ul>
          </div>

          <nav
            aria-label={locale === 'mk' ? 'Други категории' : 'Other categories'}
            className="border-ink/10 bg-surface rounded-[24px] border p-6 sm:p-7"
          >
            <p className="text-signal inline-flex items-center gap-2 text-xs font-bold tracking-[0.14em] uppercase">
              <LayoutGrid aria-hidden="true" className="size-3.5 shrink-0" />
              {locale === 'mk' ? 'Продолжи да разгледуваш' : 'Keep browsing'}
            </p>
            <h2 className="font-display mt-2 text-xl leading-tight font-extrabold tracking-[-0.03em] sm:text-2xl">
              {locale === 'mk' ? 'Други категории' : 'Other categories'}
            </h2>
            <ul className="mt-4 flex flex-wrap gap-2">
              {related.map((item) => (
                <li key={item.id} className="max-w-full min-w-0">
                  <Link
                    to="/$locale/c/$slug"
                    params={{ locale, slug: item.slug }}
                    className="group border-line bg-canvas text-ink hover:border-ink hover:bg-surface inline-flex max-w-full items-center gap-1.5 rounded-full border py-1 pr-3 pl-1 text-[13px] font-bold transition-colors"
                  >
                    <CategoryVisualTile
                      categoryId={item.id}
                      title={curatedCategoryTitle(item, locale)}
                      tone={item.tone}
                      visualSize="2xs"
                      className="size-6 rounded-full"
                    />
                    <span className="min-w-0 truncate">{curatedCategoryTitle(item, locale)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        </section>
      </div>
    </RowEnrichmentProvider>
  )
}

function SubcategoryCard({ locale, child }: { locale: Locale; child: Category }) {
  const label = categoryOptionLabel(locale, child)
  const presentation = categoryIconFor(child.id, child.title)
  return (
    <li className="min-w-0">
      <Link
        to="/$locale/search"
        params={{ locale }}
        search={{ cat: child.id }}
        title={label}
        className="group border-ink/10 bg-surface text-ink hover:border-ink/30 hover:shadow-card focus-visible:outline-ink flex h-full min-h-18 min-w-0 items-center gap-3 rounded-2xl border p-2 pr-3.5 transition-[transform,border-color,box-shadow] duration-200 hover:-translate-y-0.5 focus-visible:outline-2 focus-visible:outline-offset-2"
      >
        <CategoryVisualTile
          categoryId={child.id}
          title={child.title}
          tone={presentation.tone}
          visualSize="lg"
          className="size-14 rounded-2xl"
        />
        <span className="min-w-0 flex-1 text-[15px] leading-snug font-bold tracking-[-0.01em] text-pretty break-words">
          {label}
        </span>
        <ChevronRight
          aria-hidden="true"
          className="text-muted group-hover:text-cobalt size-4 shrink-0 transition-[color,transform] duration-200 group-hover:translate-x-0.5"
        />
      </Link>
    </li>
  )
}

function SubcategoryDirectory({ locale, items }: { locale: Locale; items: Category[] }) {
  const [expanded, setExpanded] = useState(false)
  const panelId = useId()
  const preview = items.slice(0, SUBCATEGORY_PREVIEW_COUNT)
  const overflow = items.slice(SUBCATEGORY_PREVIEW_COUNT)
  const hiddenCount = overflow.length
  const toggleLabel = expanded
    ? locale === 'mk'
      ? 'Прикажи помалку'
      : 'Show fewer'
    : locale === 'mk'
      ? `Уште ${formatNumber(hiddenCount, locale)} ${hiddenCount === 1 ? 'поткатегорија' : 'поткатегории'}`
      : `${formatNumber(hiddenCount, locale)} more ${hiddenCount === 1 ? 'subcategory' : 'subcategories'}`

  return (
    <section aria-labelledby="category-hub-subcategories" className="mt-12 sm:mt-14">
      <div>
        <p className="text-cobalt inline-flex items-center gap-2 text-xs font-bold tracking-[0.14em] uppercase">
          <LayoutGrid aria-hidden="true" className="size-3.5 shrink-0" />
          {locale === 'mk' ? 'Разгледај потесно' : 'Narrow it down'}
        </p>
        <h2
          id="category-hub-subcategories"
          className="font-display mt-2 flex scroll-mt-24 flex-wrap items-center gap-3 text-[clamp(1.45rem,2.5vw,2rem)] leading-tight font-extrabold tracking-[-0.04em]"
        >
          {locale === 'mk' ? 'Поткатегории' : 'Subcategories'}
          <span className="border-ink/15 bg-surface text-muted rounded-full border px-2.5 py-1 text-xs font-extrabold tabular-nums">
            {formatNumber(items.length, locale)}
          </span>
        </h2>
      </div>

      <ul className="mt-5 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {preview.map((child) => (
          <SubcategoryCard key={child.id} locale={locale} child={child} />
        ))}
      </ul>

      {hiddenCount > 0 && (
        <>
          <div
            id={panelId}
            hidden={!expanded}
            ref={expanded ? focusFirstSubcategory : undefined}
            className="mt-2.5"
          >
            <ul className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {overflow.map((child) => (
                <SubcategoryCard key={child.id} locale={locale} child={child} />
              ))}
            </ul>
          </div>
          <div className="mt-4 flex justify-center">
            <button
              type="button"
              aria-expanded={expanded}
              aria-controls={panelId}
              onClick={() => setExpanded((value) => !value)}
              className="border-ink/15 bg-surface text-ink hover:border-ink hover:bg-butter/30 focus-visible:outline-ink inline-flex min-h-11 items-center gap-2 rounded-full border px-4 text-sm font-extrabold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2"
            >
              <LayoutGrid aria-hidden="true" className="text-muted size-4 shrink-0" />
              {toggleLabel}
              <ChevronDown
                aria-hidden="true"
                className={cn(
                  'size-4 shrink-0 transition-transform duration-200',
                  expanded && 'rotate-180',
                )}
              />
            </button>
          </div>
        </>
      )}
    </section>
  )
}

function focusFirstSubcategory(panel: HTMLDivElement | null) {
  panel?.querySelector('a')?.focus()
}
