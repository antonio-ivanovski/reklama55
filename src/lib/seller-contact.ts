import type { Seller, SellerProfile } from './domain'

type SellerContactFields = Pick<Seller, 'phone' | 'email'>

type SellerSocialFields = Pick<SellerProfile, 'facebook' | 'youtube' | 'instagram' | 'tiktok'>

export interface SellerSocialLink {
  key: keyof SellerSocialFields
  label: string
  href: string
}

const SOCIAL_LABELS: Record<keyof SellerSocialFields, string> = {
  facebook: 'Facebook',
  youtube: 'YouTube',
  instagram: 'Instagram',
  tiktok: 'TikTok',
}

/**
 * Normalizes a Macedonian or international phone number into E.164 for
 * `tel:` and messaging-app intents. Local `07x`/`02x` numbers are promoted to
 * `+389`, `00` prefixes become `+`, and short fragments return null.
 */
export function phoneToE164(raw: string | null | undefined): string | null {
  const value = (raw ?? '').trim()
  if (!value) return null
  const hasPlus = value.startsWith('+')
  const digits = value.replace(/\D/g, '')
  if (!digits) return null

  let normalized = digits
  if (hasPlus) {
    normalized = digits
  } else if (digits.startsWith('00')) {
    normalized = digits.slice(2)
  } else if (digits.startsWith('0')) {
    normalized = `389${digits.slice(1)}`
  } else if (!digits.startsWith('389')) {
    normalized = digits
  }

  if (normalized.length < 8 || normalized.length > 15) return null
  return `+${normalized}`
}

/** `tel:` intent using only a normalized E.164 number. */
export function telHref(phone: string | null | undefined): string | null {
  const number = phoneToE164(phone)
  return number ? `tel:${number}` : null
}

/** Viber chat intent; the number is URL-encoded including the leading `+`. */
export function viberHref(phone: string | null | undefined): string | null {
  const number = phoneToE164(phone)
  return number ? `viber://chat?number=${encodeURIComponent(number)}` : null
}

/** WhatsApp click-to-chat intent (digits only, no `+`). */
export function whatsappHref(phone: string | null | undefined): string | null {
  const number = phoneToE164(phone)
  return number ? `https://wa.me/${number.replace(/^\+/, '')}` : null
}

/** `mailto:` intent for a plain email address. */
export function mailtoHref(email: string | null | undefined): string | null {
  const value = (email ?? '').trim()
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) return null
  return `mailto:${value}`
}

/** Sanitized public social links in stable display order. */
export function sellerSocialLinks(seller: SellerSocialFields): SellerSocialLink[] {
  const links: SellerSocialLink[] = []
  for (const key of ['facebook', 'youtube', 'instagram', 'tiktok'] as const) {
    const href = seller[key]
    if (href) links.push({ key, label: SOCIAL_LABELS[key], href })
  }
  return links
}

/** Street address is only shown for company sellers, never private people. */
export function sellerPublicAddress(seller: Pick<Seller, 'address' | 'isCompany'>): string | null {
  if (!seller.isCompany) return null
  const address = seller.address?.trim()
  return address || null
}

/** City and municipality without repeating identical values (e.g. `Велес`, not `Велес, Велес`). */
export function sellerLocationLabel(seller: Pick<Seller, 'city' | 'municipality'>): string | null {
  const parts = [seller.city?.trim(), seller.municipality?.trim()].filter((part): part is string =>
    Boolean(part),
  )
  const unique = [...new Set(parts)]
  return unique.length > 0 ? unique.join(', ') : null
}

/** Phone/email fields needed by the shared contact action controls. */
export type { SellerContactFields }
