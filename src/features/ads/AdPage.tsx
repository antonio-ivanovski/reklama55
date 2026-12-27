import { Link } from '@tanstack/react-router'
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  CalendarDays,
  ChartNoAxesColumnIncreasing,
  ChevronRight,
  Clapperboard,
  Ellipsis,
  ExternalLink,
  FileText,
  LayoutGrid,
  ListChecks,
  Mail,
  MapPin,
  Phone,
  Sparkles,
  Tag,
} from 'lucide-react'
import { Fragment, useCallback, useId, useState, type ReactNode } from 'react'

import { CompareButton, SaveButton, ShareButton, adDetailToSummary } from '#/components/AdActions'
import { AdGallery } from '#/components/AdGallery'
import { BrandLogo } from '#/components/BrandLogo'
import { CategoryVisual } from '#/components/CategoryVisual'
import { CompareTray } from '#/components/CompareTray'
import { PriceContextCard } from '#/components/PriceContextCard'
import { RichDescription } from '#/components/RichDescription'
import { SellerContactCard } from '#/components/SellerContactCard'
import { SpecGrid } from '#/components/SpecPills'
import { AdPriceAlertControl } from '#/features/account/AlertControls'
import { AdAgentTools } from '#/features/agent/AdAgentTools'
import { ResultCard } from '#/features/search/ResultCard'
import { RowEnrichmentProvider } from '#/features/search/row-enrichment-provider'
import { buildAdRelatedLinks, type AdRelatedLink } from '#/lib/ad-related'
import { categoryOptionLabel } from '#/lib/categories'
import { getCategoryHubSlug } from '#/lib/category-hubs'
import { cn } from '#/lib/cn'
import { formatPriceInCurrency, useDisplayCurrency } from '#/lib/currency'
import type { AdDetail, AdSummary, Category, Locale } from '#/lib/domain'
import { formatDateTime } from '#/lib/format'
import { t } from '#/lib/i18n'
import { formatPricePerSqm, listingPricePerSqm } from '#/lib/listing-facts'
import { mailtoHref, telHref } from '#/lib/seller-contact'

import { RecentlyViewedTracker } from './RecentlyViewedTracker'
import { SimilarMatchProvider, SimilarPanel } from './SimilarPanel'

const EMPTY_CATEGORY_PATH: Category[] = []

interface AdPageProps {
  locale: Locale
  ad: AdDetail
  /** Legacy preloaded cards; omit to load the reusable similar panel deferred. */
  similar?: AdSummary[]
  categoryPath?: Category[]
}

function SimilarProviderBoundary({
  enabled,
  adId,
  children,
}: {
  enabled: boolean
  adId: number
  children: ReactNode
}) {
  if (!enabled) return children
  return <SimilarMatchProvider adId={adId}>{children}</SimilarMatchProvider>
}

