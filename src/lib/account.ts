import type { AdSummary, Locale } from './domain'

/**
 * Profile stored upstream by Reklama5 and returned by the same-origin account
 * BFF. All strings are normalized/sanitized on the server before reaching the
 * client; `null` marks upstream values that were absent or rejected by URL
 * allowlists.
 */
export interface AccountUser {
  id: number | null
  name: string
  displayName: string
  email: string
  phone: string
  isCompany: boolean
  isVerified: boolean | null
  isPremium: boolean
  isEmailVerified: boolean
  verifiedMessage: string
  description: string
  address: string
  zipCode: string
  website: string | null
  facebook: string | null
  instagram: string | null
  tikTok: string | null
  youtube: string | null
  slogan: string
  profilePicture: string | null
  coverPicture: string | null
  cityId: number | null
  municipalityId: number | null
  latitude: number | null
  longitude: number | null
  onViber: boolean
  onWhatsapp: boolean
  canAddItem: boolean | null
  createdAt: string | null
  lastLoginDate: string | null
  premiumUntil: string | null
}

/** Response of `GET /api/v1/account/me`. */
export interface AccountSessionState {
  authenticated: boolean
  user: AccountUser | null
}

/** Saved search row as stored upstream (opaque canonical query string). */
export interface AccountSavedSearch {
  id: number
  queryString: string
}

/** Response of `GET /api/v1/account/saved-searches` and favorites listing. */
export interface AccountFavoritesData {
  items: AdSummary[]
}

export interface AccountFavoritesSyncData {
  items: AdSummary[]
  ids: number[]
}

export interface AccountSavedSearchesData {
  items: AccountSavedSearch[]
}

/** One message inside a conversation (subject to upstream HTML; sanitized server-side). */
export interface AccountMessage {
  id: number
  conversationId: string
  text: string
  contactName: string
  contactPhone: string
  dateLabel: string
  isOwner: boolean
  isUnread: boolean
  isSuggestPrice: boolean
  suggestPriceText: string
  containsAttachments: boolean
  attachmentLinks: string[]
}

/** Conversation thread as returned by `GET /api/v1/account/messages`. */
export interface AccountConversation {
  conversationId: string
  adId: number | null
  adTitle: string
  adPriceLabel: string
  adImageUrl: string | null
  adCity: string | null
  adPublishedDate: string | null
  adUserName: string
  dateLabel: string
  previewText: string
  haveUnread: boolean
  unreadCount: number
  messages: AccountMessage[]
}

export interface AccountMessageCounts {
  received: number
  posted: number
  total: number
}

export interface AccountMessagesData {
  received: AccountConversation[]
  posted: AccountConversation[]
  counts: AccountMessageCounts
}

export interface AccountAdRecrawlState {
  requestedAt: number
  pending: boolean
  /** True while the latest request is inside the shared cooldown window. */
  cooldown: boolean
}

export interface AccountAd {
  id: number
  title: string
  price: number | null
  priceWithoutDiscount: number | null
  currency: 'MKD' | 'EUR' | 'UNKNOWN'
  mainImageUrl: string | null
  imageCount: number
  isApproved: boolean
  createdAtLabel: string
  messagesNumber: number
  showPriceDropIcon: boolean
  showMessageIcon: boolean
  showStatisticIcon: boolean
  /** Latest owner-requested recrawl state, merged by the account BFF. */
  recrawl?: AccountAdRecrawlState
}

export type AccountRecrawlIndexNowOutcome = 'submitted' | 'deduped' | 'queued' | 'unavailable'

export interface AccountRecrawlResult {
  ok: true
  adId: number
  requestedAt: number
  indexNow: AccountRecrawlIndexNowOutcome
}

/** Client/server shared cooldown between recrawl requests for the same ad. */
export const ACCOUNT_RECRAWL_COOLDOWN_MS = 7 * 24 * 60 * 60 * 1000

export interface AccountAdStats {
  total: string
  spendToday: string
  spendThisMonth: string
  bonus: string
  activeAds: number
  addedAds: number
  addedAdsThisYear: number
  renewedToday: number
  renewedThisWeek: number
  renewedThisMonth: number
  renewedLeft: number
}

export interface AccountAdsData {
  items: AccountAd[]
  page: number
  totalPages: number
  totalAds: number
  stats: AccountAdStats | null
}

