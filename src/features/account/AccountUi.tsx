import { CircleAlert, CircleCheck, Info } from 'lucide-react'
import type { ReactNode } from 'react'

import { cn } from '#/lib/cn'

export const accountInputClass =
  'border-line bg-surface text-ink placeholder:text-muted/70 focus:border-cobalt focus:ring-cobalt/20 h-11 w-full rounded-xl border px-3.5 text-sm font-semibold transition-colors outline-none focus:ring-2 disabled:cursor-not-allowed disabled:opacity-60'

export const accountTextareaClass =
  'border-line bg-surface text-ink placeholder:text-muted/70 focus:border-cobalt focus:ring-cobalt/20 w-full rounded-xl border px-3.5 py-2.5 text-sm leading-relaxed font-medium transition-colors outline-none focus:ring-2 disabled:cursor-not-allowed disabled:opacity-60'

export const accountPrimaryButtonClass =
  'border-ink bg-ink text-surface hover:bg-cobalt hover:border-cobalt inline-flex h-11 items-center justify-center gap-2 rounded-full border-2 px-5 text-sm font-extrabold transition-[transform,background-color,border-color,color] hover:-translate-y-0.5 focus-visible:outline-offset-2 disabled:pointer-events-none disabled:opacity-55'

export const accountSecondaryButtonClass =
  'border-ink bg-surface text-ink hover:bg-butter inline-flex h-11 items-center justify-center gap-2 rounded-full border-2 px-5 text-sm font-extrabold transition-colors focus-visible:outline-offset-2 disabled:pointer-events-none disabled:opacity-55'

export const accountDangerButtonClass =
  'border-danger/40 bg-surface text-danger hover:bg-peachblock/60 inline-flex h-10 items-center justify-center gap-2 rounded-full border-2 px-4 text-sm font-extrabold transition-colors focus-visible:outline-offset-2 disabled:pointer-events-none disabled:opacity-55'

export function FormField({
  id,
  label,
  error,
  hint,
  required = false,
  className,
  children,
}: {
  id: string
  label: string
  error?: string | undefined
  hint?: string
  required?: boolean
  className?: string
  children: ReactNode
}) {
  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      <label htmlFor={id} className="text-ink text-xs font-bold tracking-[0.04em] uppercase">
        {label}
        {required && (
          <span aria-hidden="true" className="text-danger ml-0.5">
            *
          </span>
        )}
      </label>
      {children}
      {hint && !error && (
        <p id={`${id}-hint`} className="text-muted text-xs leading-relaxed">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${id}-error`} className="text-danger text-xs font-bold">
          {error}
        </p>
      )}
    </div>
  )
}

export function FormBanner({
  id,
  tone,
  children,
  className,
}: {
  id?: string
  tone: 'error' | 'success' | 'info'
  children: ReactNode
  className?: string
}) {
  const Icon = tone === 'error' ? CircleAlert : tone === 'success' ? CircleCheck : Info
  return (
    <div
      id={id}
      role={tone === 'error' ? 'alert' : 'status'}
      aria-live={tone === 'error' ? 'assertive' : 'polite'}
      className={cn(
        'flex items-start gap-2 rounded-2xl border-2 px-3.5 py-2.5 text-sm leading-snug font-semibold',
        tone === 'error' && 'border-danger/35 bg-peachblock/55 text-ink',
        tone === 'success' && 'border-success/40 bg-mintblock/60 text-ink',
        tone === 'info' && 'border-cobalt/25 bg-skyblock/45 text-ink',
        className,
      )}
    >
      <Icon
        aria-hidden="true"
        className={cn(
          'mt-0.5 size-4 shrink-0',
          tone === 'error' && 'text-danger',
          tone === 'success' && 'text-success',
          tone === 'info' && 'text-cobalt',
        )}
      />
      <div className="min-w-0">{children}</div>
    </div>
  )
}

export function AccountAvatar({
  name,
  size = 'md',
  className,
}: {
  name: string
  size?: 'sm' | 'md' | 'lg'
  className?: string
}) {
  const initial = name.trim().charAt(0).toUpperCase() || '?'
  return (
    <span
      aria-hidden="true"
      className={cn(
        'border-ink bg-cobalt text-surface grid shrink-0 place-items-center rounded-full border-2 font-extrabold',
        size === 'sm' && 'size-8 text-xs',
        size === 'md' && 'size-11 text-base',
        size === 'lg' && 'size-14 text-xl',
        className,
      )}
    >
      {initial}
    </span>
  )
}

export function AccountSkeleton({ label }: { label: string }) {
  return (
    <div aria-busy="true" className="flex flex-col gap-4">
      <output aria-live="polite" className="sr-only">
        {label}
      </output>
      {[0, 1, 2].map((item) => (
        <div
          key={item}
          aria-hidden="true"
          className="border-ink/10 bg-surface shadow-card flex flex-col gap-3 rounded-[22px] border p-5"
        >
          <span className="bg-line/80 block h-5 w-2/5 animate-pulse rounded-full" />
          <span className="bg-line/80 block h-3 w-3/5 animate-pulse rounded-full" />
          <span className="bg-line/80 block h-10 w-full animate-pulse rounded-xl" />
        </div>
      ))}
    </div>
  )
}
