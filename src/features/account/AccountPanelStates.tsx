import { RefreshCw, type LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'

import { cn } from '#/lib/cn'

import { FormBanner, accountSecondaryButtonClass } from './AccountUi'

export function AccountPanelLoading({ label, rows = 3 }: { label: string; rows?: number }) {
  return (
    <div aria-busy="true" className="flex flex-col gap-3">
      <output aria-live="polite" className="sr-only">
        {label}
      </output>
      {Array.from({ length: rows }, (_, index) => (
        <div
          key={index}
          aria-hidden="true"
          className="rounded-card border-line bg-surface shadow-card flex items-center gap-3.5 border p-4"
        >
          <span className="bg-line/80 block size-16 shrink-0 animate-pulse rounded-xl" />
          <div className="flex min-w-0 flex-1 flex-col gap-2">
            <span className="bg-line/80 block h-4 w-2/5 animate-pulse rounded-full" />
            <span className="bg-line/80 block h-3 w-3/5 animate-pulse rounded-full" />
            <span className="bg-line/80 block h-3 w-1/4 animate-pulse rounded-full" />
          </div>
        </div>
      ))}
    </div>
  )
}

export function AccountPanelError({
  message,
  retryLabel,
  onRetry,
  retrying = false,
}: {
  message: string
  retryLabel: string
  onRetry: () => void
  retrying?: boolean
}) {
  return (
    <div className="rounded-card border-danger/35 bg-peachblock/35 flex flex-col items-start gap-3 border-2 p-5">
      <FormBanner tone="error">{message}</FormBanner>
      <button
        type="button"
        onClick={onRetry}
        disabled={retrying}
        className={cn(accountSecondaryButtonClass, 'h-10 px-4 text-xs')}
      >
        <RefreshCw aria-hidden="true" className={cn('size-4', retrying && 'animate-spin')} />
        {retryLabel}
      </button>
    </div>
  )
}

export function AccountPanelEmpty({
  icon: Icon,
  title,
  description,
  compact = false,
  children,
}: {
  icon: LucideIcon
  title: string
  description: string
  compact?: boolean
  children?: ReactNode
}) {
  return (
    <div
      className={cn(
        'rounded-card border-ink/15 bg-surface flex flex-col items-center gap-3 border border-dashed text-center',
        compact ? 'px-5 py-8' : 'px-6 py-10',
      )}
    >
      <span
        className={cn(
          'border-ink bg-butter shadow-tag grid shrink-0 -rotate-2 place-items-center rounded-2xl border-2',
          compact ? 'size-11' : 'size-12',
        )}
      >
        <Icon aria-hidden="true" className={compact ? 'size-5' : 'size-5'} />
      </span>
      <h3 className="text-base font-extrabold tracking-[-0.02em] sm:text-lg">{title}</h3>
      <p className="text-muted max-w-md text-sm leading-relaxed font-semibold">{description}</p>
      {children}
    </div>
  )
}
