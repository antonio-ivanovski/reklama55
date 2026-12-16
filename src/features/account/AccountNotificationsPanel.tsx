import { Link } from '@tanstack/react-router'
import {
  ArrowRight,
  Bell,
  BellOff,
  BellRing,
  Check,
  CheckCheck,
  Inbox,
  Mail,
  RefreshCw,
  Settings2,
  Sparkles,
  Target,
  TrendingDown,
  TrendingUp,
  Wallet,
  type LucideIcon,
} from 'lucide-react'
import { useId, useState } from 'react'

import { AdThumbnail } from '#/components/gallery/AdThumbnail'
import { parseSavedSearchQuery } from '#/lib/account-sync'
import { cn } from '#/lib/cn'
import type { Locale } from '#/lib/domain'
import { formatDateTime } from '#/lib/format'
import { imageSetFromUrl } from '#/lib/images'
import type {
  AlertEvent,
  AlertInput,
  AlertPreferences,
  AlertSubscription,
  AlertType,
} from '#/lib/notifications'

import { AccountPanelEmpty, AccountPanelError, AccountPanelLoading } from './AccountPanelStates'
import { FormBanner, accountSecondaryButtonClass } from './AccountUi'
import { alertErrorMessage, alertModeLabel, alertTypeLabel, formatAlertAmount } from './alert-copy'
import {
  useMarkAlertsReadMutation,
  useNotificationsQuery,
  useRemoveAlertMutation,
  useSubscribeAlertMutation,
  useUpdateAlertPreferencesMutation,
} from './use-account'

const ALERT_TYPE_ICONS: Record<AlertType, LucideIcon> = {
  drop: TrendingDown,
  rise: TrendingUp,
  target: Target,
  added: Sparkles,
  new: Inbox,
  budget: Wallet,
}

type PreferenceKey = keyof AlertPreferences

function formatEventTime(createdAt: number, locale: Locale): string {
  if (!Number.isFinite(createdAt) || createdAt <= 0) return ''
  const date = new Date(createdAt)
  if (Number.isNaN(date.getTime())) return ''
  return formatDateTime(date.toISOString(), locale)
}