export function AdPage({ locale, ad, similar, categoryPath = EMPTY_CATEGORY_PATH }: AdPageProps) {
  const displayCurrency = useDisplayCurrency()
  // Contact details are visible by default; the tool callback stays a safe no-op.
  const revealContact = useCallback(() => undefined, [])
  const actionsPanelId = useId()
  const [moreActionsOpen, setMoreActionsOpen] = useState(false)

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
  const sellerPhoneHref = telHref(ad.seller?.phone)
  const sellerEmailHref = mailtoHref(ad.seller?.email)
  const relatedLinks = buildAdRelatedLinks(locale, ad, categoryPath)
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
      <SimilarProviderBoundary enabled={similar === undefined} adId={ad.id}>
        <div className="mx-auto w-full max-w-[1320px] px-4 pt-5 pb-28 sm:px-6 sm:pt-7 lg:px-8 lg:pb-16">
          <nav
            aria-label="Патека"
            className="text-muted mb-4 flex flex-wrap items-center gap-2 text-sm font-semibold"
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
            {categoryCrumbs.map((crumb) => {
              const hubSlug = crumb.categoryId != null ? getCategoryHubSlug(crumb.categoryId) : null
              const crumbClass =
                'text-ink hover:text-cobalt inline-flex min-w-0 items-center gap-1.5 transition-colors'
              const content = (
                <>
                  <CategoryVisual
                    categoryId={crumb.categoryId}
                    title={crumb.title}
                    size="2xs"
                    className="shrink-0"
                  />
                  <span className="truncate">{crumb.label}</span>
                </>
              )
              return (
                <Fragment key={crumb.key}>
                  <ChevronRight aria-hidden="true" className="text-ink/25 size-3.5 shrink-0" />
                  {crumb.categoryId == null ? (
                    <span className="inline-flex min-w-0 items-center gap-1.5">{content}</span>
                  ) : hubSlug ? (
                    <Link
                      to="/$locale/c/$slug"
                      params={{ locale, slug: hubSlug }}
                      className={crumbClass}
                    >
                      {content}
                    </Link>
                  ) : (
                    <Link
                      to="/$locale/search"
                      params={{ locale }}
                      search={{ cat: crumb.categoryId }}
                      className={crumbClass}
                    >
                      {content}
                    </Link>
                  )}
                </Fragment>
              )
            })}
          </nav>

          <header className="mb-5 sm:mb-6">
            <div className="flex flex-col gap-3">
              {(ad.adType || ad.badges.isNew || ad.badges.company || ad.videoUrl) && (
                <div className="flex flex-wrap items-center gap-1.5">
                  {ad.adType && (
                    <span className="border-line bg-surface text-ink/80 rounded-full border px-2.5 py-0.5 text-xs font-bold">
                      {ad.adType}
                    </span>
                  )}
                  {ad.badges.isNew && (
                    <span className="border-line bg-surface text-ink rounded-full border px-2.5 py-0.5 text-xs font-bold">
                      {t(locale, 'ad.new')}
                    </span>
                  )}
                  {ad.badges.company && (
                    <span className="border-line bg-surface text-ink inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-bold">
                      <Building2 aria-hidden="true" className="size-3.5" />
                      {t(locale, 'ad.company')}
                    </span>
                  )}
                  {ad.videoUrl && (
                    <span className="border-line bg-surface text-ink inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-bold">
                      <Clapperboard aria-hidden="true" className="size-3.5" />
                      {locale === 'mk' ? 'Видео' : 'Video'}
                    </span>
                  )}
                </div>
              )}

              <div className="min-w-0">
                <h1 className="text-[clamp(1.45rem,2.6vw,2.1rem)] leading-[1.15] font-extrabold tracking-[-0.025em] text-balance">
                  {ad.title}
                </h1>

                <div className="text-muted mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-sm font-semibold">
                  {mapUrl ? (
                    <a
                      href={mapUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="hover:text-ink inline-flex items-center gap-1.5 underline underline-offset-4 transition-colors"
                    >
                      <MapPin aria-hidden="true" className="text-cobalt size-4" />
                      {ad.locationText?.trim() ||
                        (locale === 'mk' ? 'Отвори на карта' : 'Open on map')}
                    </a>
                  ) : (
                    ad.locationText && (
                      <span className="inline-flex items-center gap-1.5">
                        <MapPin aria-hidden="true" className="text-cobalt size-4" />
                        {ad.locationText}
                      </span>
                    )
                  )}
                  {ad.publishedAt && (
                    <span className="inline-flex items-center gap-1.5">
                      <CalendarDays aria-hidden="true" className="text-cobalt size-4" />
                      <time dateTime={ad.publishedAt}>
                        {formatDateTime(ad.publishedAt, locale)}
                      </time>
                    </span>
                  )}
                  {ad.categoryText && (
                    <span className="inline-flex items-center gap-1.5">
                      <Tag aria-hidden="true" className="text-cobalt size-4" />
                      {ad.categoryText}
                    </span>
                  )}
                </div>
              </div>
            </div>

            {/*
             * One action set for both layouts: an inline row on desktop and the
             * fixed mobile purchase bar, where Save stays visible and secondary
             * actions live behind an accessible disclosure.
             */}
            <div className="border-line bg-surface/95 fixed inset-x-0 bottom-0 z-40 flex flex-col gap-2 border-t px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-[0_-8px_24px_rgba(16,20,23,0.06)] backdrop-blur lg:static lg:z-auto lg:mt-4 lg:flex-row lg:flex-wrap lg:items-center lg:border-0 lg:bg-transparent lg:p-0 lg:shadow-none lg:backdrop-blur-none">
              <div className="flex items-center gap-2 lg:contents">
                {sellerPhoneHref ? (
                  <a
                    href={sellerPhoneHref}
                    className="bg-cobalt text-surface hover:bg-cobalt-deep inline-flex h-11 min-w-0 flex-1 items-center justify-center gap-2 rounded-xl px-3 text-sm font-extrabold transition-colors lg:hidden"
                  >
                    <Phone aria-hidden="true" className="size-4 shrink-0" />
                    <span className="sr-only">{locale === 'mk' ? 'Повикај ' : 'Call '}</span>
                    <span className="truncate tabular-nums">{ad.seller?.phone}</span>
                  </a>
                ) : sellerEmailHref ? (
                  <a
                    href={sellerEmailHref}
                    className="bg-cobalt text-surface hover:bg-cobalt-deep inline-flex h-11 min-w-0 flex-1 items-center justify-center gap-2 rounded-xl px-3 text-sm font-extrabold transition-colors lg:hidden"
                  >
                    <Mail aria-hidden="true" className="size-4 shrink-0" />
                    <span className="sr-only">{locale === 'mk' ? 'Пиши на ' : 'Email '}</span>
                    <span className="truncate">{ad.seller?.email}</span>
                  </a>
                ) : (
                  <a
                    href={ad.originalUrl}
                    target="_blank"
                    rel="noopener noreferrer nofollow"
                    className="bg-cobalt text-surface hover:bg-cobalt-deep inline-flex h-11 min-w-0 flex-1 items-center justify-center gap-2 rounded-xl px-3 text-sm font-extrabold transition-colors lg:hidden"
                  >
                    <ExternalLink aria-hidden="true" className="size-4 shrink-0" />
                    <span className="truncate">
                      {locale === 'mk' ? 'Контакт на изворот' : 'Contact at source'}
                    </span>
                  </a>
                )}

                <SaveButton
                  ad={summary}
                  locale={locale}
                  variant="detail"
                  className="h-11 rounded-xl px-3"
                />

                <button
                  type="button"
                  aria-expanded={moreActionsOpen}
                  aria-controls={actionsPanelId}
                  aria-label={locale === 'mk' ? 'Повеќе дејства' : 'More actions'}
                  onClick={() => {
                    setMoreActionsOpen((open) => !open)
                  }}
                  className="border-line bg-surface text-ink hover:border-ink inline-flex size-11 shrink-0 items-center justify-center rounded-xl border transition-colors lg:hidden"
                >
                  <Ellipsis aria-hidden="true" className="size-5" />
                </button>
              </div>

              <div
                id={actionsPanelId}
                className={cn(
                  'order-first flex-wrap items-center gap-2 lg:contents',
                  moreActionsOpen ? 'flex' : 'hidden',
                )}
              >
                <CompareButton ad={summary} locale={locale} variant="detail" />
                <AdPriceAlertControl
                  adId={ad.id}
                  title={ad.title}
                  priceKind={ad.price.kind}
                  currency={ad.price.currency === 'UNKNOWN' ? null : ad.price.currency}
                  locale={locale}
                />
                <a
                  href={`/${locale}/agent?ad=${ad.id}`}
                  className="border-line bg-surface text-ink hover:border-ink inline-flex h-11 items-center gap-1.5 rounded-xl border px-4 text-sm font-bold transition-colors"
                >
                  <Sparkles aria-hidden="true" className="text-cobalt size-4 shrink-0" />
                  {locale === 'mk' ? 'Прашај асистент' : 'Ask assistant'}
                </a>
                <ShareButton locale={locale} label={ad.title} />
              </div>
            </div>
          </header>

          <div className="grid grid-cols-1 gap-5 sm:gap-6 lg:grid-cols-[minmax(0,1fr)_360px] lg:items-start lg:gap-x-8 xl:gap-x-10">
            <div className="order-2 flex min-w-0 flex-col gap-5 sm:gap-6 lg:order-1">
              <AdGallery
                images={ad.images}
                title={ad.title}
                locale={locale}
                categoryId={ad.categoryId}
                categoryName={ad.categoryName}
              />

              {(ad.specs.length > 0 || Boolean(ad.description)) && (
                <section className="rounded-card border-line bg-surface border p-4 sm:p-6">
                  {ad.specs.length > 0 && (
                    <>
                      <h2 className="flex items-center gap-2 text-lg font-extrabold tracking-[-0.02em]">
                        <ListChecks aria-hidden="true" className="text-cobalt size-5 shrink-0" />
                        {t(locale, 'ad.specs')}
                      </h2>
                      <SpecGrid
                        specs={ad.specs}
                        locale={locale}
                        categoryId={ad.categoryId}
                        categoryName={ad.categoryName}
                      />
                    </>
                  )}
                  {ad.description && (
                    <div
                      className={ad.specs.length > 0 ? 'border-line mt-4 border-t pt-4' : undefined}
                    >
                      <h2 className="flex items-center gap-2 text-lg font-extrabold tracking-[-0.02em]">
                        <FileText aria-hidden="true" className="text-cobalt size-5 shrink-0" />
                        {t(locale, 'ad.description')}
                      </h2>
                      <RichDescription
                        text={ad.description}
                        contact={{ phone: ad.seller?.phone, email: ad.seller?.email }}
                        className="text-ink/85 mt-3 text-[15px] leading-[1.7] wrap-anywhere whitespace-pre-line"
                      />
                    </div>
                  )}
                </section>
              )}
            </div>

            <aside className="contents lg:sticky lg:top-20 lg:order-2 lg:flex lg:flex-col lg:gap-4 lg:self-start">
              <div className="rounded-card border-line bg-surface order-1 border p-4 sm:p-5">
                <p className="text-muted text-[11px] font-bold tracking-[0.12em] uppercase">
                  {locale === 'mk' ? 'Цена' : 'Price'}
                </p>
                <p className="text-ink mt-1 text-[clamp(1.9rem,4vw,2.5rem)] leading-none font-extrabold tracking-[-0.03em] wrap-anywhere tabular-nums">
                  {formatPriceInCurrency(ad.price, locale, displayCurrency)}
                </p>
                {pricePerSqm && (
                  <p className="text-muted mt-1.5 text-xs font-semibold tabular-nums">
                    {formatPricePerSqm(pricePerSqm, locale, displayCurrency)}
                  </p>
                )}
                {hasDiscount && ad.price.previousAmount !== null && (
                  <p className="text-muted mt-1.5 text-xs font-semibold">
                    <span className="tabular-nums line-through">
                      {formatPriceInCurrency(
                        { ...ad.price, amount: ad.price.previousAmount, previousAmount: null },
                        locale,
                        displayCurrency,
                      )}
                    </span>{' '}
                    · {locale === 'mk' ? 'намалено' : 'reduced'}
                  </p>
                )}
              </div>

              <div className="order-3">
                <SellerContactCard
                  seller={ad.seller}
                  originalUrl={ad.originalUrl}
                  locale={locale}
                />
              </div>

              <div className="order-4">
                <PriceContextCard adId={ad.id} locale={locale} />
              </div>
            </aside>
          </div>

          <AdRelatedLinks locale={locale} links={relatedLinks} />

          {similar !== undefined ? (
            similar.length > 0 && (
              <section className="mt-16 sm:mt-20">
                <h2 className="flex items-center gap-2.5 text-[clamp(1.5rem,2.6vw,2.1rem)] font-extrabold tracking-[-0.03em]">
                  <Sparkles aria-hidden="true" className="text-signal size-5 shrink-0 sm:size-6" />
                  {t(locale, 'ad.similar')}
                </h2>
                <div className="mt-6 grid grid-cols-1 gap-x-5 gap-y-8 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                  {similar.map((item) => (
                    <ResultCard key={item.id} ad={item} locale={locale} />
                  ))}
                </div>
              </section>
            )
          ) : (
            <div className="mt-16 sm:mt-20">
              <SimilarPanel adId={ad.id} locale={locale} />
            </div>
          )}

          <div
            className={cn(
              'max-lg:[&_[data-compare-tray]]:bottom-[calc(4.5rem+env(safe-area-inset-bottom))]',
              moreActionsOpen && 'max-lg:hidden',
            )}
          >
            <CompareTray locale={locale} />
          </div>
          <AdAgentTools locale={locale} ad={ad} revealContact={revealContact} />
          <RecentlyViewedTracker ad={summary} />
        </div>
      </SimilarProviderBoundary>
    </RowEnrichmentProvider>
  )
}

