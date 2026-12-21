import { Mail, MessageCircle, Phone } from 'lucide-react'

import { cn } from '#/lib/cn'
import type { Locale } from '#/lib/domain'
import { t } from '#/lib/i18n'
import { mailtoHref, telHref, viberHref, whatsappHref } from '#/lib/seller-contact'

interface SellerContactActionsProps {
  locale: Locale
  phone: string | null
  email: string | null
  onWhatsapp: boolean
}

/**
 * Contact actions shared by the listing seller card and seller profile page.
 * Phone and email are shown by default with app-specific intents: `tel:` and
 * Viber for any valid phone, WhatsApp when the seller flag is set, and
 * `mailto:` for email.
 */
export function SellerContactActions({
  locale,
  phone,
  email,
  onWhatsapp,
}: SellerContactActionsProps) {
  const phoneHref = telHref(phone)
  const viber = viberHref(phone)
  const whatsapp = onWhatsapp ? whatsappHref(phone) : null
  const emailHref = mailtoHref(email)

  return (
    <div className="mt-4 flex flex-col gap-2.5">
      {phone &&
        (phoneHref ? (
          <a
            href={phoneHref}
            className="bg-cobalt text-surface hover:bg-cobalt-deep inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl px-4 text-sm font-extrabold transition-colors"
          >
            <Phone aria-hidden="true" className="size-4 shrink-0" />
            <span className="truncate tabular-nums">{phone}</span>
          </a>
        ) : (
          <span className="bg-cobalt text-surface inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl px-4 text-sm font-extrabold">
            <Phone aria-hidden="true" className="size-4 shrink-0" />
            <span className="truncate tabular-nums">{phone}</span>
          </span>
        ))}

      {phone && (viber || whatsapp) && (
        <div className={cn('grid gap-2', whatsapp ? 'grid-cols-2' : 'grid-cols-1')}>
          {viber && (
            <a
              href={viber}
              className="border-line bg-surface text-ink hover:border-ink inline-flex h-11 items-center justify-center gap-2 rounded-xl border px-4 text-sm font-bold transition-colors"
            >
              <MessageCircle aria-hidden="true" className="size-4 shrink-0" />
              {t(locale, 'ad.sellerOpenViber')}
            </a>
          )}
          {whatsapp && (
            <a
              href={whatsapp}
              target="_blank"
              rel="noopener noreferrer nofollow"
              className="border-line bg-surface text-ink hover:border-ink inline-flex h-11 items-center justify-center gap-2 rounded-xl border px-4 text-sm font-bold transition-colors"
            >
              <MessageCircle aria-hidden="true" className="size-4 shrink-0" />
              {t(locale, 'ad.sellerOpenWhatsapp')}
            </a>
          )}
        </div>
      )}

      {email &&
        (emailHref ? (
          <a
            href={emailHref}
            className="border-line bg-surface text-ink hover:border-ink inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl border px-4 text-sm font-bold transition-colors"
          >
            <Mail aria-hidden="true" className="size-4 shrink-0" />
            <span className="truncate">{email}</span>
          </a>
        ) : (
          <span className="border-line bg-surface text-ink inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl border px-4 text-sm font-bold">
            <Mail aria-hidden="true" className="size-4 shrink-0" />
            <span className="truncate">{email}</span>
          </span>
        ))}
    </div>
  )
}
