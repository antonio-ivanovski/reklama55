import { Link } from '@tanstack/react-router'
import {
  ArrowRight,
  ArrowUpRight,
  Banknote,
  Building2,
  Car,
  Clock,
  Database,
  LayoutGrid,
  MapPin,
  Smartphone,
  Sparkles,
  TrendingUp,
} from 'lucide-react'

import { AllCategoriesGrid } from '#/components/AllCategoriesGrid'
import { CategoryVisual } from '#/components/CategoryVisual'
import { CompareTray } from '#/components/CompareTray'
import { SearchStrip, topLevelCategories } from '#/components/SearchStrip'
import { ResultCard } from '#/features/search/ResultCard'
import { RowEnrichmentProvider } from '#/features/search/row-enrichment-provider'
import {
  CURATED_CATEGORIES,
  TONE_CLASS,
  curatedCategoryTitle,
  type CuratedCategory,
} from '#/lib/catalog'
import { cn } from '#/lib/cn'
import type { HomeData, Locale, Taxonomy } from '#/lib/domain'
import { formatNumber } from '#/lib/format'
import { t } from '#/lib/i18n'

import { RecentActivity } from './RecentActivity'

interface HomePageProps {
  locale: Locale
  home: HomeData
  taxonomy: Taxonomy
}

const QUICK_SEARCHES = [
  {
    key: 'bmw',
    mk: 'BMW под 10.000 €',
    en: 'BMW under €10,000',
    search: { q: 'bmw', priceTo: 10000 },
    icon: Car,
  },
  {
    key: 'stan',
    mk: 'Станови во Скопје',
    en: 'Apartments in Skopje',
    search: { cat: 157, city: 1 },
    icon: Building2,
  },
  { key: 'iphone', mk: 'iPhone', en: 'iPhone', search: { q: 'iphone' }, icon: Smartphone },
  { key: 'under', mk: 'До 5.000 €', en: 'Under €5,000', search: { priceTo: 5000 }, icon: Banknote },
] as const

function CategoryTile({
  category,
  locale,
  priority = false,
}: {
  category: CuratedCategory
  locale: Locale
  priority?: boolean
}) {
  const tone = TONE_CLASS[category.tone]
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
          <CategoryVisual
            categoryId={category.id}
            title={curatedCategoryTitle(category, locale)}
            size="lg"
            priority={priority}
          />
        </span>
        <span className="border-ink/15 bg-surface/45 text-ink group-hover:bg-ink group-hover:text-surface grid size-7 shrink-0 place-items-center rounded-full border transition-[background-color,color,transform] duration-300 group-hover:rotate-45">
          <ArrowUpRight aria-hidden="true" className="size-3.5" />
        </span>
      </div>
      <p className="text-ink relative line-clamp-2 max-w-[16ch] text-[13px] leading-tight font-extrabold tracking-[-0.02em] sm:text-[14px]">
        {curatedCategoryTitle(category, locale)}
      </p>
    </Link>
  )
}

