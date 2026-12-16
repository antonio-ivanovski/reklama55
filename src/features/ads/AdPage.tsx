import { Link } from '@tanstack/react-router'
import {
  ArrowLeft,
  Banknote,
  Building2,
  CalendarDays,
  CheckCircle2,
  ChevronRight,
  Clapperboard,
  FileText,
  Flag,
  HandCoins,
  Images,
  ListChecks,
  Map,
  MapPin,
  Ruler,
  ShieldCheck,
  Sparkles,
  Tag,
} from 'lucide-react'
import { Fragment, useCallback, useState } from 'react'
import { flushSync } from 'react-dom'

import { AdActions, ShareButton, adDetailToSummary } from '#/components/AdActions'
import { AdGallery } from '#/components/AdGallery'
import { CategoryVisual } from '#/components/CategoryVisual'
import { CompareTray } from '#/components/CompareTray'
import { PriceContextCard } from '#/components/PriceContextCard'
import { SellerContactCard } from '#/components/SellerContactCard'
import { SpecGrid } from '#/components/SpecPills'
import { AdPriceAlertControl } from '#/features/account/AlertControls'
import { AdAgentTools } from '#/features/agent/AdAgentTools'
import { ResultCard } from '#/features/search/ResultCard'
import { RowEnrichmentProvider } from '#/features/search/row-enrichment-provider'
import { categoryOptionLabel } from '#/lib/categories'
import { formatPriceInCurrency, useDisplayCurrency } from '#/lib/currency'
import type { AdDetail, AdSummary, Category, Locale } from '#/lib/domain'
import { formatDate, formatDateTime, formatNumber } from '#/lib/format'
import { t } from '#/lib/i18n'
import { formatPricePerSqm, listingPricePerSqm } from '#/lib/listing-facts'

import { RecentlyViewedTracker } from './RecentlyViewedTracker'

const EMPTY_CATEGORY_PATH: Category[] = []

interface AdPageProps {
  locale: Locale
  ad: AdDetail
  similar: AdSummary[]
  categoryPath?: Category[]
}