/** Payload accepted by `POST /api/v1/account/profile` and returned after update. */
export interface AccountProfileUpdate {
  name: string
  displayName?: string
  description?: string
  phone: string
  address?: string
  zipCode?: string
  website?: string
  facebook?: string
  instagram?: string
  youtube?: string
  tikTok?: string
  slogan?: string
  isCompany?: boolean
  onViber?: boolean
  onWhatsapp?: boolean
  cityId?: number | null
  municipalityId?: number | null
  latitude?: number | null
  longitude?: number | null
}

export const ACCOUNT_EMAIL_MAX = 254
export const ACCOUNT_PASSWORD_MIN = 6
export const ACCOUNT_PASSWORD_MAX = 128
export const ACCOUNT_MESSAGE_MAX = 1000
export const ACCOUNT_NAME_MAX = 60

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/

export function isValidAccountEmail(raw: string): boolean {
  const value = raw.trim()
  return value.length > 3 && value.length <= ACCOUNT_EMAIL_MAX && EMAIL_PATTERN.test(value)
}

export interface ProfileCopy {
  title: string
  subtitle: string
  editHeading: string
  save: string
  saving: string
  saved: string
  name: string
  displayName: string
  phone: string
  email: string
  address: string
  zipCode: string
  website: string
  description: string
  slogan: string
  facebook: string
  instagram: string
  youtube: string
  tikTok: string
  company: string
  verified: string
  unverified: string
  premium: string
  memberSince: string
  changePassword: string
  logout: string
  city: string
  municipality: string
}

export function profileCopy(locale: Locale): ProfileCopy {
  if (locale === 'en') {
    return {
      title: 'Profile',
      subtitle: 'Contact details and public seller info used in your ads.',
      editHeading: 'Edit profile',
      save: 'Save profile',
      saving: 'Saving…',
      saved: 'Profile saved.',
      name: 'Full name',
      displayName: 'Display name',
      phone: 'Phone',
      email: 'Email',
      address: 'Address',
      zipCode: 'ZIP code',
      website: 'Website',
      description: 'About you / your business',
      slogan: 'Slogan',
      facebook: 'Facebook URL',
      instagram: 'Instagram',
      youtube: 'YouTube',
      tikTok: 'TikTok',
      company: 'Company / business profile',
      verified: 'Verified profile',
      unverified: 'Not verified',
      premium: 'Premium seller',
      memberSince: 'Member since',
      changePassword: 'Change password',
      logout: 'Sign out',
      city: 'City',
      municipality: 'Municipality',
    }
  }
  return {
    title: 'Профил',
    subtitle: 'Податоци за контакт и јавно претставување што се појавуваат во твоите огласи.',
    editHeading: 'Уреди профил',
    save: 'Зачувај профил',
    saving: 'Се зачувува…',
    saved: 'Профилот е зачуван.',
    name: 'Име и презиме',
    displayName: 'Прикажано име',
    phone: 'Телефон',
    email: 'Е-пошта',
    address: 'Адреса',
    zipCode: 'Поштенски број',
    website: 'Веб-страница',
    description: 'За тебе / твојот бизнис',
    slogan: 'Слоган',
    facebook: 'Facebook URL',
    instagram: 'Instagram',
    youtube: 'YouTube',
    tikTok: 'TikTok',
    company: 'Компанија / деловен профил',
    verified: 'Верифициран профил',
    unverified: 'Не е верифициран',
    premium: 'Премиум продавач',
    memberSince: 'Член од',
    changePassword: 'Промени лозинка',
    logout: 'Одјави се',
    city: 'Град',
    municipality: 'Општина',
  }
}

