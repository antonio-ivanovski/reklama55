import {
  BadgeCheck,
  Building2,
  ChevronDown,
  ExternalLink,
  Flag,
  Globe,
  LayoutGrid,
  Link2,
  MapPin,
  Star,
  UserRound,
} from 'lucide-react'
import { useState } from 'react'

import { ListingFallback } from '#/components/ListingFallback'
import { SellerContactActions } from '#/components/SellerContactActions'
import { formatPriceInCurrency, useDisplayCurrency } from '#/lib/currency'
import type { Locale, Seller, SellerAdPreview } from '#/lib/domain'
import { formatNumber } from '#/lib/format'
import { t } from '#/lib/i18n'
import { sellerLocationLabel, sellerPublicAddress, sellerSocialLinks } from '#/lib/seller-contact'
import { toExcerpt } from '#/lib/text'

interface SellerContactCardProps {
  seller: Seller | null
  originalUrl: string
  locale: Locale
}

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('')
}

function sellerListingsCountLabel(locale: Locale, count: number): string {
  const formatted = formatNumber(count, locale)
  if (locale === 'mk') return count === 1 ? '1 активен оглас' : `${formatted} активни огласи`
  return count === 1 ? '1 active listing' : `${formatted} active listings`
}

function SellerAdRow({
  ad,
  locale,
  displayCurrency,
}: {
  ad: SellerAdPreview
  locale: Locale
  displayCurrency: ReturnType<typeof useDisplayCurrency>
}) {
  return (
    <li>
      <a
        href={`/${locale}/ad/${ad.id}`}
        className="group border-line/70 hover:border-ink hover:bg-canvas flex items-center gap-2.5 rounded-xl border p-2 transition-colors"
      >
        <span className="rounded-card border-line bg-line relative size-12 shrink-0 overflow-hidden border">
          {ad.imageUrl ? (
            <img
              src={ad.imageUrl}
              alt=""
              width={48}
              height={48}
              loading="lazy"
              decoding="async"
              className="size-full object-cover transition-transform duration-300 group-hover:scale-[1.04]"
            />
          ) : (
            <ListingFallback
              locale={locale}
              categoryName={ad.categoryName}
              variant="compact"
              className="size-full"
            />
          )}
        </span>
        <span className="min-w-0 flex-1">
          <span className="text-ink group-hover:text-cobalt line-clamp-2 block text-[13px] leading-snug font-bold transition-colors">
            {ad.title}
          </span>
          <span className="text-muted mt-0.5 flex min-w-0 items-center gap-x-2 text-[11.5px] font-semibold">
            <span className="text-ink shrink-0 tabular-nums">
              {formatPriceInCurrency(ad.price, locale, displayCurrency)}
            </span>
            {(ad.cityName || ad.dateLabel) && (
              <span className="truncate">
                {[ad.cityName, ad.dateLabel].filter(Boolean).join(' · ')}
              </span>
            )}
          </span>
        </span>
      </a>
    </li>
  )
}