export function AdPage({ locale, ad, similar, categoryPath = EMPTY_CATEGORY_PATH }: AdPageProps) {
  const displayCurrency = useDisplayCurrency()
  const [revealedContact, setRevealedContact] = useState<{
    adId: number
    phone: boolean
    email: boolean
  }>({ adId: ad.id, phone: false, email: false })
  const sameAd = revealedContact.adId === ad.id
  const phoneRevealed = sameAd && revealedContact.phone
  const emailRevealed = sameAd && revealedContact.email
  const revealPhone = useCallback(() => {
    setRevealedContact((previous) => ({
      adId: ad.id,
      phone: true,
      email: previous.adId === ad.id ? previous.email : false,
    }))
  }, [ad.id])
  const revealEmail = useCallback(() => {
    setRevealedContact((previous) => ({
      adId: ad.id,
      phone: previous.adId === ad.id ? previous.phone : false,
      email: true,
    }))
  }, [ad.id])
  const revealContact = useCallback(() => {
    const reveal = () => {
      setRevealedContact({ adId: ad.id, phone: true, email: true })
    }
    try {
      flushSync(reveal)
    } catch {
      reveal()
    }
  }, [ad.id])

  const mapUrl =
    ad.latitude != null && ad.longitude != null
      ? `https://www.openstreetmap.org/?mlat=${ad.latitude}&mlon=${ad.longitude}#map=15/${ad.latitude}/${ad.longitude}`
      : null
  const hasDiscount = ad.price.previousAmount !== null && ad.price.amount !== null
  const summary = adDetailToSummary(ad)
  const pricePerSqm = listingPricePerSqm(
    { price: ad.price, specs: [], categoryId: ad.categoryId },
    ad.specs,
  )
  const PriceIcon = ad.price.kind === 'negotiable' ? HandCoins : Banknote
  const categoryCrumbs: Array<{
    key: string
    categoryId: number | null
    label: string
    title: string
  }> =
    categoryPath.length > 0
      ? categoryPath.map((item) => ({
          key: String(item.id),
          categoryId: item.id,
          label: categoryOptionLabel(locale, item),
          title: item.title,
        }))
      : ad.categoryText
        ? [
            {
              key: 'category',
              categoryId: ad.categoryId,
              label: ad.categoryText,
              title: ad.categoryText ?? ad.categoryName ?? '',
            },
          ]
        : []

  return (
    <RowEnrichmentProvider>
      <div className="mx-auto w-full max-w-[1320px] px-4 py-6 sm:px-6 sm:py-9 lg:px-8">
        <nav
          aria-label="Патека"
          className="text-muted mb-5 flex flex-wrap items-center gap-2 text-sm font-semibold"
        >
          <Link
            to="/$locale/search"
            params={{ locale }}
            search={ad.categoryId ? { cat: ad.categoryId } : {}}
            className="text-ink hover:text-cobalt inline-flex items-center gap-1.5 transition-colors"
          >
            <ArrowLeft aria-hidden="true" className="size-4" />
            {t(locale, 'ad.backToSearch')}
          </Link>
          {categoryCrumbs.map((crumb) => (
            <Fragment key={crumb.key}>
              <ChevronRight aria-hidden="true" className="text-ink/25 size-3.5 shrink-0" />
              {crumb.categoryId != null ? (
                <Link
                  to="/$locale/search"
                  params={{ locale }}
                  search={{ cat: crumb.categoryId }}
                  className="text-ink hover:text-cobalt inline-flex min-w-0 items-center gap-1.5 transition-colors"
                >
                  <CategoryVisual
                    categoryId={crumb.categoryId}
                    title={crumb.title}
                    size="2xs"
                    className="shrink-0"
                  />
                  <span className="truncate">{crumb.label}</span>
                </Link>
              ) : (
                <span className="inline-flex min-w-0 items-center gap-1.5">
                  <CategoryVisual
                    categoryId={crumb.categoryId}
                    title={crumb.title}
                    size="2xs"
                    className="shrink-0"
                  />
                  <span className="truncate">{crumb.label}</span>
                </span>
              )}
            </Fragment>
          ))}
        </nav>

        <header className="flex flex-col gap-5 sm:gap-6 lg:flex-row lg:items-end lg:justify-between">
          <div className="max-w-4xl min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              {ad.adType && (
                <span className="border-ink/15 bg-surface text-ink rounded-full border px-3 py-1 text-xs font-bold">
                  {ad.adType}
                </span>
              )}
              {ad.badges.isNew && (
                <span className="border-ink bg-butter text-ink shadow-tag rounded-full border-2 px-3 py-1 text-xs font-extrabold">
                  {t(locale, 'ad.new')}
                </span>
              )}
              {ad.badges.company && (
                <span className="border-ink/15 bg-surface text-ink inline-flex items-center gap-1 rounded-full border px-3 py-1 text-xs font-bold">
                  <Building2 aria-hidden="true" className="size-3.5" />
                  {t(locale, 'ad.company')}
                </span>
              )}
              {ad.videoUrl && (
                <span className="border-ink bg-ink text-surface shadow-tag inline-flex items-center gap-1 rounded-full border-2 px-3 py-1 text-xs font-bold">
                  <Clapperboard aria-hidden="true" className="size-3.5" />
                  {locale === 'mk' ? 'Видео' : 'Video'}
                </span>
              )}
            </div>

            <h1 className="font-display mt-4 text-[clamp(1.6rem,3.4vw,2.9rem)] leading-[1.12] font-extrabold tracking-[-0.045em] text-balance">
              {ad.title}
            </h1>

            <div className="text-muted mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm font-semibold">
              {ad.locationText && (
                <span className="inline-flex items-center gap-1.5">
                  <MapPin aria-hidden="true" className="text-cobalt size-4" />
                  {ad.locationText}
                </span>
              )}
              {ad.publishedAt && (
                <span className="inline-flex items-center gap-1.5">
                  <CalendarDays aria-hidden="true" className="text-cobalt size-4" />
                  <time dateTime={ad.publishedAt}>{formatDateTime(ad.publishedAt, locale)}</time>
                </span>
              )}
              {ad.categoryText && (
                <span className="inline-flex items-center gap-1.5">
                  <Tag aria-hidden="true" className="text-cobalt size-4" />
                  {ad.categoryText}
                </span>
              )}
            </div>

            <div className="mt-5 flex flex-wrap items-center gap-2">
              <AdActions ad={summary} locale={locale} variant="detail" />
              <AdPriceAlertControl
                adId={ad.id}
                title={ad.title}
                priceKind={ad.price.kind}
                currency={ad.price.currency === 'UNKNOWN' ? null : ad.price.currency}
                locale={locale}
              />
              <a
                href={`/${locale}/agent?ad=${ad.id}`}
                className="border-ink/15 bg-surface text-ink hover:border-ink hover:bg-butter/60 inline-flex h-10 items-center gap-1.5 rounded-full border px-4 text-sm font-bold transition-colors"
              >
                <Sparkles aria-hidden="true" className="text-cobalt size-4 shrink-0" />
                {locale === 'mk' ? 'Прашај асистент' : 'Ask assistant'}
              </a>
              <ShareButton locale={locale} label={ad.title} />
            </div>
          </div>

          <div className="shrink-0 lg:pb-1">
            <div className="border-ink bg-butter shadow-tag inline-flex -rotate-1 flex-col gap-1 rounded-[22px] border-2 px-5 py-4 sm:px-6">
              <span className="text-ink/60 inline-flex items-center gap-1.5 text-[11px] font-extrabold tracking-[0.14em] uppercase">
                <PriceIcon aria-hidden="true" className="size-3.5 shrink-0" />
                {locale === 'mk' ? 'Цена' : 'Price'}
              </span>
              <span className="font-display text-ink text-[clamp(1.7rem,3.2vw,2.35rem)] leading-none font-extrabold tracking-[-0.04em] tabular-nums">
                {formatPriceInCurrency(ad.price, locale, displayCurrency)}
              </span>
              {pricePerSqm && (
                <span className="text-ink/70 inline-flex items-center gap-1 text-[11px] font-bold tabular-nums">
                  <Ruler aria-hidden="true" className="size-3.5 shrink-0" />
                  {formatPricePerSqm(pricePerSqm, locale, displayCurrency)}
                </span>
              )}
              {hasDiscount && ad.price.previousAmount !== null && (
                <span className="text-ink/60 text-xs font-bold">
                  <span className="tabular-nums line-through">
                    {formatPriceInCurrency(
                      { ...ad.price, amount: ad.price.previousAmount, previousAmount: null },
                      locale,
                      displayCurrency,
                    )}
                  </span>{' '}
                  · {locale === 'mk' ? 'намалено' : 'reduced'}
                </span>
              )}
            </div>
          </div>
        </header>

        <div className="mt-7 grid items-start gap-7 lg:grid-cols-[minmax(0,1fr)_370px] xl:gap-10">
          <div className="flex min-w-0 flex-col gap-7">
            <AdGallery
              images={ad.images}
              title={ad.title}
              locale={locale}
              categoryId={ad.categoryId}
              categoryName={ad.categoryName}
            />

            {ad.description && (
              <section className="rounded-card border-ink/10 bg-surface shadow-card border p-5 sm:p-7">
                <h2 className="font-display flex items-center gap-2 text-xl font-extrabold tracking-[-0.03em]">
                  <FileText aria-hidden="true" className="text-cobalt size-5 shrink-0" />
                  {t(locale, 'ad.description')}
                </h2>
                <p className="text-ink/85 mt-4 text-[15px] leading-[1.75] whitespace-pre-line">
                  {ad.description}
                </p>
              </section>
            )}

            {ad.specs.length > 0 && (
              <section className="rounded-card border-ink/10 bg-surface shadow-card border p-5 sm:p-7">
                <h2 className="font-display flex items-center gap-2 text-xl font-extrabold tracking-[-0.03em]">
                  <ListChecks aria-hidden="true" className="text-cobalt size-5 shrink-0" />
                  {t(locale, 'ad.specs')}
                </h2>
                <SpecGrid
                  specs={ad.specs}
                  locale={locale}
                  categoryId={ad.categoryId}
                  categoryName={ad.categoryName}
                />
              </section>
            )}

            <section className="rounded-card border-ink/10 bg-surface shadow-card border p-5 sm:p-7">
              <h2 className="font-display flex items-center gap-2 text-xl font-extrabold tracking-[-0.03em]">
                <MapPin aria-hidden="true" className="text-cobalt size-5" />
                {t(locale, 'ad.location')}
              </h2>
              <p className="text-ink mt-3 text-[15px] font-semibold">{ad.locationText ?? '—'}</p>
              {mapUrl && (
                <a
                  href={mapUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="border-line bg-surface text-ink hover:border-ink mt-4 inline-flex h-10 items-center gap-2 rounded-full border px-4 text-sm font-bold transition-colors"
                >
                  <Map aria-hidden="true" className="size-4 shrink-0" />
                  {locale === 'mk' ? 'Отвори на карта' : 'Open on map'}
                </a>
              )}
            </section>
          </div>

          <aside className="flex flex-col gap-5 lg:sticky lg:top-24">
            <SellerContactCard
              seller={ad.seller}
              originalUrl={ad.originalUrl}
              locale={locale}
              phoneRevealed={phoneRevealed}
              emailRevealed={emailRevealed}
              onRevealPhone={revealPhone}
              onRevealEmail={revealEmail}
            />

            <section className="rounded-card border-ink bg-peachblock/65 border-2 p-5">
              <h2 className="flex items-center gap-2 text-sm font-extrabold tracking-[-0.01em]">
                <ShieldCheck aria-hidden="true" className="size-4" />
                {t(locale, 'ad.safety.title')}
              </h2>
              <p className="text-ink/80 mt-2 text-[13px] leading-relaxed">
                {t(locale, 'ad.safety.body')}
              </p>
              <a
                href={ad.originalUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="text-ink hover:text-cobalt mt-3 inline-flex items-center gap-1.5 text-[13px] font-bold underline underline-offset-2"
              >
                <Flag aria-hidden="true" className="size-3.5 shrink-0" />
                {locale === 'mk' ? 'Пријави оглас на изворот' : 'Report listing at source'}
              </a>
            </section>

            <PriceContextCard adId={ad.id} locale={locale} />

            <dl className="rounded-card border-ink/10 bg-surface shadow-card grid grid-cols-2 gap-3 border p-5 text-sm">
              <div>
                <dt className="text-muted flex items-center gap-1.5 text-xs font-semibold">
                  <CheckCircle2 aria-hidden="true" className="text-success size-3.5" />
                  {t(locale, 'ad.posted')}
                </dt>
                <dd className="text-ink mt-1 font-bold">
                  {ad.publishedAt ? formatDate(ad.publishedAt, locale) : '—'}
                </dd>
              </div>
              <div>
                <dt className="text-muted inline-flex items-center gap-1.5 text-xs font-semibold">
                  <Images aria-hidden="true" className="text-cobalt size-3.5 shrink-0" />
                  {t(locale, 'ad.images')}
                </dt>
                <dd className="text-ink mt-1 font-bold tabular-nums">
                  {formatNumber(ad.images.length, locale)}
                </dd>
              </div>
            </dl>
          </aside>
        </div>

        {similar.length > 0 && (
          <section className="mt-16 sm:mt-20">
            <h2 className="font-display flex items-center gap-2.5 text-[clamp(1.5rem,2.6vw,2.1rem)] font-extrabold tracking-[-0.04em]">
              <Sparkles aria-hidden="true" className="text-signal size-5 shrink-0 sm:size-6" />
              {t(locale, 'ad.similar')}
            </h2>
            <div className="mt-6 grid grid-cols-1 gap-x-5 gap-y-8 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {similar.map((item) => (
                <ResultCard key={item.id} ad={item} locale={locale} />
              ))}
            </div>
          </section>
        )}

        <CompareTray locale={locale} />
        <AdAgentTools locale={locale} ad={ad} revealContact={revealContact} />
        <RecentlyViewedTracker ad={summary} />
      </div>
    </RowEnrichmentProvider>
  )
}
