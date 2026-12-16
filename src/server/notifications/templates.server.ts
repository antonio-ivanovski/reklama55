import type { Locale } from '#/lib/domain'
import { formatNumber } from '#/lib/format'
import type { AlertPayload, AlertType } from '#/lib/notifications'

import { cleanMultiline, escapeHtml, singleLine } from './html.server'

const ALERT_TYPES = new Set<AlertType>(['drop', 'rise', 'target', 'added', 'new', 'budget'])
const ALLOWED_IMAGE_HOSTS = ['reklama5.mk', 'r5.mk']

export interface AlertTemplateSubscription {
  id: string
  kind: 'ad' | 'search'
  target: string
  label: string
}

export interface AlertTemplateEvent {
  id: string
  adId: number
  type: AlertType
  payload: AlertPayload
  createdAt: number
  subscriptionId: string
}

export interface AlertEmailLinks {
  all: string
  manage: string
  bySubscription: Record<string, string>
}

export interface AlertEmailInput {
  locale: Locale
  kind: 'digest' | 'immediate'
  siteUrl: string
  events: AlertTemplateEvent[]
  subscriptions: Record<string, AlertTemplateSubscription>
  links: AlertEmailLinks
}

export interface RenderedAlertEmail {
  subject: string
  html: string
  text: string
}

function optionalText(value: unknown, maxLength: number): string | null {
  if (typeof value !== 'string') return null
  const cleaned = singleLine(value, maxLength)
  return cleaned || null
}

function optionalSpecs(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined
  const seen = new Set<string>()
  const specs: string[] = []
  for (const entry of value) {
    if (typeof entry !== 'string') continue
    const cleaned = singleLine(entry, 60)
    if (!cleaned) continue
    const key = cleaned.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    specs.push(cleaned)
    if (specs.length >= 8) break
  }
  return specs.length > 0 ? specs : undefined
}

export function parseStoredAlertPayload(raw: string): AlertPayload {
  const fallback: AlertPayload = {
    title: '',
    imageUrl: null,
    amount: null,
    previous: null,
    currency: 'EUR',
  }
  let value: unknown
  try {
    value = JSON.parse(raw)
  } catch {
    return fallback
  }
  if (!value || typeof value !== 'object') return fallback
  const record = value as Record<string, unknown>
  const payload: AlertPayload = {
    title: typeof record.title === 'string' ? singleLine(record.title, 240) : fallback.title,
    imageUrl:
      typeof record.imageUrl === 'string' && record.imageUrl.trim()
        ? record.imageUrl.trim().slice(0, 1000)
        : null,
    amount:
      typeof record.amount === 'number' && Number.isFinite(record.amount) ? record.amount : null,
    previous:
      typeof record.previous === 'number' && Number.isFinite(record.previous)
        ? record.previous
        : null,
    currency:
      typeof record.currency === 'string' && record.currency.trim()
        ? singleLine(record.currency, 8)
        : fallback.currency,
  }
  const city = optionalText(record.city, 80)
  if (city) payload.city = city
  const category = optionalText(record.category, 100)
  if (category) payload.category = category
  const specs = optionalSpecs(record.specs)
  if (specs) payload.specs = specs
  return payload
}

export function normalizeAlertType(raw: string): AlertType {
  return ALERT_TYPES.has(raw as AlertType) ? (raw as AlertType) : 'new'
}

interface TemplateCopy {
  brandEyebrowDigest: string
  brandEyebrowImmediate: string
  digestSubject: (count: number) => string
  digestHeading: (count: number) => string
  digestIntro: string
  immediateMultiSubject: (count: number) => string
  immediateIntro: string
  typeLabels: Record<AlertType, string>
  priceWas: (previous: string) => string
  priceNow: (current: string) => string
  savedSearches: (labels: string) => string
  savedSearch: (label: string) => string
  watching: (label: string) => string
  viewListing: string
  untitled: string
  emailAlertsHeading: string
  unsubHeading: string
  unsubscribeSub: string
  unsubscribeAll: string
  unsubAllButton: string
  inAppNote: string
  manageAlerts: string
  disclaimer: string
  preheaderDigest: (count: number, preview: string) => string
  preheaderImmediate: (count: number, preview: string) => string
  textFooterReason: string
}

