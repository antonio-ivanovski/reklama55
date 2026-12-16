import { Bell, BellOff, BellRing, RefreshCw, X } from 'lucide-react'
import { useId, useRef, useState } from 'react'

import { AlertPopover } from '#/components/AlertPopover'
import { cn } from '#/lib/cn'
import type { Locale, PriceKind } from '#/lib/domain'
import { parseNumericAmount } from '#/lib/money'
import {
  ALERT_LABEL_MAX,
  type AlertInput,
  type AlertState,
  type AlertSubscription,
} from '#/lib/notifications'

import { FormBanner, accountSecondaryButtonClass } from './AccountUi'
import {
  AdAlertForm,
  adAlertModes,
  defaultAdAlertMode,
  usableCurrency,
  type AdAlertMode,
} from './AdAlertForm'
import { alertErrorMessage, alertModeLabel } from './alert-copy'
import {
  useAccountSession,
  useNotificationsQuery,
  useRemoveAlertMutation,
  useSubscribeAlertMutation,
} from './use-account'

export function findAdAlert(
  state: AlertState | undefined,
  adId: number,
): AlertSubscription | undefined {
  if (!state || !Array.isArray(state.subscriptions)) return undefined
  const target = String(adId)
  return state.subscriptions.find((item) => item.kind === 'ad' && item.target === target)
}

export function findSearchAlert(
  state: AlertState | undefined,
  queryString: string,
): AlertSubscription | undefined {
  if (!state || !Array.isArray(state.subscriptions)) return undefined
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
  const modes = adAlertModes(priceKind, currency)
  const defaultMode = defaultAdAlertMode(priceKind, currency)
  const [open, setOpen] = useState(false)
  const [mode, setMode] = useState<AdAlertMode>(defaultMode)
  const [threshold, setThreshold] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  if (!authenticated) return null

  const subscription = findAdAlert(notifications.data, adId)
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
        <AdAlertForm
          id={panelId}
          locale={locale}
          priceKind={priceKind}
          currency={currency}
          mode={mode}
          onModeChange={(next) => {
            setMode(next)
            setError('')
          }}
          threshold={threshold}
          onThresholdChange={(value) => {
            setThreshold(value)
            setError('')
          }}
          error={error}
          pending={subscribe.isPending}
          onSubmit={() => {
            void handleSubscribe()
          }}
          onCancel={() => {
            setOpen(false)
            setError('')
          }}
          className="border-ink bg-surface shadow-lift w-[min(23rem,calc(100vw-2rem))] rounded-[20px] border-2 p-3.5"
        />
      )}
      <output aria-live="polite" className="sr-only">
        {notice}
      </output>
    </div>
  )
}

function AdPriceAlertBellPanel({
  adId,
  title,
  priceKind,
  currency,
  locale,
  subscription,
  onClose,
  onNotice,
}: {
  adId: number
  title: string
  priceKind: PriceKind
  currency: string | null
  locale: Locale
  subscription: AlertSubscription | undefined
  onClose: () => void
  onNotice: (message: string) => void
}) {
  const mk = locale === 'mk'
  const subscribe = useSubscribeAlertMutation()
  const remove = useRemoveAlertMutation()
  const defaultMode = defaultAdAlertMode(priceKind, currency)
  const [mode, setMode] = useState<AdAlertMode>(defaultMode)
  const [threshold, setThreshold] = useState('')
  const [error, setError] = useState('')

  if (subscription) {
    const activeSubscription = subscription
    async function handleRemoveActive() {
      if (remove.isPending) return
      setError('')
      try {
        await remove.mutateAsync(activeSubscription.id)
        onNotice(mk ? 'Известувањето за цената е исклучено.' : 'Price alert turned off.')
        onClose()
      } catch (cause) {
        setError(alertErrorMessage(cause, locale))
      }
    }
    return (
      <div className="flex flex-col gap-2.5">
        <div className="min-w-0">
          <p className="text-cobalt text-[10px] font-extrabold tracking-[0.12em] uppercase">
            {mk ? 'Известување за цената' : 'Price alert'}
          </p>
          <p className="text-ink mt-0.5 line-clamp-2 text-sm leading-snug font-extrabold">
            {title}
          </p>
          <p className="text-muted mt-1 text-xs leading-relaxed font-semibold">
            {alertModeLabel(activeSubscription.mode, locale)}
          </p>
        </div>
        {error && <FormBanner tone="error">{error}</FormBanner>}
        <div>
          <button
            type="button"
            disabled={remove.isPending}
            onClick={() => {
              void handleRemoveActive()
            }}
            className={cn(accountSecondaryButtonClass, 'h-9 px-4 text-xs')}
          >
            {remove.isPending ? (
              <RefreshCw aria-hidden="true" className="size-3.5 animate-spin" />
            ) : (
              <BellOff aria-hidden="true" className="size-3.5" />
            )}
            {mk ? 'Исклучи известување' : 'Turn off alert'}
          </button>
        </div>
      </div>
    )
  }

  const effectiveMode: AdAlertMode = adAlertModes(priceKind, currency).includes(mode)
    ? mode
    : defaultMode

  async function handleSubscribe() {
    if (subscribe.isPending) return
    setError('')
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
      onNotice(mk ? 'Известувањата за цената се вклучени.' : 'Price alerts turned on.')
      onClose()
    } catch (cause) {
      setError(alertErrorMessage(cause, locale))
    }
  }

  return (
    <AdAlertForm
      locale={locale}
      priceKind={priceKind}
      currency={currency}
      mode={mode}
      onModeChange={(next) => {
        setMode(next)
        setError('')
      }}
      threshold={threshold}
      onThresholdChange={(value) => {
        setThreshold(value)
        setError('')
      }}
      error={error}
      pending={subscribe.isPending}
      onSubmit={() => {
        void handleSubscribe()
      }}
      onCancel={onClose}
    />
  )
}

