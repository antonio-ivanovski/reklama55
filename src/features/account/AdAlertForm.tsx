import { Bell, RefreshCw } from 'lucide-react'
import { useEffect, useId, useRef } from 'react'

import { cn } from '#/lib/cn'
import type { Locale, PriceKind } from '#/lib/domain'

import { FormBanner, accountPrimaryButtonClass, accountSecondaryButtonClass } from './AccountUi'

export type AdAlertMode = 'added' | 'drop' | 'target' | 'change'

export function usableCurrency(currency: string | null | undefined): string | null {
  if (typeof currency !== 'string') return null
  const value = currency.trim().toUpperCase()
  return /^[A-Z]{3}$/.test(value) && value !== 'UNKNOWN' ? value : null
}

export function currencySymbol(currency: string | null | undefined): string {
  if (currency === 'EUR') return '€'
  if (currency === 'USD') return '$'
  if (currency === 'MKD') return 'ден'
  return ''
}

export function adAlertModes(
  priceKind: PriceKind,
  currency: string | null | undefined,
): AdAlertMode[] {
  const modes: AdAlertMode[] = []
  if (priceKind === 'negotiable') modes.push('added')
  modes.push('drop')
  if (usableCurrency(currency)) modes.push('target')
  modes.push('change')
  return modes
}

export function defaultAdAlertMode(
  priceKind: PriceKind,
  currency: string | null | undefined,
): AdAlertMode {
  return adAlertModes(priceKind, currency)[0] ?? 'drop'
}

interface AdAlertFormProps {
  id?: string
  locale: Locale
  priceKind: PriceKind
  currency: string | null | undefined
  mode: AdAlertMode
  onModeChange: (mode: AdAlertMode) => void
  threshold: string
  onThresholdChange: (value: string) => void
  error: string
  pending: boolean
  onSubmit: () => void
  onCancel?: () => void
  submitLabel?: string
  pendingLabel?: string
  cancelLabel?: string
  className?: string
}

/** Shared price-alert mode picker + target input used by every ad alert surface. */
export function AdAlertForm({
  id,
  locale,
  priceKind,
  currency,
  mode,
  onModeChange,
  threshold,
  onThresholdChange,
  error,
  pending,
  onSubmit,
  onCancel,
  submitLabel,
  pendingLabel,
  cancelLabel,
  className,
}: AdAlertFormProps) {
  const mk = locale === 'mk'
  const generatedId = useId()
  const panelId = id ?? generatedId
  const thresholdId = `${panelId}-threshold`
  const errorId = `${panelId}-error`
  const modeName = `${panelId}-mode`
  const modes = adAlertModes(priceKind, currency)
  const defaultMode = modes[0] ?? 'drop'
  const effectiveMode: AdAlertMode = modes.includes(mode) ? mode : defaultMode
  const symbol = currencySymbol(usableCurrency(currency))
  const thresholdRef = useRef<HTMLInputElement | null>(null)
  const targetError = effectiveMode === 'target' && Boolean(error)

  useEffect(() => {
    if (error && effectiveMode === 'target') thresholdRef.current?.focus()
  }, [error, effectiveMode])

  return (
    <form
      id={panelId}
      onSubmit={(event) => {
        event.preventDefault()
        onSubmit()
      }}
      className={cn('min-w-0', className)}
    >
      <fieldset className="m-0 border-0 p-0">
        <legend className="text-ink text-[11px] font-extrabold tracking-[0.08em] uppercase">
          {mk ? 'Известување за цената' : 'Price alert'}
        </legend>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {modes.map((option) => (
            <label
              key={option}
              className={cn(
                'inline-flex h-11 cursor-pointer items-center gap-1.5 rounded-full border px-3 text-xs font-bold transition-colors',
                effectiveMode === option
                  ? 'border-ink bg-butter text-ink'
                  : 'border-line bg-surface text-ink hover:border-ink',
              )}
            >
              <input
                type="radio"
                name={modeName}
                value={option}
                checked={effectiveMode === option}
                onChange={() => {
                  onModeChange(option)
                }}
                className="accent-cobalt size-4"
              />
              {mk
                ? (
                    {
                      added: 'Додадена цена',
                      drop: 'Пад на цена',
                      target: 'Целна цена',
                      change: 'Секоја промена',
                    } as const
                  )[option]
                : (
                    {
                      added: 'Price added',
                      drop: 'Price drop',
                      target: 'Target price',
                      change: 'Any change',
                    } as const
                  )[option]}
            </label>
          ))}
        </div>
        {effectiveMode === 'added' && (
          <p className="text-muted mt-2 text-[11px] leading-relaxed font-semibold">
            {mk
              ? 'Ќе те известиме кога огласот ќе добие фиксна цена.'
              : 'We will alert you when the listing gets a fixed price.'}
          </p>
        )}
      </fieldset>
      {effectiveMode === 'target' && (
        <div className="mt-2.5 flex flex-col gap-1">
          <label htmlFor={thresholdId} className="text-muted text-xs font-bold">
            {mk ? 'Целна цена' : 'Target price'}
            {symbol ? ` (${symbol})` : ''}
          </label>
          <input
            ref={thresholdRef}
            id={thresholdId}
            type="text"
            inputMode="decimal"
            autoComplete="off"
            value={threshold}
            onChange={(event) => {
              onThresholdChange(event.target.value)
            }}
            aria-invalid={targetError || undefined}
            aria-describedby={targetError ? errorId : undefined}
            placeholder={mk ? 'пр. 15000' : 'e.g. 15000'}
            className="border-line bg-surface text-ink focus:border-cobalt focus:ring-cobalt/20 aria-invalid:border-danger aria-invalid:ring-danger/20 h-11 w-full rounded-xl border px-3 text-sm font-semibold tabular-nums outline-none focus:ring-2"
          />
        </div>
      )}
      {error && (
        <FormBanner id={errorId} tone="error" className="mt-2.5">
          {error}
        </FormBanner>
      )}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button
          type="submit"
          disabled={pending}
          className={cn(accountPrimaryButtonClass, 'px-4 text-xs')}
        >
          {pending ? (
            <RefreshCw aria-hidden="true" className="size-3.5 animate-spin" />
          ) : (
            <Bell aria-hidden="true" className="size-3.5" />
          )}
          {pending
            ? (pendingLabel ?? (mk ? 'Се вклучува…' : 'Turning on…'))
            : (submitLabel ?? (mk ? 'Вклучи известување' : 'Turn on alert'))}
        </button>
        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            className={cn(accountSecondaryButtonClass, 'px-4 text-xs')}
          >
            {cancelLabel ?? (mk ? 'Откажи' : 'Cancel')}
          </button>
        )}
      </div>
    </form>
  )
}