const COPY: Record<Locale, TemplateCopy> = {
  mk: {
    brandEyebrowDigest: 'Дневен преглед',
    brandEyebrowImmediate: 'Известување за цена',
    digestSubject: (count) =>
      count === 1 ? '1 ново известување · reklama55' : `${count} нови известувања · reklama55`,
    digestHeading: (count) =>
      count === 1 ? 'Имате 1 ново известување' : `Имате ${count} нови известувања`,
    digestIntro: 'Од огласите што ги следите и вашите зачувани пребарувања.',
    immediateMultiSubject: (count) =>
      count === 1
        ? '1 известување за цена · reklama55'
        : `${count} известувања за цена · reklama55`,
    immediateIntro: 'Забележана е промена на цена за оглас што го следите.',
    typeLabels: {
      drop: 'Пад на цена',
      rise: 'Раст на цена',
      target: 'Целна цена',
      added: 'Додадена цена',
      new: 'Нов резултат',
      budget: 'Во буџет',
    },
    priceWas: (previous) => `Беше ${previous}`,
    priceNow: (current) => `Сега ${current}`,
    savedSearches: (labels) => `Зачувани пребарувања: ${labels}`,
    savedSearch: (label) => `Зачувано пребарување: ${label}`,
    watching: (label) => `Следите: ${label}`,
    viewListing: 'Види оглас',
    untitled: 'Оглас',
    emailAlertsHeading: 'Известувања по е-пошта',
    unsubHeading: 'Управувај со известувањата',
    unsubscribeSub: 'Исклучи',
    unsubscribeAll: 'Сите известувања по е-пошта',
    unsubAllButton: 'Исклучи ги сите известувања по е-пошта',
    inAppNote:
      'Исклучувањето на известувањата по е-пошта не ги менува вашите поставки за известувања во апликацијата.',
    manageAlerts: 'Управувај со известувања',
    disclaimer:
      'reklama55 е независен, некомерцијален експеримент со огласи од Reklama5. Не е поврзан со Reklama5. Со благодарност до тимот на Reklama5.',
    preheaderDigest: (count, preview) =>
      `${count === 1 ? '1 ново известување' : `${count} нови известувања`}${
        preview ? `: ${preview}` : ''
      }`,
    preheaderImmediate: (count, preview) =>
      `${count === 1 ? 'Известување за цена' : `${count} известувања за цена`}${
        preview ? `: ${preview}` : ''
      }`,
    textFooterReason: 'Ова известување го добивате затоа што се пријавивте за известувања.',
  },
  en: {
    brandEyebrowDigest: 'Daily digest',
    brandEyebrowImmediate: 'Price alert',
    digestSubject: (count) =>
      count === 1 ? '1 new alert · reklama55' : `${count} new alerts · reklama55`,
    digestHeading: (count) =>
      count === 1 ? 'You have 1 new alert' : `You have ${count} new alerts`,
    digestIntro: 'From the listings you watch and your saved searches.',
    immediateMultiSubject: (count) =>
      count === 1 ? '1 price alert · reklama55' : `${count} price alerts · reklama55`,
    immediateIntro: 'A price changed on a listing you are watching.',
    typeLabels: {
      drop: 'Price drop',
      rise: 'Price rise',
      target: 'Target price',
      added: 'Price added',
      new: 'New result',
      budget: 'Within budget',
    },
    priceWas: (previous) => `Was ${previous}`,
    priceNow: (current) => `Now ${current}`,
    savedSearches: (labels) => `Saved searches: ${labels}`,
    savedSearch: (label) => `Saved search: ${label}`,
    watching: (label) => `Watching: ${label}`,
    viewListing: 'View listing',
    untitled: 'Listing',
    emailAlertsHeading: 'Email alerts',
    unsubHeading: 'Manage your alerts',
    unsubscribeSub: 'Unsubscribe',
    unsubscribeAll: 'All email alerts',
    unsubAllButton: 'Turn off all email alerts',
    inAppNote:
      'Unsubscribing from email alerts does not change your in-app notification preferences.',
    manageAlerts: 'Manage alerts',
    disclaimer:
      'reklama55 is an independent, non-commercial experiment using listing data from Reklama5. Not affiliated with Reklama5. With thanks to the Reklama5 team.',
    preheaderDigest: (count, preview) =>
      `${count === 1 ? '1 new alert' : `${count} new alerts`}${preview ? `: ${preview}` : ''}`,
    preheaderImmediate: (count, preview) =>
      `${count === 1 ? 'Price alert' : `${count} price alerts`}${preview ? `: ${preview}` : ''}`,
    textFooterReason: "You're receiving this because you opted into alerts.",
  },
}