/**
 * Compact bell used on listing rows and cards. It opens the price-alert form
 * without changing saved state: an alert can exist for an unsaved listing.
 */
export function AdPriceAlertBell({
  adId,
  title,
  priceKind,
  currency,
  locale,
  variant = 'row',
  className,
}: {
  adId: number
  title: string
  priceKind: PriceKind
  currency: string | null
  locale: Locale
  variant?: 'row' | 'card'
  className?: string
}) {
  const mk = locale === 'mk'
  const session = useAccountSession()
  const authenticated = Boolean(session.data?.authenticated)
  const notifications = useNotificationsQuery(authenticated)
  const anchorRef = useRef<HTMLSpanElement | null>(null)
  const [open, setOpen] = useState(false)
  const [notice, setNotice] = useState('')

  if (!authenticated) return null

  const subscription = findAdAlert(notifications.data, adId)
  const active = Boolean(subscription)
  const loading = notifications.isPending && !notifications.data
  const dialogTitle = mk ? 'Известување за цена' : 'Price alert'
  const label = loading
    ? mk
      ? `Се вчитува известување: ${title}`
      : `Loading alert: ${title}`
    : active
      ? mk
        ? `Известување за цената: ${title}`
        : `Price alert: ${title}`
      : mk
        ? `Извести ме за цена: ${title}`
        : `Alert me on price: ${title}`
  const tooltip = loading
    ? label
    : active
      ? mk
        ? 'Известување за цената (вклучено)'
        : 'Price alert on'
      : mk
        ? 'Извести ме за цена'
        : 'Alert me on price'

  return (
    <span ref={anchorRef} className={cn('relative inline-flex shrink-0', className)}>
      <button
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={label}
        title={tooltip}
        disabled={loading}
        onClick={() => {
          if (loading) return
          setOpen((current) => !current)
        }}
        className={cn(
          'inline-flex shrink-0 items-center justify-center rounded-full transition-colors focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-60',
          variant === 'card'
            ? cn(
                'size-11 [@media(hover:hover)]:size-8',
                active ? 'bg-butter text-ink' : 'hover:bg-canvas bg-transparent text-ink',
              )
            : cn(
                'size-9 border',
                active
                  ? 'border-ink bg-butter text-ink shadow-tag'
                  : 'border-line bg-surface text-ink hover:border-ink hover:bg-canvas',
              ),
        )}
      >
        {loading ? (
          <RefreshCw aria-hidden="true" className="size-3.5 animate-spin" />
        ) : active ? (
          <BellRing
            aria-hidden="true"
            className={cn('shrink-0', variant === 'card' ? 'size-[15px]' : 'size-4')}
          />
        ) : (
          <Bell
            aria-hidden="true"
            className={cn('shrink-0', variant === 'card' ? 'size-[15px]' : 'size-4')}
          />
        )}
      </button>
      {open && (
        <AlertPopover
          anchorRef={anchorRef}
          onClose={() => {
            setOpen(false)
          }}
          title={dialogTitle}
          locale={locale}
        >
          <AdPriceAlertBellPanel
            adId={adId}
            title={title}
            priceKind={priceKind}
            currency={currency}
            locale={locale}
            subscription={subscription}
            onClose={() => {
              setOpen(false)
            }}
            onNotice={setNotice}
          />
        </AlertPopover>
      )}
      <output aria-live="polite" className="sr-only">
        {notice}
      </output>
    </span>
  )
}

/**
 * Signed-in saved-search alert opt-in toggle. The target must be the
 * canonical saved-search query string. It never saves or unsaves the search.
 */
export function SavedSearchAlertControl({
  queryString,
  label,
  locale,
  className,
  iconOnly = false,
}: {
  queryString: string
  label: string
  locale: Locale
  className?: string
  iconOnly?: boolean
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
          error ||
          (active
            ? mk
              ? 'Исклучи известувања за нови резултати'
              : 'Turn off new-match alerts'
            : mk
              ? 'Вклучи известувања за нови резултати'
              : 'Turn on new-match alerts')
        }
        disabled={pending || !notifications.data}
        onClick={() => {
          void handleToggle()
        }}
        className={cn(
          'inline-flex h-9 items-center gap-1.5 rounded-full border font-bold transition-colors focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-55',
          iconOnly ? 'w-9 justify-center p-0' : 'px-3 text-xs',
          active
            ? 'border-ink bg-butter text-ink shadow-tag'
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
        {!iconOnly && buttonText}
      </button>
      {error && (
        <span
          role="alert"
          className={cn('text-danger text-[11px] leading-snug font-bold', iconOnly && 'sr-only')}
        >
          {error}
        </span>
      )}
      <output aria-live="polite" className="sr-only">
        {notice}
      </output>
    </span>
  )
}
