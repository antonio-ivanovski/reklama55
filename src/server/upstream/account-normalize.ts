import type {
  AccountAd,
  AccountAdStats,
  AccountConversation,
  AccountMessage,
  AccountMessagesData,
  AccountSavedSearch,
  AccountUser,
} from '#/lib/account'
import {
  normalizeAdFormSchema,
  type AdEditRecord,
  type AdFormImage,
  type AdFormSchema,
  type AdFormValues,
} from '#/lib/ad-form'
import { AD_IMAGE_NAME_PATTERN } from '#/lib/ad-form'
import type { AdSummary } from '#/lib/domain'
import { stripHtml, toExcerpt, toPlainLine } from '#/lib/text'

import type {
  RawAccountUser,
  RawAdForEdit,
  RawConversationRow,
  RawMessageRow,
  RawMyAdRow,
  RawPlaceAdFormControl,
  RawSavedSearchRow,
} from './account-raw'
import { normalizeAdRow, sanitizeImageUrl, sanitizeWebsiteUrl } from './normalize'
import type { RawAdRow } from './raw'

function clampString(value: string | null | undefined, max: number): string {
  return (value ?? '').slice(0, max)
}

function safeCoordinate(value: number | null, min: number, max: number): number | null {
  return value != null && Number.isFinite(value) && value >= min && value <= max ? value : null
}

function safeSocialUrl(raw: string | null | undefined): string | null {
  return sanitizeWebsiteUrl(raw ?? '')
}

const ALLOWED_ATTACHMENT_HOST = /(^|\.)(reklama5\.mk|r5\.mk)$/i

function safeAttachmentUrl(raw: string): string | null {
  const url = sanitizeWebsiteUrl(raw)
  if (!url) return null
  try {
    const parsed = new URL(url)
    return ALLOWED_ATTACHMENT_HOST.test(parsed.hostname) ? url : null
  } catch {
    return null
  }
}

/** Sanitizes/normalizes `GetUserInfo` / login `values[0]` into the BFF profile. */
export function normalizeAccountUser(raw: RawAccountUser | null | undefined): AccountUser | null {
  if (!raw) return null
  const id = raw.userID ?? raw.id
  const name = toPlainLine(raw.name)
  const email = clampString(toPlainLine(raw.email), 254)
  if (id == null && !name && !email) return null
  return {
    id: id ?? null,
    name: name || email.split('@')[0] || '—',
    displayName: toPlainLine(raw.displayName).slice(0, 120),
    email,
    phone: toPlainLine(raw.phone).slice(0, 60),
    isCompany: raw.isCompany,
    isVerified: raw.isVerified,
    isPremium: raw.isPremium,
    isEmailVerified: raw.isEmailVerified,
    verifiedMessage: toPlainLine(raw.verifiedMessage).slice(0, 200),
    description: clampString(stripHtml(raw.description ?? ''), 1500),
    address: toPlainLine(raw.address).slice(0, 200),
    zipCode: toPlainLine(raw.zipCode).slice(0, 20),
    website: sanitizeWebsiteUrl(raw.website ?? ''),
    facebook: safeSocialUrl(raw.facebook),
    instagram: safeSocialUrl(raw.instagram),
    tikTok: safeSocialUrl(raw.tikTok),
    youtube: safeSocialUrl(raw.youtube),
    slogan: toPlainLine(raw.slogan).slice(0, 200),
    profilePicture: sanitizeImageUrl(raw.profilePicture ?? ''),
    coverPicture: sanitizeImageUrl(raw.coverPicture ?? ''),
    cityId: raw.city,
    municipalityId: raw.opstina,
    latitude: safeCoordinate(raw.latitude, -90, 90),
    longitude: safeCoordinate(raw.longitude, -180, 180),
    onViber: raw.OnViber,
    onWhatsapp: raw.OnWhatsup,
    canAddItem: raw.canAddItem,
    createdAt: toPlainLine(raw.createdDate).slice(0, 40) || null,
    lastLoginDate: toPlainLine(raw.lastLoginDate).slice(0, 40) || null,
    premiumUntil: toPlainLine(raw.premiumUntil).slice(0, 40) || null,
  }
}

