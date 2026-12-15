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
const GATE_A_REASON = 'Gate A: upstream protocol not captured/verified'

/**
 * Account/write support is gated until the Reklama5 auth/write protocol has been
 * captured and verified with a dedicated test account. Do not flip these flags
 * without updating docs/upstream-api.md and removing the credential-safety copy.
 */
export const ACCOUNTS_ENABLED = false as const
export const WRITES_ENABLED = false as const

export const ACCOUNT_CAPABILITIES: readonly AccountCapability[] = [
  {
    tier: 'w1',
    label: 'Идентитет и најава',
    labelEn: 'Identity and sign-in',
    available: false,
    reason: GATE_A_REASON,
  },
  {
    tier: 'w2',
    label: 'Синхронизација на зачувани огласи и пребарувања',
    labelEn: 'Saved ads and saved searches sync',
    available: false,
    reason: GATE_A_REASON,
  },
  {
    tier: 'w3',
    label: 'Пораки',
    labelEn: 'Messages',
    available: false,
    reason: GATE_A_REASON,
  },
  {
    tier: 'w4',
    label: 'Мои огласи и објавување',
    labelEn: 'My ads and posting',
    available: false,
    reason: GATE_A_REASON,
  },
  {
    tier: 'w5',
    label: 'Профил и поставки',
    labelEn: 'Profile and settings',
    available: false,
    reason: GATE_A_REASON,
  },
] as const

export function isAccountTierAvailable(tier: AccountTier): boolean {
  return ACCOUNT_CAPABILITIES.some((capability) => capability.tier === tier && capability.available)
}

export function officialAccountUrl(): string {
  return `${OFFICIAL_ORIGIN}/`
}

/**
 * External official Reklama5 actions. Only website MVC paths documented in
 * docs/upstream-api.md are used; anything unverified points at the site root.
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