const TYPE_PRIORITY: Record<AlertType, number> = {
  drop: 0,
  target: 1,
  budget: 2,
  rise: 3,
  added: 4,
  new: 5,
}

const TYPE_ACCENTS: Record<AlertType, string> = {
  drop: '#FF5A2A',
  rise: '#B9D8FF',
  target: '#FFD43B',
  added: '#BFEAD5',
  new: '#D8CCFF',
  budget: '#FFC9AE',
}

const CURRENCY_SUFFIX: Record<string, string> = {
  EUR: '€',
  MKD: 'ден',
  USD: '$',
}

interface AmountParts {
  prefix: string
  number: string
  suffix: string
}

function amountParts(amount: number, currency: string, locale: Locale): AmountParts {
  const code = currency.trim().toUpperCase()
  const known = CURRENCY_SUFFIX[code]
  const label = known ?? singleLine(currency, 8)
  const number = formatNumber(amount, locale)
  if (!label) return { prefix: '', number, suffix: '' }
  const prefix = (code === 'EUR' || code === 'USD') && locale === 'en' ? label : ''
  return { prefix, number, suffix: prefix ? '' : label }
}

function amountText(parts: AmountParts): string {
  if (parts.prefix) return `${parts.prefix}${parts.number}`
  return parts.suffix ? `${parts.number} ${parts.suffix}` : parts.number
}

function currencyTagColor(currency: string): string {
  const code = currency.trim().toUpperCase()
  if (code === 'MKD') return '#BFEAD5'
  if (code === 'USD') return '#B9D8FF'
  return '#FFD43B'
}

function formatAmount(amount: number, currency: string, locale: Locale): string {
  return amountText(amountParts(amount, currency, locale))
}

function amountHtml(parts: AmountParts): string {
  const prefix = parts.prefix
    ? `<span style="font-size:13px;font-weight:800;margin-right:2px;">${escapeHtml(parts.prefix)}</span>`
    : ''
  const suffix = parts.suffix
    ? `<span style="font-size:12px;font-weight:800;margin-left:4px;">${escapeHtml(parts.suffix)}</span>`
    : ''
  return `${prefix}${escapeHtml(parts.number)}${suffix}`
}

interface PriceInfo {
  tagHtml: string
  tagText: string
  previousHtml: string
  previousText: string | null
  deltaHtml: string
  deltaText: string | null
}

function priceInfo(
  event: AlertTemplateEvent,
  locale: Locale,
  copy: TemplateCopy,
): PriceInfo | null {
  const { amount, previous, currency } = event.payload
  if (amount == null) return null
  const currentParts = amountParts(amount, currency, locale)
  const currentText = amountText(currentParts)
  const tagColor = currencyTagColor(currency)
  const tagHtml = `<span style="display:inline-block;-webkit-transform:rotate(-2deg);transform:rotate(-2deg);background-color:${tagColor};border:2px solid #101417;border-radius:10px;box-shadow:4px 4px 0 #101417;padding:8px 12px 7px;font-size:21px;font-weight:800;line-height:1;letter-spacing:-0.02em;color:#101417;white-space:nowrap;">${amountHtml(currentParts)}</span>`
  let previousText: string | null = null
  let previousHtml = ''
  let deltaText: string | null = null
  let deltaHtml = ''
  if (previous != null && previous !== amount) {
    previousText = copy.priceWas(formatAmount(previous, currency, locale))
    previousHtml = `<span style="display:block;margin-top:8px;font-size:13px;line-height:1.4;color:#5B6562;">${escapeHtml(
      copy.priceWas(formatAmount(previous, currency, locale)),
    )}</span>`
    const difference = amount - previous
    const sign = difference < 0 ? '−' : '+'
    const percent =
      previous !== 0 ? Math.round((Math.abs(difference) / Math.abs(previous)) * 100) : 0
    deltaText =
      percent > 0
        ? `${sign}${percent}%`
        : `${sign}${formatAmount(Math.abs(difference), currency, locale)}`
    const deltaBg = difference < 0 ? '#FF5A2A' : '#B9D8FF'
    deltaHtml = `<span style="display:inline-block;background-color:${deltaBg};border-radius:999px;padding:4px 9px;font-size:12px;font-weight:800;line-height:1.2;color:#101417;white-space:nowrap;">${escapeHtml(deltaText)}</span>`
  }
  return {
    tagHtml,
    tagText: currentText,
    previousHtml,
    previousText,
    deltaHtml,
    deltaText,
  }
}

