import { Link } from '@tanstack/react-router'
import {
  ArrowRight,
  ChartLine,
  ChevronRight,
  Compass,
  House,
  Info,
  LayoutGrid,
  MapPin,
  Search,
  Sparkles,
} from 'lucide-react'

import { BrandLogo } from '#/components/BrandLogo'
import { CategoryVisualTile } from '#/components/CategoryVisual'
import { BRAND_HUBS, brandHubCategoryTitle, type BrandHubSeed } from '#/lib/brand-hubs'
import {
  BROWSE_CATEGORIES,
  BROWSE_CITIES,
  BROWSE_CITY_GUIDE_LANDINGS,
  browseCategoryCityGuideLandings,
  browseCityGuideLandings,
  browseIndexAbout,
  browseIndexHeading,
  browseIndexIntro,
  browseLandingHeading,
  type BrowseCategorySeed,
} from '#/lib/browse'
import { CURATED_CATEGORIES, curatedCategoryTitle } from '#/lib/catalog'
import type { Locale } from '#/lib/domain'
import { formatNumber } from '#/lib/format'
import { t } from '#/lib/i18n'
import { PRICE_GUIDES, priceGuideSummary } from '#/lib/price-guides'

import { BrowseCategoryTile, BrowseCityTile } from './BrowseVisuals'

interface BrandGroup {
  slug: string
  title: string
  brands: BrandHubSeed[]
}

function groupBrandHubs(locale: Locale): BrandGroup[] {
  const bySlug = new Map<string, BrandGroup>()
  for (const seed of BRAND_HUBS) {
    const existing = bySlug.get(seed.categoryHubSlug)
    if (existing) {
      existing.brands.push(seed)
      continue
    }
    bySlug.set(seed.categoryHubSlug, {
      slug: seed.categoryHubSlug,
      title: brandHubCategoryTitle(seed, locale),
      brands: [seed],
    })
  }
  return [...bySlug.values()]
}

function categoryCityGuideCount(category: BrowseCategorySeed): number {
  return browseCategoryCityGuideLandings(category).length
}

