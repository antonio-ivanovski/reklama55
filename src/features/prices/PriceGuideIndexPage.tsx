import {
  ArrowRight,
  ChevronRight,
  House,
  Info,
  LayoutGrid,
  Search,
  SlidersHorizontal,
  Sparkles,
  TriangleAlert,
} from 'lucide-react'

import { BrandLogo } from '#/components/BrandLogo'
import { CategoryVisual } from '#/components/CategoryVisual'
import { curatedCategoryTitle, getCuratedCategoryBySlug } from '#/lib/catalog'
import type { Locale } from '#/lib/domain'
import { t } from '#/lib/i18n'
import {
  PRICE_GUIDES,
  priceGuideIndexHeading,
  priceGuideLimitations,
  priceGuideLimitationsIntro,
  priceGuideLimitationsTitle,
  priceGuideMethodologyIntro,
  priceGuideMethodologySteps,
  priceGuideMethodologyTitle,
  priceGuidePath,
  priceGuideSummary,
} from '#/lib/price-guides'
import { buildSearchQueryString } from '#/lib/search-params'

const VEHICLES_CATEGORY_ID = 24

export function PriceGuideIndexPage({ locale }: { locale: Locale }) {
  const vehicles = getCuratedCategoryBySlug('vozila')
  const vehiclesTitle = vehicles
    ? curatedCategoryTitle(vehicles, locale)
    : locale === 'mk'
      ? 'Моторни возила'
      : 'Vehicles'
  const categoryHref = `/${locale}/c/${vehicles?.slug ?? 'vozila'}`
  const searchHref = `/${locale}/search${buildSearchQueryString({ cat: VEHICLES_CATEGORY_ID })}`
  const mk = locale === 'mk'

  return (
    <div className="mx-auto w-full max-w-[1320px] px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
      <nav aria-label={mk ? 'Патека' : 'Breadcrumb'}>
        <ol className="text-muted flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[13px] font-semibold">
          <li>
            <a
              href={`/${locale}`}
              className="hover:text-cobalt inline-flex items-center gap-1.5 transition-colors"
            >
              <House aria-hidden="true" className="size-3.5 shrink-0" />
              {t(locale, 'nav.home')}
            </a>
          </li>
          <li aria-hidden="true">
            <ChevronRight className="size-3.5 shrink-0" />
          </li>
          <li aria-current="page">
            <span className="text-ink inline-flex items-center gap-1.5">
              {priceGuideIndexHeading(locale)}
            </span>
          </li>
        </ol>
      </nav>

      <section
        aria-labelledby="price-guides-title"
        className="border-line bg-surface rounded-card mt-5 border p-6 sm:p-8"
      >
        <div className="min-w-0">
          <p className="text-muted inline-flex items-center gap-1.5 text-xs font-bold">
            <Sparkles aria-hidden="true" className="size-3.5 shrink-0" />
            {mk ? 'Ценовни водичи' : 'Price guides'}
          </p>
          <div className="mt-4 flex items-start gap-4">
            <span className="border-line bg-canvas text-ink grid size-14 shrink-0 place-items-center rounded-xl border sm:size-16">
              <CategoryVisual
                categoryId={vehicles?.id ?? VEHICLES_CATEGORY_ID}
                title={vehiclesTitle}
                size="lg"
              />
            </span>
            <h1
              id="price-guides-title"
              className="text-ink text-2xl leading-tight font-extrabold tracking-[-0.02em] text-balance sm:text-3xl"
            >
              {priceGuideIndexHeading(locale)}
            </h1>
          </div>
          <p className="text-muted mt-4 max-w-[62ch] text-[15px] leading-relaxed sm:text-base">
            {mk
              ? 'Избери автомобилски модел и види проценети цени по годишни групи, изградени од слични активни огласи. Секоја страница прикажува големина на примерок и води директно до филтрираните огласи.'
              : 'Pick a car model and see estimated prices by year band, built from comparable active listings. Each page shows sample sizes and links straight to the filtered listings.'}
          </p>
          <div className="mt-6 flex flex-wrap items-center gap-2.5">
            <a
              href={searchHref}
              className="bg-cobalt text-surface hover:bg-cobalt-deep inline-flex h-11 items-center gap-2 rounded-full px-5 text-sm font-extrabold transition-colors"
            >
              <SlidersHorizontal aria-hidden="true" className="size-4 shrink-0" />
              {mk ? `Отвори ги сите ${vehiclesTitle}` : `Browse all ${vehiclesTitle}`}
            </a>
            <a
              href={categoryHref}
              className="border-line bg-surface text-ink hover:border-ink inline-flex h-11 items-center gap-2 rounded-full border px-5 text-sm font-bold transition-colors"
            >
              <LayoutGrid aria-hidden="true" className="size-4 shrink-0" />
              {vehiclesTitle}
            </a>
          </div>
        </div>
      </section>

      <section aria-labelledby="price-guides-list" className="mt-12 sm:mt-14">
        <div>
          <p className="text-cobalt inline-flex items-center gap-2 text-xs font-bold">
            <Search aria-hidden="true" className="size-3.5 shrink-0" />
            {mk ? 'Автомобили' : 'Cars'}
          </p>
          <h2
            id="price-guides-list"
            className="mt-2 flex flex-wrap items-center gap-3 text-xl leading-tight font-extrabold tracking-[-0.04em] sm:text-2xl"
          >
            {mk ? 'Избери модел' : 'Pick a model'}
            <span className="border-line bg-surface text-muted rounded-full border px-2.5 py-1 text-xs font-extrabold tabular-nums">
              {PRICE_GUIDES.length}
            </span>
          </h2>
        </div>

        <ul className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {PRICE_GUIDES.map((seed) => (
            <li key={seed.slug} className="min-w-0">
              <a
                href={priceGuidePath(locale, seed.slug)}
                className="group border-line bg-surface hover:border-ink hover:shadow-card rounded-card flex h-full flex-col border p-5 transition-[border-color,box-shadow,transform] duration-200 hover:-translate-y-0.5"
              >
                <div className="flex items-center gap-3">
                  <span className="border-line bg-canvas text-ink grid size-11 shrink-0 place-items-center rounded-xl border">
                    <BrandLogo name={seed.brandName} size="md" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-muted text-[11px] font-extrabold">{seed.brandName}</p>
                    <h3 className="text-ink mt-0.5 text-xl font-extrabold tracking-[-0.03em]">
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
                    className="size-4 shrink-0 transition-transform group-hover:translate-x-0.5"
                  />
                </span>
              </a>
            </li>
          ))}
        </ul>
      </section>

      <section className="border-line bg-surface rounded-card mt-12 border p-6 sm:p-7">
        <p className="text-cobalt inline-flex items-center gap-2 text-xs font-bold">
          <Info aria-hidden="true" className="size-3.5 shrink-0" />
          {mk ? 'Како се пресметува' : 'How it is estimated'}
        </p>
        <h2 className="mt-2 text-xl leading-tight font-extrabold tracking-[-0.03em] sm:text-2xl">
          {mk ? 'Проценки од слични активни огласи' : 'Estimates from comparable active listings'}
        </h2>
        <p className="text-muted mt-3 max-w-[68ch] text-sm leading-relaxed">
          {mk
            ? 'Секој водич ги групира активните огласи за моделот по годишни групи и прикажува медијана и типичен опсег само кога има најмалку 4 слични огласи со фиксна цена. Цените се статистички проценки од активни огласи, не официјална проценка на вредноста. Податоците доаѓаат од Reklama5; reklama55 е независен, некомерцијален експеримент со благодарност до тимот на Reklama5.'
            : 'Each guide groups active listings for the model by year band and shows a median and typical range only when at least 4 comparable listings with a fixed price are available. Prices are statistical estimates from active listings, not an official valuation. Data comes from Reklama5; reklama55 is an independent, non-commercial experiment with thanks to the Reklama5 team.'}
        </p>

        <div className="border-line mt-6 border-t pt-5">
          <h3 className="text-ink text-base font-extrabold tracking-[-0.02em]">
            {priceGuideMethodologyTitle(locale)}
          </h3>
          <p className="text-muted mt-2 max-w-[68ch] text-sm leading-relaxed">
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
          <p className="text-muted mt-2 max-w-[68ch] text-sm leading-relaxed">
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
      </section>
    </div>
  )
}