function safeImageUrl(raw: string | null): string | null {
  if (!raw) return null
  try {
    const url = new URL(raw.trim())
    if (url.protocol !== 'https:') return null
    if (url.username || url.password) return null
    if (url.href.length > 1000) return null
    const host = url.hostname.toLowerCase()
    const allowed = ALLOWED_IMAGE_HOSTS.some(
      (domain) => host === domain || host.endsWith(`.${domain}`),
    )
    return allowed ? url.href : null
  } catch {
    return null
  }
}

interface RenderedCard {
  primary: AlertTemplateEvent
  labels: string[]
  subscriptionIds: string[]
  isSearch: boolean
}

function groupCards(
  events: AlertTemplateEvent[],
  subscriptions: Record<string, AlertTemplateSubscription>,
): RenderedCard[] {
  const cards = new Map<
    string,
    {
      events: AlertTemplateEvent[]
      labels: Set<string>
      subscriptionIds: Set<string>
    }
  >()
  const order: string[] = []

  for (const event of events) {
    const subscription = subscriptions[event.subscriptionId]
    const key = subscription?.kind === 'search' ? `search:${event.adId}` : `event:${event.id}`
    let entry = cards.get(key)
    if (!entry) {
      entry = { events: [], labels: new Set(), subscriptionIds: new Set() }
      cards.set(key, entry)
      order.push(key)
    }
    entry.events.push(event)
    if (subscription?.label) entry.labels.add(subscription.label)
    entry.subscriptionIds.add(event.subscriptionId)
  }

  return order
    .map((key) => {
      const entry = cards.get(key)
      if (!entry) return null
      const sortedEvents = [...entry.events].sort((left, right) => {
        const difference = TYPE_PRIORITY[left.type] - TYPE_PRIORITY[right.type]
        if (difference !== 0) return difference
        return left.createdAt - right.createdAt
      })
      const primary = sortedEvents[0]
      if (!primary) return null
      return {
        primary,
        labels: [...entry.labels],
        subscriptionIds: [...entry.subscriptionIds],
        isSearch: key.startsWith('search:'),
      }
    })
    .filter((card): card is RenderedCard => card !== null)
}

function eventTitle(event: AlertTemplateEvent, copy: TemplateCopy): string {
  const title = cleanMultiline(event.payload.title, 180)
  return title || copy.untitled
}

function metaItems(event: AlertTemplateEvent): string[] {
  const payload = event.payload
  const items: string[] = []
  const seen = new Set<string>()
  const push = (value: string | null | undefined, maxLength: number) => {
    if (!value) return
    const cleaned = singleLine(value, maxLength)
    if (!cleaned) return
    const key = cleaned.toLowerCase()
    if (seen.has(key)) return
    seen.add(key)
    items.push(cleaned)
  }
  push(payload.city, 60)
  push(payload.category, 70)
  if (Array.isArray(payload.specs)) {
    for (const spec of payload.specs) {
      if (items.length >= 6) break
      push(spec, 50)
    }
  }
  return items.slice(0, 6)
}

function cardReason(
  card: RenderedCard,
  subscriptions: Record<string, AlertTemplateSubscription>,
  copy: TemplateCopy,
): string {
  if (card.isSearch) {
    const labels = card.labels.map((label) => singleLine(label, 100)).filter(Boolean)
    if (labels.length > 1) return copy.savedSearches(labels.join(', '))
    if (labels.length === 1) return copy.savedSearch(labels[0]!)
    return copy.savedSearch('')
  }
  const label = singleLine(subscriptions[card.primary.subscriptionId]?.label ?? '', 100)
  return label ? copy.watching(label) : ''
}

