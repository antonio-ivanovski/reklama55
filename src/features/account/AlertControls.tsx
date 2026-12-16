import { RefreshCw, Bell, BellRing, X } from 'lucide-react'
import { useId, useState } from 'react'

import { cn } from '#/lib/cn'
import type { Locale, PriceKind } from '#/lib/domain'
import { parseNumericAmount } from '#/lib/money'
import {
  ALERT_LABEL_MAX,
  type AlertInput,
  type AlertState,
  type AlertSubscription,
} from '#/lib/notifications'

import { FormBanner, accountPrimaryButtonClass, accountSecondaryButtonClass } from './AccountUi'
import { alertErrorMessage, alertModeLabel } from './alert-copy'
import {
  useAccountSession,
  useNotificationsQuery,
  useRemoveAlertMutation,
  useSubscribeAlertMutation,
} from './use-account'

type AdAlertMode = 'added' | 'drop' | 'target' | 'change'

function usableCurrency(currency: string | null | undefined): string | null {
  if (typeof currency !== 'string') return null
  const value = currency.trim().toUpperCase()
  return /^[A-Z]{3}$/.test(value) && value !== 'UNKNOWN' ? value : null
}

function adAlertModes(priceKind: PriceKind, currency: string | null | undefined): AdAlertMode[] {
  const modes: AdAlertMode[] = []
  if (priceKind === 'negotiable') modes.push('added')
  modes.push('drop')
  if (usableCurrency(currency)) modes.push('target')
  modes.push('change')
  return modes
}

function currencySymbol(currency: string | null | undefined): string {
  if (currency === 'EUR') return '€'
  if (currency === 'USD') return '$'
  if (currency === 'MKD') return 'ден'
  return ''
}

export function findAdAlert(
  state: AlertState | undefined,
  adId: number,
): AlertSubscription | undefined {
  if (!state) return undefined
  const target = String(adId)
  return state.subscriptions.find((item) => item.kind === 'ad' && item.target === target)
}

export function findSearchAlert(
  state: AlertState | undefined,
  queryString: string,
): AlertSubscription | undefined {
  if (!state) return undefined
  return state.subscriptions.find((item) => item.kind === 'search' && item.target === queryString)
}

/**
 * Signed-in listing price alert control. Never opts in automatically: the
 * subscription is only created after the user submits the form.
 */
