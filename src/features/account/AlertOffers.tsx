import { useRouter } from '@tanstack/react-router'
import { Bell, RefreshCw } from 'lucide-react'
import { useState } from 'react'

import { accountSignInHref, safeAccountReturnPath } from '#/lib/account-return'
import { cn } from '#/lib/cn'
import type { Locale, PriceKind } from '#/lib/domain'
import { parseNumericAmount } from '#/lib/money'
import { ALERT_LABEL_MAX, type AlertInput } from '#/lib/notifications'

import { FormBanner, accountPrimaryButtonClass, accountSecondaryButtonClass } from './AccountUi'
import {
  AdAlertForm,
  adAlertModes,
  defaultAdAlertMode,
  usableCurrency,
  type AdAlertMode,
} from './AdAlertForm'
import { alertErrorMessage, alertLoadErrorMessage, alertModeLabel } from './alert-copy'
import { findAdAlert, findSearchAlert } from './AlertControls'
import {
  useAccountSession,
  useNotificationsQuery,
  useRemoveAlertMutation,
  useSubscribeAlertMutation,
} from './use-account'

function readRouterPath(router: unknown): string | null {
  if (!router || typeof router !== 'object') return null
  const state = Reflect.get(router, 'state')
  if (!state || typeof state !== 'object') return null
  const location = Reflect.get(state, 'location')
  if (!location || typeof location !== 'object') return null
  const pathname = Reflect.get(location, 'pathname')
  const searchStr = Reflect.get(location, 'searchStr')
  if (typeof pathname !== 'string' || typeof searchStr !== 'string') return null
  return `${pathname}${searchStr}`
}

/** Reads the current app location when a router exists, with a browser fallback. */
function useAlertReturnTo(locale: Locale): string | null {
  const router = useRouter({ warn: false })
  const routerPath = readRouterPath(router)
  const browserPath =
    typeof window !== 'undefined' ? `${window.location.pathname}${window.location.search}` : null
  return safeAccountReturnPath(routerPath ?? browserPath, locale)
}

interface OfferProps {
  locale: Locale
  onClose: () => void
  onNotice: (message: string) => void
}

function OfferHeading({
  eyebrow,
  title,
  detail,
}: {
  eyebrow: string
  title: string
  detail?: string | null
}) {
  return (
    <div className="min-w-0">
      <p className="text-cobalt text-[10px] font-extrabold tracking-[0.12em] uppercase">
        {eyebrow}
      </p>
      <p className="text-ink mt-0.5 text-sm leading-snug font-extrabold tracking-[-0.01em]">
        {title}
      </p>
      {detail && (
        <p className="text-muted mt-1 line-clamp-2 text-xs leading-relaxed font-semibold">
          {detail}
        </p>
      )}
    </div>
  )
}

function OfferLoading({ label }: { label: string }) {
  return (
    <button
      type="button"
      disabled
      aria-busy="true"
      className={cn(accountPrimaryButtonClass, 'px-4 text-xs')}
    >
      <RefreshCw aria-hidden="true" className="size-3.5 animate-spin" />
      {label}…
    </button>
  )
}

function OfferSignIn({
  heading,
  description,
  locale,
  onClose,
}: {
  heading: string
  description: string
  locale: Locale
  onClose: () => void
}) {
  const mk = locale === 'mk'
  const returnTo = useAlertReturnTo(locale)
  const signInHref = accountSignInHref(locale, returnTo)
  return (
    <div className="flex flex-col gap-2.5">
      <OfferHeading eyebrow={mk ? 'Зачувано' : 'Saved'} title={heading} />
      <p className="text-muted text-xs leading-relaxed font-semibold">{description}</p>
      <div className="mt-0.5 flex flex-wrap items-center gap-2">
        <a href={signInHref} className={cn(accountPrimaryButtonClass, 'px-4 text-xs')}>
          <Bell aria-hidden="true" className="size-3.5" />
          {mk ? 'Најави се за известување' : 'Sign in for alerts'}
        </a>
        <button
          type="button"
          onClick={onClose}
          className={cn(accountSecondaryButtonClass, 'px-4 text-xs')}
        >
          {mk ? 'Не сега' : 'Not now'}
        </button>
      </div>
    </div>
  )
}

