import { accountErrorMessage } from '#/lib/account'
import { accountErrorCode } from '#/lib/account-client'
import type { Locale } from '#/lib/domain'
import { formatNumber, formatPrice } from '#/lib/format'
import type { AlertInput, AlertType } from '#/lib/notifications'

const MODE_COPY: Record<AlertInput['mode'], { mk: string; en: string }> = {
  drop: { mk: 'Пад на цена', en: 'Price drop' },
  target: { mk: 'Целна цена', en: 'Target price' },
  change: { mk: 'Секоја промена', en: 'Any change' },
  added: { mk: 'Додадена цена', en: 'Price added' },
  search: { mk: 'Нови резултати', en: 'New matches' },
}

const TYPE_COPY: Record<AlertType, { mk: string; en: string }> = {
  drop: { mk: 'Цената падна', en: 'Price drop' },
  rise: { mk: 'Цената порасна', en: 'Price increase' },
  target: { mk: 'Достигната целна цена', en: 'Target price reached' },
  added: { mk: 'Додадена цена', en: 'Price added' },
  new: { mk: 'Нови резултати', en: 'New matches' },
  budget: { mk: 'Во буџетот', en: 'Within budget' },
}

export function alertModeLabel(mode: AlertInput['mode'], locale: Locale): string {
  return MODE_COPY[mode][locale]
}

export function alertTypeLabel(type: AlertType, locale: Locale): string {
  return TYPE_COPY[type][locale]
}

export function formatAlertAmount(
  amount: number | null,
  currency: string | null | undefined,
  locale: Locale,
): string {
  if (amount === null || !Number.isFinite(amount)) return ''
  const raw = (currency ?? '').trim()
  const code = raw === 'EUR' || raw === 'MKD' || raw === 'USD' ? raw : 'UNKNOWN'
  if (code === 'UNKNOWN') {
    const formatted = formatNumber(amount, locale)
    return raw ? `${formatted} ${raw}` : formatted
  }
  return formatPrice({ kind: 'fixed', amount, currency: code, previousAmount: null }, locale)
}

export function alertErrorMessage(error: unknown, locale: Locale): string {
  const mk = locale === 'mk'
  const code = accountErrorCode(error)
  if (code === 'RATE_LIMITED' || code === 'SESSION_EXPIRED' || code === 'UNAUTHENTICATED') {
    return accountErrorMessage(code, locale)
  }
  if (code === 'VALIDATION_ERROR') {
    return mk ? 'Провери ги внесените податоци.' : 'Check the entered details.'
  }
  if (code === 'LIMIT_REACHED' || code === 'ALERT_LIMIT_REACHED') {
    return mk
      ? 'Го достигна дозволениот број известувања. Исклучи некое пред да додадеш ново.'
      : 'You reached the allowed number of alerts. Turn one off before adding another.'
  }
  if (code === 'ALERT_NOT_FOUND') {
    return mk
      ? 'Известувањето не е најдено. Освежи ја страната и пробај повторно.'
      : 'The alert was not found. Refresh the page and try again.'
  }
  return mk
    ? 'Известувањето не може да се зачува. Пробај повторно.'
    : 'The alert could not be saved. Try again.'
}

export function alertLoadErrorMessage(error: unknown, locale: Locale): string {
  const mk = locale === 'mk'
  const code = accountErrorCode(error)
  if (code === 'RATE_LIMITED' || code === 'SESSION_EXPIRED' || code === 'UNAUTHENTICATED') {
    return accountErrorMessage(code, locale)
  }
  return mk
    ? 'Известувањата не може да се вчитаат. Провери ја врската и пробај повторно.'
    : 'Alerts could not be loaded. Check your connection and try again.'
}