export function SellerContactCard({ seller, originalUrl, locale }: SellerContactCardProps) {
  const displayCurrency = useDisplayCurrency()
  const [failedLogoUrl, setFailedLogoUrl] = useState<string | null>(null)
  const logoUrl = seller?.logoUrl ?? null
  const showLogo = Boolean(logoUrl) && failedLogoUrl !== logoUrl

  const address = seller ? sellerPublicAddress(seller) : null
  const locationLabel = seller ? sellerLocationLabel(seller) : null
  const socials = seller ? sellerSocialLinks(seller) : []
  const descriptionExcerpt = seller?.description ? toExcerpt(seller.description, 220) : null
  const hasDetails = Boolean(address || seller?.website || socials.length > 0)
  const showOtherAds = Boolean(
    seller &&
    seller.isPremium &&
    seller.id != null &&
    (seller.latestAds.length > 0 || seller.activeAdsCount > 0),
  )
  const sellerAdsCount = seller ? Math.max(seller.activeAdsCount, seller.latestAds.length) : 0
  const hasSellerInfo = Boolean(
    seller &&
    (seller.slogan ||
      descriptionExcerpt ||
      hasDetails ||
      showOtherAds ||
      (seller.isPremium && sellerAdsCount > 0)),
  )

  return (
    <section
      id="seller-contact"
      className="rounded-card border-line bg-surface overflow-hidden border"
    >
      <div className="p-4 sm:p-5">
        <p className="text-muted inline-flex items-center gap-1.5 text-xs font-bold tracking-[0.12em] uppercase">
          <UserRound aria-hidden="true" className="size-3.5 shrink-0" />
          {t(locale, 'ad.seller')}
        </p>

        {seller ? (
          <>
            <div className="mt-3 flex items-start gap-3">
              <div className="border-line bg-canvas text-ink relative grid size-12 shrink-0 place-items-center overflow-hidden rounded-xl border text-sm font-extrabold">
                {logoUrl && showLogo ? (
                  <img
                    src={logoUrl}
                    alt=""
                    width={48}
                    height={48}
                    loading="lazy"
                    decoding="async"
                    className="size-full object-cover"
                    onError={() => setFailedLogoUrl(logoUrl)}
                  />
                ) : (
                  initials(seller.name) || 'R5'
                )}
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-base leading-tight font-extrabold tracking-[-0.01em]">
                  {seller.name}
                </p>
                <div className="text-muted mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-semibold">
                  {seller.isVerified && (
                    <span className="text-success inline-flex items-center gap-1">
                      <BadgeCheck aria-hidden="true" className="size-3.5" />
                      {locale === 'mk' ? 'Верифициран' : 'Verified'}
                    </span>
                  )}
                  {seller.isCompany && (
                    <span className="inline-flex items-center gap-1">
                      <Building2 aria-hidden="true" className="size-3.5" />
                      {t(locale, 'ad.company')}
                    </span>
                  )}
                  {seller.isPremium && (
                    <span className="text-ink inline-flex items-center gap-1">
                      <Star aria-hidden="true" className="fill-butter text-ink size-3.5" />
                      Premium
                    </span>
                  )}
                  {locationLabel && (
                    <span className="inline-flex items-center gap-1">
                      <MapPin aria-hidden="true" className="size-3.5" />
                      {locationLabel}
                    </span>
                  )}
                </div>
              </div>
            </div>

            <SellerContactActions
              locale={locale}
              phone={seller.phone}
              email={seller.email}
              onWhatsapp={seller.onWhatsapp}
            />

            {hasSellerInfo && (
              <details className="group border-line mt-4 border-t pt-3">
                <summary className="text-ink hover:text-cobalt flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-lg text-sm font-bold transition-colors focus-visible:outline-offset-2 [&::-webkit-details-marker]:hidden">
                  {locale === 'mk' ? 'Повеќе за продавачот' : 'More about seller'}
                  <ChevronDown
                    aria-hidden="true"
                    className="text-muted size-4 shrink-0 transition-transform group-open:rotate-180"
                  />
                </summary>

                <div className="mt-2 flex flex-col gap-3">
                  {(seller.slogan || descriptionExcerpt) && (
                    <div>
                      {seller.slogan && (
                        <p className="text-ink text-sm leading-snug font-bold">{seller.slogan}</p>
                      )}
                      {descriptionExcerpt && (
                        <p className="text-ink/80 mt-1 text-[13px] leading-relaxed">
                          {descriptionExcerpt}
                        </p>
                      )}
                    </div>
                  )}

                  {hasDetails && (
                    <div className="flex flex-col gap-2 text-[13px] font-semibold">
                      {address && (
                        <p className="text-muted flex items-start gap-2 leading-snug">
                          <MapPin
                            aria-hidden="true"
                            className="text-cobalt mt-0.5 size-3.5 shrink-0"
                          />
                          <span>{address}</span>
                        </p>
                      )}
                      {seller.website && (
                        <a
                          href={seller.website}
                          target="_blank"
                          rel="noopener noreferrer nofollow"
                          className="text-ink hover:text-cobalt inline-flex min-w-0 items-center gap-2 underline underline-offset-2 transition-colors"
                        >
                          <Globe aria-hidden="true" className="text-cobalt size-3.5 shrink-0" />
                          <span className="truncate">
                            {seller.website.replace(/^https?:\/\//i, '').replace(/\/$/, '')}
                          </span>
                          <ExternalLink aria-hidden="true" className="size-3 shrink-0" />
                        </a>
                      )}
                      {socials.length > 0 && (
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                          {socials.map((social) => (
                            <a
                              key={social.key}
                              href={social.href}
                              target="_blank"
                              rel="noopener noreferrer nofollow"
                              className="text-ink hover:text-cobalt inline-flex items-center gap-1.5 underline underline-offset-2 transition-colors"
                            >
                              <Link2 aria-hidden="true" className="text-cobalt size-3.5 shrink-0" />
                              {social.label}
                            </a>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  {seller.isPremium && sellerAdsCount > 0 && (
                    <p className="text-muted text-[12px] font-semibold">
                      {sellerListingsCountLabel(locale, sellerAdsCount)}
                    </p>
                  )}

                  {showOtherAds && seller && seller.id != null && (
                    <div className="border-line border-t pt-3">
                      <p className="text-muted inline-flex items-center gap-1.5 text-xs font-bold tracking-[0.1em] uppercase">
                        <LayoutGrid aria-hidden="true" className="size-3.5 shrink-0" />
                        {t(locale, 'ad.sellerMore')}
                      </p>
                      {seller.latestAds.length > 0 && (
                        <ul className="mt-2.5 flex flex-col gap-2">
                          {seller.latestAds.map((ad) => (
                            <SellerAdRow
                              key={ad.id}
                              ad={ad}
                              locale={locale}
                              displayCurrency={displayCurrency}
                            />
                          ))}
                        </ul>
                      )}
                      {sellerAdsCount > 0 && (
                        <a
                          href={`/${locale}/seller/${seller.id}`}
                          className="border-line bg-surface text-ink hover:border-ink mt-2.5 inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl border px-4 text-[13px] font-extrabold transition-colors"
                        >
                          {t(locale, 'ad.sellerViewAll')} ({sellerAdsCount})
                        </a>
                      )}
                    </div>
                  )}
                </div>
              </details>
            )}
          </>
        ) : (
          <p className="text-muted mt-2 text-sm">
            {locale === 'mk'
              ? 'Контактните податоци се достапни на изворниот оглас.'
              : 'Contact details are available on the original listing.'}
          </p>
        )}

        <div className="border-line mt-4 border-t pt-3">
          <a
            href={originalUrl}
            target="_blank"
            rel="noopener noreferrer nofollow"
            className="border-line bg-surface text-ink hover:border-ink inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl border px-4 text-sm font-bold transition-colors"
          >
            {t(locale, 'ad.original')}
            <ExternalLink aria-hidden="true" className="size-4" />
          </a>
        </div>
      </div>

      <footer className="border-line bg-canvas/50 border-t px-4 py-3 sm:px-5">
        <a
          href={originalUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="text-muted hover:text-cobalt inline-flex items-center gap-1.5 text-[13px] font-bold underline underline-offset-2 transition-colors"
        >
          <Flag aria-hidden="true" className="size-3.5 shrink-0" />
          {locale === 'mk' ? 'Пријави оглас на изворот' : 'Report listing at source'}
        </a>
      </footer>
    </section>
  )
}