/** Localized user-facing copy for account error codes returned by the BFF. */
export function accountErrorMessage(code: string, locale: Locale): string {
  const mk = locale === 'mk'
  switch (code) {
    case 'INVALID_CREDENTIALS':
      return mk ? 'Погрешна е-пошта или лозинка.' : 'Wrong email or password.'
    case 'INVALID_CURRENT_PASSWORD':
      return mk ? 'Тековната лозинка не е точна.' : 'Current password is incorrect.'
    case 'EMAIL_TAKEN':
      return mk
        ? 'Веќе постои профил со таа е-пошта.'
        : 'An account with that email already exists.'
    case 'RATE_LIMITED':
      return mk
        ? 'Премногу обиди. Почекај една минута и пробај повторно.'
        : 'Too many attempts. Wait a minute and try again.'
    case 'SESSION_EXPIRED':
    case 'UNAUTHENTICATED':
      return mk ? 'Сесијата истече. Најави се повторно.' : 'Your session expired. Sign in again.'
    case 'VALIDATION_ERROR':
      return mk ? 'Провери ги означените полиња.' : 'Check the highlighted fields.'
    case 'AD_REJECTED':
      return mk
        ? 'Reklama5 не го прифати барањето за огласот.'
        : 'Reklama5 declined the listing request.'
    case 'AD_UNCONFIRMED':
      return mk
        ? 'Reklama5 не го потврди објавувањето. Провери во „Мои огласи“ пред да пробаш повторно за да не го објавиш огласот двапати.'
        : 'Reklama5 didn’t confirm publication. Check My ads before trying again to avoid posting twice.'
    case 'AD_NOT_FOUND':
    case 'RECRAWL_NOT_FOUND':
      return mk ? 'Огласот не постои или е избришан.' : 'The listing was not found or was deleted.'
    case 'RECRAWL_ALREADY_OPEN':
      return mk
        ? 'Огласот веќе е во редот за прегледување.'
        : 'This listing is already in the review queue.'
    case 'RECRAWL_COOLDOWN':
      return mk
        ? 'Овој оглас е побарано скоро. Пробај повторно подоцна.'
        : 'This listing was requested recently. Try again later.'
    case 'RECRAWL_LIMIT_REACHED':
      return mk
        ? 'Премногу огласи од оваа сметка чекаат преглед.'
        : 'Too many listings from this account are waiting for review.'
    case 'RECRAWL_QUEUE_FULL':
      return mk
        ? 'Редот за прегледување е полн. Пробај повторно подоцна.'
        : 'The review queue is full. Try again later.'
    case 'FORM_NOT_FOUND':
      return mk
        ? 'Оваа категорија не поддржува објавување преку формата.'
        : 'This category does not support posting through the form.'
    case 'MY_ADS_FAILED':
      return mk ? 'Огласите не може да се вчитаат.' : 'Your listings could not be loaded.'
    case 'FAVORITE_FAILED':
      return mk
        ? 'Зачуваните огласи не може да се синхронизираат.'
        : 'Saved listings could not be synced.'
    case 'SAVED_SEARCH_FAILED':
    case 'SAVED_SEARCH_NOT_FOUND':
      return mk
        ? 'Зачуваните пребарувања не може да се синхронизираат.'
        : 'Saved searches could not be synced.'
    case 'MESSAGE_NOT_FOUND':
    case 'MESSAGE_SEND_FAILED':
    case 'MESSAGE_ACTION_FAILED':
      return mk ? 'Пораката не може да се обработи.' : 'The message action failed.'
    case 'UPLOAD_FAILED':
      return mk
        ? 'Сликата не може да се прикачи. Пробај со друга фотографија.'
        : 'Upload failed. Try a different photo.'
    case 'PROFILE_UPDATE_FAILED':
      return mk ? 'Профилот не може да се зачува.' : 'The profile could not be saved.'
    case 'PASSWORD_CHANGE_FAILED':
      return mk ? 'Лозинката не може да се промени.' : 'The password could not be changed.'
    case 'REGISTRATION_FAILED':
      return mk ? 'Регистрацијата не успеа.' : 'Registration failed.'
    case 'RESET_FAILED':
      return mk
        ? 'Барањето за нова лозинка не успеа. Пробај повторно.'
        : 'The password reset request failed. Try again.'
    case 'RESEND_FAILED':
      return mk
        ? 'Е-поштата за верификација не може да се испрати.'
        : 'The verification email could not be sent.'
    case 'CSRF_REJECTED':
      return mk ? 'Барањето беше одбиено.' : 'The request was rejected.'
    case 'UPSTREAM_TIMEOUT':
    case 'UPSTREAM_NETWORK':
    case 'UPSTREAM_BLOCKED':
      return mk
        ? 'Услугата е привремено недостапна. Пробај повторно за момент.'
        : 'The service is temporarily unavailable. Try again shortly.'
    case 'ACCOUNTS_UNAVAILABLE':
      return mk ? 'Сметките моментално не се достапни.' : 'Accounts are not available right now.'
    default:
      return mk ? 'Нешто тргна наопаку. Пробај повторно.' : 'Something went wrong. Try again.'
  }
}