export function normalizeSavedAds(
  rows: readonly RawAdRow[],
  lookup?: Parameters<typeof normalizeAdRow>[1],
): AdSummary[] {
  const seen = new Set<number>()
  const out: AdSummary[] = []
  for (const row of rows) {
    const summary = normalizeAdRow(row, lookup)
    if (!summary || seen.has(summary.id)) continue
    seen.add(summary.id)
    out.push(summary)
  }
  return out
}

export function normalizeSavedSearches(rows: readonly RawSavedSearchRow[]): AccountSavedSearch[] {
  const out: AccountSavedSearch[] = []
  const seen = new Set<number>()
  for (const row of rows) {
    const id = row.Id ?? row.id
    if (id == null || id <= 0 || seen.has(id)) continue
    seen.add(id)
    out.push({
      id,
      queryString: clampString(row.QueryString ?? row.queryString ?? '', 2000),
    })
  }
  return out
}

const CONVERSATION_ID_PATTERN = /^[a-zA-Z0-9_-]{8,64}$/

function normalizeMessage(
  raw: RawMessageRow,
  fallbackConversationId: string,
): AccountMessage | null {
  if (raw.id == null || raw.id <= 0) return null
  const conversationId = (raw.conversationId ?? '').trim()
  const attachmentLinks = raw.attachmentsLinks
    .slice(0, 5)
    .map(safeAttachmentUrl)
    .filter((url): url is string => url !== null)
  return {
    id: raw.id,
    conversationId: CONVERSATION_ID_PATTERN.test(conversationId)
      ? conversationId
      : fallbackConversationId,
    text: stripHtml(raw.msgText ?? '').slice(0, 2000),
    contactName: toPlainLine(raw.contactName).slice(0, 120),
    contactPhone: toPlainLine(raw.contactPhone).slice(0, 60),
    dateLabel: toPlainLine(raw.msgDateTime).slice(0, 60),
    isOwner: raw.msgOwner,
    isUnread: raw.isUnread,
    isSuggestPrice: raw.isSuggestPriceMsg,
    suggestPriceText: toPlainLine(raw.suggestPriceText).slice(0, 200),
    containsAttachments: raw.containsAttachments || attachmentLinks.length > 0,
    attachmentLinks,
  }
}

export function normalizeConversation(raw: RawConversationRow): AccountConversation | null {
  const messages = raw.messages
    .map((message) => normalizeMessage(message, ''))
    .filter((message): message is AccountMessage => message !== null)
  const conversationId =
    messages.find((message) => CONVERSATION_ID_PATTERN.test(message.conversationId))
      ?.conversationId ??
    raw.messages.find((message) =>
      CONVERSATION_ID_PATTERN.test((message.conversationId ?? '').trim()),
    )?.conversationId ??
    ''
  if (!conversationId) return null
  const normalizedMessages = messages.map((message) => ({
    ...message,
    conversationId: message.conversationId || conversationId,
  }))
  const lastText = normalizedMessages[normalizedMessages.length - 1]?.text ?? ''
  const adTitle =
    toPlainLine(raw.adTitle ?? raw.adInfo?.adTitle ?? '') ||
    toPlainLine(raw.msgText).slice(0, 80) ||
    '—'
  const unreadCount = normalizedMessages.filter((message) => message.isUnread).length
  return {
    conversationId,
    adId: raw.adInfo?.adId ?? null,
    adTitle: adTitle.slice(0, 160),
    adPriceLabel: toPlainLine(raw.adPrice ?? raw.adInfo?.adPrice ?? '').slice(0, 60),
    adImageUrl: sanitizeImageUrl(raw.adInfo?.adImage ?? '', 'medium'),
    adCity: toPlainLine(raw.adInfo?.adCity ?? '').slice(0, 80) || null,
    adPublishedDate: toPlainLine(raw.adInfo?.adPublishedDate ?? '').slice(0, 40) || null,
    adUserName: toPlainLine(raw.adUserName).slice(0, 100),
    dateLabel: toPlainLine(raw.dateTime).slice(0, 60),
    previewText: toExcerpt(lastText || stripHtml(raw.msgText ?? ''), 140) ?? '',
    haveUnread: raw.haveUnread || unreadCount > 0,
    unreadCount,
    messages: normalizedMessages,
  }
}

