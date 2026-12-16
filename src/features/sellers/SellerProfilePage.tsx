import {
  ArrowLeft,
  BadgeCheck,
  Building2,
  ExternalLink,
  Globe,
  LayoutGrid,
  Link2,
  MapPin,
  Star,
  UserRound,
} from 'lucide-react'
import { useState } from 'react'

import { SellerAdCard } from '#/components/SellerAdCard'
import { SellerContactActions } from '#/components/SellerContactActions'
import type { Locale, SellerProfilePageData } from '#/lib/domain'
import { formatNumber } from '#/lib/format'
import { t } from '#/lib/i18n'
import { sellerLocationLabel, sellerPublicAddress, sellerSocialLinks } from '#/lib/seller-contact'
import { loadSellerProfileAdsData } from '#/server/public.functions'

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

interface SellerProfilePageProps {
  locale: Locale
  data: SellerProfilePageData
}

export function SellerProfilePage({ locale, data }: SellerProfilePageProps) {
  const { profile } = data
  const [ads, setAds] = useState(data.ads)
  const [nextOffset, setNextOffset] = useState(data.nextOffset)
  const [loadingMore, setLoadingMore] = useState(false)
  const [loadError, setLoadError] = useState(false)
  const [failedLogoUrl, setFailedLogoUrl] = useState<string | null>(null)
  const [failedCoverUrl, setFailedCoverUrl] = useState<string | null>(null)

  const loadMore = async () => {
    if (loadingMore || nextOffset === null) return
    setLoadingMore(true)
    setLoadError(false)
    try {
      const result = await loadSellerProfileAdsData({
        data: { id: profile.id, offset: nextOffset },
      })
      setAds((previous) => {
        const seen = new Set(previous.map((ad) => ad.id))
        return [...previous, ...result.ads.filter((ad) => !seen.has(ad.id))]
      })
      setNextOffset(result.nextOffset)
    } catch {
      setLoadError(true)
    } finally {
      setLoadingMore(false)
    }
  }

  const logoUrl = profile.logoUrl
  const showLogo = Boolean(logoUrl) && failedLogoUrl !== logoUrl
  const coverUrl = profile.coverUrl
  const showCover = Boolean(coverUrl) && failedCoverUrl !== coverUrl
  const address = sellerPublicAddress(profile)
  const locationLabel = sellerLocationLabel(profile)
  const socials = sellerSocialLinks(profile)
  const sellerTypeLabel = profile.isCompany
    ? t(locale, 'seller.company')
    : t(locale, 'seller.private')

  return (
    <div className="mx-auto w-full max-w-[1320px] px-4 py-6 sm:px-6 sm:py-9 lg:px-8">
      <nav aria-label="Патека" className="mb-5">
        <a
          href={`/${locale}/search`}
          className="text-ink hover:text-cobalt inline-flex items-center gap-1.5 text-sm font-semibold transition-colors"
        >
          <ArrowLeft aria-hidden="true" className="size-4" />
          {t(locale, 'seller.backToSearch')}
        </a>
      </nav>

      <section className="rounded-card border-ink/10 bg-surface shadow-card overflow-hidden border">
        {coverUrl && showCover && (
          <div className="bg-skyblock h-24 w-full overflow-hidden sm:h-32">
            <img
              src={coverUrl}
              alt=""
              width={1200}
              height={240}
              className="size-full object-cover"
              onError={() => setFailedCoverUrl(coverUrl)}
            />
          </div>
        )}
        <div className="p-5 sm:p-7">
          <div className="flex flex-col gap-5 sm:flex-row sm:items-start">
            <div className="flex min-w-0 flex-1 items-start gap-4">
              <div className="border-ink bg-skyblock font-display text-ink relative grid size-16 shrink-0 place-items-center overflow-hidden rounded-2xl border-2 text-lg font-extrabold shadow-[2px_2px_0_0_#101417] sm:size-20 sm:text-xl">
                {logoUrl && showLogo ? (
                  <img
                    src={logoUrl}
                    alt=""
                    width={80}
                    height={80}
                    loading="eager"
                    decoding="async"
                    className="size-full object-cover"
                    onError={() => setFailedLogoUrl(logoUrl)}
                  />
                ) : (
                  initials(profile.name) || 'R5'
                )}
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-muted inline-flex items-center gap-1.5 text-xs font-bold tracking-[0.14em] uppercase">
                  <UserRound aria-hidden="true" className="size-3.5 shrink-0" />
                  {t(locale, 'seller.eyebrow')}
                </p>
                <h1 className="font-display mt-1.5 text-[clamp(1.5rem,3vw,2.4rem)] leading-[1.12] font-extrabold tracking-[-0.04em] text-balance">
                  {profile.name}
                </h1>
                <div className="text-muted mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-semibold">
                  {profile.isVerified && (
                    <span className="text-success inline-flex items-center gap-1">
                      <BadgeCheck aria-hidden="true" className="size-3.5" />
                      {t(locale, 'seller.verified')}
                    </span>
                  )}
                  {profile.isPremium && (
                    <span className="text-ink inline-flex items-center gap-1">
                      <Star aria-hidden="true" className="fill-butter text-ink size-3.5" />
                      {t(locale, 'seller.premium')}
                    </span>
                  )}
                  <span className="inline-flex items-center gap-1">
                    {profile.isCompany ? (
                      <Building2 aria-hidden="true" className="size-3.5" />
                    ) : (
                      <UserRound aria-hidden="true" className="size-3.5" />
                    )}
                    {sellerTypeLabel}
                  </span>
                  {locationLabel && (
                    <span className="inline-flex items-center gap-1">
                      <MapPin aria-hidden="true" className="size-3.5" />
                      {locationLabel}
                    </span>
                  )}
                </div>
                {profile.slogan && (
                  <p className="text-ink mt-3 text-sm leading-snug font-bold">{profile.slogan}</p>
                )}
                {profile.description && (
                  <p className="text-ink/80 mt-2 text-[14px] leading-relaxed whitespace-pre-line">
                    {profile.description}
                  </p>
                )}
              </div>
            </div>

            <div className="rounded-card border-ink/10 bg-canvas/70 w-full shrink-0 border p-4 sm:w-[330px]">
              <p className="text-muted text-[11px] font-bold tracking-[0.12em] uppercase">
                {t(locale, 'seller.activeListings')}
              </p>
              <p className="font-display mt-1 text-2xl font-extrabold tracking-[-0.03em] tabular-nums">
                {formatNumber(data.totalAds, locale)}
              </p>
              <SellerContactActions
                locale={locale}
                phone={profile.phone}
                email={profile.email}
                onWhatsapp={profile.onWhatsapp}
              />
            </div>
          </div>

          {(address || profile.website || socials.length > 0 || profile.categories.length > 0) && (
            <div className="border-ink/10 mt-5 flex flex-col gap-4 border-t pt-5">
              {(address || profile.website || socials.length > 0) && (
                <div className="flex flex-col gap-2 text-[13px] font-semibold">
                  {address && (
                    <p className="text-muted flex items-start gap-2 leading-snug">
                      <MapPin aria-hidden="true" className="text-cobalt mt-0.5 size-3.5 shrink-0" />
                      <span>{address}</span>
                    </p>
                  )}
                  {profile.website && (
                    <a
                      href={profile.website}
                      target="_blank"
                      rel="noopener noreferrer nofollow"
                      className="text-ink hover:text-cobalt inline-flex min-w-0 items-center gap-2 underline underline-offset-2 transition-colors"
                    >
                      <Globe aria-hidden="true" className="text-cobalt size-3.5 shrink-0" />
                      <span className="truncate">
                        {profile.website.replace(/^https?:\/\//i, '').replace(/\/$/, '')}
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
              {profile.categories.length > 0 && (
                <div>
                  <p className="text-muted text-[11px] font-bold tracking-[0.12em] uppercase">
                    {t(locale, 'seller.categories')}
                  </p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {profile.categories.map((category) => (
                      <a
                        key={category.id}
                        href={`/${locale}/search?cat=${category.id}`}
                        className="border-line bg-surface text-ink hover:border-ink inline-flex items-center rounded-full border px-3 py-1 text-xs font-bold transition-colors"
                      >
                        {category.title}
                      </a>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </section>

      <section className="mt-10 sm:mt-12">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <h2 className="font-display flex items-center gap-2.5 text-[clamp(1.5rem,2.6vw,2.1rem)] font-extrabold tracking-[-0.04em]">
            <LayoutGrid aria-hidden="true" className="text-signal size-5 shrink-0 sm:size-6" />
            {t(locale, 'seller.listings')}
          </h2>
          <p className="text-muted text-sm font-semibold tabular-nums">
            {sellerListingsCountLabel(locale, data.totalAds)}
          </p>
        </div>

        <div className="mt-6 grid grid-cols-1 gap-x-5 gap-y-8 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {ads.map((ad) => (
            <SellerAdCard key={ad.id} ad={ad} locale={locale} />
          ))}
        </div>

        <div className="mt-8 flex flex-col items-center gap-2">
          {loadError && (
            <p role="alert" className="text-signal text-sm font-semibold">
              {t(locale, 'seller.loadMoreError')}
            </p>
          )}
          {nextOffset !== null && (
            <button
              type="button"
              onClick={() => void loadMore()}
              disabled={loadingMore}
              className="bg-cobalt text-surface hover:bg-cobalt-deep inline-flex h-11 items-center justify-center rounded-full px-6 text-sm font-extrabold transition-colors disabled:opacity-60"
            >
              {loadingMore ? t(locale, 'seller.loadingMore') : t(locale, 'seller.loadMore')}
            </button>
          )}
          {nextOffset === null && ads.length > data.ads.length && (
            <p className="text-muted text-sm font-semibold">{t(locale, 'seller.allLoaded')}</p>
          )}
        </div>
      </section>
    </div>
  )
}