export function BrowseIndexPage({ locale }: { locale: Locale }) {
  const mk = locale === 'mk'
  const brands = groupBrandHubs(locale)

  return (
    <div className="mx-auto w-full max-w-[1320px] px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
      <nav aria-label={mk ? 'Патека' : 'Breadcrumb'}>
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
          <li aria-current="page">
            <span className="text-ink inline-flex items-center gap-1.5">
              <LayoutGrid aria-hidden="true" className="size-3.5 shrink-0" />
              {t(locale, 'category.browse')}
            </span>
          </li>
        </ol>
      </nav>

      <section
        aria-labelledby="browse-index-title"
        className="border-line bg-surface rounded-card mt-5 border p-6 sm:p-8"
      >
        <div className="grid gap-6 lg:grid-cols-[1.35fr_0.65fr] lg:items-center">
          <div className="min-w-0">
            <p className="text-muted inline-flex items-center gap-1.5 text-xs font-bold">
              <Compass aria-hidden="true" className="size-3.5 shrink-0" />
              {mk ? 'Именик за разгледување' : 'Browse directory'}
            </p>

            <div className="mt-4 flex items-start gap-4">
              <span className="border-line bg-canvas text-ink grid size-14 shrink-0 place-items-center rounded-xl border sm:size-16">
                <LayoutGrid aria-hidden="true" className="size-7 shrink-0" />
              </span>
              <h1
                id="browse-index-title"
                className="text-ink text-2xl leading-tight font-extrabold tracking-[-0.02em] text-balance sm:text-3xl"
              >
                {browseIndexHeading(locale)}
              </h1>
            </div>

            <p className="text-muted mt-4 max-w-[64ch] text-[15px] leading-relaxed sm:text-base">
              {browseIndexIntro(locale)}
            </p>

            <div className="mt-6 flex flex-wrap items-center gap-2.5">
              <Link
                to="/$locale/search"
                params={{ locale }}
                search={{}}
                className="bg-cobalt text-surface hover:bg-cobalt-deep inline-flex h-11 items-center gap-2 rounded-full px-5 text-sm font-extrabold transition-colors"
              >
                <Search aria-hidden="true" className="size-4 shrink-0" />
                {mk ? 'Пребарај сите огласи' : 'Search all listings'}
              </Link>
              <a
                href="#browse-cities"
                className="border-line bg-surface text-ink hover:border-ink inline-flex h-11 items-center gap-2 rounded-full border px-5 text-sm font-bold transition-colors"
              >
                <MapPin aria-hidden="true" className="size-4 shrink-0" />
                {mk ? 'Разгледај по град' : 'Browse by city'}
              </a>
              <Link
                to="/$locale/prices"
                params={{ locale }}
                className="border-line bg-surface text-ink hover:border-ink inline-flex h-11 items-center gap-2 rounded-full border px-5 text-sm font-bold transition-colors"
              >
                <ChartLine aria-hidden="true" className="size-4 shrink-0" />
                {mk ? 'Ценовни водичи' : 'Price guides'}
              </Link>
            </div>
          </div>

          <aside
            aria-label={mk ? 'Што содржи именикот' : 'What the directory contains'}
            className="border-line bg-canvas/60 rounded-xl border p-5"
          >
            <p className="text-muted inline-flex items-center gap-1.5 text-xs font-semibold">
              <Sparkles aria-hidden="true" className="size-3.5 shrink-0" />
              {mk ? 'Куриран преглед' : 'Curated overview'}
            </p>
            <dl className="mt-4 grid grid-cols-3 gap-3">
              <div>
                <dt className="text-muted text-xs leading-snug font-semibold">
                  {mk ? 'Категории' : 'Categories'}
                </dt>
                <dd className="text-ink mt-1 text-2xl leading-none font-extrabold tracking-[-0.02em] tabular-nums">
                  {formatNumber(BROWSE_CATEGORIES.length, locale)}
                </dd>
              </div>
              <div>
                <dt className="text-muted text-xs leading-snug font-semibold">
                  {mk ? 'Градови' : 'Cities'}
                </dt>
                <dd className="text-ink mt-1 text-2xl leading-none font-extrabold tracking-[-0.02em] tabular-nums">
                  {formatNumber(BROWSE_CITIES.length, locale)}
                </dd>
              </div>
              <div>
                <dt className="text-muted text-xs leading-snug font-semibold">
                  {mk ? 'Градски водичи' : 'City guides'}
                </dt>
                <dd className="text-ink mt-1 text-2xl leading-none font-extrabold tracking-[-0.02em] tabular-nums">
                  {formatNumber(BROWSE_CITY_GUIDE_LANDINGS.length, locale)}
                </dd>
              </div>
            </dl>
            <p className="border-line text-muted mt-4 border-t pt-3 text-xs leading-relaxed">
              {mk
                ? 'Броевите важат само за курираниот именик, не се пазарни статистики. Податоците за огласите доаѓаат од Reklama5.'
                : 'These numbers describe the curated directory only, not market statistics. Listing data comes from Reklama5.'}
            </p>
          </aside>
        </div>
      </section>

      <section
        aria-labelledby="browse-categories-title"
        id="browse-categories"
        className="mt-12 scroll-mt-24 sm:mt-14"
      >
        <div>
          <p className="text-cobalt inline-flex items-center gap-2 text-xs font-bold">
            <LayoutGrid aria-hidden="true" className="size-3.5 shrink-0" />
            {mk ? 'Категории' : 'Categories'}
          </p>
          <h2
            id="browse-categories-title"
            className="mt-2 flex scroll-mt-24 flex-wrap items-center gap-3 text-xl leading-tight font-extrabold tracking-[-0.04em] sm:text-2xl"
          >
            {mk ? 'Избери категорија' : 'Pick a category'}
            <span className="border-line bg-surface text-muted rounded-full border px-2.5 py-1 text-xs font-extrabold tabular-nums">
              {formatNumber(BROWSE_CATEGORIES.length, locale)}
            </span>
          </h2>
          <p className="text-muted mt-2 max-w-[68ch] text-sm leading-relaxed">
            {mk
              ? 'Секоја категорија има своја страница со најнови активни огласи низ Македонија, а избраните категории водат и до градски водичи.'
              : 'Every category has its own page with the latest active listings across North Macedonia, and selected categories also lead to city guides.'}
          </p>
        </div>

        <ul className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {BROWSE_CATEGORIES.map((category) => {
            const label = mk ? category.mk : category.en
            const cityGuides = categoryCityGuideCount(category)
            return (
              <li key={category.id} className="min-w-0">
                <Link
                  to="/$locale/browse/$slug"
                  params={{ locale, slug: category.slug }}
                  className="group border-line bg-surface hover:border-ink hover:shadow-card rounded-card focus-visible:outline-ink flex h-full flex-col border p-5 transition-[border-color,box-shadow,transform] duration-200 hover:-translate-y-0.5 focus-visible:outline-2 focus-visible:outline-offset-2"
                >
                  <div className="flex items-start gap-3">
                    <BrowseCategoryTile
                      category={category}
                      locale={locale}
                      visualSize="lg"
                      className="size-14 rounded-xl"
                    />
                    <div className="min-w-0 flex-1">
                      <h3 className="text-ink text-lg leading-snug font-extrabold tracking-[-0.02em] text-balance">
                        {label}
                      </h3>
                      <p className="text-muted mt-1 text-[11px] font-bold tracking-[0.1em] uppercase">
                        {cityGuides > 0
                          ? mk
                            ? `${formatNumber(cityGuides, locale)} градски водичи`
                            : `${formatNumber(cityGuides, locale)} city guides`
                          : mk
                            ? 'Низ Македонија'
                            : 'Across North Macedonia'}
                      </p>
                    </div>
                  </div>
                  <p className="text-muted mt-3 flex-1 text-sm leading-relaxed">
                    {mk ? category.focusMk : category.focusEn}
                  </p>
                  <span className="text-cobalt mt-4 inline-flex items-center gap-1.5 text-sm font-bold">
                    {mk ? 'Види ги огласите' : 'Browse listings'}
                    <ArrowRight
                      aria-hidden="true"
                      className="size-4 shrink-0 transition-transform duration-200 group-hover:translate-x-0.5"
                    />
                  </span>
                </Link>
              </li>
            )
          })}
        </ul>
      </section>

      <section
        aria-labelledby="browse-cities-title"
        id="browse-cities"
        className="mt-12 scroll-mt-24 sm:mt-14"
      >
        <div>
          <p className="text-cobalt inline-flex items-center gap-2 text-xs font-bold">
            <MapPin aria-hidden="true" className="size-3.5 shrink-0" />
            {mk ? 'Градови' : 'Cities'}
          </p>
          <h2
            id="browse-cities-title"
            className="mt-2 flex scroll-mt-24 flex-wrap items-center gap-3 text-xl leading-tight font-extrabold tracking-[-0.04em] sm:text-2xl"
          >
            {mk ? 'Градови и градски водичи' : 'Cities and city guides'}
            <span className="border-line bg-surface text-muted rounded-full border px-2.5 py-1 text-xs font-extrabold tabular-nums">
              {formatNumber(BROWSE_CITIES.length, locale)}
            </span>
          </h2>
          <p className="text-muted mt-2 max-w-[68ch] text-sm leading-relaxed">
            {mk
              ? 'Отвори ги сите огласи во град или скокни директно во еден од четирите градски водичи: автомобили, станови, мобилни телефони и лаптопи.'
              : 'Open all listings in a city or jump straight into one of its four city guides: cars, apartments, mobile phones and laptops.'}
          </p>
        </div>

        <ul className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {BROWSE_CITIES.map((city) => {
            const cityLabel = mk ? city.mk : city.en
            const guides = browseCityGuideLandings(city)
            return (
              <li
                key={city.id}
                className="border-line bg-surface rounded-card flex min-w-0 flex-col border p-4 sm:p-5"
              >
                <Link
                  to="/$locale/browse/$slug"
                  params={{ locale, slug: city.slug }}
                  className="group focus-visible:outline-ink flex items-center gap-3 rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2"
                >
                  <BrowseCityTile city={city} size="md" />
                  <span className="min-w-0 flex-1">
                    <span className="text-ink block text-lg leading-snug font-extrabold tracking-[-0.02em]">
                      {cityLabel}
                    </span>
                    <span className="text-muted mt-0.5 block text-xs font-semibold">
                      {mk ? 'Сите огласи во градот' : 'All listings in the city'}
                    </span>
                  </span>
                  <ChevronRight
                    aria-hidden="true"
                    className="text-muted group-hover:text-cobalt size-4 shrink-0 transition-[color,transform] duration-200 group-hover:translate-x-0.5"
                  />
                </Link>

                <div className="border-line mt-4 border-t pt-3">
                  <p className="text-muted text-[11px] font-bold tracking-[0.12em] uppercase">
                    {mk ? 'Градски водичи' : 'City guides'}
                  </p>
                  <ul className="mt-2 flex flex-wrap gap-1.5">
                    {guides.map((guide) => (
                      <li key={guide.slug} className="max-w-full min-w-0">
                        <Link
                          to="/$locale/browse/$slug"
                          params={{ locale, slug: guide.slug }}
                          aria-label={browseLandingHeading(locale, guide)}
                          className="border-line bg-canvas text-ink hover:border-ink hover:bg-surface inline-flex max-w-full items-center rounded-full border px-2.5 py-1 text-xs font-bold transition-colors"
                        >
                          <span className="min-w-0 truncate">
                            {mk ? guide.category.mk : guide.category.en}
                          </span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                </div>
              </li>
            )
          })}
        </ul>
      </section>

      <section aria-labelledby="browse-hubs-title" className="mt-12 sm:mt-14">
        <div>
          <p className="text-cobalt inline-flex items-center gap-2 text-xs font-bold">
            <LayoutGrid aria-hidden="true" className="size-3.5 shrink-0" />
            {mk ? 'Постоечки водичи' : 'Existing hubs'}
          </p>
          <h2
            id="browse-hubs-title"
            className="mt-2 flex flex-wrap items-center gap-3 text-xl leading-tight font-extrabold tracking-[-0.04em] sm:text-2xl"
          >
            {mk ? 'Категориски и бренд водичи' : 'Category and brand hubs'}
          </h2>
          <p className="text-muted mt-2 max-w-[68ch] text-sm leading-relaxed">
            {mk
              ? 'Категориските водичи групираат цели гранки со поткатегории, а бренд водичите собираат модели за автомобили, телефони, компјутери, таблети, телевизори и фотоапарати.'
              : 'Category hubs group whole branches with subcategories, while brand hubs gather models for cars, phones, computers, tablets, TVs and cameras.'}
          </p>
        </div>

        <div className="mt-6 grid gap-5">
          <div className="border-line bg-surface rounded-card border p-5 sm:p-6">
            <h3 className="text-ink text-lg leading-snug font-extrabold tracking-[-0.02em]">
              {mk ? 'Категориски водичи' : 'Category hubs'}
            </h3>
            <p className="text-muted mt-1 max-w-[68ch] text-sm leading-relaxed">
              {mk
                ? `${formatNumber(CURATED_CATEGORIES.length, locale)} главни гранки со поткатегории, локации и активни огласи.`
                : `${formatNumber(CURATED_CATEGORIES.length, locale)} main branches with subcategories, locations and active listings.`}
            </p>
            <ul className="mt-4 flex flex-wrap gap-2">
              {CURATED_CATEGORIES.map((category) => {
                const label = curatedCategoryTitle(category, locale)
                return (
                  <li key={category.id} className="max-w-full min-w-0">
                    <Link
                      to="/$locale/c/$slug"
                      params={{ locale, slug: category.slug }}
                      className="group border-line bg-canvas text-ink hover:border-ink inline-flex max-w-full items-center gap-1.5 rounded-full border py-1 pr-3 pl-1 text-[13px] font-bold transition-colors"
                    >
                      <CategoryVisualTile
                        categoryId={category.id}
                        title={label}
                        tone={category.tone}
                        visualSize="2xs"
                        className="size-6 rounded-full"
                      />
                      <span className="min-w-0 truncate">{label}</span>
                    </Link>
                  </li>
                )
              })}
            </ul>
          </div>

          <div className="border-line bg-surface rounded-card border p-5 sm:p-6">
            <h3 className="text-ink text-lg leading-snug font-extrabold tracking-[-0.02em]">
              {mk ? 'Бренд водичи' : 'Brand hubs'}
            </h3>
            <p className="text-muted mt-1 max-w-[68ch] text-sm leading-relaxed">
              {mk
                ? `${formatNumber(BRAND_HUBS.length, locale)} брендови со проверени филтри и страници по модел.`
                : `${formatNumber(BRAND_HUBS.length, locale)} brands with verified filters and model pages.`}
            </p>
            <div className="mt-4 grid gap-x-6 gap-y-5 sm:grid-cols-2 xl:grid-cols-3">
              {brands.map((group) => (
                <div key={group.slug} className="min-w-0">
                  <p className="text-muted text-[11px] font-bold tracking-[0.1em] uppercase">
                    <Link
                      to="/$locale/c/$slug"
                      params={{ locale, slug: group.slug }}
                      className="hover:text-cobalt transition-colors"
                    >
                      {group.title}
                    </Link>
                  </p>
                  <ul className="mt-2 flex flex-wrap gap-1.5">
                    {group.brands.map((brand) => (
                      <li key={brand.slug} className="max-w-full min-w-0">
                        <Link
                          to="/$locale/b/$slug"
                          params={{ locale, slug: brand.slug }}
                          className="border-line bg-canvas text-ink hover:border-ink inline-flex max-w-full items-center gap-1.5 rounded-full border py-1 pr-2.5 pl-1 text-xs font-bold transition-colors"
                        >
                          <span className="border-line bg-surface grid size-5 shrink-0 place-items-center rounded-full border">
                            <BrandLogo name={brand.brandLabel} size="xs" />
                          </span>
                          <span className="min-w-0 truncate">{brand.displayName}</span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      <section aria-labelledby="browse-guides-title" className="mt-12 sm:mt-14">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-cobalt inline-flex items-center gap-2 text-xs font-bold">
              <ChartLine aria-hidden="true" className="size-3.5 shrink-0" />
              {mk ? 'Цени' : 'Prices'}
            </p>
            <h2
              id="browse-guides-title"
              className="mt-2 flex flex-wrap items-center gap-3 text-xl leading-tight font-extrabold tracking-[-0.04em] sm:text-2xl"
            >
              {mk ? 'Ценовни водичи' : 'Price guides'}
              <span className="border-line bg-surface text-muted rounded-full border px-2.5 py-1 text-xs font-extrabold tabular-nums">
                {formatNumber(PRICE_GUIDES.length, locale)}
              </span>
            </h2>
            <p className="text-muted mt-2 max-w-[68ch] text-sm leading-relaxed">
              {mk
                ? 'Проценети цени по години за популарни автомобилски модели, изградени од слични активни огласи. Не се официјална проценка на вредноста.'
                : 'Estimated prices by year for popular car models, built from comparable active listings. Not an official valuation.'}
            </p>
          </div>
          <Link
            to="/$locale/prices"
            params={{ locale }}
            className="text-ink hover:text-cobalt inline-flex shrink-0 items-center gap-1.5 text-sm font-bold transition-colors"
          >
            {mk ? 'Сите ценовни водичи' : 'All price guides'}
            <ArrowRight aria-hidden="true" className="size-4 shrink-0" />
          </Link>
        </div>

        <ul className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {PRICE_GUIDES.map((seed) => (
            <li key={seed.slug} className="min-w-0">
              <Link
                to="/$locale/prices/$slug"
                params={{ locale, slug: seed.slug }}
                className="group border-line bg-surface hover:border-ink hover:shadow-card rounded-card focus-visible:outline-ink flex h-full flex-col border p-5 transition-[border-color,box-shadow,transform] duration-200 hover:-translate-y-0.5 focus-visible:outline-2 focus-visible:outline-offset-2"
              >
                <div className="flex items-center gap-3">
                  <span className="border-line bg-canvas text-ink grid size-11 shrink-0 place-items-center rounded-xl border">
                    <BrandLogo name={seed.brandName} size="md" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-muted text-[11px] font-extrabold">{seed.brandName}</p>
                    <h3 className="text-ink mt-0.5 text-lg leading-snug font-extrabold tracking-[-0.03em]">
                      {seed.brandName} {seed.modelName}
                    </h3>
                  </div>
                </div>
                <p className="text-muted mt-3 flex-1 text-sm leading-relaxed">
                  {priceGuideSummary(locale, seed)}
                </p>
                <span className="text-cobalt mt-4 inline-flex items-center gap-1.5 text-sm font-bold">
                  {mk ? 'Види цени по години' : 'See prices by year'}
                  <ArrowRight
                    aria-hidden="true"
                    className="size-4 shrink-0 transition-transform duration-200 group-hover:translate-x-0.5"
                  />
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <section
        aria-labelledby="browse-about-title"
        className="border-line bg-surface rounded-card mt-12 border p-6 sm:mt-14 sm:p-7"
      >
        <p className="text-cobalt inline-flex items-center gap-2 text-xs font-bold">
          <Info aria-hidden="true" className="size-3.5 shrink-0" />
          {mk ? 'За именикот' : 'About this directory'}
        </p>
        <h2
          id="browse-about-title"
          className="mt-2 text-xl leading-tight font-extrabold tracking-[-0.03em] sm:text-2xl"
        >
          {mk ? 'Како функционира именикот' : 'How this directory works'}
        </h2>
        <p className="text-muted mt-3 max-w-[72ch] text-sm leading-relaxed">
          {browseIndexAbout(locale)}
        </p>
      </section>
    </div>
  )
}