function uniqueConversations(raw: readonly RawConversationRow[]): AccountConversation[] {
  const seen = new Set<string>()
  const out: AccountConversation[] = []
  for (const row of raw) {
    const conversation = normalizeConversation(row)
    if (!conversation || seen.has(conversation.conversationId)) continue
    seen.add(conversation.conversationId)
    out.push(conversation)
  }
  return out
}

export function normalizeMessagesData(
  received: readonly RawConversationRow[],
  posted: readonly RawConversationRow[],
  counts: {
    newMessagesForUser: number | null
    newPostedMessages: number | null
    totalNewMessages: number | null
  } | null,
): AccountMessagesData {
  const receivedList = uniqueConversations(received)
  const postedList = uniqueConversations(posted)
  const receivedUnread = receivedList.reduce((sum, item) => sum + item.unreadCount, 0)
  const postedUnread = postedList.reduce((sum, item) => sum + item.unreadCount, 0)
  return {
    received: receivedList,
    posted: postedList,
    counts: {
      received: Math.max(0, counts?.newMessagesForUser ?? receivedUnread),
      posted: Math.max(0, counts?.newPostedMessages ?? postedUnread),
      total: Math.max(0, counts?.totalNewMessages ?? receivedUnread + postedUnread),
    },
  }
}

export function normalizeMyAds(
  raw: {
    totalPages: number | null
    totalAds: number | null
    values: readonly RawMyAdRow[]
  },
  page: number,
): { items: AccountAd[]; page: number; totalPages: number; totalAds: number } {
  const items: AccountAd[] = []
  for (const row of raw.values) {
    if (row.id == null || row.id <= 0) continue
    const currencyRaw = (row.currencyType ?? '').toLowerCase()
    const currency: AccountAd['currency'] = /мкд|mkd|ден/.test(currencyRaw)
      ? 'MKD'
      : /€|eur/.test(currencyRaw)
        ? 'EUR'
        : 'UNKNOWN'
    items.push({
      id: row.id,
      title: toPlainLine(row.title) || '—',
      price: row.price,
      priceWithoutDiscount: row.priceWithoutDiscount,
      currency,
      mainImageUrl: sanitizeImageUrl(row.mainImage ?? '', 'medium'),
      imageCount: row.images.length || (row.mainImage ? 1 : 0),
      isApproved: row.isApproved,
      createdAtLabel: toPlainLine(row.createdDateString).slice(0, 40),
      messagesNumber: Math.max(0, row.messagesNumber ?? 0),
      showPriceDropIcon: row.showPriceDropIcon,
      showMessageIcon: row.showMessageIcon,
      showStatisticIcon: row.showStatisticIcon,
    })
  }
  return {
    items,
    page: Math.max(1, page),
    totalPages: Math.max(1, raw.totalPages ?? 1),
    totalAds: Math.max(0, raw.totalAds ?? items.length),
  }
}

