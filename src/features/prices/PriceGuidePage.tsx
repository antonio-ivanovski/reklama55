import {
  ArrowRight,
  BookOpen,
  ChartNoAxesColumnIncreasing,
  Check,
  ChevronRight,
  Clock,
  Database,
  House,
  Inbox,
  Info,
  LayoutGrid,
  Search,
  SlidersHorizontal,
  Tag,
  TriangleAlert,
} from 'lucide-react'

import { BrandLogo } from '#/components/BrandLogo'
import { CategoryVisual } from '#/components/CategoryVisual'
import { ResultCard } from '#/features/search/ResultCard'
import { RowEnrichmentProvider } from '#/features/search/row-enrichment-provider'
import { getCuratedCategoryBySlug } from '#/lib/catalog'
import { formatPriceInCurrency, type DisplayCurrency } from '#/lib/currency'
import type { Locale } from '#/lib/domain'
import { formatNumber } from '#/lib/format'
import { t } from '#/lib/i18n'
import type { ComparableCriterion } from '#/lib/price-context'
import {
  priceGuideBreadcrumbItems,
  priceGuideBuyingHeading,
  priceGuideCategoryTitle,
  priceGuideComparisonHeading,
  priceGuideEditorial,
  priceGuideHeading,
  priceGuideIndexHeading,
  priceGuideIndexPath,
  priceGuideLimitations,
  priceGuideLimitationsIntro,
  priceGuideLimitationsTitle,
  priceGuideMethodologyIntro,
  priceGuideMethodologySteps,
  priceGuideMethodologyTitle,
  priceGuideModelGuideHeading,
  priceGuidePath,
  priceGuideRelatedHeading,
  priceGuideRelatedIntro,
  priceGuideSummary,
  priceGuideYearBandLabel,
  type PriceGuideData,
  type PriceGuideSeed,
} from '#/lib/price-guides'
import { buildSearchQueryString, type SearchUrlState } from '#/lib/search-params'
import { useLocalDisplayCurrency } from '#/lib/use-local-store'

interface PriceGuidePageProps {
  locale: Locale
  seed: PriceGuideSeed
  data: PriceGuideData
}

const CHIP_CLASS =
  'border-line bg-canvas text-ink/85 inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-bold'

function formatGuidePrice(value: number, locale: Locale, displayCurrency: DisplayCurrency) {
  return formatPriceInCurrency(
    { kind: 'fixed', amount: value, currency: 'EUR', previousAmount: null },
    locale,
    displayCurrency,
  )
}

function criterionText(criterion: ComparableCriterion, locale: Locale): string {
  if (locale === 'en') {
    return `${criterion.labelEn ?? criterion.label}: ${criterion.valueEn ?? criterion.value}`
  }
  return `${criterion.label}: ${criterion.value}`
}

function unavailableCopy(
  locale: Locale,
  reason: 'unknown-guide' | 'model-unavailable' | 'upstream-unavailable',
) {
  if (reason === 'model-unavailable') {
    return locale === 'mk'
      ? {
          title: 'Овој модел моментално не е достапен во филтрите.',
          body: 'Не можеме да ги провериме опциите за овој модел во изворните филтри. Разгледај ги огласите за брендот или сите возила.',
        }
      : {
          title: 'This model is not available in the filters right now.',
          body: 'We cannot confirm this model in the source filter options right now. Browse the brand listings or all vehicles instead.',
        }
  }
  if (reason === 'upstream-unavailable') {
    return locale === 'mk'
      ? {
          title: 'Ценовните податоци моментално не се достапни.',
          body: 'Изворот не одговори. Пробај повторно за неколку минути или разгледај ги активните огласи.',
        }
      : {
          title: 'Price data is unavailable right now.',
          body: 'The source did not respond. Try again in a few minutes or browse the active listings.',
        }
  }
  return locale === 'mk'
    ? {
        title: 'Овој ценовен водич не постои.',
        body: 'Провери ја адресата или отвори ја листата на ценовни водичи.',
      }
    : {
        title: 'This price guide does not exist.',
        body: 'Check the address or open the list of price guides.',
      }
}

