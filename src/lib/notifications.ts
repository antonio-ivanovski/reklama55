import type { Locale } from './domain'

/** Tolerant display data attached to an alert event (never raw upstream HTML). */
export interface AlertPayload {
  title: string
  imageUrl: string | null
  amount: number | null
  previous: number | null
  currency: string
  city?: string
  category?: string
  specs?: string[]
}

export type AlertType = 'drop' | 'rise' | 'target' | 'added' | 'new' | 'budget'

export interface AlertPreferences {
  emailEnabled: boolean
  inAppEnabled: boolean
  /** Legacy account field; delivery now follows the same hours for all alerts. */
  immediate: boolean
}

export type AlertKind = 'ad' | 'search'
export type AlertMode = 'drop' | 'change' | 'target' | 'added' | 'search'

export interface AlertInput {
  kind: AlertKind
  target: string
  label: string
  mode: AlertMode
  threshold?: number | null
  currency?: string | null
}

export interface AlertSubscription extends AlertInput {
  id: string
  emailEnabled: boolean
}

export interface AlertEvent {
  id: string
  adId: number
  type: AlertType
  payload: AlertPayload
  createdAt: number
  read: boolean
  subscriptionId: string
}

export interface AlertState {
  preferences: AlertPreferences
  subscriptions: AlertSubscription[]
  events: AlertEvent[]
  emailAvailable: boolean
}

/** Per-user caps enforced by the account BFF. */
export const ALERT_LIMITS: Readonly<Record<AlertKind, number>> = {
  ad: 20,
  search: 10,
}

export const ALERT_LABEL_MAX = 120

/** POST /api/v1/account/notifications body. */
export type AlertActionBody =
  | { action: 'subscribe'; input: AlertInput; locale: Locale }
  | { action: 'remove'; id: string }
  | { action: 'preferences'; preferences: AlertPreferences; locale: Locale }
  | { action: 'read'; id?: string }