export function normalizeAdStats(
  raw:
    | {
        total: string | null
        spendToday: string | null
        spendThisMonth: string | null
        bonus: string | null
        renewedToday: number | null
        renewedThisWeek: number | null
        renewedThisMonth: number | null
        renewedLeft: number | null
        activeAds: number | null
        addedAds: number | null
        addedAdsThisYear: number | null
      }
    | undefined,
): AccountAdStats | null {
  if (!raw) return null
  const zero = (value: number | null) =>
    value != null && Number.isFinite(value) ? Math.max(0, Math.trunc(value)) : 0
  return {
    total: toPlainLine(raw.total) || '0.00 мкд',
    spendToday: toPlainLine(raw.spendToday) || '0.00 мкд',
    spendThisMonth: toPlainLine(raw.spendThisMonth) || '0.00 мкд',
    bonus: toPlainLine(raw.bonus) || '0.00 мкд',
    activeAds: zero(raw.activeAds),
    addedAds: zero(raw.addedAds),
    addedAdsThisYear: zero(raw.addedAdsThisYear),
    renewedToday: zero(raw.renewedToday),
    renewedThisWeek: zero(raw.renewedThisWeek),
    renewedThisMonth: zero(raw.renewedThisMonth),
    renewedLeft: zero(raw.renewedLeft),
  }
}

export function normalizePlaceAdForm(
  categoryId: number,
  controls: readonly RawPlaceAdFormControl[],
): AdFormSchema {
  return normalizeAdFormSchema(categoryId, controls)
}

function imageNameFromUrl(url: string): string | null {
  const clean = url.split('?')[0]?.split('#')[0] ?? ''
  const name = clean.slice(clean.lastIndexOf('/') + 1).trim()
  return AD_IMAGE_NAME_PATTERN.test(name) ? name : null
}

export function normalizeAdForEdit(raw: RawAdForEdit): AdEditRecord | null {
  if (raw.id == null || raw.id <= 0) return null
  const properties: Record<string, string> = {}
  for (const property of raw.adProperties) {
    if (property.propertyId == null || property.propertyId <= 0) continue
    const value = (property.value ?? '').trim()
    if (!/^-?\d{1,9}$/.test(value)) continue
    properties[`f${property.propertyId}`] = value
  }
  const images: AdFormImage[] = []
  const seen = new Set<string>()
  for (const url of raw.filelist) {
    if (images.length >= 12) break
    const previewUrl = sanitizeImageUrl(url, 'medium')
    if (!previewUrl) continue
    const name = imageNameFromUrl(previewUrl)
    if (!name || seen.has(name)) continue
    seen.add(name)
    images.push({ name, previewUrl, existing: true })
  }
  const headfileRaw = (raw.headfile ?? '').trim()
  const headfile =
    AD_IMAGE_NAME_PATTERN.test(headfileRaw) && images.some((image) => image.name === headfileRaw)
      ? headfileRaw
      : (images[0]?.name ?? null)
  const values: AdFormValues = {
    adType: raw.adType === 1 ? 'buy' : 'sell',
    isNew: raw.isNew,
    isTrade: raw.isTrade,
    isSuggestPrice: raw.isSuggestPrice,
    showDDV: raw.showDDV,
    cargoReady: raw.cargoReady,
    adTitle: toPlainLine(raw.adTitle ?? '').slice(0, 240),
    adDescription: clampString(stripHtml(raw.adDescription ?? ''), 8000),
    adPrice: toPlainLine(raw.adPrice ?? '').slice(0, 24),
    adCurrency: raw.adCurrency === 0 ? 'MKD' : 'EUR',
    adYoutubeLink: toPlainLine(raw.adYoutubeLink ?? '').slice(0, 500),
    adCity: raw.adCity != null && raw.adCity > 0 ? raw.adCity : null,
    opstina: raw.opstina != null && raw.opstina > 0 ? raw.opstina : null,
    lat: safeCoordinate(raw.lat, -90, 90),
    lng: safeCoordinate(raw.lng, -180, 180),
    properties,
  }
  return {
    id: raw.id,
    categoryId: raw.categoryId ?? 0,
    values,
    images,
    headfile,
  }
}

export function normalizeUploadFilename(raw: string): string | null {
  const value = raw
    .trim()
    .replace(/^["']|["']$/g, '')
    .trim()
  return AD_IMAGE_NAME_PATTERN.test(value) ? value : null
}
