import { Link } from '@tanstack/react-router'
import {
  ArrowRight,
  ChevronRight,
  Clock,
  Database,
  House,
  Inbox,
  LayoutGrid,
  Search,
  SlidersHorizontal,
  Sparkles,
} from 'lucide-react'

import { BrandLogo } from '#/components/BrandLogo'
import { CategoryVisual } from '#/components/CategoryVisual'
import { ResultCard } from '#/features/search/ResultCard'
import { RowEnrichmentProvider } from '#/features/search/row-enrichment-provider'
import {
  brandHubBreadcrumbItems,
  brandHubsForCategory,
  brandHubDescription,
  brandHubHeading,
  brandHubSearchState,
  brandHubVisibleItems,
  type BrandHubSeed,
} from '#/lib/brand-hubs'
import {
  TONE_CLASS,
  categoryIconFor,
  curatedCategoryTitle,
  getCuratedCategoryBySlug,
} from '#/lib/catalog'
import { cn } from '#/lib/cn'
import type { Category, Locale, SearchHubResult } from '#/lib/domain'
import { filterOptionLabel, type FilterSchema, type SelectFilterControl } from '#/lib/filters'
import { formatNumber } from '#/lib/format'
import { t } from '#/lib/i18n'
import type { SearchUrlState } from '#/lib/search-params'

interface BrandHubPageProps {
  locale: Locale
  seed: BrandHubSeed
  category: Category | null
  result: SearchHubResult
  filterSchema: FilterSchema
}

const MAX_MODELS = 16
const MAX_RELATED_BRANDS = 16