function adUrl(siteUrl: string, locale: Locale, adId: number): string {
  const base = siteUrl.replace(/\/+$/, '')
  return `${base}/${locale}/ad/${encodeURIComponent(String(adId))}`
}

function unsubscribeEntries(
  links: AlertEmailLinks,
  events: AlertTemplateEvent[],
  subscriptions: Record<string, AlertTemplateSubscription>,
): Array<{ id: string; label: string; url: string }> {
  const seen = new Set<string>()
  const result: Array<{ id: string; label: string; url: string }> = []
  for (const event of events) {
    if (seen.has(event.subscriptionId)) continue
    seen.add(event.subscriptionId)
    const url = links.bySubscription[event.subscriptionId] ?? links.all
    const label =
      singleLine(subscriptions[event.subscriptionId]?.label ?? '', 120) || event.subscriptionId
    result.push({ id: event.subscriptionId, label, url })
  }
  return result
}

function fallbackThumb(event: AlertTemplateEvent, title: string): string {
  const tone = TYPE_ACCENTS[event.type]
  const source = event.payload.category ?? title
  const initial = singleLine(source, 1).toUpperCase() || '5'
  return `<table role="presentation" width="104" cellpadding="0" cellspacing="0" border="0" style="width:104px;border-collapse:separate;">
<tr><td height="84" align="center" valign="middle" bgcolor="${tone}" style="height:84px;border:1px solid #101417;border-radius:12px;font-size:26px;font-weight:800;color:#101417;">${escapeHtml(initial)}</td></tr>
</table>`
}

