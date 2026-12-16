import { useQueryClient } from '@tanstack/react-query'

import {
  AccountClientError,
  accountKeys,
  fetchNotificationsRequest,
  removeAlertRequest,
} from '#/lib/account-client'
import type { AlertState, AlertSubscription } from '#/lib/notifications'

import { useAccountSession } from './use-account'

export type AlertTargetKind = 'ad' | 'search'

function isAlertNotFound(error: unknown): boolean {
  return (
    error instanceof AccountClientError &&
    (error.code === 'ALERT_NOT_FOUND' || error.status === 404)
  )
}

/**
 * Finds and removes the alert that belongs to saved content being deleted.
 * Alerts are otherwise independent of saves; removing a saved listing or search
 * turns off its matching alert after the core saved-item delete has succeeded.
 * Cleanup is best-effort for callers, and an already-removed alert is treated
 * as success. Alerts are never deleted and recreated for rollback because that
 * would discard their history, initialization state and email preferences.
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
      retry: false,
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
    try {
      await removeAlertRequest(subscription.id)
    } catch (error) {
      if (!isAlertNotFound(error)) throw error
    }
    await queryClient
      .invalidateQueries({ queryKey: accountKeys.notificationsRoot })
      .catch(() => undefined)
    return subscription
  }

  return { authenticated, userId, removeAlertForTarget }
}