/**
 * Offered immediately after a listing is saved. Never subscribes on its own;
 * the user must press the alert action.
 */
export function AdSaveAlertOffer({
  adId,
  title,
  priceKind,
  currency,
  locale,
  onClose,
  onNotice,
}: OfferProps & {
  adId: number
  title: string
  priceKind: PriceKind
  currency: string | null
}) {
  const mk = locale === 'mk'
  const session = useAccountSession()
  const authenticated = Boolean(session.data?.authenticated)
  const notifications = useNotificationsQuery(authenticated)
  const subscribe = useSubscribeAlertMutation()
  const remove = useRemoveAlertMutation()
  const defaultMode = defaultAdAlertMode(priceKind, currency)
  const [expanded, setExpanded] = useState(false)
  const [mode, setMode] = useState<AdAlertMode>(defaultMode)
  const [threshold, setThreshold] = useState('')
  const [error, setError] = useState('')

  if (!authenticated) {
    return (
      <OfferSignIn
        heading={mk ? 'Сакаш известување за цената?' : 'Want a price alert?'}
        description={
          mk
            ? 'Најави се за да добиваш известување кога цената на огласот ќе се промени.'
            : 'Sign in to get notified when this listing’s price changes.'
        }
        locale={locale}
        onClose={onClose}
      />
    )
  }

  const subscription = findAdAlert(notifications.data, adId)
  const loading = !notifications.isError && (notifications.isPending || !notifications.data)
  const eyebrow = mk ? 'Зачуван оглас' : 'Saved listing'
  const defaultHeading =
    defaultMode === 'added'
      ? mk
        ? 'Извести ме кога ќе се појави цена?'
        : 'Get an alert when a price is added?'
      : mk
        ? 'Извести ме кога ќе падне цената?'
        : 'Get an alert when the price drops?'

  if (loading) {
    return (
      <div className="flex flex-col gap-2.5">
        <OfferHeading eyebrow={eyebrow} title={defaultHeading} detail={title} />
        <OfferLoading label={mk ? 'Се проверува' : 'Checking'} />
      </div>
    )
  }

  if (notifications.isError) {
    return (
      <div className="flex flex-col gap-2.5">
        <OfferHeading eyebrow={eyebrow} title={defaultHeading} detail={title} />
        <FormBanner tone="error">{alertLoadErrorMessage(notifications.error, locale)}</FormBanner>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={notifications.isFetching}
            onClick={() => {
              void notifications.refetch()
            }}
            className={cn(accountSecondaryButtonClass, 'px-4 text-xs')}
          >
            <RefreshCw
              aria-hidden="true"
              className={cn('size-3.5 shrink-0', notifications.isFetching && 'animate-spin')}
            />
            {notifications.isFetching
              ? mk
                ? 'Се проверува…'
                : 'Checking…'
              : mk
                ? 'Пробај повторно'
                : 'Try again'}
          </button>
          <button
            type="button"
            onClick={onClose}
            className={cn(accountSecondaryButtonClass, 'px-4 text-xs')}
          >
            {mk ? 'Затвори' : 'Close'}
          </button>
        </div>
      </div>
    )
  }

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
        <OfferHeading
          eyebrow={eyebrow}
          title={mk ? 'Известувањето за цената е веќе вклучено' : 'Price alert is already on'}
          detail={title}
        />
        <p className="text-muted text-xs leading-relaxed font-semibold">
          {alertModeLabel(activeSubscription.mode, locale)}
        </p>
        {error && <FormBanner tone="error">{error}</FormBanner>}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              void handleRemoveActive()
            }}
            disabled={remove.isPending}
            className={cn(accountSecondaryButtonClass, 'px-4 text-xs')}
          >
            {remove.isPending ? (
              <RefreshCw aria-hidden="true" className="size-3.5 animate-spin" />
            ) : (
              <Bell className="size-3.5" />
            )}
            {mk ? 'Исклучи известување' : 'Turn off alert'}
          </button>
          <button
            type="button"
            onClick={onClose}
            className={cn(accountSecondaryButtonClass, 'px-4 text-xs')}
          >
            {mk ? 'Во ред' : 'Done'}
          </button>
        </div>
      </div>
    )
  }

  async function handleSubscribe() {
    if (subscribe.isPending || notifications.isError || !notifications.data) return
    setError('')
    const effectiveMode: AdAlertMode = adAlertModes(priceKind, currency).includes(mode)
      ? mode
      : defaultMode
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
    <div className="flex flex-col gap-2.5">
      <OfferHeading eyebrow={eyebrow} title={defaultHeading} detail={title} />
      {expanded ? (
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
          onCancel={() => {
            setExpanded(false)
            setError('')
          }}
          cancelLabel={mk ? 'Назад' : 'Back'}
        />
      ) : (
        <>
          {error && <FormBanner tone="error">{error}</FormBanner>}
          <p className="text-muted text-[11px] leading-relaxed font-semibold">
            {mk
              ? 'Ќе можеш да го измениш или исклучиш во секое време.'
              : 'You can change or turn it off anytime.'}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={subscribe.isPending}
              onClick={() => {
                void handleSubscribe()
              }}
              className={cn(accountPrimaryButtonClass, 'px-4 text-xs')}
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
                  ? 'Извести ме'
                  : 'Notify me'}
            </button>
            <button
              type="button"
              disabled={subscribe.isPending}
              onClick={() => {
                setExpanded(true)
                setError('')
              }}
              className={cn(accountSecondaryButtonClass, 'px-4 text-xs')}
            >
              {mk ? 'Повеќе опции' : 'More options'}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="text-muted hover:text-ink inline-flex h-11 items-center rounded-full px-3 text-xs font-bold underline-offset-2 transition-colors hover:underline focus-visible:outline-offset-2"
            >
              {mk ? 'Не сега' : 'Not now'}
            </button>
          </div>
        </>
      )}
    </div>
  )
}