export function PriceGuidePage({ locale, seed, data }: PriceGuidePageProps) {
  const displayCurrency = useLocalDisplayCurrency()
  const mk = locale === 'mk'
  const category = getCuratedCategoryBySlug(seed.categoryHubSlug)
  const categoryTitle = priceGuideCategoryTitle(seed, locale)
  const breadcrumb = priceGuideBreadcrumbItems(locale, seed)
  const editorial = priceGuideEditorial(locale, seed)
  const categoryHref = `/${locale}/c/${seed.categoryHubSlug}`
  const brandHref = `/${locale}/b/${seed.brandHubSlug}`
  const indexHref = priceGuideIndexPath(locale)

  let searchState: SearchUrlState = { cat: seed.categoryId }
  if (data.available) {
    searchState = data.searchState
  } else {
    searchState[seed.brandFilterKey] = seed.brandValue
  }
  const searchHref = `/${locale}/search${buildSearchQueryString(searchState)}`
  const label = `${seed.brandName} ${seed.modelName}`

  return (
    <RowEnrichmentProvider>
      <div className="mx-auto w-full max-w-[1320px] px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
        <nav aria-label={mk ? 'Патека' : 'Breadcrumb'}>
          <ol className="text-muted flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[13px] font-semibold">
            <li>
              <a
                href={`/${locale}`}
                className="hover:text-cobalt inline-flex items-center gap-1.5 transition-colors"
              >
                <House aria-hidden="true" className="size-3.5 shrink-0" />
                {breadcrumb[0]?.name ?? t(locale, 'nav.home')}
              </a>
            </li>
            <li aria-hidden="true">
              <ChevronRight className="size-3.5 shrink-0" />
            </li>
            <li>
              <a
                href={`/${locale}/search`}
                className="hover:text-cobalt inline-flex items-center gap-1.5 transition-colors"
              >
                <Search aria-hidden="true" className="size-3.5 shrink-0" />
                {breadcrumb[1]?.name ?? t(locale, 'nav.search')}
              </a>
            </li>
            <li aria-hidden="true">
              <ChevronRight className="size-3.5 shrink-0" />
            </li>
            <li>
              <a
                href={categoryHref}
                className="hover:text-cobalt inline-flex items-center gap-1.5 transition-colors"
              >
                <CategoryVisual
                  categoryId={category?.id ?? seed.categoryId}
                  title={categoryTitle}
                  size="2xs"
                  className="shrink-0"
                />
                {breadcrumb[2]?.name ?? categoryTitle}
              </a>
            </li>
            <li aria-hidden="true">
              <ChevronRight className="size-3.5 shrink-0" />
            </li>
            <li>
              <a
                href={brandHref}
                className="hover:text-cobalt inline-flex items-center gap-1.5 transition-colors"
              >
                <BrandLogo name={seed.brandName} size="sm" />
                {breadcrumb[3]?.name ?? seed.brandName}
              </a>
            </li>
            <li aria-hidden="true">
              <ChevronRight className="size-3.5 shrink-0" />
            </li>
            <li aria-current="page">
              <span className="text-ink inline-flex items-center gap-1.5">
                {breadcrumb[4]?.name ?? label}
              </span>
            </li>
          </ol>
        </nav>

        <section
          aria-labelledby="price-guide-title"
          className="border-line bg-surface rounded-card mt-5 border p-6 sm:p-8"
        >
          <div className="min-w-0">
            <p className="text-muted inline-flex items-center gap-1.5 text-xs font-bold">
              <ChartNoAxesColumnIncreasing aria-hidden="true" className="size-3.5 shrink-0" />
              {mk ? 'Ценовен водич' : 'Price guide'}
            </p>
            <div className="mt-4 flex items-start gap-4">
              <span className="border-line bg-canvas text-ink grid size-14 shrink-0 place-items-center rounded-xl border sm:size-16">
                <BrandLogo name={seed.brandName} size="lg" />
              </span>
              <h1
                id="price-guide-title"
                className="text-ink text-2xl leading-tight font-extrabold tracking-[-0.02em] text-balance sm:text-3xl"
              >
                {priceGuideHeading(locale, seed)}
              </h1>
            </div>
            <p className="text-muted mt-4 max-w-[62ch] text-[15px] leading-relaxed sm:text-base">
              {mk
                ? `Проценет ценовен опсег за ${label} по годишни групи од слични активни огласи на reklama55. Ова е статистичка проценка, не официјална проценка на вредноста.`
                : `Estimated price range for the ${label} by year band from comparable active listings on reklama55. This is a statistical estimate, not an official valuation.`}
            </p>

            {data.available && data.criteria.length > 0 && (
              <div className="mt-4 flex flex-wrap gap-1.5">
                {data.criteria.map((criterion) => (
                  <span key={criterion.key} className={CHIP_CLASS}>
                    <Tag aria-hidden="true" className="text-cobalt size-3.5 shrink-0" />
                    <span className="max-w-[230px] truncate">
                      {criterionText(criterion, locale)}
                    </span>
                  </span>
                ))}
              </div>
            )}

            <div className="mt-6 flex flex-wrap items-center gap-2.5">
              <a
                href={searchHref}
                className="bg-cobalt text-surface hover:bg-cobalt-deep inline-flex h-11 items-center gap-2 rounded-full px-5 text-sm font-extrabold transition-colors"
              >
                <SlidersHorizontal aria-hidden="true" className="size-4 shrink-0" />
                {mk ? 'Отвори филтрирани огласи' : 'Open filtered listings'}
              </a>
              <a
                href={brandHref}
                className="border-line bg-surface text-ink hover:border-ink inline-flex h-11 items-center gap-2 rounded-full border px-5 text-sm font-bold transition-colors"
              >
                <LayoutGrid aria-hidden="true" className="size-4 shrink-0" />
                {mk ? `Сите ${seed.brandName} огласи` : `All ${seed.brandName} listings`}
              </a>
              <a
                href={indexHref}
                className="text-ink hover:text-cobalt inline-flex h-11 items-center gap-1.5 px-2 text-sm font-bold transition-colors"
              >
                {mk ? 'Сите ценовни водичи' : 'All price guides'}
                <ArrowRight aria-hidden="true" className="size-4 shrink-0" />
              </a>
            </div>
          </div>
        </section>

        {!data.available ? (
          <PriceGuideUnavailable
            locale={locale}
            reason={data.reason}
            searchHref={searchHref}
            brandHref={brandHref}
            brandName={seed.brandName}
          />
        ) : (
          <>
            <section aria-labelledby="price-guide-overall" className="mt-12 sm:mt-14">
              <div>
                <p className="text-cobalt inline-flex items-center gap-2 text-xs font-bold">
                  <ChartNoAxesColumnIncreasing aria-hidden="true" className="size-3.5 shrink-0" />
                  {mk ? 'Проценка на моделот' : 'Model estimate'}
                </p>
                <h2
                  id="price-guide-overall"
                  className="mt-2 text-xl leading-tight font-extrabold tracking-[-0.04em] sm:text-2xl"
                >
                  {mk ? `Цени за ${label}` : `${label} price estimate`}
                </h2>
              </div>

              {data.stats ? (
                <div className="rounded-card border-line bg-surface shadow-card mt-5 border p-5 sm:p-6">
                  <p className="text-muted text-xs font-semibold">
                    {mk
                      ? `Врз основа на ${formatNumber(data.stats.sampleSize, locale)} слични активни огласи`
                      : `Based on ${formatNumber(data.stats.sampleSize, locale)} comparable active listings`}
                  </p>
                  <dl className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-3">
                    {(
                      [
                        {
                          key: 'low',
                          label: mk ? 'Типично ниско' : 'Typical low',
                          value: data.stats.typicalLow,
                        },
                        {
                          key: 'median',
                          label: mk ? 'Медијана' : 'Median',
                          value: data.stats.median,
                        },
                        {
                          key: 'high',
                          label: mk ? 'Типично високо' : 'Typical high',
                          value: data.stats.typicalHigh,
                        },
                      ] as const
                    ).map((tile) => (
                      <div
                        key={tile.key}
                        className="border-line bg-canvas min-w-0 rounded-xl border px-3 py-2.5"
                      >
                        <dt className="text-muted text-[10px] font-extrabold">{tile.label}</dt>
                        <dd className="text-ink mt-1 text-[15px] leading-tight font-extrabold tracking-[-0.02em] whitespace-nowrap tabular-nums">
                          {formatGuidePrice(tile.value, locale, displayCurrency)}
                        </dd>
                      </div>
                    ))}
                  </dl>
                  <p className="text-muted mt-3 flex items-start gap-1.5 text-[11px] leading-relaxed font-semibold">
                    <Info aria-hidden="true" className="text-cobalt mt-0.5 size-3.5 shrink-0" />
                    {mk
                      ? 'Проценка од слични активни огласи по отстранување на екстремни цени. Не е официјална проценка на вредноста. Статистиката се пресметува во EUR.'
                      : 'Estimate from comparable active listings after trimming extreme prices. Not an official valuation. Statistics are computed in EUR.'}
                  </p>
                </div>
              ) : (
                <div className="rounded-card border-line bg-surface mt-5 flex flex-col items-center gap-3 border border-dashed px-6 py-10 text-center">
                  <span className="border-line bg-canvas grid size-12 place-items-center rounded-xl border">
                    <Info aria-hidden="true" className="size-5" />
                  </span>
                  <div className="max-w-md">
                    <h3 className="text-lg font-extrabold tracking-[-0.02em]">
                      {mk
                        ? 'Сè уште нема доволно споредливи огласи.'
                        : 'Not enough comparable listings yet.'}
                    </h3>
                    <p className="text-muted mt-2 text-sm leading-relaxed">
                      {mk
                        ? 'За проценка се потребни најмалку 4 слични активни огласи со фиксна цена за овој модел.'
                        : 'An estimate needs at least 4 comparable active listings with a fixed price for this model.'}
                    </p>
                  </div>
                  <a
                    href={searchHref}
                    className="bg-cobalt text-surface hover:bg-cobalt-deep inline-flex h-10 items-center gap-2 rounded-full px-4 text-sm font-extrabold transition-colors"
                  >
                    <SlidersHorizontal aria-hidden="true" className="size-4 shrink-0" />
                    {mk ? 'Види ги огласите за моделот' : 'Browse listings for this model'}
                  </a>
                </div>
              )}
            </section>

            <section aria-labelledby="price-guide-years" className="mt-12 sm:mt-14">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <p className="text-cobalt inline-flex items-center gap-2 text-xs font-bold">
                    <Clock aria-hidden="true" className="size-3.5 shrink-0" />
                    {mk ? 'По годишни групи' : 'By year band'}
                  </p>
                  <h2
                    id="price-guide-years"
                    className="mt-2 text-xl leading-tight font-extrabold tracking-[-0.04em] sm:text-2xl"
                  >
                    {mk ? `Цени по години за ${label}` : `${label} prices by year`}
                  </h2>
                  <p className="text-muted mt-2 max-w-[68ch] text-sm leading-relaxed">
                    {mk
                      ? 'Само годишни групи со најмалку 4 споредливи огласи. Опсезите се проценки од примерокот на активни огласи во секоја група.'
                      : 'Only year bands with at least 4 comparable listings. Ranges are estimates from the sample of active listings in each band.'}
                  </p>
                </div>
              </div>

              {data.yearBands.length > 0 ? (
                <div className="rounded-card border-line bg-surface shadow-card mt-5 overflow-x-auto border">
                  <table className="w-full min-w-[560px] border-collapse text-left text-sm">
                    <caption className="sr-only">
                      {mk
                        ? `Проценети цени за ${label} по годишна група`
                        : `Estimated prices for the ${label} by year band`}
                    </caption>
                    <thead>
                      <tr className="border-line border-b">
                        <th scope="col" className="text-muted px-4 py-3 text-[11px] font-extrabold">
                          {mk ? 'Години' : 'Years'}
                        </th>
                        <th scope="col" className="text-muted px-4 py-3 text-[11px] font-extrabold">
                          {mk ? 'Типичен опсег' : 'Typical range'}
                        </th>
                        <th scope="col" className="text-muted px-4 py-3 text-[11px] font-extrabold">
                          {mk ? 'Медијана' : 'Median'}
                        </th>
                        <th scope="col" className="text-muted px-4 py-3 text-[11px] font-extrabold">
                          {mk ? 'Примерок' : 'Sample'}
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.yearBands.map((band) => (
                        <tr key={band.key} className="border-line border-b last:border-0">
                          <th
                            scope="row"
                            className="text-ink px-4 py-3.5 font-extrabold tabular-nums"
                          >
                            {priceGuideYearBandLabel(band, locale)}
                          </th>
                          <td className="text-ink px-4 py-3.5 font-bold whitespace-nowrap tabular-nums">
                            {formatGuidePrice(band.stats.typicalLow, locale, displayCurrency)} –{' '}
                            {formatGuidePrice(band.stats.typicalHigh, locale, displayCurrency)}
                          </td>
                          <td className="text-ink px-4 py-3.5 font-extrabold whitespace-nowrap tabular-nums">
                            {formatGuidePrice(band.stats.median, locale, displayCurrency)}
                          </td>
                          <td className="text-muted px-4 py-3.5 font-semibold tabular-nums">
                            {formatNumber(band.stats.sampleSize, locale)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="rounded-card border-line bg-surface mt-5 flex flex-col items-center gap-3 border border-dashed px-6 py-10 text-center">
                  <span className="border-line bg-canvas grid size-12 place-items-center rounded-xl border">
                    <Clock aria-hidden="true" className="size-5" />
                  </span>
                  <div className="max-w-md">
                    <h3 className="text-lg font-extrabold tracking-[-0.02em]">
                      {mk
                        ? 'Нема доволно податоци по годишни групи.'
                        : 'Not enough data by year band yet.'}
                    </h3>
                    <p className="text-muted mt-2 text-sm leading-relaxed">
                      {mk
                        ? 'Кога ќе има најмалку 4 споредливи огласи во некоја годишна група, таа ќе се појави тука.'
                        : 'A band appears here once it has at least 4 comparable listings.'}
                    </p>
                  </div>
                </div>
              )}
            </section>

            <section aria-labelledby="price-guide-listings" className="mt-12 sm:mt-16">
              <div className="flex flex-wrap items-end justify-between gap-4">
                <div>
                  <p className="text-cobalt inline-flex items-center gap-2 text-xs font-bold">
                    <Clock aria-hidden="true" className="size-3.5 shrink-0" />
                    {mk ? 'Свежо за моделот' : 'Fresh for this model'}
                  </p>
                  <h2
                    id="price-guide-listings"
                    className="mt-2 flex flex-wrap items-center gap-3 text-xl leading-tight font-extrabold tracking-[-0.04em] sm:text-2xl"
                  >
                    {mk ? `Активни огласи за ${label}` : `Active ${label} listings`}
                    {!data.activeListingsUnavailable && (
                      <span className="border-line bg-surface text-muted rounded-full border px-2.5 py-1 text-xs font-extrabold tabular-nums">
                        {formatNumber(data.sourceTotal, locale)}
                      </span>
                    )}
                  </h2>
                  {!data.activeListingsUnavailable && (
                    <p className="text-muted mt-1 inline-flex items-center gap-1.5 text-[11px] font-semibold">
                      <Database aria-hidden="true" className="size-3.5 shrink-0" />
                      {mk
                        ? `Изворен вкупен број од Reklama5: ${formatNumber(data.sourceTotal, locale)}`
                        : `Source total from Reklama5: ${formatNumber(data.sourceTotal, locale)}`}
                    </p>
                  )}
                </div>
                {data.activeListings.length > 0 && (
                  <a
                    href={searchHref}
                    className="text-ink hover:text-cobalt inline-flex shrink-0 items-center gap-1.5 text-sm font-bold transition-colors"
                  >
                    {mk ? 'Види ги сите' : 'See all'}
                    <ArrowRight aria-hidden="true" className="size-4 shrink-0" />
                  </a>
                )}
              </div>

              {data.activeListings.length > 0 ? (
                <>
                  <div className="mt-6 grid grid-cols-1 gap-x-5 gap-y-8 sm:grid-cols-2 xl:grid-cols-3">
                    {data.activeListings.map((ad, index) => (
                      <ResultCard key={ad.id} ad={ad} locale={locale} priority={index < 3} />
                    ))}
                  </div>
                  <div className="mt-9 flex justify-center">
                    <a
                      href={searchHref}
                      className="border-line bg-surface text-ink hover:bg-canvas inline-flex h-11 items-center gap-2 rounded-full border px-5 text-sm font-extrabold transition-colors"
                    >
                      {mk ? `Види ги сите огласи за ${label}` : `See all listings for the ${label}`}
                      <ArrowRight aria-hidden="true" className="size-4 shrink-0" />
                    </a>
                  </div>
                </>
              ) : (
                <div className="rounded-card border-line bg-surface mt-5 flex flex-col items-center gap-4 border border-dashed px-6 py-12 text-center">
                  <span className="border-line bg-canvas text-ink grid size-14 place-items-center rounded-xl border">
                    {data.activeListingsUnavailable ? (
                      <Info aria-hidden="true" className="size-6" />
                    ) : (
                      <Inbox aria-hidden="true" className="size-6" />
                    )}
                  </span>
                  <div className="max-w-md">
                    <h3 className="text-lg font-extrabold tracking-[-0.02em]">
                      {data.activeListingsUnavailable
                        ? mk
                          ? 'Активните огласи моментално не се достапни.'
                          : 'Active listings are unavailable right now.'
                        : mk
                          ? `Моментално нема активни огласи за ${label}.`
                          : `No active ${label} listings right now.`}
                    </h3>
                    <p className="text-muted mt-2 text-sm leading-relaxed">
                      {data.activeListingsUnavailable
                        ? mk
                          ? 'Изворот не одговори при вчитувањето на огласите. Пробај повторно за неколку минути.'
                          : 'The source did not respond while loading listings. Try again in a few minutes.'
                        : mk
                          ? 'Отвори ги филтрираните огласи или разгледај го брендот за повеќе можности.'
                          : 'Open the filtered listings or browse the brand for more options.'}
                    </p>
                  </div>
                  <div className="flex flex-wrap justify-center gap-2">
                    <a
                      href={searchHref}
                      className="bg-cobalt text-surface hover:bg-cobalt-deep inline-flex h-11 items-center gap-2 rounded-full px-5 text-sm font-extrabold transition-colors"
                    >
                      <Search aria-hidden="true" className="size-4 shrink-0" />
                      {mk ? 'Отвори ги огласите' : 'Open listings'}
                    </a>
                    <a
                      href={brandHref}
                      className="border-line bg-surface text-ink hover:border-ink inline-flex h-11 items-center gap-2 rounded-full border px-5 text-sm font-bold transition-colors"
                    >
                      <BrandLogo name={seed.brandName} size="sm" />
                      {seed.brandName}
                    </a>
                  </div>
                </div>
              )}
            </section>

            {(editorial.overview || editorial.buyingTips.length > 0 || editorial.comparison) && (
              <section aria-labelledby="price-guide-model" className="mt-12 sm:mt-14">
                <div className="rounded-card border-line bg-surface border p-6 sm:p-8">
                  <p className="text-cobalt inline-flex items-center gap-2 text-xs font-bold">
                    <BookOpen aria-hidden="true" className="size-3.5 shrink-0" />
                    {mk ? `Модел ${label}` : `${label} model guide`}
                  </p>
                  <h2
                    id="price-guide-model"
                    className="mt-2 text-xl leading-tight font-extrabold tracking-[-0.04em] sm:text-2xl"
                  >
                    {priceGuideModelGuideHeading(locale, seed)}
                  </h2>
                  {editorial.overview && (
                    <p className="text-muted mt-3 max-w-[72ch] text-[15px] leading-relaxed">
                      {editorial.overview}
                    </p>
                  )}
                  {editorial.buyingTips.length > 0 && (
                    <div className="mt-6">
                      <h3 className="text-ink text-base font-extrabold tracking-[-0.02em]">
                        {priceGuideBuyingHeading(locale)}
                      </h3>
                      <ul className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                        {editorial.buyingTips.map((tip) => (
                          <li
                            key={tip}
                            className="text-ink/85 flex items-start gap-2.5 text-sm leading-relaxed"
                          >
                            <span className="border-line bg-canvas text-cobalt mt-0.5 grid size-5 shrink-0 place-items-center rounded-full border">
                              <Check aria-hidden="true" className="size-3" />
                            </span>
                            <span>{tip}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {editorial.comparison && (
                    <div className="border-line mt-6 border-t pt-5">
                      <h3 className="text-ink text-base font-extrabold tracking-[-0.02em]">
                        {priceGuideComparisonHeading(locale)}
                      </h3>
                      <p className="text-muted mt-2 max-w-[72ch] text-sm leading-relaxed">
                        {editorial.comparison}
                      </p>
                    </div>
                  )}
                </div>
              </section>
            )}

            {editorial.relatedSeeds.length > 0 && (
              <section aria-labelledby="price-guide-related" className="mt-12 sm:mt-14">
                <p className="text-cobalt inline-flex items-center gap-2 text-xs font-bold">
                  <LayoutGrid aria-hidden="true" className="size-3.5 shrink-0" />
                  {mk ? 'Поврзани водичи' : 'Related guides'}
                </p>
                <h2
                  id="price-guide-related"
                  className="mt-2 text-xl leading-tight font-extrabold tracking-[-0.04em] sm:text-2xl"
                >
                  {priceGuideRelatedHeading(locale)}
                </h2>
                <p className="text-muted mt-2 max-w-[68ch] text-sm leading-relaxed">
                  {priceGuideRelatedIntro(locale)}
                </p>
                <ul className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {editorial.relatedSeeds.map((related) => (
                    <li key={related.slug} className="min-w-0">
                      <a
                        href={priceGuidePath(locale, related.slug)}
                        className="group border-line bg-surface hover:border-ink hover:shadow-card rounded-card flex h-full flex-col border p-4 transition-[border-color,box-shadow]"
                      >
                        <span className="flex items-center gap-3">
                          <span className="border-line bg-canvas text-ink grid size-10 shrink-0 place-items-center rounded-xl border">
                            <BrandLogo name={related.brandName} size="sm" />
                          </span>
                          <span className="text-ink text-sm font-extrabold tracking-[-0.01em]">
                            {related.brandName} {related.modelName}
                          </span>
                        </span>
                        <span className="text-muted mt-2 flex-1 text-xs leading-relaxed font-semibold">
                          {priceGuideSummary(locale, related)}
                        </span>
                        <span className="text-cobalt mt-3 inline-flex items-center gap-1.5 text-xs font-bold">
                          {mk ? 'Отвори водич' : 'Open guide'}
                          <ArrowRight
                            aria-hidden="true"
                            className="size-3.5 shrink-0 transition-transform group-hover:translate-x-0.5"
                          />
                        </span>
                      </a>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            <section className="border-line bg-surface rounded-card mt-12 border p-6 sm:p-7">
              <p className="text-cobalt inline-flex items-center gap-2 text-xs font-bold">
                <Info aria-hidden="true" className="size-3.5 shrink-0" />
                {mk ? 'За овие проценки' : 'About these estimates'}
              </p>
              <h2 className="mt-2 text-xl leading-tight font-extrabold tracking-[-0.03em] sm:text-2xl">
                {mk
                  ? 'Проценки од слични активни огласи'
                  : 'Estimates from comparable active listings'}
              </h2>
              <p className="text-muted mt-3 max-w-[68ch] text-sm leading-relaxed">
                {mk
                  ? `Проценетите опсези се статистички проценки од активни огласи за ${label} и не се официјална проценка на вредноста. Податоците доѓаат од Reklama5; reklama55 е независен, некомерцијален експеримент со благодарност до тимот на Reklama5 и не е поврзан, спонзориран или одобрен од Reklama5.`
                  : `The estimated ranges are statistical estimates from active ${label} listings and are not an official valuation. Data comes from Reklama5; reklama55 is an independent, non-commercial experiment with thanks to the Reklama5 team and is not affiliated with, sponsored by, or endorsed by Reklama5.`}
              </p>

              <div className="border-line mt-6 border-t pt-5">
                <h3 className="text-ink text-base font-extrabold tracking-[-0.02em]">
                  {priceGuideMethodologyTitle(locale)}
                </h3>
                <p className="text-muted mt-2 max-w-[72ch] text-sm leading-relaxed">
                  {priceGuideMethodologyIntro(locale)}
                </p>
                <ol className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {priceGuideMethodologySteps(locale).map((step, index) => (
                    <li key={step.title} className="border-line bg-canvas rounded-xl border p-4">
                      <p className="text-ink text-sm font-extrabold">
                        {index + 1}. {step.title}
                      </p>
                      <p className="text-muted mt-1.5 text-[13px] leading-relaxed">{step.body}</p>
                    </li>
                  ))}
                </ol>
              </div>

              <div className="border-line mt-6 border-t pt-5">
                <h3 className="text-ink flex items-center gap-2 text-base font-extrabold tracking-[-0.02em]">
                  <TriangleAlert aria-hidden="true" className="text-signal size-4 shrink-0" />
                  {priceGuideLimitationsTitle(locale)}
                </h3>
                <p className="text-muted mt-2 max-w-[72ch] text-sm leading-relaxed">
                  {priceGuideLimitationsIntro(locale)}
                </p>
                <ul className="mt-3 flex flex-col gap-2">
                  {priceGuideLimitations(locale).map((limitation) => (
                    <li
                      key={limitation}
                      className="text-ink/85 flex items-start gap-2 text-[13px] leading-relaxed"
                    >
                      <span
                        aria-hidden="true"
                        className="bg-signal mt-1.5 size-1.5 shrink-0 rounded-full"
                      />
                      <span>{limitation}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="mt-5 flex flex-wrap gap-2">
                <a
                  href={searchHref}
                  className="border-line bg-canvas text-ink hover:border-ink inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-[13px] font-bold transition-colors"
                >
                  <SlidersHorizontal aria-hidden="true" className="size-3.5 shrink-0" />
                  {mk ? 'Филтрирани огласи' : 'Filtered listings'}
                </a>
                <a
                  href={brandHref}
                  className="border-line bg-canvas text-ink hover:border-ink inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-[13px] font-bold transition-colors"
                >
                  <LayoutGrid aria-hidden="true" className="size-3.5 shrink-0" />
                  {seed.brandName}
                </a>
                <a
                  href={indexHref}
                  className="border-line bg-canvas text-ink hover:border-ink inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-[13px] font-bold transition-colors"
                >
                  {priceGuideIndexHeading(locale)}
                </a>
              </div>
            </section>
          </>
        )}
      </div>
    </RowEnrichmentProvider>
  )
}

function PriceGuideUnavailable({
  locale,
  reason,
  searchHref,
  brandHref,
  brandName,
}: {
  locale: Locale
  reason: 'unknown-guide' | 'model-unavailable' | 'upstream-unavailable'
  searchHref: string
  brandHref: string
  brandName: string
}) {
  const mk = locale === 'mk'
  const copy = unavailableCopy(locale, reason)
  return (
    <section
      aria-labelledby="price-guide-unavailable"
      className="rounded-card border-line bg-surface mt-8 flex flex-col items-center gap-4 border border-dashed px-6 py-14 text-center"
    >
      <span className="border-line bg-canvas text-ink grid size-14 place-items-center rounded-xl border">
        <Info aria-hidden="true" className="size-6" />
      </span>
      <div className="max-w-md">
        <h2 id="price-guide-unavailable" className="text-lg font-extrabold tracking-[-0.02em]">
          {copy.title}
        </h2>
        <p className="text-muted mt-2 text-sm leading-relaxed">{copy.body}</p>
      </div>
      <div className="flex flex-wrap justify-center gap-2">
        <a
          href={searchHref}
          className="bg-cobalt text-surface hover:bg-cobalt-deep inline-flex h-11 items-center gap-2 rounded-full px-5 text-sm font-extrabold transition-colors"
        >
          <Search aria-hidden="true" className="size-4 shrink-0" />
          {mk ? 'Отвори ги огласите' : 'Open listings'}
        </a>
        <a
          href={brandHref}
          className="border-line bg-surface text-ink hover:border-ink inline-flex h-11 items-center gap-2 rounded-full border px-5 text-sm font-bold transition-colors"
        >
          <BrandLogo name={brandName} size="sm" />
          {brandName}
        </a>
      </div>
    </section>
  )
}
