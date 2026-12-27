import { Link } from '@tanstack/react-router'
import {
  ArrowRight,
  ChevronRight,
  Clock,
  Database,
  House,
  Inbox,
  Info,
  LayoutGrid,
  MapPin,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
} from 'lucide-react'

import { CategoryVisual } from '#/components/CategoryVisual'
import { SubjectVisual } from '#/components/SubjectVisual'
import { ResultCard } from '#/features/search/ResultCard'
import { RowEnrichmentProvider } from '#/features/search/row-enrichment-provider'
import { brandHubsForCategory } from '#/lib/brand-hubs'
import {
  BROWSE_CATEGORIES,
  BROWSE_CITIES,
  BROWSE_MAX_LISTINGS,
  browseCategoryCityGuideLandings,
  browseCategoryHeading,
  browseCityGuideLandings,
  browseCityHeading,
  browseLandingAbout,
  browseLandingBreadcrumbItems,
  browseLandingHeading,
  browseLandingIntro,
  browseLandingKindLabel,
  browseLandingVisibleItems,
  browseSearchState,
  type BrowseLanding,
} from '#/lib/browse'
import { curatedCategoryTitle, getCuratedCategoryBySlug } from '#/lib/catalog'
import type { Locale, SearchPageResult } from '#/lib/domain'
import { formatNumber } from '#/lib/format'
import { t } from '#/lib/i18n'
import { PRICE_GUIDES } from '#/lib/price-guides'

import { BrowseCategoryTile, BrowseCityTile } from './BrowseVisuals'

interface BrowseLandingPageProps {
  locale: Locale
  landing: BrowseLanding
  result: SearchPageResult
}

type RelatedRoute =
  | '/$locale/browse/$slug'
  | '/$locale/c/$slug'
  | '/$locale/b/$slug'
  | '/$locale/prices/$slug'

interface RelatedLink {
  key: string
  label: string
  to: RelatedRoute
  slug: string
}

interface RelatedSection {
  key: string
  title: string
  links: RelatedLink[]
}

function parentHub(landing: BrowseLanding): { slug: string } | null {
  if (!landing.category) return null
  const hub = getCuratedCategoryBySlug(landing.category.parentHubSlug)
  if (!hub) return null
  return { slug: hub.slug }
}

function parentHubTitle(locale: Locale, landing: BrowseLanding): string {
  if (!landing.category) return ''
  const hub = getCuratedCategoryBySlug(landing.category.parentHubSlug)
  return hub ? curatedCategoryTitle(hub, locale) : landing.category.parentHubSlug
}