export function BrandHubPage({ locale, seed, category, result, filterSchema }: BrandHubPageProps) {
  const parent = getCuratedCategoryBySlug(seed.categoryHubSlug)
  const parentTitle = parent ? curatedCategoryTitle(parent, locale) : seed.categoryHubSlug
  const meta = categoryIconFor(seed.categoryId, category?.title ?? seed.displayName)
  const tone = TONE_CLASS[meta.tone]
  const totalLabel = formatNumber(result.total, locale)
  const resultsLabel = result.total === 1 ? t(locale, 'search.result') : t(locale, 'search.results')
  const heading = brandHubHeading(locale, seed)
  const brandSearch = brandHubSearchState(seed)
  const listings = brandHubVisibleItems(result)
  const related = brandHubsForCategory(seed.categoryId)
    .filter((item) => item.slug !== seed.slug)
    .slice(0, MAX_RELATED_BRANDS)

  const modelControl =
    seed.modelControlKey != null
      ? filterSchema.controls.find(
          (control): control is SelectFilterControl =>
            control.kind === 'select' && control.key === seed.modelControlKey,
        )
      : undefined
  const models =
    modelControl && seed.modelControlKey
      ? modelControl.options
          .filter((option) => option.parentValue === seed.value)
          .slice(0, MAX_MODELS)
      : []

  function modelState(value: string): SearchUrlState {
    const next = brandHubSearchState(seed)
    if (seed.modelControlKey) next[seed.modelControlKey] = value
    return next
  }

  const breadcrumb = brandHubBreadcrumbItems(locale, seed)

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
                {breadcrumb[0]?.name ?? t(locale, 'nav.home')}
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
                {breadcrumb[1]?.name ?? t(locale, 'nav.search')}
              </Link>
            </li>
            <li aria-hidden="true">
              <ChevronRight className="size-3.5 shrink-0" />
            </li>
            <li>
              <Link
                to="/$locale/c/$slug"
                params={{ locale, slug: seed.categoryHubSlug }}
                className="hover:text-cobalt inline-flex items-center gap-1.5 transition-colors"
              >
                <CategoryVisual
                  categoryId={seed.categoryId}
                  title={category?.title ?? seed.displayName}
                  size="2xs"
                  className="shrink-0"
                />
                {parentTitle}
              </Link>
            </li>
            <li aria-hidden="true">
              <ChevronRight className="size-3.5 shrink-0" />
            </li>
            <li aria-current="page">
              <span className="text-ink inline-flex items-center gap-1.5">
                <BrandLogo name={seed.brandLabel} size="sm" />
                {seed.displayName}
              </span>
            </li>
          </ol>
        </nav>

        <section
          aria-labelledby="brand-hub-title"
          className={cn(
            'relative mt-5 overflow-hidden rounded-[28px] border border-ink/10 p-6 sm:p-8',
            tone.soft,
          )}
        >
          <span
            aria-hidden="true"
            className="border-ink/[0.06] pointer-events-none absolute -right-12 -bottom-20 size-64 rounded-full border-[30px]"
          />
          <div className="relative min-w-0">
            <p className="text-ink/70 inline-flex items-center gap-1.5 text-xs font-bold tracking-[0.14em] uppercase">
              <Sparkles aria-hidden="true" className="size-3.5 shrink-0" />
              {locale === 'mk' ? 'Бренд' : 'Brand'}
            </p>

            <div className="mt-4 flex items-start gap-4">
              <span className="bg-surface/80 text-ink border-ink/10 grid size-14 shrink-0 place-items-center rounded-2xl border sm:size-16">
                <BrandLogo name={seed.brandLabel} size="lg" />
              </span>
              <h1
                id="brand-hub-title"
                className="font-display text-ink text-[clamp(1.95rem,4.4vw,3.5rem)] leading-[1.05] font-extrabold tracking-[-0.045em] text-balance"
              >
                {heading}
              </h1>
            </div>

            <p className="text-ink border-ink/15 bg-surface/80 mt-5 inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[13px] font-extrabold tabular-nums">
              <Database aria-hidden="true" className="text-ink/65 size-3.5 shrink-0" />
              {totalLabel} {resultsLabel}
            </p>

            <p className="text-ink/75 mt-4 max-w-[60ch] text-[15px] leading-relaxed sm:text-base">
              {brandHubDescription(locale, seed)}
            </p>

            <div className="mt-6 flex flex-wrap items-center gap-2.5">
              <Link
                to="/$locale/search"
                params={{ locale }}
                search={brandSearch}
                className="bg-cobalt text-surface hover:bg-cobalt-deep inline-flex h-11 items-center gap-2 rounded-full px-5 text-sm font-extrabold transition-colors"
              >
                <SlidersHorizontal aria-hidden="true" className="size-4 shrink-0" />
                {locale === 'mk' ? 'Отвори ги сите филтри' : 'Open all filters'}
              </Link>
              <Link
                to="/$locale/c/$slug"
                params={{ locale, slug: seed.categoryHubSlug }}
                className="border-ink/15 bg-surface/80 text-ink hover:border-ink hover:bg-surface inline-flex h-11 items-center gap-2 rounded-full border px-5 text-sm font-bold transition-colors"
              >
                <LayoutGrid aria-hidden="true" className="size-4 shrink-0" />
                {locale === 'mk' ? `Разгледај ${parentTitle}` : `Browse ${parentTitle}`}
              </Link>
            </div>
          </div>
        </section>

        {models.length > 0 && (
          <section aria-labelledby="brand-hub-models" className="mt-12 sm:mt-14">
            <div>
              <p className="text-cobalt inline-flex items-center gap-2 text-xs font-bold tracking-[0.14em] uppercase">
                <LayoutGrid aria-hidden="true" className="size-3.5 shrink-0" />
                {locale === 'mk' ? 'Избери модел' : 'Pick a model'}
              </p>
              <h2
                id="brand-hub-models"
                className="font-display mt-2 flex flex-wrap items-center gap-3 text-[clamp(1.45rem,2.5vw,2rem)] leading-tight font-extrabold tracking-[-0.04em]"
              >
                {locale === 'mk' ? 'Модели' : 'Models'}
                <span className="border-ink/15 bg-surface text-muted rounded-full border px-2.5 py-1 text-xs font-extrabold tabular-nums">
                  {formatNumber(models.length, locale)}
                </span>
              </h2>
            </div>

            <ul className="mt-5 flex flex-wrap gap-2">
              {models.map((option) => (
                <li key={option.value} className="max-w-full min-w-0">
                  <Link
                    to="/$locale/search"
                    params={{ locale }}
                    search={modelState(option.value)}
                    className="group border-line bg-surface text-ink hover:border-ink hover:shadow-tag inline-flex max-w-full items-center gap-2 rounded-full border py-1.5 pr-3 pl-3.5 text-sm font-bold transition-[border-color,box-shadow,transform] duration-200 hover:-translate-y-0.5"
                  >
                    <span className="min-w-0 truncate">
                      {filterOptionLabel(option, locale).text}
                    </span>
                    <ChevronRight
                      aria-hidden="true"
                      className="text-muted size-3.5 shrink-0 transition-transform group-hover:translate-x-0.5"
                    />
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}

        <section aria-labelledby="brand-hub-listings" className="mt-12 sm:mt-16">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="text-cobalt inline-flex items-center gap-2 text-xs font-bold tracking-[0.14em] uppercase">
                <Clock aria-hidden="true" className="size-3.5 shrink-0" />
                {locale === 'mk' ? 'Свежо за брендот' : 'Fresh for this brand'}
              </p>
              <h2
                id="brand-hub-listings"
                className="font-display mt-2 flex flex-wrap items-center gap-3 text-[clamp(1.55rem,2.8vw,2.35rem)] leading-tight font-extrabold tracking-[-0.04em]"
              >
                {locale === 'mk'
                  ? `Најнови ${seed.displayName} огласи`
                  : `Latest ${seed.displayName} listings`}
                <span className="border-ink/15 bg-surface text-muted rounded-full border px-2.5 py-1 text-xs font-extrabold tabular-nums">
                  {totalLabel}
                </span>
              </h2>
            </div>
            {listings.length > 0 && (
              <Link
                to="/$locale/search"
                params={{ locale }}
                search={brandSearch}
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
                  search={brandSearch}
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
                    ? `Моментално нема активни огласи за ${seed.displayName}.`
                    : `No active ${seed.displayName} listings right now.`}
                </h3>
                <p className="text-muted mt-2 text-sm leading-relaxed">
                  {locale === 'mk'
                    ? 'Отвори ги сите огласи и постави филтри или разгледај ја пошироката категорија.'
                    : 'Open all listings and set filters, or browse the broader category.'}
                </p>
              </div>
              <div className="flex flex-wrap justify-center gap-2">
                <Link
                  to="/$locale/search"
                  params={{ locale }}
                  search={{}}
                  className="bg-cobalt text-surface hover:bg-cobalt-deep inline-flex h-11 items-center gap-2 rounded-full px-5 text-sm font-extrabold transition-colors"
                >
                  <SlidersHorizontal aria-hidden="true" className="size-4 shrink-0" />
                  {locale === 'mk' ? 'Сите огласи' : 'All listings'}
                </Link>
                <Link
                  to="/$locale/c/$slug"
                  params={{ locale, slug: seed.categoryHubSlug }}
                  className="border-line bg-surface text-ink hover:border-ink inline-flex h-11 items-center gap-2 rounded-full border px-5 text-sm font-bold transition-colors"
                >
                  <LayoutGrid aria-hidden="true" className="size-4 shrink-0" />
                  {parentTitle}
                </Link>
              </div>
            </div>
          )}
        </section>

        {related.length > 0 && (
          <nav
            aria-label={locale === 'mk' ? 'Други брендови' : 'Related brands'}
            className="border-ink/10 bg-surface mt-14 rounded-[24px] border p-6 sm:p-7"
          >
            <p className="text-signal inline-flex items-center gap-2 text-xs font-bold tracking-[0.14em] uppercase">
              <LayoutGrid aria-hidden="true" className="size-3.5 shrink-0" />
              {locale === 'mk' ? 'Продолжи да разгледуваш' : 'Keep browsing'}
            </p>
            <h2 className="font-display mt-2 text-xl leading-tight font-extrabold tracking-[-0.03em] sm:text-2xl">
              {locale === 'mk' ? 'Други брендови' : 'Related brands'}
            </h2>
            <ul className="mt-4 flex flex-wrap gap-2">
              {related.map((item) => (
                <li key={item.slug} className="max-w-full min-w-0">
                  <Link
                    to="/$locale/b/$slug"
                    params={{ locale, slug: item.slug }}
                    className="group border-line bg-canvas text-ink hover:border-ink hover:bg-surface inline-flex max-w-full items-center gap-1.5 rounded-full border py-1 pr-3 pl-1 text-[13px] font-bold transition-colors"
                  >
                    <span className="border-line bg-surface grid size-6 shrink-0 place-items-center rounded-full border">
                      <BrandLogo name={item.brandLabel} size="sm" />
                    </span>
                    <span className="min-w-0 truncate">{item.displayName}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        )}
      </div>
    </RowEnrichmentProvider>
  )
}