export function AdPriceAlertControl({
  adId,
  title,
  priceKind,
  currency,
  locale,
}: {
  adId: number
  title: string
  priceKind: PriceKind
  currency: string | null
  locale: Locale
}) {
  const mk = locale === 'mk'
  const session = useAccountSession()
  const authenticated = Boolean(session.data?.authenticated)
  const notifications = useNotificationsQuery(authenticated)
  const subscribe = useSubscribeAlertMutation()
  const remove = useRemoveAlertMutation()
  const panelId = useId()
  const thresholdId = `${panelId}-threshold`
  const modeName = `${panelId}-mode`
  const modes = adAlertModes(priceKind, currency)
  const defaultMode: AdAlertMode = modes[0] ?? 'drop'
  const [open, setOpen] = useState(false)
  const [mode, setMode] = useState<AdAlertMode>(defaultMode)
  const [threshold, setThreshold] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  if (!authenticated) return null

  const subscription = findAdAlert(notifications.data, adId)
  const symbol = currencySymbol(usableCurrency(currency))
  const effectiveMode: AdAlertMode = modes.includes(mode) ? mode : defaultMode

  async function handleRemove() {
    if (!subscription || remove.isPending) return
    setError('')
    setNotice('')
    try {
      await remove.mutateAsync(subscription.id)
      setNotice(mk ? 'Известувањето за цената е исклучено.' : 'Price alert turned off.')
    } catch (cause) {
      setError(alertErrorMessage(cause, locale))
    }
  }

  async function handleSubscribe() {
    if (subscribe.isPending) return
    setError('')
    setNotice('')
    let price: number | null = null
    if (effectiveMode === 'target') {
      price = parseNumericAmount(threshold)
      if (price === null || price <= 0) {
        setError(mk ? 'Внеси валидна целна цена.' : 'Enter a valid target price.')
        return
      }
    }
    const input: AlertInput = {
      kind: 'ad',
      target: String(adId),
      label: title.trim().slice(0, ALERT_LABEL_MAX),
      mode: effectiveMode,
      threshold: price,
      currency: usableCurrency(currency),
    }
    try {
      await subscribe.mutateAsync({ input, locale })
      setOpen(false)
      setThreshold('')
      setMode(defaultMode)
      setNotice(mk ? 'Известувањата за цената се вклучени.' : 'Price alerts turned on.')
    } catch (cause) {
      setError(alertErrorMessage(cause, locale))
    }
  }

  if (notifications.isPending) {
    return (
      <button
        type="button"
        disabled
        className="border-ink/15 bg-surface text-muted inline-flex h-10 items-center gap-1.5 rounded-full border px-4 text-sm font-bold opacity-70"
      >
        <Bell aria-hidden="true" className="size-4 shrink-0" />
        {mk ? 'Известување…' : 'Alert…'}
      </button>
    )
  }

  if (subscription) {
    return (
      <div className="flex flex-col items-start gap-1.5">
        <div className="border-ink bg-butter text-ink shadow-tag inline-flex h-10 items-center gap-1.5 rounded-full border-2 pr-1 pl-3.5 text-sm font-bold">
          <BellRing aria-hidden="true" className="size-4 shrink-0" />
          <span title={alertModeLabel(subscription.mode, locale)}>
            {mk ? 'Известување за цената' : 'Price alert on'}
          </span>
          <button
            type="button"
            onClick={() => {
              void handleRemove()
            }}
            disabled={remove.isPending}
            aria-label={`${mk ? 'Исклучи известување за цената' : 'Turn off price alert'}: ${title}`}
            title={mk ? 'Исклучи известување за цената' : 'Turn off price alert'}
            className="text-ink hover:bg-surface/70 focus-visible:outline-ink grid size-8 place-items-center rounded-full transition-colors focus-visible:outline-offset-2 disabled:opacity-55"
          >
            {remove.isPending ? (
              <RefreshCw aria-hidden="true" className="size-3.5 animate-spin" />
            ) : (
              <X aria-hidden="true" className="size-4" />
            )}
          </button>
        </div>
        {error && <FormBanner tone="error">{error}</FormBanner>}
        <output aria-live="polite" className="sr-only">
          {notice}
        </output>
      </div>
    )
  }

  return (
    <div className="inline-flex flex-col items-start gap-2">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => {
          setOpen((current) => !current)
          setError('')
        }}
        className={cn(
          'inline-flex h-10 items-center gap-1.5 rounded-full border px-4 text-sm font-bold transition-colors focus-visible:outline-offset-2',
          open
            ? 'border-ink bg-butter text-ink'
            : 'border-ink/15 bg-surface text-ink hover:border-ink hover:bg-butter/60',
        )}
      >
        <Bell aria-hidden="true" className="size-4 shrink-0" />
        {mk ? 'Извести ме за цена' : 'Alert me on price'}
      </button>
      {open && (
        <form
          id={panelId}
          onSubmit={(event) => {
            event.preventDefault()
            void handleSubscribe()
          }}
          className="border-ink bg-surface shadow-lift w-[min(23rem,calc(100vw-2rem))] rounded-[20px] border-2 p-3.5"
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
                    'inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border px-2.5 text-xs font-bold transition-colors',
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
                      setMode(option)
                      setError('')
                    }}
                    className="accent-cobalt size-3.5"
                  />
                  {alertModeLabel(option, locale)}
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
                id={thresholdId}
                type="text"
                inputMode="decimal"
                value={threshold}
                onChange={(event) => {
                  setThreshold(event.target.value)
                  setError('')
                }}
                placeholder={mk ? 'пр. 15000' : 'e.g. 15000'}
                className="border-line bg-surface text-ink focus:border-cobalt focus:ring-cobalt/20 h-10 w-full rounded-xl border px-3 text-sm font-semibold tabular-nums outline-none focus:ring-2"
              />
            </div>
          )}
          {error && (
            <FormBanner tone="error" className="mt-2.5">
              {error}
            </FormBanner>
          )}
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button
              type="submit"
              disabled={subscribe.isPending}
              className={cn(accountPrimaryButtonClass, 'h-9 px-4 text-xs')}
            >
              {subscribe.isPending ? (
                <RefreshCw aria-hidden="true" className="size-3.5 animate-spin" />
              ) : (
                <Bell aria-hidden="true" className="size-3.5" />
              )}
              {subscribe.isPending
                ? mk
                  ? 'Се вклучува…'
                  : 'Turning on…'
                : mk
                  ? 'Вклучи известување'
                  : 'Turn on alert'}
            </button>
            <button
              type="button"
              onClick={() => {
                setOpen(false)
                setError('')
              }}
              className={cn(accountSecondaryButtonClass, 'h-9 px-4 text-xs')}
            >
              {mk ? 'Откажи' : 'Cancel'}
            </button>
          </div>
        </form>
      )}
      <output aria-live="polite" className="sr-only">
        {notice}
      </output>
    </div>
  )
}