function buildRelatedSections(locale: Locale, landing: BrowseLanding): RelatedSection[] {
  const mk = locale === 'mk'
  const sections: RelatedSection[] = []
  const categoryLabel = landing.category ? (mk ? landing.category.mk : landing.category.en) : ''
  const cityLabel = landing.city ? (mk ? landing.city.mk : landing.city.en) : ''

  const pushSection = (section: RelatedSection) => {
    if (section.links.length > 0) sections.push(section)
  }

  const categoryLink: RelatedLink[] = landing.category
    ? [
        {
          key: `category:${landing.category.slug}`,
          label: browseCategoryHeading(locale, landing.category),
          to: '/$locale/browse/$slug',
          slug: landing.category.slug,
        },
      ]
    : []
  const cityLink: RelatedLink[] = landing.city
    ? [
        {
          key: `city:${landing.city.slug}`,
          label: browseCityHeading(locale, landing.city),
          to: '/$locale/browse/$slug',
          slug: landing.city.slug,
        },
      ]
    : []
  const parentLink: RelatedLink[] = landing.category
    ? [
        {
          key: `hub:${landing.category.parentHubSlug}`,
          label: mk
            ? `Категориски водич: ${parentHubTitle(locale, landing)}`
            : `Category hub: ${parentHubTitle(locale, landing)}`,
          to: '/$locale/c/$slug',
          slug: landing.category.parentHubSlug,
        },
      ]
    : []

  if (landing.kind === 'category') {
    pushSection({
      key: 'context',
      title: mk ? 'Главен категориски водич' : 'Parent category hub',
      links: parentLink,
    })
    const relatedCategories = BROWSE_CATEGORIES.filter(
      (category) =>
        category.id !== landing.category.id &&
        category.parentHubSlug === landing.category.parentHubSlug,
    ).map((category) => ({
      key: `related-category:${category.slug}`,
      label: browseCategoryHeading(locale, category),
      to: '/$locale/browse/$slug' as const,
      slug: category.slug,
    }))
    pushSection({
      key: 'related-categories',
      title: mk ? 'Слични категории' : 'Related categories',
      links: relatedCategories,
    })
  } else if (landing.kind === 'city-category') {
    pushSection({
      key: 'context',
      title: mk ? 'Град и категорија' : 'City and category',
      links: [...cityLink, ...categoryLink, ...parentLink],
    })
  }

  if (landing.city) {
    const sameCity = browseCityGuideLandings(landing.city)
      .filter((guide) => guide.slug !== landing.slug)
      .map((guide) => ({
        key: `same-city:${guide.slug}`,
        label: browseLandingHeading(locale, guide),
        to: '/$locale/browse/$slug' as const,
        slug: guide.slug,
      }))
    pushSection({
      key: 'same-city',
      title: mk ? `Градски водичи во ${cityLabel}` : `City guides in ${cityLabel}`,
      links: sameCity,
    })
  }

  if (landing.category?.cityGuide) {
    const sameCategory = browseCategoryCityGuideLandings(landing.category)
      .filter((guide) => guide.slug !== landing.slug)
      .map((guide) => ({
        key: `same-category:${guide.slug}`,
        label: browseLandingHeading(locale, guide),
        to: '/$locale/browse/$slug' as const,
        slug: guide.slug,
      }))
    pushSection({
      key: 'same-category',
      title: mk ? `${categoryLabel} по градови` : `${categoryLabel} by city`,
      links: sameCategory,
    })
  }

  if (landing.kind === 'city') {
    const otherCities = BROWSE_CITIES.filter((city) => city.id !== landing.city.id).map((city) => ({
      key: `other-city:${city.slug}`,
      label: browseCityHeading(locale, city),
      to: '/$locale/browse/$slug' as const,
      slug: city.slug,
    }))
    pushSection({
      key: 'other-cities',
      title: mk ? 'Други градови' : 'Other cities',
      links: otherCities,
    })
    pushSection({
      key: 'all-categories',
      title: mk ? 'Категории низ Македонија' : 'Categories across North Macedonia',
      links: BROWSE_CATEGORIES.map((category) => ({
        key: `all-category:${category.slug}`,
        label: browseCategoryHeading(locale, category),
        to: '/$locale/browse/$slug' as const,
        slug: category.slug,
      })),
    })
  }

  if (landing.category) {
    const brandLinks = brandHubsForCategory(landing.category.id).map((brand) => ({
      key: `brand:${brand.slug}`,
      label: brand.displayName,
      to: '/$locale/b/$slug' as const,
      slug: brand.slug,
    }))
    pushSection({
      key: 'brand-hubs',
      title: mk ? `Бренд водичи за ${categoryLabel}` : `${categoryLabel} brand hubs`,
      links: brandLinks,
    })

    if (landing.category.id === 24) {
      const guideLinks = PRICE_GUIDES.map((seed) => ({
        key: `price-guide:${seed.slug}`,
        label: `${seed.brandName} ${seed.modelName}`,
        to: '/$locale/prices/$slug' as const,
        slug: seed.slug,
      }))
      pushSection({
        key: 'price-guides',
        title: mk ? 'Ценовни водичи за автомобили' : 'Car price guides',
        links: guideLinks,
      })
    }
  }

  return sections
}

function breadcrumbVisual(locale: Locale, landing: BrowseLanding) {
  if (landing.category) {
    return (
      <CategoryVisual
        categoryId={landing.category.id}
        title={locale === 'mk' ? landing.category.mk : landing.category.en}
        size="2xs"
        className="shrink-0"
      />
    )
  }
  return <SubjectVisual slug="map-pin" size="2xs" className="shrink-0" />
}