function AdRelatedLinks({ locale, links }: { locale: Locale; links: AdRelatedLink[] }) {
  const headingId = useId()
  if (links.length === 0) return null
  const mk = locale === 'mk'
  return (
    <section aria-labelledby={headingId} className="mt-12 sm:mt-14">
      <p className="text-cobalt inline-flex items-center gap-2 text-xs font-bold">
        <Sparkles aria-hidden="true" className="size-3.5 shrink-0" />
        {mk ? 'Повеќе на reklama55' : 'More on reklama55'}
      </p>
      <h2
        id={headingId}
        className="mt-2 text-xl leading-tight font-extrabold tracking-[-0.04em] sm:text-2xl"
      >
        {mk ? 'Истражи слично' : 'Explore related'}
      </h2>
      <ul className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {links.map((link) => (
          <li key={link.key} className="min-w-0">
            <a
              href={link.href}
              className="group border-line bg-surface hover:border-ink hover:shadow-card rounded-card flex h-full items-start gap-3 border p-4 transition-[border-color,box-shadow]"
            >
              <span className="border-line bg-canvas text-ink grid size-10 shrink-0 place-items-center rounded-xl border">
                {link.kind === 'category' && link.categoryId != null ? (
                  <CategoryVisual categoryId={link.categoryId} title={link.label} size="sm" />
                ) : link.kind === 'brand' ? (
                  <BrandLogo name={link.brandName ?? link.label} size="sm" />
                ) : link.kind === 'guide' ? (
                  <ChartNoAxesColumnIncreasing aria-hidden="true" className="size-5 shrink-0" />
                ) : (
                  <LayoutGrid aria-hidden="true" className="size-5 shrink-0" />
                )}
              </span>
              <span className="min-w-0 flex-1">
                <span className="text-ink block text-sm leading-snug font-extrabold tracking-[-0.01em]">
                  {link.label}
                </span>
                <span className="text-muted mt-1 block text-xs leading-relaxed font-semibold">
                  {link.hint}
                </span>
              </span>
              <ArrowRight
                aria-hidden="true"
                className="text-muted group-hover:text-cobalt mt-1 size-4 shrink-0 transition-transform group-hover:translate-x-0.5"
              />
            </a>
          </li>
        ))}
      </ul>
    </section>
  )
}
