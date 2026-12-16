import { useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useRef } from 'react'

import { accountKeys } from '#/lib/account-client'
import type { Locale } from '#/lib/domain'
import { detachAccountSavedState } from '#/lib/local-store'
import { useLocalStore } from '#/lib/use-local-store'

import { setActiveSavedSyncAccount, syncSavedItems } from './sync'
import { GUEST_SESSION, useAccountSession } from './use-account'

export const SAVED_SYNC_POLL_MS = 5 * 60_000
export const SAVED_SYNC_THROTTLE_MS = 30_000

function isValidAccountId(value: number | null | undefined): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0
}

function isOnline(): boolean {
  return typeof navigator === 'undefined' || navigator.onLine !== false
}

function isVisible(): boolean {
  return typeof document === 'undefined' || document.visibilityState !== 'hidden'
}

/**
 * Headless automatic saved-items sync: runs on authenticated page open/route
 * change, tab visibility/focus, reconnect, and every 5 minutes while visible.
 * Background failures stay silent and retry on the next trigger.
 */
export function AccountSavedSync({ locale, pathname }: { locale: Locale; pathname: string }) {
  const queryClient = useQueryClient()
  const session = useAccountSession()
  const store = useLocalStore()
  const isKnownGuest = session.data?.authenticated === false
  const userId = session.data?.authenticated ? session.data.user?.id : null
  const activeUserId = isValidAccountId(userId) ? userId : null
  const lastAttemptRef = useRef(0)

  const runSync = useCallback(
    (force: boolean) => {
      if (activeUserId === null) return
      if (!isOnline() || !isVisible()) return
      const now = Date.now()
      if (!force && now - lastAttemptRef.current < SAVED_SYNC_THROTTLE_MS) return
      lastAttemptRef.current = now
      void syncSavedItems(locale, activeUserId)
    },
    [activeUserId, locale],
  )

  useEffect(() => {
    function handleExpired() {
      queryClient.setQueryData(accountKeys.session, GUEST_SESSION)
      queryClient.removeQueries({ queryKey: accountKeys.messages })
      queryClient.removeQueries({ queryKey: accountKeys.notificationsRoot })
      queryClient.removeQueries({ queryKey: accountKeys.adsRoot })
      detachAccountSavedState()
      setActiveSavedSyncAccount(null)
    }
    window.addEventListener('r5:session-expired', handleExpired)
    return () => {
      window.removeEventListener('r5:session-expired', handleExpired)
    }
  }, [queryClient])

  // Ownership guard: clear account-linked saved data on explicit guest state
  // or when a different account becomes active. Loading/unresolved sessions
  // keep local data so pre-session saves can be resolved into the account.
  useEffect(() => {
    if (!store.hydrated) return
    if (isKnownGuest) {
      detachAccountSavedState()
      return
    }
    if (
      activeUserId !== null &&
      store.linkedAccountId !== null &&
      store.linkedAccountId !== activeUserId
    ) {
      detachAccountSavedState()
    }
  }, [activeUserId, isKnownGuest, store.hydrated, store.linkedAccountId])

  useEffect(() => {
    setActiveSavedSyncAccount(activeUserId)
    return () => {
      setActiveSavedSyncAccount(null)
    }
  }, [activeUserId])

  useEffect(() => {
    runSync(true)
  }, [runSync])

  useEffect(() => {
    runSync(false)
  }, [pathname, runSync])

  useEffect(() => {
    if (activeUserId === null) return undefined
    const handleVisibility = () => {
      if (isVisible()) runSync(false)
    }
    const handleFocus = () => {
      runSync(false)
    }
    document.addEventListener('visibilitychange', handleVisibility)
    window.addEventListener('focus', handleFocus)
    window.addEventListener('online', handleFocus)
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility)
      window.removeEventListener('focus', handleFocus)
      window.removeEventListener('online', handleFocus)
    }
  }, [activeUserId, runSync])

  useEffect(() => {
    if (activeUserId === null) return undefined
    const timer = window.setInterval(() => {
      if (isVisible() && isOnline()) runSync(false)
    }, SAVED_SYNC_POLL_MS)
    return () => {
      window.clearInterval(timer)
    }
  }, [activeUserId, runSync])

  return null
}
