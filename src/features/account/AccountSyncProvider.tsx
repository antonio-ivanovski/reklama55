import { useQueryClient } from '@tanstack/react-query'
import { RefreshCw } from 'lucide-react'
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'

import { accountErrorMessage } from '#/lib/account'
import { accountErrorCode, accountKeys } from '#/lib/account-client'
import type { Locale } from '#/lib/domain'

import { syncAccountWithLocal, type AccountSyncOutcome } from './sync'
import { GUEST_SESSION, useAccountSession } from './use-account'

export type AccountSyncStatus = 'idle' | 'syncing' | 'synced' | 'error'

interface AccountSyncContextValue {
  status: AccountSyncStatus
  errorCode: string | null
  lastOutcome: AccountSyncOutcome | null
  syncing: boolean
  syncNow: () => Promise<void>
}

const AccountSyncContext = createContext<AccountSyncContextValue | null>(null)

export function useAccountSync(): AccountSyncContextValue {
  const value = useContext(AccountSyncContext)
  if (!value) throw new Error('useAccountSync must be used inside AccountSyncProvider')
  return value
}

/**
 * Mounted by the locale layout: listens for expired sessions, merges local
 * saved items with the signed-in account once per sign-in, and shows sync
 * status/retry feedback.
 */
export function AccountSyncProvider({ locale, children }: { locale: Locale; children: ReactNode }) {
  const queryClient = useQueryClient()
  const session = useAccountSession()
  const authenticated = Boolean(session.data?.authenticated && session.data.user)
  const userId = session.data?.user?.id ?? null

  const [status, setStatus] = useState<AccountSyncStatus>('idle')
  const [errorCode, setErrorCode] = useState<string | null>(null)
  const [lastOutcome, setLastOutcome] = useState<AccountSyncOutcome | null>(null)
  const inFlightRef = useRef<Promise<void> | null>(null)
  const syncedUserIdRef = useRef<number | null>(null)

  useEffect(() => {
    function handleExpired() {
      queryClient.setQueryData(accountKeys.session, GUEST_SESSION)
      queryClient.removeQueries({ queryKey: accountKeys.favorites })
      queryClient.removeQueries({ queryKey: accountKeys.savedSearches })
      queryClient.removeQueries({ queryKey: accountKeys.messages })
      queryClient.removeQueries({ queryKey: accountKeys.notificationsRoot })
      queryClient.removeQueries({ queryKey: accountKeys.adsRoot })
      syncedUserIdRef.current = null
      setStatus('idle')
      setErrorCode(null)
    }
    window.addEventListener('r5:session-expired', handleExpired)
    return () => window.removeEventListener('r5:session-expired', handleExpired)
  }, [queryClient])

  const syncNow = useCallback((): Promise<void> => {
    if (inFlightRef.current) return inFlightRef.current
    setStatus('syncing')
    setErrorCode(null)
    const promise = syncAccountWithLocal(locale, queryClient)
      .then((outcome) => {
        setLastOutcome(outcome)
        setStatus('synced')
        return undefined
      })
      .catch((error: unknown) => {
        setErrorCode(accountErrorCode(error))
        setStatus('error')
      })
      .finally(() => {
        inFlightRef.current = null
      })
    inFlightRef.current = promise
    return promise
  }, [locale, queryClient])

  useEffect(() => {
    if (authenticated && userId != null) {
      if (syncedUserIdRef.current === userId) return
      syncedUserIdRef.current = userId
      void syncNow()
      return
    }
    if (!authenticated) {
      syncedUserIdRef.current = null
    }
  }, [authenticated, syncNow, userId])

  const value = useMemo<AccountSyncContextValue>(
    () => ({
      status,
      errorCode,
      lastOutcome,
      syncing: status === 'syncing',
      syncNow,
    }),
    [errorCode, lastOutcome, status, syncNow],
  )

  const mk = locale === 'mk'
  return (
    <AccountSyncContext.Provider value={value}>
      {children}
      {authenticated && status === 'syncing' && (
        <output
          aria-live="polite"
          className="border-ink bg-ink text-surface shadow-lift fixed bottom-5 left-1/2 z-50 inline-flex max-w-[calc(100vw-2rem)] -translate-x-1/2 items-center gap-2 rounded-full border-2 px-4 py-2.5 text-xs font-extrabold"
        >
          <RefreshCw aria-hidden="true" className="size-3.5 shrink-0 animate-spin" />
          {mk ? 'Се синхронизираат зачуваните ставки…' : 'Syncing your saved items…'}
        </output>
      )}
      {authenticated && status === 'error' && (
        <div
          role="alert"
          className="border-danger/40 bg-surface text-ink shadow-lift fixed bottom-5 left-1/2 z-50 flex w-[min(26rem,calc(100vw-2rem))] -translate-x-1/2 flex-col gap-2.5 rounded-[20px] border-2 p-3.5"
        >
          <p className="text-xs leading-relaxed font-bold">
            {errorCode
              ? accountErrorMessage(errorCode, locale)
              : mk
                ? 'Синхронизацијата не успеа.'
                : 'Sync failed.'}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                syncedUserIdRef.current = userId
                void syncNow()
              }}
              className="border-ink bg-ink text-surface hover:bg-cobalt hover:border-cobalt inline-flex h-9 items-center gap-1.5 rounded-full border-2 px-3.5 text-xs font-extrabold transition-colors focus-visible:outline-offset-2"
            >
              <RefreshCw aria-hidden="true" className="size-3.5" />
              {mk ? 'Пробај повторно' : 'Try again'}
            </button>
            <button
              type="button"
              onClick={() => setStatus('idle')}
              className="border-line bg-surface text-ink hover:border-ink inline-flex h-9 items-center rounded-full border px-3.5 text-xs font-extrabold transition-colors focus-visible:outline-offset-2"
            >
              {mk ? 'Затвори' : 'Dismiss'}
            </button>
          </div>
        </div>
      )}
    </AccountSyncContext.Provider>
  )
}
