import { useQueryClient } from '@tanstack/react-query'

import {
  accountKeys,
  fetchNotificationsRequest,
  removeAlertRequest,
  subscribeAlertRequest,
} from '#/lib/account-client'
import type { Locale } from '#/lib/domain'
import type { AlertState, AlertSubscription } from '#/lib/notifications'

import { useAccountSession } from './use-account'

export type AlertTargetKind = 'ad' | 'search'

/**
 * Finds and removes the alert that belongs to saved content being deleted.
 * Alerts are otherwise independent of saves, but removing a saved listing or
 * search turns off its matching alert as part of the same action. If the
 * following saved-item request fails, callers can restore the prior alert.
 */
export function useAlertRemoval() {
  const queryClient = useQueryClient()
  const session = useAccountSession()
  const authenticated = Boolean(session.data?.authenticated)
  const rawUserId = session.data?.authenticated ? session.data.user?.id : undefined
  const userId = typeof rawUserId === 'number' && Number.isSafeInteger(rawUserId) ? rawUserId : null

  async function loadAlertState(): Promise<AlertState | null> {
    if (!authenticated || userId == null) return null
    const key = accountKeys.notifications(userId)
    const cached = queryClient.getQueryData<AlertState>(key)
    if (cached && Array.isArray(cached.subscriptions)) return cached
    const loaded = await queryClient.fetchQuery({
      queryKey: key,
      queryFn: fetchNotificationsRequest,
      staleTime: 30_000,
    })
    return loaded && Array.isArray(loaded.subscriptions) ? loaded : null
  }

  async function removeAlertForTarget(
    kind: AlertTargetKind,
    target: string,
  ): Promise<AlertSubscription | null> {
    if (!authenticated || userId == null) return null
    const state = await loadAlertState()
    const subscription = state?.subscriptions.find(
      (item) => item.kind === kind && item.target === target,
    )
    if (!subscription) return null
    await removeAlertRequest(subscription.id)
    await queryClient.invalidateQueries({ queryKey: accountKeys.notificationsRoot })
    return subscription
  }

  async function restoreAlert(subscription: AlertSubscription, locale: Locale): Promise<void> {
    if (!authenticated) return
    await subscribeAlertRequest({
      input: {
        kind: subscription.kind,
        target: subscription.target,
        label: subscription.label,
        mode: subscription.mode,
        threshold: subscription.threshold ?? null,
        currency: subscription.currency ?? null,
      },
      locale,
    })
    await queryClient.invalidateQueries({ queryKey: accountKeys.notificationsRoot })
  }

  return { authenticated, userId, removeAlertForTarget, restoreAlert }
}