/** Offered immediately after a search is saved. */
export function SearchSaveAlertOffer({
  queryString,
  label,
  locale,
  onClose,
  onNotice,
}: OfferProps & {
  queryString: string
  label: string
}) {
  const mk = locale === 'mk'
  const session = useAccountSession()
  const authenticated = Boolean(session.data?.authenticated)
  const notifications = useNotificationsQuery(authenticated)
  const subscribe = useSubscribeAlertMutation()
  const remove = useRemoveAlertMutation()
  const [error, setError] = useState('')

  if (!authenticated) {
    return (
      <OfferSignIn
        heading={mk ? 'Сакаш известување за нови резултати?' : 'Want new-match alerts?'}
        description={
          mk
            ? 'Најави се за да добиваш известување кога ќе се појават огласи што одговараат на ова пребарување.'
            : 'Sign in to get notified when new listings match this search.'
        }
        locale={locale}
        onClose={onClose}
      />
    )
  }

  const subscription = findSearchAlert(notifications.data, queryString)
  const loading = !notifications.isError && (notifications.isPending || !notifications.data)
  const heading = mk
    ? 'Извести ме кога ќе се појават нови резултати?'
    : 'Get notified when new listings match?'
  const eyebrow = mk ? 'Зачувано пребарување' : 'Saved search'

  if (loading) {
    return (
      <div className="flex flex-col gap-2.5">
        <OfferHeading eyebrow={eyebrow} title={heading} detail={label} />
        <OfferLoading label={mk ? 'Се проверува' : 'Checking'} />
      </div>
    )
  }

  if (notifications.isError) {
    return (
      <div className="flex flex-col gap-2.5">
        <OfferHeading eyebrow={eyebrow} title={heading} detail={label} />
        <FormBanner tone="error">{alertLoadErrorMessage(notifications.error, locale)}</FormBanner>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={notifications.isFetching}
            onClick={() => {
              void notifications.refetch()
            }}
            className={cn(accountSecondaryButtonClass, 'px-4 text-xs')}
          >
            <RefreshCw
              aria-hidden="true"
              className={cn('size-3.5 shrink-0', notifications.isFetching && 'animate-spin')}
            />
            {notifications.isFetching
              ? mk
                ? 'Се проверува…'
                : 'Checking…'
              : mk
                ? 'Пробај повторно'
                : 'Try again'}
          </button>
          <button
            type="button"
            onClick={onClose}
            className={cn(accountSecondaryButtonClass, 'px-4 text-xs')}
          >
            {mk ? 'Затвори' : 'Close'}
          </button>
        </div>
      </div>
    )
  }

  if (subscription) {
    const activeSubscription = subscription
    async function handleRemoveActive() {
      if (remove.isPending) return
      setError('')
      try {
        await remove.mutateAsync(activeSubscription.id)
        onNotice(mk ? 'Известувањата за пребарувањето се исклучени.' : 'Search alerts turned off.')
        onClose()
      } catch (cause) {
        setError(alertErrorMessage(cause, locale))
      }
    }
    return (
      <div className="flex flex-col gap-2.5">
        <OfferHeading
          eyebrow={eyebrow}
          title={
            mk
              ? 'Известувањата за нови резултати се веќе вклучени'
              : 'New-match alerts are already on'
          }
          detail={label}
        />
        {error && <FormBanner tone="error">{error}</FormBanner>}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              void handleRemoveActive()
            }}
            disabled={remove.isPending}
            className={cn(accountSecondaryButtonClass, 'px-4 text-xs')}
          >
            {remove.isPending ? (
              <RefreshCw aria-hidden="true" className="size-3.5 animate-spin" />
            ) : (
              <Bell className="size-3.5" />
            )}
            {mk ? 'Исклучи известување' : 'Turn off alert'}
          </button>
          <button
            type="button"
            onClick={onClose}
            className={cn(accountSecondaryButtonClass, 'px-4 text-xs')}
          >
            {mk ? 'Во ред' : 'Done'}
          </button>
        </div>
      </div>
    )
  }

  async function handleSubscribe() {
    if (subscribe.isPending || notifications.isError || !notifications.data) return
    setError('')
    try {
      await subscribe.mutateAsync({
        input: {
          kind: 'search',
          target: queryString,
          label: label.trim().slice(0, ALERT_LABEL_MAX),
          mode: 'search',
        },
        locale,
      })
      onNotice(mk ? 'Известувањата за нови резултати се вклучени.' : 'New-match alerts turned on.')
      onClose()
    } catch (cause) {
      setError(alertErrorMessage(cause, locale))
    }
  }

  return (
    <div className="flex flex-col gap-2.5">
      <OfferHeading eyebrow={eyebrow} title={heading} detail={label} />
      {error && <FormBanner tone="error">{error}</FormBanner>}
      <p className="text-muted text-[11px] leading-relaxed font-semibold">
        {mk
          ? 'Ќе можеш да го измениш или исклучиш во секое време.'
          : 'You can change or turn it off anytime.'}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={subscribe.isPending}
          onClick={() => {
            void handleSubscribe()
          }}
          className={cn(accountPrimaryButtonClass, 'px-4 text-xs')}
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
              ? 'Извести ме'
              : 'Notify me'}
        </button>
        <button
          type="button"
          onClick={onClose}
          className={cn(accountSecondaryButtonClass, 'px-4 text-xs')}
        >
          {mk ? 'Не сега' : 'Not now'}
        </button>
      </div>
    </div>
  )
}