/**
 * Signed-in saved-search alert opt-in toggle. The target must be the
 * canonical saved-search query string.
 */
export function SavedSearchAlertControl({
  queryString,
  label,
  locale,
  className,
}: {
  queryString: string
  label: string
  locale: Locale
  className?: string
}) {
  const mk = locale === 'mk'
  const session = useAccountSession()
  const authenticated = Boolean(session.data?.authenticated)
  const notifications = useNotificationsQuery(authenticated)
  const subscribe = useSubscribeAlertMutation()
  const remove = useRemoveAlertMutation()
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  if (!authenticated) return null

  const subscription = findSearchAlert(notifications.data, queryString)
  const pending = subscribe.isPending || remove.isPending
  const active = Boolean(subscription)

  async function handleToggle() {
    if (pending || !notifications.data) return
    setError('')
    setNotice('')
    try {
      if (subscription) {
        await remove.mutateAsync(subscription.id)
        setNotice(mk ? 'Известувањата за пребарувањето се исклучени.' : 'Search alerts turned off.')
        return
      }
      await subscribe.mutateAsync({
        input: {
          kind: 'search',
          target: queryString,
          label: label.trim().slice(0, ALERT_LABEL_MAX),
          mode: 'search',
        },
        locale,
      })
      setNotice(mk ? 'Известувањата за нови резултати се вклучени.' : 'New-match alerts turned on.')
    } catch (cause) {
      setError(alertErrorMessage(cause, locale))
    }
  }

  const buttonLabel = `${mk ? 'Известувања за нови резултати' : 'Alert me about new matches'}: ${label}`
  const buttonText = active
    ? mk
      ? 'Известувања: вклучени'
      : 'Alerts on'
    : mk
      ? 'Извести ме'
      : 'Notify me'

  return (
    <span className={cn('inline-flex flex-col items-start gap-1', className)}>
      <button
        type="button"
        aria-pressed={active}
        aria-label={buttonLabel}
        title={
          active
            ? mk
              ? 'Исклучи известувања за нови резултати'
              : 'Turn off new-match alerts'
            : mk
              ? 'Вклучи известувања за нови резултати'
              : 'Turn on new-match alerts'
        }
        disabled={pending || !notifications.data}
        onClick={() => {
          void handleToggle()
        }}
        className={cn(
          'inline-flex h-9 items-center gap-1.5 rounded-full border px-3 text-xs font-bold transition-colors focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-55',
          active
            ? 'border-ink bg-butter text-ink'
            : 'border-line bg-surface text-ink hover:border-ink hover:bg-canvas',
        )}
      >
        {pending ? (
          <RefreshCw aria-hidden="true" className="size-3.5 shrink-0 animate-spin" />
        ) : active ? (
          <BellRing aria-hidden="true" className="size-3.5 shrink-0" />
        ) : (
          <Bell aria-hidden="true" className="size-3.5 shrink-0" />
        )}
        {buttonText}
      </button>
      {error && (
        <span role="alert" className="text-danger text-[11px] leading-snug font-bold">
          {error}
        </span>
      )}
      <output aria-live="polite" className="sr-only">
        {notice}
      </output>
    </span>
  )
}