function heroHtml(input: {
  card: RenderedCard
  locale: Locale
  copy: TemplateCopy
  siteUrl: string
  subscriptions: Record<string, AlertTemplateSubscription>
}): string {
  const { card, locale, copy, siteUrl, subscriptions } = input
  const event = card.primary
  const title = eventTitle(event, copy)
  const url = adUrl(siteUrl, locale, event.adId)
  const typeLabel = copy.typeLabels[event.type]
  const accent = TYPE_ACCENTS[event.type]
  const price = priceInfo(event, locale, copy)
  const meta = metaItems(event)
  const reason = cardReason(card, subscriptions, copy)
  const image = safeImageUrl(event.payload.imageUrl)
  const imageRow = image
    ? `<tr><td style="padding:0;"><img src="${escapeHtml(image)}" width="640" alt="${escapeHtml(singleLine(title, 120))}" style="display:block;width:100%;max-width:640px;height:auto;border:0;background-color:#F2F4EF;"></td></tr>`
    : ''
  const metaHtml =
    meta.length > 0
      ? `<p style="margin:16px 0 0;font-size:12px;line-height:1.5;color:#5B6562;">${meta
          .map(
            (item) =>
              `<span style="display:inline-block;background-color:#F2F4EF;border:1px solid #D7DED8;border-radius:999px;padding:4px 10px;margin:0 6px 6px 0;font-size:12px;font-weight:600;color:#101417;">${escapeHtml(item)}</span>`,
          )
          .join('')}</p>`
      : ''
  const priceHtml = price
    ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin-top:18px;">
<tr>
<td valign="middle">${price.tagHtml}</td>
<td valign="middle" style="padding-left:16px;">${
        price.deltaHtml ? `${price.deltaHtml}${price.previousHtml}` : price.previousHtml
      }</td>
</tr>
</table>`
    : ''
  return `${imageRow}<tr>
<td class="px hero-pad" style="padding:26px 28px 30px;">
<span style="display:inline-block;background-color:${accent};border-radius:999px;padding:5px 10px;font-size:11px;font-weight:800;letter-spacing:0.08em;line-height:1.2;text-transform:uppercase;color:#101417;">${escapeHtml(typeLabel)}</span>
<h1 style="margin:12px 0 0;font-size:28px;line-height:1.18;font-weight:800;letter-spacing:-0.025em;color:#101417;">${escapeHtml(title)}</h1>
${priceHtml}
${metaHtml}
${
  reason
    ? `<p style="margin:14px 0 0;font-size:13px;line-height:1.5;color:#5B6562;">${escapeHtml(reason)}</p>`
    : ''
}
<p style="margin:22px 0 0;"><a href="${escapeHtml(url)}" style="display:inline-block;background-color:#1F49FF;border-radius:999px;padding:13px 22px;font-size:15px;font-weight:700;line-height:1.2;color:#FFFFFF;text-decoration:none;">${escapeHtml(copy.viewListing)} &rarr;</a></p>
</td>
</tr>`
}

function digestCardHtml(input: {
  card: RenderedCard
  locale: Locale
  copy: TemplateCopy
  siteUrl: string
  subscriptions: Record<string, AlertTemplateSubscription>
}): string {
  const { card, locale, copy, siteUrl, subscriptions } = input
  const event = card.primary
  const title = eventTitle(event, copy)
  const url = adUrl(siteUrl, locale, event.adId)
  const typeLabel = copy.typeLabels[event.type]
  const accent = TYPE_ACCENTS[event.type]
  const price = priceInfo(event, locale, copy)
  const meta = metaItems(event)
  const reason = cardReason(card, subscriptions, copy)
  const image = safeImageUrl(event.payload.imageUrl)
  const thumb = image
    ? `<img src="${escapeHtml(image)}" width="104" height="84" alt="${escapeHtml(singleLine(title, 100))}" style="display:block;width:104px;height:84px;object-fit:cover;border-radius:12px;border:1px solid #D7DED8;background-color:#F2F4EF;">`
    : fallbackThumb(event, title)
  const priceLine = price
    ? `<p style="margin:6px 0 0;font-size:14px;line-height:1.5;color:#101417;"><span style="display:inline-block;background-color:${currencyTagColor(event.payload.currency)};border:1.5px solid #101417;border-radius:8px;padding:2px 7px;font-weight:800;white-space:nowrap;">${escapeHtml(price.tagText)}</span>${
        price.deltaText
          ? ` <span style="display:inline-block;background-color:${event.payload.amount != null && event.payload.previous != null && event.payload.amount < event.payload.previous ? '#FF5A2A' : '#B9D8FF'};border-radius:999px;padding:2px 7px;font-size:12px;font-weight:800;color:#101417;white-space:nowrap;">${escapeHtml(price.deltaText)}</span>`
          : ''
      }${price.previousText ? ` <span style="color:#5B6562;">${escapeHtml(price.previousText)}</span>` : ''}</p>`
    : ''
  return `<tr>
<td class="px" style="padding:16px 24px;border-top:1px solid #E6EBE5;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
<tr>
<td width="104" valign="top" style="width:104px;padding-right:14px;">${thumb}</td>
<td valign="top">
<span style="display:inline-block;background-color:${accent};border-radius:999px;padding:3px 8px;font-size:10px;font-weight:800;letter-spacing:0.07em;line-height:1.2;text-transform:uppercase;color:#101417;">${escapeHtml(typeLabel)}</span>
<h2 style="margin:7px 0 0;font-size:17px;line-height:1.3;font-weight:750;letter-spacing:-0.01em;color:#101417;"><a href="${escapeHtml(url)}" style="color:#101417;text-decoration:none;">${escapeHtml(title)}</a></h2>
${priceLine}
${meta.length > 0 ? `<p style="margin:7px 0 0;font-size:12px;line-height:1.5;color:#5B6562;">${escapeHtml(meta.join(' · '))}</p>` : ''}
${reason ? `<p style="margin:5px 0 0;font-size:12px;line-height:1.5;color:#5B6562;">${escapeHtml(reason)}</p>` : ''}
<p style="margin:9px 0 0;"><a href="${escapeHtml(url)}" style="font-size:13px;font-weight:700;color:#1F49FF;text-decoration:none;">${escapeHtml(copy.viewListing)} &rarr;</a></p>
</td>
</tr>
</table>
</td>
</tr>`
}

export function renderAlertEmail(input: AlertEmailInput): RenderedAlertEmail {
  const copy = COPY[input.locale]
  const cards = groupCards(input.events, input.subscriptions)
  const cardCount = cards.length
  const subs = unsubscribeEntries(input.links, input.events, input.subscriptions)
  const single = cards.length === 1 ? cards[0] : null
  const singleTitle = single ? eventTitle(single.primary, copy) : ''
  const singlePrice = single ? priceInfo(single.primary, input.locale, copy) : null
  const singleType = single ? copy.typeLabels[single.primary.type] : ''

  const subjectRaw =
    input.kind === 'digest'
      ? copy.digestSubject(cardCount)
      : single
        ? `${singleType}: ${singleLine(singleTitle, 70)}${singlePrice ? ` · ${singlePrice.tagText}` : ''}`
        : copy.immediateMultiSubject(cardCount)
  const subject = singleLine(subjectRaw, 180)

  const leadTitle = cards[0] ? eventTitle(cards[0].primary, copy) : ''
  const previewTitle = leadTitle ? singleLine(leadTitle, 80) : ''
  const preheaderRaw =
    input.kind === 'digest'
      ? copy.preheaderDigest(cardCount, previewTitle)
      : copy.preheaderImmediate(cardCount, previewTitle)
  const preheader = singleLine(preheaderRaw, 140)

  const isDigestMulti = cards.length > 1 && input.kind === 'digest'
  const eyebrow =
    isDigestMulti || input.kind === 'digest' ? copy.brandEyebrowDigest : copy.brandEyebrowImmediate

  const bodyRows = single
    ? heroHtml({
        card: single,
        locale: input.locale,
        copy,
        siteUrl: input.siteUrl,
        subscriptions: input.subscriptions,
      })
    : `${
        input.kind === 'digest'
          ? `<tr><td class="px" style="padding:24px 24px 18px;">
<h1 style="margin:0;font-size:23px;line-height:1.25;font-weight:800;letter-spacing:-0.02em;color:#101417;">${escapeHtml(
              copy.digestHeading(cardCount),
            )}</h1>
<p style="margin:8px 0 0;font-size:14px;line-height:1.5;color:#5B6562;">${escapeHtml(copy.digestIntro)}</p>
</td></tr>`
          : `<tr><td class="px" style="padding:24px 24px 18px;">
<p style="margin:0;font-size:15px;line-height:1.5;color:#3C4642;">${escapeHtml(copy.immediateIntro)}</p>
</td></tr>`
      }${cards
        .map((card) =>
          digestCardHtml({
            card,
            locale: input.locale,
            copy,
            siteUrl: input.siteUrl,
            subscriptions: input.subscriptions,
          }),
        )
        .join('\n')}`

  const subLinksHtml = subs
    .map(
      (sub) =>
        `<li style="margin:0 0 8px;font-size:13px;line-height:1.5;color:#3C4642;">${escapeHtml(
          sub.label,
        )} — <a href="${escapeHtml(sub.url)}" style="color:#1F49FF;font-weight:600;text-decoration:underline;">${escapeHtml(
          copy.unsubscribeSub,
        )}</a></li>`,
    )
    .join('\n')

  const html = `<!doctype html>
<html lang="${input.locale}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="x-apple-disable-message-reformatting">
<meta name="color-scheme" content="light">
<meta name="supported-color-schemes" content="light">
<title>${escapeHtml(subject)}</title>
<style>
@media only screen and (max-width: 600px) {
  .email-shell { width: 100% !important; }
  .px { padding-left: 16px !important; padding-right: 16px !important; }
  .hero-pad { padding: 20px 18px 24px !important; }
}
</style>
</head>
<body style="margin:0;padding:0;background-color:#F2F4EF;color:#101417;font-family:Onest,-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;-webkit-font-smoothing:antialiased;">
<div style="display:none;font-size:1px;line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;mso-hide:all;">${escapeHtml(preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#F2F4EF;">
<tr>
<td align="center" style="padding:24px 12px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" class="email-shell" style="width:100%;max-width:640px;border-collapse:separate;">
<tr>
<td style="padding:0 4px 14px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
<tr>
<td valign="middle" style="font-size:21px;font-weight:800;letter-spacing:-0.045em;line-height:1;color:#101417;">reklama<span style="color:#1F49FF;">55</span></td>
<td align="right" valign="middle" style="font-size:11px;font-weight:800;letter-spacing:0.1em;line-height:1.2;text-transform:uppercase;color:#5B6562;">${escapeHtml(eyebrow)}</td>
</tr>
</table>
</td>
</tr>
<tr>
<td style="background-color:#FFFFFF;border:1px solid #D7DED8;border-radius:18px;overflow:hidden;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;">
<tr>
<td style="padding:0;font-size:0;line-height:0;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;">
<tr>
<td width="56%" height="5" bgcolor="#101417" style="height:5px;line-height:5px;font-size:0;">&nbsp;</td>
<td width="29%" height="5" bgcolor="#1F49FF" style="height:5px;line-height:5px;font-size:0;">&nbsp;</td>
<td width="15%" height="5" bgcolor="#FFD43B" style="height:5px;line-height:5px;font-size:0;">&nbsp;</td>
</tr>
</table>
</td>
</tr>
${bodyRows}
</table>
</td>
</tr>
<tr>
<td style="padding:16px 4px 0;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#FFFFFF;border:1px solid #D7DED8;border-radius:16px;">
<tr>
<td class="px" style="padding:20px 22px;">
<p style="margin:0 0 8px;font-size:11px;font-weight:800;letter-spacing:0.09em;line-height:1.3;text-transform:uppercase;color:#5B6562;">${escapeHtml(copy.unsubHeading)}</p>
<p style="margin:0 0 10px;font-size:13px;line-height:1.5;color:#5B6562;">${escapeHtml(copy.textFooterReason)}</p>
<ul style="margin:0 0 16px;padding:0;list-style:none;">
${subLinksHtml}
</ul>
<p style="margin:0 0 14px;">
<a href="${escapeHtml(input.links.all)}" style="display:inline-block;border:1.5px solid #101417;border-radius:999px;padding:9px 15px;font-size:13px;font-weight:700;line-height:1.2;color:#101417;text-decoration:none;">${escapeHtml(copy.unsubAllButton)}</a>
</p>
<p style="margin:0;font-size:12px;line-height:1.55;color:#5B6562;">${escapeHtml(copy.inAppNote)} <a href="${escapeHtml(input.links.manage)}" style="color:#1F49FF;font-weight:600;text-decoration:underline;">${escapeHtml(copy.manageAlerts)}</a></p>
</td>
</tr>
</table>
</td>
</tr>
<tr>
<td align="center" style="padding:20px 12px 8px;">
<p style="margin:0 0 6px;font-size:15px;font-weight:800;letter-spacing:-0.04em;color:#101417;">reklama<span style="color:#1F49FF;">55</span></p>
<p style="margin:0;font-size:11px;line-height:1.55;color:#5B6562;">${escapeHtml(copy.disclaimer)}</p>
</td>
</tr>
</table>
</td>
</tr>
</table>
</body>
</html>`

  const textLines: string[] = ['reklama55', '', subject, '']
  if (!single) {
    textLines.push(
      input.kind === 'digest'
        ? `${copy.digestHeading(cardCount)} — ${copy.digestIntro}`
        : copy.immediateIntro,
      '',
    )
  } else if (input.kind === 'immediate') {
    textLines.push(copy.immediateIntro, '')
  }
  for (const card of cards) {
    const primary = card.primary
    const title = singleLine(eventTitle(primary, copy), 180)
    const url = adUrl(input.siteUrl, input.locale, primary.adId)
    const price = priceInfo(primary, input.locale, copy)
    const meta = metaItems(primary)
    const reason = cardReason(card, input.subscriptions, copy)
    textLines.push(`${copy.typeLabels[primary.type]}: ${title}`)
    if (reason) textLines.push(reason)
    if (price) {
      const previousPart = price.previousText ? ` · ${price.previousText}` : ''
      const deltaPart = price.deltaText ? ` (${price.deltaText})` : ''
      textLines.push(`${price.tagText}${previousPart}${deltaPart}`)
    }
    if (meta.length > 0) textLines.push(meta.join(' · '))
    textLines.push(url, '')
  }
  textLines.push(copy.unsubHeading)
  for (const sub of subs) {
    textLines.push(`${sub.label}: ${copy.unsubscribeSub} ${sub.url}`)
  }
  textLines.push(`${copy.unsubAllButton}: ${input.links.all}`)
  textLines.push(`${copy.manageAlerts}: ${input.links.manage}`)
  textLines.push(copy.inAppNote, '', copy.disclaimer)

  return { subject, html, text: cleanMultiline(textLines.join('\n'), 20_000) }
}