export function HomePage({ locale, home, taxonomy }: HomePageProps) {
  const totalAds = home.totalAds
  const cityCount = taxonomy.cities.length
  const categoryCount = topLevelCategories(taxonomy).length
  const featured = home.featured.slice(0, 8)
  const latest = home.latest.slice(0, 8)

  return (
    <RowEnrichmentProvider>
      <div>
        <section className="relative pt-8 pb-2 sm:pt-14">
          <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
            <div className="absolute top-0 right-[-10%] h-[420px] w-[55%] opacity-70 [background:radial-gradient(circle_at_center,var(--color-skyblock)_0%,transparent_68%)]" />
          </div>
          <div className="relative mx-auto w-full max-w-[1320px] px-4 sm:px-6 lg:px-8">
            <div className="grid gap-8 lg:grid-cols-[1.35fr_0.65fr] lg:items-end">
              <div className="animate-rise">
                <p className="text-muted inline-flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-bold tracking-[0.14em] uppercase">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="relative flex size-2">
                      <span className="bg-success absolute inline-flex size-full animate-ping rounded-full opacity-50" />
                      <span className="bg-success relative inline-flex size-2 rounded-full" />
                    </span>
                    {t(locale, 'home.eyebrow')}
                  </span>
                  {totalAds !== null && (
                    <>
                      <span aria-hidden="true" className="text-ink/25">
                        ·
                      </span>
                      <span className="text-ink/70 tabular-nums">
                        {formatNumber(totalAds, locale)} {t(locale, 'home.liveAds')}
                      </span>
                    </>
                  )}
                </p>

                <h1 className="font-display text-ink mt-5 max-w-[16ch] text-[clamp(2.15rem,5.4vw,4.5rem)] leading-[1.02] font-extrabold tracking-[-0.05em] text-balance">
                  {t(locale, 'home.title.1')}{' '}
                  <span className="relative inline-block">
                    <span className="relative z-10">{t(locale, 'home.title.2')}</span>
                    <span
                      aria-hidden="true"
                      className="bg-butter absolute inset-x-[-0.12em] bottom-[0.07em] z-0 h-[0.34em] -rotate-1 rounded-sm"
                    />
                  </span>{' '}
                  {t(locale, 'home.title.3')}
                </h1>

                <p className="text-muted mt-5 max-w-[56ch] text-base leading-relaxed sm:text-lg">
                  {t(locale, 'home.subtitle')}
                </p>
              </div>

              <aside className="relative hidden lg:block" aria-label={t(locale, 'home.liveAds')}>
                <div className="border-ink bg-butter shadow-card relative rotate-[1.4deg] rounded-[28px] border-2 p-7 pt-8">
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 overflow-hidden rounded-[26px]"
                  >
                    <span className="absolute inset-x-0 top-3 block h-2 opacity-30 [background:radial-gradient(circle,var(--color-ink)_1.5px,transparent_1.8px)_0_0/14px_14px_repeat-x]" />
                  </span>
                  <span className="rounded-tag border-ink bg-surface shadow-tag absolute -top-3 right-6 inline-flex -rotate-3 items-center gap-1.5 border-2 px-3 py-1.5 text-[11px] font-extrabold tracking-[0.1em] uppercase">
                    <Database aria-hidden="true" className="size-3.5 shrink-0" />
                    {t(locale, 'home.trust.source')}
                  </span>
                  <p className="text-ink/65 mt-2 text-[11px] font-extrabold tracking-[0.16em] uppercase">
                    {locale === 'mk' ? 'Моментално на пазарот' : 'On the market right now'}
                  </p>
                  <p className="font-display text-ink mt-2 text-[clamp(2.6rem,4vw,3.6rem)] leading-none font-extrabold tracking-[-0.06em] tabular-nums">
                    {totalAds !== null ? formatNumber(totalAds, locale) : '—'}
                  </p>
                  <p className="text-ink/80 mt-2 text-base font-bold">
                    {t(locale, 'home.liveAds')}
                  </p>
                  <dl className="border-ink/25 mt-7 grid grid-cols-2 gap-4 border-t-2 border-dashed pt-4 text-sm">
                    <div>
                      <dt className="text-ink/60 inline-flex items-center gap-1.5 font-semibold">
                        <MapPin aria-hidden="true" className="size-3.5 shrink-0" />
                        {locale === 'mk' ? 'Локации' : 'Locations'}
                      </dt>
                      <dd className="font-display mt-1 text-xl font-extrabold tabular-nums">
                        {cityCount}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-ink/60 inline-flex items-center gap-1.5 font-semibold">
                        <LayoutGrid aria-hidden="true" className="size-3.5 shrink-0" />
                        {locale === 'mk' ? 'Категории' : 'Categories'}
                      </dt>
                      <dd className="font-display mt-1 text-xl font-extrabold tabular-nums">
                        {categoryCount}
                      </dd>
                    </div>
                  </dl>
                </div>
              </aside>
            </div>

            <div className="mt-8 sm:mt-10">
              <SearchStrip locale={locale} taxonomy={taxonomy} />
            </div>

            <div className="mt-4 flex flex-wrap items-center gap-2">
              <span className="text-muted mr-1 inline-flex items-center gap-1.5 text-xs font-bold tracking-[0.1em] uppercase">
                <TrendingUp aria-hidden="true" className="text-signal size-3.5" />
                {locale === 'mk' ? 'Често барано' : 'Popular now'}
              </span>
              {QUICK_SEARCHES.map((item) => {
                const Icon = item.icon
                return (
                  <Link
                    key={item.key}
                    to="/$locale/search"
                    params={{ locale }}
                    search={item.search}
                    className="border-line bg-surface/80 text-ink/80 hover:border-ink hover:bg-surface hover:text-ink inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[13px] font-semibold transition-colors"
                  >
                    <Icon aria-hidden="true" className="text-muted size-3.5 shrink-0" />
                    {locale === 'mk' ? item.mk : item.en}
                  </Link>
                )
              })}
            </div>
          </div>
        </section>

        <section className="mx-auto mt-16 w-full max-w-[1320px] px-4 sm:mt-20 sm:px-6 lg:px-8">
          <div className="flex items-end justify-between gap-4">
            <div>
              <p className="text-cobalt text-xs font-bold tracking-[0.14em] uppercase">
                {t(locale, 'home.categoriesEyebrow')}
              </p>
              <h2 className="font-display mt-2 text-[clamp(1.55rem,2.8vw,2.35rem)] leading-tight font-extrabold tracking-[-0.04em]">
                {t(locale, 'home.categoriesTitle')}
              </h2>
            </div>
            <Link
              to="/$locale/search"
              params={{ locale }}
              search={{}}
              className="text-ink hover:text-cobalt hidden shrink-0 items-center gap-1.5 text-sm font-bold transition-colors sm:inline-flex"
            >
              {t(locale, 'home.allCategories')}
              <ArrowRight aria-hidden="true" className="size-4" />
            </Link>
          </div>

          <div className="mt-6 grid grid-cols-2 gap-2.5 sm:grid-cols-3 sm:gap-3 lg:grid-cols-4 xl:grid-cols-5">
            {CURATED_CATEGORIES.map((category, index) => (
              <CategoryTile
                key={category.id}
                category={category}
                locale={locale}
                priority={index < 5}
              />
            ))}
          </div>
          <AllCategoriesGrid locale={locale} taxonomy={taxonomy} />
        </section>

        <RecentActivity locale={locale} />

        {featured.length > 0 && (
          <section className="mx-auto mt-16 w-full max-w-[1320px] px-4 sm:mt-20 sm:px-6 lg:px-8">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <p className="text-signal inline-flex items-center gap-2 text-xs font-bold tracking-[0.14em] uppercase">
                  <Sparkles aria-hidden="true" className="size-3.5" />
                  {t(locale, 'home.featuredEyebrow')}
                </p>
                <h2 className="font-display mt-2 flex flex-wrap items-center gap-3 text-[clamp(1.55rem,2.8vw,2.35rem)] leading-tight font-extrabold tracking-[-0.04em]">
                  {t(locale, 'home.featuredTitle')}
                  <span className="border-ink bg-butter shadow-tag rounded-full border-2 px-2.5 py-1 text-[11px] font-extrabold tracking-[0.12em] uppercase">
                    {t(locale, 'ad.promoted')}
                  </span>
                </h2>
              </div>
              <p className="text-muted max-w-sm text-sm leading-relaxed">
                {t(locale, 'search.promotedNote')}
              </p>
            </div>

            <div className="mt-6 grid grid-cols-1 gap-x-5 gap-y-8 sm:grid-cols-2 lg:grid-cols-4">
              {featured.map((ad, index) => (
                <ResultCard key={ad.id} ad={ad} locale={locale} priority={index < 2} />
              ))}
            </div>
          </section>
        )}

        {latest.length > 0 && (
          <section className="mx-auto mt-16 w-full max-w-[1320px] px-4 sm:mt-20 sm:px-6 lg:px-8">
            <div className="flex items-end justify-between gap-4">
              <div>
                <p className="text-cobalt inline-flex items-center gap-2 text-xs font-bold tracking-[0.14em] uppercase">
                  <Clock aria-hidden="true" className="size-3.5 shrink-0" />
                  {t(locale, 'home.latestEyebrow')}
                </p>
                <h2 className="font-display mt-2 text-[clamp(1.55rem,2.8vw,2.35rem)] leading-tight font-extrabold tracking-[-0.04em]">
                  {t(locale, 'home.latestTitle')}
                </h2>
              </div>
              <Link
                to="/$locale/search"
                params={{ locale }}
                search={{}}
                className="text-ink hover:text-cobalt inline-flex shrink-0 items-center gap-1.5 text-sm font-bold transition-colors"
              >
                {t(locale, 'home.seeAll')}
                <ArrowRight aria-hidden="true" className="size-4" />
              </Link>
            </div>

            <div className="mt-6 grid grid-cols-1 gap-x-5 gap-y-8 sm:grid-cols-2 lg:grid-cols-4">
              {latest.map((ad) => (
                <ResultCard key={ad.id} ad={ad} locale={locale} />
              ))}
            </div>
          </section>
        )}

        <CompareTray locale={locale} />
      </div>
    </RowEnrichmentProvider>
  )
}