function safeThumbnail(imageUrl: string | null) {
  if (!imageUrl) return null
  const trimmed = imageUrl.trim()
  if (!/^https?:\/\//i.test(trimmed)) return null
  return imageSetFromUrl(trimmed, 'medium')
}

function PreferenceRow({
  label,
  description,
  checked,
  disabled = false,
  pending,
  onChange,
}: {
  label: string
  description: string
  checked: boolean
  disabled?: boolean
  pending: boolean
  onChange: () => void
}) {
  const labelId = useId()
  const descriptionId = useId()
  return (
    <div className="border-line bg-canvas/35 flex items-start justify-between gap-3 rounded-xl border p-3">
      <div className="min-w-0">
        <p id={labelId} className="text-ink text-sm leading-snug font-extrabold">
          {label}
        </p>
        <p
          id={descriptionId}
          className="text-muted mt-1 max-w-[42ch] text-xs leading-relaxed font-semibold"
        >
          {description}
        </p>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-labelledby={labelId}
        aria-describedby={descriptionId}
        aria-busy={pending || undefined}
        disabled={disabled || pending}
        onClick={onChange}
        className="-mt-1.5 -mr-1.5 inline-flex size-12 shrink-0 items-center justify-center rounded-full focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-45"
      >
        <span
          aria-hidden="true"
          className={cn(
            'relative flex h-6 w-11 items-center rounded-full border-2 transition-colors',
            checked ? 'border-ink bg-cobalt' : 'border-line bg-canvas',
          )}
        >
          <span
            className={cn(
              'border-ink bg-surface block size-4 rounded-full border-2 transition-transform',
              checked ? 'translate-x-[20px]' : 'translate-x-[2px]',
            )}
          />
        </span>
      </button>
    </div>
  )
}

function subscriptionToInput(subscription: AlertSubscription): AlertInput {
  const input: AlertInput = {
    kind: subscription.kind,
    target: subscription.target,
    label: subscription.label,
    mode: subscription.mode,
  }
  if (subscription.threshold !== undefined) input.threshold = subscription.threshold
  if (subscription.currency !== undefined) input.currency = subscription.currency
  return input
}

function SubscriptionLabel({
  subscription,
  locale,
}: {
  subscription: AlertSubscription
  locale: Locale
}) {
  const className =
    'text-ink hover:text-cobalt block min-w-0 truncate text-sm font-extrabold transition-colors'
  if (subscription.kind === 'ad') {
    const adId = Number(subscription.target)
    if (Number.isInteger(adId) && adId > 0) {
      return (
        <Link to="/$locale/ad/$adId" params={{ locale, adId: String(adId) }} className={className}>
          {subscription.label}
        </Link>
      )
    }
  } else {
    return (
      <Link
        to="/$locale/search"
        params={{ locale }}
        search={parseSavedSearchQuery(subscription.target)}
        className={className}
      >
        {subscription.label}
      </Link>
    )
  }
  return <span className={className}>{subscription.label}</span>
}

function EventRow({
  event,
  locale,
  markingRead,
  disabled = false,
  onMarkRead,
}: {
  event: AlertEvent
  locale: Locale
  markingRead: boolean
  disabled?: boolean
  onMarkRead: (id: string) => void
}) {
  const mk = locale === 'mk'
  const TypeIcon = ALERT_TYPE_ICONS[event.type]
  const image = safeThumbnail(event.payload.imageUrl)
  const amountText = formatAlertAmount(event.payload.amount, event.payload.currency, locale)
  const previousText = formatAlertAmount(event.payload.previous, event.payload.currency, locale)
  const timeText = formatEventTime(event.createdAt, locale)
  const title = event.payload.title || (mk ? 'Оглас' : 'Listing')

  return (
    <li
      className={cn(
        'rounded-card border-line bg-surface shadow-card flex items-start gap-3 border p-3.5 transition-colors',
        !event.read && 'border-cobalt/35 bg-skyblock/25',
      )}
    >
      <span className="border-line bg-canvas grid size-12 shrink-0 place-items-center overflow-hidden rounded-xl border">
        {image ? (
          <AdThumbnail image={image} locale={locale} className="size-full" />
        ) : (
          <Bell aria-hidden="true" className="text-cobalt size-4" />
        )}
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="border-ink/15 bg-surface text-ink inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-extrabold">
            <TypeIcon aria-hidden="true" className="size-3.5 shrink-0" />
            {alertTypeLabel(event.type, locale)}
          </span>
          {!event.read && (
            <span className="border-ink bg-butter text-ink rounded-full border px-2 py-0.5 text-[10px] font-extrabold tracking-[0.06em] uppercase">
              {mk ? 'Непрочитано' : 'Unread'}
            </span>
          )}
          {timeText && (
            <time
              dateTime={new Date(event.createdAt).toISOString()}
              className="text-muted text-[11px] font-semibold"
            >
              {timeText}
            </time>
          )}
        </div>
        <Link
          to="/$locale/ad/$adId"
          params={{ locale, adId: String(event.adId) }}
          onClick={() => {
            if (!event.read) onMarkRead(event.id)
          }}
          className="text-ink hover:text-cobalt mt-1.5 block text-sm leading-snug font-extrabold tracking-[-0.01em] transition-colors"
        >
          {title}
        </Link>
        {(amountText || previousText) && (
          <p className="mt-1 flex flex-wrap items-center gap-1.5 text-xs font-bold">
            {previousText && previousText !== amountText && (
              <>
                <span className="text-muted tabular-nums line-through">{previousText}</span>
                <ArrowRight aria-hidden="true" className="text-muted size-3.5 shrink-0" />
              </>
            )}
            {amountText && <span className="text-ink tabular-nums">{amountText}</span>}
          </p>
        )}
        {markingRead ? (
          <output className="border-line bg-surface text-muted mt-2 inline-flex h-9 items-center gap-1.5 rounded-full border px-3 text-[11px] font-extrabold">
            <RefreshCw aria-hidden="true" className="size-3.5 shrink-0 animate-spin" />
            {mk ? 'Се означува…' : 'Marking…'}
          </output>
        ) : !event.read ? (
          <button
            type="button"
            onClick={() => {
              onMarkRead(event.id)
            }}
            disabled={disabled}
            className="border-line bg-surface text-ink hover:border-ink hover:bg-canvas mt-2 inline-flex h-10 items-center gap-1.5 rounded-full border px-3 text-[11px] font-extrabold transition-colors focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-55"
          >
            <Check aria-hidden="true" className="size-3.5 shrink-0" />
            {mk ? 'Означи како прочитано' : 'Mark as read'}
          </button>
        ) : null}
      </div>
    </li>
  )
}

export function AccountNotificationsPanel({ locale }: { locale: Locale }) {
  const mk = locale === 'mk'
  const query = useNotificationsQuery(true)
  const removeAlert = useRemoveAlertMutation()
  const subscribeAlert = useSubscribeAlertMutation()
  const updatePreferences = useUpdateAlertPreferencesMutation()
  const markRead = useMarkAlertsReadMutation()
  const [actionError, setActionError] = useState('')
  const [notice, setNotice] = useState('')
  const [preferenceError, setPreferenceError] = useState('')
  const [preferenceNotice, setPreferenceNotice] = useState('')
  const [reenablingId, setReenablingId] = useState<string | null>(null)
  const [pendingPreference, setPendingPreference] = useState<PreferenceKey | null>(null)

  if (query.isPending) {
    return (
      <AccountPanelLoading label={mk ? 'Се вчитуваат известувањата…' : 'Loading notifications…'} />
    )
  }

  if (query.isError || !query.data) {
    return (
      <AccountPanelError
        message={
          mk
            ? 'Известувањата не може да се вчитаат. Провери ја врската и пробај повторно.'
            : 'Notifications could not be loaded. Check your connection and try again.'
        }
        retryLabel={mk ? 'Пробај повторно' : 'Try again'}
        onRetry={() => {
          void query.refetch()
        }}
        retrying={query.isFetching}
      />
    )
  }

  const state = query.data
  const events = [...state.events].toSorted((a, b) => b.createdAt - a.createdAt)
  const unread = events.filter((event) => !event.read).length
  const subscriptions = state.subscriptions
  const pendingReadId =
    markRead.isPending && markRead.variables?.id !== undefined ? markRead.variables.id : null
  const markingAll = markRead.isPending && markRead.variables?.id === undefined
  const removingId = removeAlert.isPending ? removeAlert.variables : null

  async function savePreferences(key: PreferenceKey, next: AlertPreferences) {
    if (updatePreferences.isPending) return
    setActionError('')
    setNotice('')
    setPreferenceError('')
    setPreferenceNotice('')
    setPendingPreference(key)
    try {
      await updatePreferences.mutateAsync({ preferences: next, locale })
      setPreferenceNotice(
        mk ? 'Поставките за известувања се зачувани.' : 'Notification preferences saved.',
      )
    } catch (cause) {
      setPreferenceError(alertErrorMessage(cause, locale))
    } finally {
      setPendingPreference(null)
    }
  }

  async function handleMarkRead(id?: string) {
    if (markRead.isPending) return
    setActionError('')
    setNotice('')
    try {
      await markRead.mutateAsync(id === undefined ? {} : { id })
      setNotice(
        id === undefined
          ? mk
            ? 'Сите известувања се означени како прочитани.'
            : 'All notifications marked as read.'
          : mk
            ? 'Известувањето е означено како прочитано.'
            : 'Notification marked as read.',
      )
    } catch (cause) {
      setActionError(alertErrorMessage(cause, locale))
    }
  }

  async function handleRemoveSubscription(id: string, label: string) {
    if (removeAlert.isPending) return
    setActionError('')
    setNotice('')
    try {
      await removeAlert.mutateAsync(id)
      setNotice(mk ? `Известувањата се исклучени: ${label}` : `Alerts turned off: ${label}`)
    } catch (cause) {
      setActionError(alertErrorMessage(cause, locale))
    }
  }

  async function handleReenableEmail(subscription: AlertSubscription) {
    if (subscribeAlert.isPending) return
    setActionError('')
    setNotice('')
    setReenablingId(subscription.id)
    try {
      await subscribeAlert.mutateAsync({ input: subscriptionToInput(subscription), locale })
      setNotice(
        mk
          ? `Е-поштата е повторно вклучена: ${subscription.label}`
          : `Email turned back on: ${subscription.label}`,
      )
    } catch (cause) {
      setActionError(alertErrorMessage(cause, locale))
    } finally {
      setReenablingId(null)
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <div>
        <h2 className="font-display flex items-center gap-2 text-xl font-extrabold tracking-[-0.03em] sm:text-2xl">
          <BellRing aria-hidden="true" className="text-cobalt size-5 shrink-0" />
          {mk ? 'Известувања' : 'Notifications'}
        </h2>
        <p className="text-muted mt-0.5 max-w-[65ch] text-xs leading-relaxed font-semibold">
          {mk
            ? 'Известувања за цени на огласи и нови резултати за зачувани пребарувања. Известувањата се опционални и само за оваа сметка.'
            : 'Alerts for listing prices and new matches in saved searches. Alerts are opt-in and belong to this account only.'}
        </p>
      </div>

      {actionError && <FormBanner tone="error">{actionError}</FormBanner>}
      {notice && <FormBanner tone="success">{notice}</FormBanner>}

      <section aria-label={mk ? 'Известувања' : 'Notifications'} className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="flex items-center gap-2 text-sm font-extrabold tracking-[-0.01em]">
            <Inbox aria-hidden="true" className="text-cobalt size-4 shrink-0" />
            {mk
              ? `Последни известувања (${events.length})`
              : `Recent notifications (${events.length})`}
            {unread > 0 && (
              <span className="border-ink bg-butter text-ink rounded-full border px-2 py-0.5 text-[11px] font-extrabold tabular-nums">
                {mk ? `${unread} непрочитани` : `${unread} unread`}
              </span>
            )}
          </h3>
          <button
            type="button"
            onClick={() => {
              void handleMarkRead()
            }}
            disabled={unread === 0 || markRead.isPending}
            aria-busy={markingAll || undefined}
            className={cn(accountSecondaryButtonClass, 'h-10 px-3.5 text-xs')}
          >
            <RefreshCw
              aria-hidden="true"
              className={cn('size-3.5 shrink-0', markingAll ? 'animate-spin' : 'hidden')}
            />
            <CheckCheck
              aria-hidden="true"
              className={cn('size-3.5 shrink-0', markingAll && 'hidden')}
            />
            {mk ? 'Означи сите како прочитани' : 'Mark all as read'}
          </button>
        </div>
        {events.length === 0 ? (
          <AccountPanelEmpty
            compact
            icon={Inbox}
            title={mk ? 'Сè уште нема известувања' : 'No notifications yet'}
            description={
              mk
                ? 'Вклучи известување од страница на оглас или од зачувано пребарување за да добиваш известувања тука.'
                : 'Turn on an alert from a listing page or a saved search to get updates here.'
            }
          />
        ) : (
          <ul className="flex flex-col gap-2.5">
            {events.map((event) => (
              <EventRow
                key={event.id}
                event={event}
                locale={locale}
                markingRead={pendingReadId === event.id}
                disabled={markRead.isPending}
                onMarkRead={(id) => {
                  void handleMarkRead(id)
                }}
              />
            ))}
          </ul>
        )}
      </section>

      <section
        aria-label={mk ? 'Активни известувања' : 'Active alerts'}
        className="flex flex-col gap-3"
      >
        <h3 className="flex items-center gap-2 text-sm font-extrabold tracking-[-0.01em]">
          <BellRing aria-hidden="true" className="text-cobalt size-4 shrink-0" />
          {mk ? 'Активни известувања' : 'Active alerts'} ({subscriptions.length})
        </h3>
        {subscriptions.length === 0 ? (
          <AccountPanelEmpty
            compact
            icon={BellRing}
            title={mk ? 'Нема активни известувања' : 'No active alerts'}
            description={
              mk
                ? 'Отвори оглас или зачувано пребарување и вклучи известување кога сакаш да следиш промени.'
                : 'Open a listing or a saved search and turn on alerts when you want to follow changes.'
            }
          />
        ) : (
          <ul className="flex flex-col gap-2">
            {subscriptions.map((subscription) => (
              <li
                key={subscription.id}
                className="rounded-card border-line bg-surface flex items-center justify-between gap-3 border px-3.5 py-2.5"
              >
                <div className="min-w-0">
                  <SubscriptionLabel subscription={subscription} locale={locale} />
                  <p className="text-muted mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-semibold">
                    <span className="text-ink/75 inline-flex items-center gap-1">
                      {subscription.kind === 'ad' ? (
                        <Bell aria-hidden="true" className="size-3 shrink-0" />
                      ) : (
                        <Inbox aria-hidden="true" className="size-3 shrink-0" />
                      )}
                      {subscription.kind === 'ad'
                        ? mk
                          ? 'Оглас'
                          : 'Listing'
                        : mk
                          ? 'Зачувано пребарување'
                          : 'Saved search'}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {alertModeLabel(subscription.mode, locale)}
                      {subscription.mode === 'target' && subscription.threshold != null
                        ? ` (${formatAlertAmount(subscription.threshold, subscription.currency, locale)})`
                        : ''}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span
                      className={cn(
                        'inline-flex items-center gap-1',
                        !subscription.emailEnabled && 'text-danger',
                      )}
                    >
                      {subscription.emailEnabled ? (
                        <Mail aria-hidden="true" className="size-3 shrink-0" />
                      ) : (
                        <BellOff aria-hidden="true" className="size-3 shrink-0" />
                      )}
                      {subscription.emailEnabled
                        ? mk
                          ? 'По е-пошта'
                          : 'Email on'
                        : mk
                          ? 'Е-поштата е исклучена'
                          : 'Email off'}
                    </span>
                  </p>
                </div>
                <div className="flex shrink-0 flex-wrap items-center justify-end gap-1.5">
                  {!subscription.emailEnabled &&
                    state.emailAvailable &&
                    state.preferences.emailEnabled && (
                      <button
                        type="button"
                        onClick={() => {
                          void handleReenableEmail(subscription)
                        }}
                        disabled={subscribeAlert.isPending}
                        aria-label={`${mk ? 'Вклучи е-пошта за известување' : 'Turn email back on for alert'}: ${subscription.label}`}
                        title={
                          mk
                            ? 'Вклучи е-пошта за ова известување'
                            : 'Turn email back on for this alert'
                        }
                        className="border-line bg-surface text-ink hover:border-ink hover:bg-butter/50 inline-flex h-10 items-center gap-1.5 rounded-full border px-3 text-[11px] font-extrabold transition-colors focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-55"
                      >
                        {reenablingId === subscription.id ? (
                          <RefreshCw
                            aria-hidden="true"
                            className="size-3.5 shrink-0 animate-spin"
                          />
                        ) : (
                          <Mail aria-hidden="true" className="size-3.5 shrink-0" />
                        )}
                        {mk ? 'Вклучи е-пошта' : 'Turn email on'}
                      </button>
                    )}
                  <button
                    type="button"
                    onClick={() => {
                      void handleRemoveSubscription(subscription.id, subscription.label)
                    }}
                    disabled={removeAlert.isPending}
                    aria-busy={removingId === subscription.id || undefined}
                    aria-label={`${mk ? 'Исклучи известување' : 'Turn off alert'}: ${subscription.label}`}
                    title={mk ? 'Исклучи известување' : 'Turn off alert'}
                    className="border-ink/15 bg-surface text-ink hover:border-danger hover:bg-peachblock/50 inline-flex size-11 shrink-0 items-center justify-center rounded-full border transition-colors focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-55"
                  >
                    {removingId === subscription.id ? (
                      <RefreshCw aria-hidden="true" className="size-4 shrink-0 animate-spin" />
                    ) : (
                      <BellOff aria-hidden="true" className="size-4" />
                    )}
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section
        aria-labelledby="notification-preferences-heading"
        className="rounded-card border-line bg-surface shadow-card border p-4 sm:p-5"
      >
        <h3
          id="notification-preferences-heading"
          className="flex items-center gap-2 text-sm font-extrabold tracking-[-0.01em]"
        >
          <Settings2 aria-hidden="true" className="text-cobalt size-4 shrink-0" />
          {mk ? 'Поставки за достава' : 'Delivery preferences'}
        </h3>
        <p className="text-muted mt-1 max-w-[65ch] text-xs leading-relaxed font-semibold">
          {mk
            ? 'Стандардно добиваш еден дневен преглед во 09:00 по скопско време (Europe/Skopje). Веднаш известување е опционално за промени на цена.'
            : 'By default you get one daily digest at 09:00 Skopje time (Europe/Skopje). Immediate alerts are optional for price changes.'}
        </p>
        {preferenceError && (
          <FormBanner tone="error" className="mt-3">
            {preferenceError}
          </FormBanner>
        )}
        {preferenceNotice && (
          <FormBanner tone="success" className="mt-3">
            {preferenceNotice}
          </FormBanner>
        )}
        <div className="mt-3 grid gap-2 sm:grid-cols-3">
          <PreferenceRow
            label={mk ? 'Известувања по е-пошта' : 'Email alerts'}
            description={
              state.emailAvailable
                ? mk
                  ? 'Дневниот преглед или веднаш известување на е-поштата на сметката.'
                  : 'Digest or immediate alerts to the email on your account.'
                : mk
                  ? 'Е-поштата не е достапна за оваа сметка. Известувањата остануваат во апликацијата.'
                  : 'Email is not available for this account. Alerts stay in the app.'
            }
            checked={state.preferences.emailEnabled && state.emailAvailable}
            disabled={
              !state.emailAvailable ||
              (updatePreferences.isPending && pendingPreference !== 'emailEnabled')
            }
            pending={pendingPreference === 'emailEnabled'}
            onChange={() => {
              void savePreferences('emailEnabled', {
                ...state.preferences,
                emailEnabled: !state.preferences.emailEnabled,
              })
            }}
          />
          <PreferenceRow
            label={mk ? 'Во апликацијата' : 'In-app alerts'}
            description={
              mk
                ? 'Прикажи ги известувањата во центарот за известувања во сметката.'
                : 'Show alerts in the account notification center.'
            }
            checked={state.preferences.inAppEnabled}
            disabled={updatePreferences.isPending && pendingPreference !== 'inAppEnabled'}
            pending={pendingPreference === 'inAppEnabled'}
            onChange={() => {
              void savePreferences('inAppEnabled', {
                ...state.preferences,
                inAppEnabled: !state.preferences.inAppEnabled,
              })
            }}
          />
          <PreferenceRow
            label={mk ? 'Веднаш известување' : 'Immediate alerts'}
            description={
              mk
                ? 'Испрати промена на цена веднаш штом ќе се случи, наместо во дневниот преглед.'
                : 'Send price changes as soon as they happen instead of waiting for the daily digest.'
            }
            checked={state.preferences.immediate}
            disabled={updatePreferences.isPending && pendingPreference !== 'immediate'}
            pending={pendingPreference === 'immediate'}
            onChange={() => {
              void savePreferences('immediate', {
                ...state.preferences,
                immediate: !state.preferences.immediate,
              })
            }}
          />
        </div>
      </section>
    </div>
  )
}
