import {
  BadgeCheck,
  Building2,
  ExternalLink,
  Flag,
  Mail,
  MapPin,
  Phone,
  ShieldCheck,
  Star,
  UserRound,
} from 'lucide-react'
import { useState } from 'react'

import type { Locale, Seller } from '#/lib/domain'
import { t } from '#/lib/i18n'

interface SellerContactCardProps {
  seller: Seller | null
  originalUrl: string
  locale: Locale
  phoneRevealed?: boolean
  emailRevealed?: boolean
  onRevealPhone?: () => void
  onRevealEmail?: () => void
}

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('')
}

export function SellerContactCard({
  seller,
  originalUrl,
  locale,
  phoneRevealed: phoneRevealedProp,
  emailRevealed: emailRevealedProp,
  onRevealPhone,
  onRevealEmail,
}: SellerContactCardProps) {
  const [internalPhoneRevealed, setInternalPhoneRevealed] = useState(false)
  const [internalEmailRevealed, setInternalEmailRevealed] = useState(false)
  const phoneRevealed = phoneRevealedProp ?? internalPhoneRevealed
  const emailRevealed = emailRevealedProp ?? internalEmailRevealed
  const [failedLogoUrl, setFailedLogoUrl] = useState<string | null>(null)
  const revealPhone = () => {
    if (phoneRevealedProp === undefined) setInternalPhoneRevealed(true)
    onRevealPhone?.()
  }
  const revealEmail = () => {
    if (emailRevealedProp === undefined) setInternalEmailRevealed(true)
    onRevealEmail?.()
  }
  const phoneHref = seller?.phone ? `tel:${seller.phone.replace(/[^\d+]/g, '')}` : null
  const emailHref = seller?.email ? `mailto:${seller.email}` : null
  const logoUrl = seller?.logoUrl ?? null
  const showLogo = Boolean(logoUrl) && failedLogoUrl !== logoUrl

  return (
    <section className="rounded-card border-ink/10 bg-surface shadow-card overflow-hidden border">
      <div className="p-5 sm:p-6">
        <p className="text-muted inline-flex items-center gap-1.5 text-xs font-bold tracking-[0.14em] uppercase">
          <UserRound aria-hidden="true" className="size-3.5 shrink-0" />
          {t(locale, 'ad.seller')}
        </p>

        {seller ? (
          <div className="mt-3 flex items-start gap-3.5">
            <div className="border-ink bg-skyblock font-display text-ink relative grid size-12 shrink-0 place-items-center overflow-hidden rounded-2xl border-2 text-sm font-extrabold shadow-[2px_2px_0_0_#101417]">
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
              <p className="truncate text-lg leading-tight font-extrabold tracking-[-0.01em]">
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
                {(seller.city || seller.municipality) && (
                  <span className="inline-flex items-center gap-1">
                    <MapPin aria-hidden="true" className="size-3.5" />
                    {[seller.city, seller.municipality].filter(Boolean).join(', ')}
                  </span>
                )}
              </div>
            </div>
          </div>
        ) : (
          <p className="text-muted mt-3 text-sm">
            {locale === 'mk'
              ? 'Контактните податоци се достапни на изворниот оглас.'
              : 'Contact details are available on the original listing.'}
          </p>
        )}

        <div className="mt-5 flex flex-col gap-2.5">
          {seller?.phone &&
            (phoneRevealed && phoneHref ? (
              <a
                href={phoneHref}
                className="bg-cobalt text-surface hover:bg-cobalt-deep inline-flex h-12 items-center justify-center gap-2 rounded-full px-5 text-sm font-extrabold transition-colors"
              >
                <Phone aria-hidden="true" className="size-4" />
                <span className="tabular-nums">{seller.phone}</span>
              </a>
            ) : (
              <button
                type="button"
                onClick={revealPhone}
                className="bg-cobalt text-surface hover:bg-cobalt-deep inline-flex h-12 items-center justify-center gap-2 rounded-full px-5 text-sm font-extrabold transition-colors"
              >
                <Phone aria-hidden="true" className="size-4" />
                {t(locale, 'ad.revealPhone')}
              </button>
            ))}

          {seller?.email &&
            (emailRevealed && emailHref ? (
              <a
                href={emailHref}
                className="border-line bg-surface text-ink hover:border-ink inline-flex h-11 items-center justify-center gap-2 rounded-full border px-5 text-sm font-bold transition-colors"
              >
                <Mail aria-hidden="true" className="size-4" />
                <span className="truncate">{seller.email}</span>
              </a>
            ) : (
              <button
                type="button"
                onClick={revealEmail}
                className="border-line bg-surface text-ink hover:border-ink inline-flex h-11 items-center justify-center gap-2 rounded-full border px-5 text-sm font-bold transition-colors"
              >
                <Mail aria-hidden="true" className="size-4" />
                {t(locale, 'ad.revealEmail')}
              </button>
            ))}

          <a
            href={originalUrl}
            target="_blank"
            rel="noopener noreferrer nofollow"
            className="text-ink/75 hover:bg-canvas hover:text-ink inline-flex h-11 items-center justify-center gap-2 rounded-full px-4 text-sm font-bold transition-colors"
          >
            {t(locale, 'ad.original')}
            <ExternalLink aria-hidden="true" className="size-4" />
          </a>
        </div>
      </div>

      <footer className="border-ink/10 bg-peachblock/65 border-t px-5 py-4 sm:px-6">
        <h2 className="flex items-center gap-2 text-sm font-extrabold tracking-[-0.01em]">
          <ShieldCheck aria-hidden="true" className="size-4 shrink-0" />
          {t(locale, 'ad.safety.title')}
        </h2>
        <p className="text-ink/80 mt-2 text-[13px] leading-relaxed">
          {t(locale, 'ad.safety.body')}
        </p>
        <a
          href={originalUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="text-ink hover:text-cobalt mt-3 inline-flex items-center gap-1.5 text-[13px] font-bold underline underline-offset-2"
        >
          <Flag aria-hidden="true" className="size-3.5 shrink-0" />
          {locale === 'mk' ? 'Пријави оглас на изворот' : 'Report listing at source'}
        </a>
      </footer>
    </section>
  )
}
