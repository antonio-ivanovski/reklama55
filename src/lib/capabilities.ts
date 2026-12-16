export type AccountTier = 'w1' | 'w2' | 'w3' | 'w4' | 'w5'

export interface AccountCapability {
  tier: AccountTier
  label: string
  labelEn: string
  available: boolean
  reason: string
}

export interface OfficialAccountLink {
  id: 'login' | 'register' | 'forgotPassword' | 'site' | 'postAd' | 'messages' | 'myAds'
  label: string
  labelEn: string
  url: string
}

const OFFICIAL_ORIGIN = 'https://reklama5.mk'

/**
 * Account/write support verified against the Reklama5 mobile API with a
 * dedicated test account on 2026-12-16 (see docs/upstream-api.md, Gate A).
 * Accounts run through the same-origin Worker BFF with a D1-backed session and
 * AES-GCM encrypted upstream token; no passwords or upstream tokens reach the
 * browser or logs.
 */
export const ACCOUNTS_ENABLED = true as const
export const WRITES_ENABLED = true as const

export const ACCOUNT_CAPABILITIES: readonly AccountCapability[] = [
  {
    tier: 'w1',
    label: 'Идентитет и најава',
    labelEn: 'Identity and sign-in',
    available: true,
    reason:
      'Verified Login/Register/ForgetPassword/ReSendEmailVerification protocol via BFF session',
  },
  {
    tier: 'w2',
    label: 'Синхронизација на зачувани огласи и пребарувања',
    labelEn: 'Saved ads and saved searches sync',
    available: true,
    reason:
      'Verified GetSavedAds/AddToFavorite/RemoveFromFavorite and GetSavedSearches/AddToSaveSearch/RemoveFromSavedSearches',
  },
  {
    tier: 'w3',
    label: 'Пораки',
    labelEn: 'Messages',
    available: true,
    reason:
      'Verified inbox, sent conversations, reply, mark-read and delete-conversation endpoints',
  },
  {
    tier: 'w4',
    label: 'Мои огласи и објавување',
    labelEn: 'My ads and posting',
    available: true,
    reason:
      'Verified MyAdsList, GetPlaceAdForm, AddUpdateAd, DeleteAd and m.reklama5.mk image upload',
  },
  {
    tier: 'w5',
    label: 'Профил и поставки',
    labelEn: 'Profile and settings',
    available: true,
    reason: 'Verified GetUserInfo, UpdateUserInfo and ChangePassword',
  },
] as const

export function isAccountTierAvailable(tier: AccountTier): boolean {
  return ACCOUNT_CAPABILITIES.some((capability) => capability.tier === tier && capability.available)
}

export function officialAccountUrl(): string {
  return `${OFFICIAL_ORIGIN}/`
}

/**
 * External official Reklama5 actions for operations kept off reklama55
 * (account deletion, premium promotion/payments). Only website MVC paths
 * documented in docs/upstream-api.md are used; anything unverified points at
 * the site root.
 */
export const OFFICIAL_ACCOUNT_LINKS: readonly OfficialAccountLink[] = [
  {
    id: 'login',
    label: 'Најава на Reklama5',
    labelEn: 'Sign in to Reklama5',
    url: `${OFFICIAL_ORIGIN}/Register/Login`,
  },
  {
    id: 'register',
    label: 'Регистрација на Reklama5',
    labelEn: 'Register on Reklama5',
    url: `${OFFICIAL_ORIGIN}/Register/RegisterUser`,
  },
  {
    id: 'forgotPassword',
    label: 'Заборавена лозинка',
    labelEn: 'Forgot password',
    url: `${OFFICIAL_ORIGIN}/Register/ForgotPassword`,
  },
  {
    id: 'postAd',
    label: 'Објави оглас на Reklama5',
    labelEn: 'Post an ad on Reklama5',
    url: officialAccountUrl(),
  },
  {
    id: 'myAds',
    label: 'Мои огласи на Reklama5',
    labelEn: 'My ads on Reklama5',
    url: officialAccountUrl(),
  },
  {
    id: 'messages',
    label: 'Пораки на Reklama5',
    labelEn: 'Messages on Reklama5',
    url: officialAccountUrl(),
  },
] as const
