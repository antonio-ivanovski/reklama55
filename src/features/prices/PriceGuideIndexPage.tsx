import {
  ArrowRight,
  ChevronRight,
  House,
  Info,
  LayoutGrid,
  Search,
  SlidersHorizontal,
  Sparkles,
} from 'lucide-react'

import { BrandLogo } from '#/components/BrandLogo'
import { CategoryVisual } from '#/components/CategoryVisual'
import { TONE_CLASS, curatedCategoryTitle, getCuratedCategoryBySlug } from '#/lib/catalog'
import { cn } from '#/lib/cn'
import type { Locale } from '#/lib/domain'
import { t } from '#/lib/i18n'
import {
  PRICE_GUIDES,
  priceGuideIndexHeading,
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
  const tone = TONE_CLASS[vehicles?.tone ?? 'butter']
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
            {mk ? 'Ценовни водичи' : 'Price guides'}
          </p>
          <div className="mt-4 flex items-start gap-4">
            <span className="bg-surface/80 text-ink border-ink/10 grid size-14 shrink-0 place-items-center rounded-2xl border sm:size-16">
              <CategoryVisual
                categoryId={vehicles?.id ?? VEHICLES_CATEGORY_ID}
                title={vehiclesTitle}
                size="lg"
              />
            </span>
            <h1
              id="price-guides-title"
              className="font-display text-ink text-[clamp(1.95rem,4.4vw,3.5rem)] leading-[1.05] font-extrabold tracking-[-0.045em] text-balance"
            >
              {priceGuideIndexHeading(locale)}
            </h1>
          </div>
          <p className="text-ink/75 mt-4 max-w-[62ch] text-[15px] leading-relaxed sm:text-base">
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
              className="border-ink/15 bg-surface/80 text-ink hover:border-ink hover:bg-surface inline-flex h-11 items-center gap-2 rounded-full border px-5 text-sm font-bold transition-colors"
            >
              <LayoutGrid aria-hidden="true" className="size-4 shrink-0" />
              {vehiclesTitle}
            </a>
          </div>
        </div>
      </section>

      <section aria-labelledby="price-guides-list" className="mt-12 sm:mt-14">
        <div>
          <p className="text-cobalt inline-flex items-center gap-2 text-xs font-bold tracking-[0.14em] uppercase">
            <Search aria-hidden="true" className="size-3.5 shrink-0" />
            {mk ? 'Автомобили' : 'Cars'}
          </p>
          <h2
            id="price-guides-list"
            className="font-display mt-2 flex flex-wrap items-center gap-3 text-[clamp(1.45rem,2.5vw,2rem)] leading-tight font-extrabold tracking-[-0.04em]"
          >
            {mk ? 'Избери модел' : 'Pick a model'}
            <span className="border-ink/15 bg-surface text-muted rounded-full border px-2.5 py-1 text-xs font-extrabold tabular-nums">
              {PRICE_GUIDES.length}
            </span>
          </h2>
        </div>

        <ul className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {PRICE_GUIDES.map((seed) => (
            <li key={seed.slug} className="min-w-0">
              <a
                href={priceGuidePath(locale, seed.slug)}
                className="group border-line bg-surface hover:border-ink hover:shadow-card flex h-full flex-col rounded-[24px] border p-5 transition-[border-color,box-shadow,transform] duration-200 hover:-translate-y-0.5"
              >
                <div className="flex items-center gap-3">
                  <span className="border-ink/10 bg-canvas text-ink grid size-11 shrink-0 place-items-center rounded-2xl border">
                    <BrandLogo name={seed.brandName} size="md" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-muted text-[11px] font-extrabold tracking-[0.14em] uppercase">
                      {seed.brandName}
                    </p>
                    <h3 className="font-display text-ink mt-0.5 text-xl font-extrabold tracking-[-0.03em]">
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

      <section className="border-ink/10 bg-surface mt-12 rounded-[24px] border p-6 sm:p-7">
        <p className="text-cobalt inline-flex items-center gap-2 text-xs font-bold tracking-[0.14em] uppercase">
          <Info aria-hidden="true" className="size-3.5 shrink-0" />
          {mk ? 'Како се пресметува' : 'How it is estimated'}
        </p>
        <h2 className="font-display mt-2 text-xl leading-tight font-extrabold tracking-[-0.03em] sm:text-2xl">
          {mk ? 'Проценки од слични активни огласи' : 'Estimates from comparable active listings'}
        </h2>
        <p className="text-muted mt-3 max-w-[68ch] text-sm leading-relaxed">
          {mk
            ? 'Секој водич ги групира активните огласи за моделот по годишни групи и прикажува медијана и типичен опсег само кога има најмалку 4 слични огласи со фиксна цена. Цените се статистички проценки од активни огласи, не официјална проценка на вредноста. Податоците доаѓаат од Reklama5; reklama55 е независен, некомерцијален експеримент со благодарност до тимот на Reklama5.'
            : 'Each guide groups active listings for the model by year band and shows a median and typical range only when at least 4 comparable listings with a fixed price are available. Prices are statistical estimates from active listings, not an official valuation. Data comes from Reklama5; reklama55 is an independent, non-commercial experiment with thanks to the Reklama5 team.'}
        </p>
      </section>
    </div>
  )
}