export function BrowseLandingPage({ locale, landing, result }: BrowseLandingPageProps) {
  const mk = locale === 'mk'
  const heading = browseLandingHeading(locale, landing)
  const totalLabel = formatNumber(result.total, locale)
  const resultsLabel = result.total === 1 ? t(locale, 'search.result') : t(locale, 'search.results')
  const visible = browseLandingVisibleItems(result, BROWSE_MAX_LISTINGS)
  const searchState = browseSearchState(landing)
  const breadcrumb = browseLandingBreadcrumbItems(locale, landing)
  const related = buildRelatedSections(locale, landing)
  const categoryLabel = landing.category ? (mk ? landing.category.mk : landing.category.en) : ''
  const cityLabel = landing.city ? (mk ? landing.city.mk : landing.city.en) : ''
  const hub = landing.category ? parentHub(landing) : null
  const hubTitle = parentHubTitle(locale, landing)
  const kindLabel = browseLandingKindLabel(locale, landing)

  return (
    <RowEnrichmentProvider>
      <div className="mx-auto w-full max-w-[1320px] px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
        <nav aria-label={mk ? 'Патека' : 'Breadcrumb'}>
          <ol className="text-muted flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[13px] font-semibold">
            {breadcrumb.map((item, index) => {
              const last = index === breadcrumb.length - 1
              return (
                <li
                  key={item.path}
                  aria-current={last ? 'page' : undefined}
                  className="inline-flex items-center gap-1.5"
                >
                  {index > 0 && (
                    <span aria-hidden="true" className="inline-flex">
                      <ChevronRight className="size-3.5 shrink-0" />
                    </span>
                  )}
                  {last ? (
                    <span className="text-ink inline-flex items-center gap-1.5">
                      {breadcrumbVisual(locale, landing)}
                      {item.name}
                    </span>
                  ) : (
                    <a
                      href={item.path}
                      className="hover:text-cobalt inline-flex items-center gap-1.5 transition-colors"
                    >
                      {index === 0 ? (
                        <House aria-hidden="true" className="size-3.5 shrink-0" />
                      ) : index === 1 ? (
                        <LayoutGrid aria-hidden="true" className="size-3.5 shrink-0" />
                      ) : (
                        <MapPin aria-hidden="true" className="size-3.5 shrink-0" />
                      )}
                      {item.name}
                    </a>
                  )}
                </li>
              )
            })}
          </ol>
        </nav>

        <section
          aria-labelledby="browse-landing-title"
          className="border-line bg-surface rounded-card mt-5 border p-6 sm:p-8"
        >
          <div className="grid gap-6 lg:grid-cols-[1.4fr_0.6fr] lg:items-center">
            <div className="min-w-0">
              <p className="text-muted inline-flex items-center gap-1.5 text-xs font-bold">
                <Sparkles aria-hidden="true" className="size-3.5 shrink-0" />
                {mk ? 'Водич за разгледување' : 'Browse guide'}
                <span aria-hidden="true">·</span>
                {kindLabel}
              </p>

              <div className="mt-4 flex items-start gap-4">
                {landing.category ? (
                  <BrowseCategoryTile
                    category={landing.category}
                    locale={locale}
                    visualSize="lg"
                    className="size-14 rounded-xl sm:size-16"
                  />
                ) : (
                  <BrowseCityTile city={landing.city} size="lg" />
                )}
                <h1
                  id="browse-landing-title"
                  className="text-ink text-2xl leading-tight font-extrabold tracking-[-0.02em] text-balance sm:text-3xl"
                >
                  {heading}
                </h1>
              </div>

              <p className="border-line bg-canvas text-ink mt-5 inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[13px] font-bold tabular-nums">
                <Database aria-hidden="true" className="text-muted size-3.5 shrink-0" />
                {totalLabel} {resultsLabel}
              </p>

              <p className="text-muted mt-4 max-w-[62ch] text-[15px] leading-relaxed sm:text-base">
                {browseLandingIntro(locale, landing, result.total)}
              </p>

              <div className="mt-6 flex flex-wrap items-center gap-2.5">
                <Link
                  to="/$locale/search"
                  params={{ locale }}
                  search={{ ...landing.state, mode: 'all' }}
                  className="bg-cobalt text-surface hover:bg-cobalt-deep inline-flex h-11 items-center gap-2 rounded-full px-5 text-sm font-bold transition-colors"
                >
                  <SlidersHorizontal aria-hidden="true" className="size-4 shrink-0" />
                  {mk ? 'Отвори ги сите филтри' : 'Open all filters'}
                </Link>
                {landing.kind === 'city-category' ? (
                  <Link
                    to="/$locale/browse/$slug"
                    params={{ locale, slug: landing.city.slug }}
                    className="border-line bg-surface text-ink hover:border-ink inline-flex h-11 items-center gap-2 rounded-full border px-5 text-sm font-bold transition-colors"
                  >
                    <MapPin aria-hidden="true" className="size-4 shrink-0" />
                    {mk ? `Сите огласи во ${cityLabel}` : `All listings in ${cityLabel}`}
                  </Link>
                ) : landing.kind === 'category' && hub ? (
                  <Link
                    to="/$locale/c/$slug"
                    params={{ locale, slug: hub.slug }}
                    className="border-line bg-surface text-ink hover:border-ink inline-flex h-11 items-center gap-2 rounded-full border px-5 text-sm font-bold transition-colors"
                  >
                    <LayoutGrid aria-hidden="true" className="size-4 shrink-0" />
                    {mk ? `Разгледај ${hubTitle}` : `Browse ${hubTitle}`}
                  </Link>
                ) : (
                  <Link
                    to="/$locale/search"
                    params={{ locale }}
                    search={{}}
                    className="border-line bg-surface text-ink hover:border-ink inline-flex h-11 items-center gap-2 rounded-full border px-5 text-sm font-bold transition-colors"
                  >
                    <Search aria-hidden="true" className="size-4 shrink-0" />
                    {mk ? 'Сите огласи' : 'All listings'}
                  </Link>
                )}
              </div>
            </div>

            <aside aria-label={mk ? 'Опсег на водичот' : 'Guide scope'} className="hidden lg:block">
              <div className="border-line bg-canvas/60 rounded-xl border p-5">
                <p className="text-muted inline-flex items-center gap-1.5 text-xs font-semibold">
                  <Database aria-hidden="true" className="size-3.5 shrink-0" />
                  {t(locale, 'home.trust.source')}
                </p>
                <p className="text-muted mt-3 text-xs font-semibold">
                  {mk ? 'Активни огласи' : 'Active listings'}
                </p>
                <p className="text-ink mt-1 text-2xl leading-none font-extrabold tracking-[-0.02em] tabular-nums sm:text-3xl">
                  {totalLabel}
                </p>
                <dl className="border-line mt-4 grid gap-3 border-t pt-4 text-sm">
                  <div>
                    <dt className="text-muted text-xs font-semibold">
                      {t(locale, 'search.category')}
                    </dt>
                    <dd className="mt-0.5 font-bold break-words">
                      {categoryLabel || t(locale, 'search.allCategories')}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-muted text-xs font-semibold">{t(locale, 'search.city')}</dt>
                    <dd className="mt-0.5 font-bold break-words">
                      {cityLabel || t(locale, 'search.allCities')}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-muted inline-flex items-center gap-1.5 text-xs font-semibold">
                      <Clock aria-hidden="true" className="size-3.5 shrink-0" />
                      {mk ? 'Подредено' : 'Sorted'}
                    </dt>
                    <dd className="mt-0.5 font-bold">{mk ? 'Најнови прво' : 'Newest first'}</dd>
                  </div>
                </dl>
              </div>
            </aside>
          </div>
        </section>

        <section aria-labelledby="browse-landing-listings" className="mt-12 sm:mt-16">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="text-cobalt inline-flex items-center gap-2 text-xs font-bold">
                <Clock aria-hidden="true" className="size-3.5 shrink-0" />
                {mk ? 'Свежо во водичот' : 'Fresh in this guide'}
              </p>
              <h2
                id="browse-landing-listings"
                className="mt-2 flex flex-wrap items-center gap-3 text-xl leading-tight font-extrabold tracking-[-0.04em] sm:text-2xl"
              >
                {mk ? 'Најнови огласи' : 'Latest listings'}
                <span className="border-line bg-surface text-muted rounded-full border px-2.5 py-1 text-xs font-extrabold tabular-nums">
                  {totalLabel}
                </span>
              </h2>
            </div>
            {visible.length > 0 && (
              <Link
                to="/$locale/search"
                params={{ locale }}
                search={searchState}
                className="text-ink hover:text-cobalt inline-flex shrink-0 items-center gap-1.5 text-sm font-bold transition-colors"
              >
                {mk ? 'Отвори во пребарување · Цена ↑' : 'Open in search · Price ↑'}
                <ArrowRight aria-hidden="true" className="size-4 shrink-0" />
              </Link>
            )}
          </div>

          {visible.length > 0 ? (
            <>
              <div className="mt-6 grid grid-cols-1 gap-x-5 gap-y-8 sm:grid-cols-2 xl:grid-cols-3">
                {visible.map((ad, index) => (
                  <ResultCard key={ad.id} ad={ad} locale={locale} priority={index < 3} />
                ))}
              </div>
              <div className="mt-9 flex flex-col items-center gap-2 text-center">
                <Link
                  to="/$locale/search"
                  params={{ locale }}
                  search={{ ...landing.state, mode: 'all' }}
                  className="border-line bg-surface text-ink hover:bg-canvas inline-flex h-11 items-center gap-2 rounded-full border px-5 text-sm font-extrabold transition-colors"
                >
                  {mk ? `Отвори ги сите ${totalLabel} огласи` : `Open all ${totalLabel} listings`}
                  <ArrowRight aria-hidden="true" className="size-4 shrink-0" />
                </Link>
                <p className="text-muted max-w-[58ch] text-xs leading-relaxed">
                  {mk
                    ? `Прикажани се најновите ${formatNumber(visible.length, locale)} огласи. Повеќе резултати, филтри и сортирање има во пребарувањето.`
                    : `Showing the latest ${formatNumber(visible.length, locale)} listings. More results, filters and sorting are available in search.`}
                </p>
              </div>
            </>
          ) : (
            <div className="rounded-card border-line bg-surface mt-6 flex flex-col items-center gap-4 border border-dashed px-6 py-14 text-center">
              <span className="border-line bg-canvas text-ink grid size-14 place-items-center rounded-xl border">
                <Inbox aria-hidden="true" className="size-6" />
              </span>
              <div className="max-w-md">
                <h3 className="text-lg font-extrabold tracking-[-0.02em]">
                  {mk
                    ? 'Моментално нема активни огласи тука.'
                    : 'No active listings here right now.'}
                </h3>
                <p className="text-muted mt-2 text-sm leading-relaxed">
                  {mk
                    ? 'Пробај поширока локација или категорија, или отвори го именикот за разгледување.'
                    : 'Try a broader location or category, or open the browse directory.'}
                </p>
              </div>
              <div className="flex flex-wrap justify-center gap-2">
                {landing.kind === 'city-category' && (
                  <>
                    <Link
                      to="/$locale/browse/$slug"
                      params={{ locale, slug: landing.city.slug }}
                      className="border-line bg-surface text-ink hover:border-ink inline-flex h-11 items-center gap-2 rounded-full border px-5 text-sm font-bold transition-colors"
                    >
                      <MapPin aria-hidden="true" className="size-4 shrink-0" />
                      {mk ? `Сите огласи во ${cityLabel}` : `All listings in ${cityLabel}`}
                    </Link>
                    <Link
                      to="/$locale/browse/$slug"
                      params={{ locale, slug: landing.category.slug }}
                      className="border-line bg-surface text-ink hover:border-ink inline-flex h-11 items-center gap-2 rounded-full border px-5 text-sm font-bold transition-colors"
                    >
                      <LayoutGrid aria-hidden="true" className="size-4 shrink-0" />
                      {mk
                        ? `${categoryLabel} низ Македонија`
                        : `${categoryLabel} across North Macedonia`}
                    </Link>
                  </>
                )}
                <Link
                  to="/$locale/browse"
                  params={{ locale }}
                  className="bg-cobalt text-surface hover:bg-cobalt-deep inline-flex h-11 items-center gap-2 rounded-full px-5 text-sm font-extrabold transition-colors"
                >
                  <LayoutGrid aria-hidden="true" className="size-4 shrink-0" />
                  {mk ? 'Отвори го именикот' : 'Open the directory'}
                </Link>
                <Link
                  to="/$locale/search"
                  params={{ locale }}
                  search={{}}
                  className="border-line bg-surface text-ink hover:border-ink inline-flex h-11 items-center gap-2 rounded-full border px-5 text-sm font-bold transition-colors"
                >
                  <Search aria-hidden="true" className="size-4 shrink-0" />
                  {mk ? 'Сите огласи' : 'All listings'}
                </Link>
              </div>
            </div>
          )}
        </section>

        <section className="mt-14 grid gap-5 lg:grid-cols-[1.15fr_0.85fr]">
          <div className="border-line bg-surface rounded-card border p-6 sm:p-7">
            <p className="text-cobalt inline-flex items-center gap-2 text-xs font-bold">
              <Info aria-hidden="true" className="size-3.5 shrink-0" />
              {mk ? 'За овој водич' : 'About this guide'}
            </p>
            <h2 className="mt-2 text-xl leading-tight font-extrabold tracking-[-0.03em] sm:text-2xl">
              {mk ? `${heading} на reklama55` : `${heading} on reklama55`}
            </h2>
            <p className="text-muted mt-3 max-w-[64ch] text-sm leading-relaxed">
              {browseLandingAbout(locale, landing)}
            </p>
            <ul className="mt-5 flex flex-wrap gap-2">
              {[
                { icon: Database, label: t(locale, 'home.trust.source') },
                { icon: Clock, label: mk ? 'Најнови прво' : 'Newest first' },
                {
                  icon: ShieldCheck,
                  label: mk ? 'Независен експеримент' : 'Independent experiment',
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
            aria-label={mk ? 'Продолжи да разгледуваш' : 'Keep browsing'}
            className="border-line bg-surface rounded-card border p-6 sm:p-7"
          >
            <p className="text-cobalt inline-flex items-center gap-2 text-xs font-bold">
              <LayoutGrid aria-hidden="true" className="size-3.5 shrink-0" />
              {mk ? 'Продолжи да разгледуваш' : 'Keep browsing'}
            </p>
            <h2 className="mt-2 text-xl leading-tight font-extrabold tracking-[-0.03em] sm:text-2xl">
              {mk ? 'Поврзани водичи' : 'Related guides'}
            </h2>
            {related.length > 0 ? (
              <div className="mt-4 flex flex-col gap-4">
                {related.map((section) => (
                  <div key={section.key} className="min-w-0">
                    <h3 className="text-muted text-[11px] font-bold tracking-[0.1em] uppercase">
                      {section.title}
                    </h3>
                    <ul className="mt-2 flex flex-wrap gap-1.5">
                      {section.links.map((item) => (
                        <li key={item.key} className="max-w-full min-w-0">
                          <Link
                            to={item.to}
                            params={{ locale, slug: item.slug }}
                            className="border-line bg-canvas text-ink hover:border-ink hover:bg-surface focus-visible:outline-ink inline-flex max-w-full items-center rounded-full border px-3 py-1.5 text-[13px] font-bold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2"
                          >
                            <span className="min-w-0 truncate">{item.label}</span>
                          </Link>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-muted mt-3 text-sm leading-relaxed">
                {mk
                  ? 'Отвори го именикот за да најдеш повеќе градови, категории и водичи.'
                  : 'Open the directory to find more cities, categories and guides.'}
              </p>
            )}
            <div className="border-line mt-6 flex flex-wrap gap-2 border-t pt-4">
              <Link
                to="/$locale/browse"
                params={{ locale }}
                className="border-line bg-canvas text-ink hover:border-ink inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-[13px] font-bold transition-colors"
              >
                <LayoutGrid aria-hidden="true" className="size-3.5 shrink-0" />
                {mk ? 'Сите водичи за разгледување' : 'All browse guides'}
              </Link>
              <Link
                to="/$locale/search"
                params={{ locale }}
                search={{}}
                className="border-line bg-canvas text-ink hover:border-ink inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-[13px] font-bold transition-colors"
              >
                <Search aria-hidden="true" className="size-3.5 shrink-0" />
                {mk ? 'Сите огласи' : 'All listings'}
              </Link>
            </div>
          </nav>
        </section>
      </div>
    </RowEnrichmentProvider>
  )
}
