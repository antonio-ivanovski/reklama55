import { RefreshCw, TriangleAlert } from 'lucide-react'

import { FormBanner } from '#/features/account/AccountUi'
import type { Locale } from '#/lib/domain'
import { retryLocalStorePersistence } from '#/lib/local-store'
import { useLocalPersistenceStatus } from '#/lib/use-local-store'

function failureMessage(locale: Locale, errorCode: string | null): string {
  const mk = locale === 'mk'
  if (errorCode === 'quota') {
    return mk
      ? 'Локалното складиште е полно. Последните промени не се зачувани на уредов.'
      : 'Local storage is full. Recent changes were not saved on this device.'
  }
  if (errorCode === 'unavailable') {
    return mk
      ? 'Локалното складиште не е достапно. Последните промени не се зачувани на уредов.'
      : 'Local storage is unavailable. Recent changes were not saved on this device.'
  }
  return mk
    ? 'Последните промени не можеа да се зачуваат на уредов.'
    : 'Recent changes could not be saved on this device.'
}

/**
 * Global persistence failure banner with a retry action. Hidden while writes
 * are healthy or retrying; only shown after a durable write attempt fails.
 */
export function LocalStoreNotice({ locale }: { locale: Locale }) {
  const persistence = useLocalPersistenceStatus()
  if (persistence.status !== 'error') return null
  const mk = locale === 'mk'
  return (
    <div className="pointer-events-none fixed inset-x-0 top-3 z-50 mx-auto flex max-w-xl justify-center px-3">
      <div className="pointer-events-auto w-full">
        <FormBanner tone="error" className="shadow-card bg-surface/95 backdrop-blur">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-start gap-1.5">
              <TriangleAlert aria-hidden="true" className="text-danger mt-0.5 size-4 shrink-0" />
              <span>{failureMessage(locale, persistence.errorCode)}</span>
            </span>
            <button
              type="button"
              onClick={() => {
                void retryLocalStorePersistence()
              }}
              className="border-danger/40 bg-surface text-danger hover:bg-peachblock/60 inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border px-3 text-xs font-extrabold transition-colors focus-visible:outline-offset-2"
            >
              <RefreshCw aria-hidden="true" className="size-3.5" />
              {mk ? 'Обиди се повторно' : 'Retry'}
            </button>
          </div>
        </FormBanner>
      </div>
    </div>
  )
}
