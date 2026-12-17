import { Link, useBlocker } from '@tanstack/react-router'
import {
  BadgeCheck,
  Bell,
  BookmarkCheck,
  Inbox,
  LogOut,
  Mail,
  Megaphone,
  Plus,
  UserRound,
} from 'lucide-react'
import { useCallback, useState } from 'react'

import type { AccountUser } from '#/lib/account'
import { cn } from '#/lib/cn'
import type { Locale, Taxonomy } from '#/lib/domain'
import { t } from '#/lib/i18n'
import { useLocalStore } from '#/lib/use-local-store'

import { AccountNotificationsPanel } from './AccountNotificationsPanel'
import {
  AccountAvatar,
  AccountSkeleton,
  FormBanner,
  accountSecondaryButtonClass,
} from './AccountUi'
import { AuthPanel } from './AuthPanel'
import { confirmDiscardProfileChanges } from './dashboard-guards'
import { MessagesPanel } from './MessagesPanel'
import { MyAdsPanel } from './MyAdsPanel'
import { ProfilePanel } from './ProfilePanel'
import {
  useAccountMessagesQuery,
  useAccountSession,
  useIsClient,
  useLogoutMutation,
  useNotificationsQuery,
} from './use-account'

export type AccountTab = 'ads' | 'messages' | 'notifications' | 'profile'

export function AccountPage({
  locale,
  taxonomy,
  tab,
  returnTo,
  onTabChange,
}: {
  locale: Locale
  taxonomy: Taxonomy
  tab: AccountTab
  returnTo?: string
  onTabChange: (tab: AccountTab) => void
}) {
  const isClient = useIsClient()
  const session = useAccountSession()
  const mk = locale === 'mk'
  const [profileDirty, setProfileDirty] = useState(false)
  const isProfileDirty = tab === 'profile' && profileDirty

  const canLeaveProfile = useCallback(() => {
    if (!isProfileDirty) return true
    return confirmDiscardProfileChanges(locale)
  }, [isProfileDirty, locale])

  const shouldBlockProfileLeave = useCallback(() => {
    if (!isProfileDirty) return false
    return !confirmDiscardProfileChanges(locale)
  }, [isProfileDirty, locale])

  useBlocker({
    shouldBlockFn: shouldBlockProfileLeave,
    enableBeforeUnload: false,
  })

  if (!isClient || session.isPending) {
    return (
      <div className="mx-auto w-full max-w-[1180px] px-4 py-8 sm:px-6 sm:py-12 lg:px-8">
        <AccountSkeleton label={mk ? 'Се вчитува сметката…' : 'Loading your account…'} />
      </div>
    )
  }

  if (session.isError) {
    return (
      <div className="mx-auto w-full max-w-[1180px] px-4 py-8 sm:px-6 sm:py-12 lg:px-8">
        <FormBanner tone="error">
          {mk
            ? 'Не може да се провери состојбата на сметката. Провери ја врската и пробај повторно.'
            : 'Could not check your account status. Check your connection and try again.'}
        </FormBanner>
        <button
          type="button"
          onClick={() => {
            void session.refetch()
          }}
          className={cn(accountSecondaryButtonClass, 'mt-4')}
        >
          {mk ? 'Пробај повторно' : 'Try again'}
        </button>
      </div>
    )
  }

  const user = session.data?.authenticated ? session.data.user : null
  if (!user) {
    return (
      <div className="mx-auto w-full max-w-[1100px] px-4 py-6 sm:px-6 sm:py-10 lg:px-8">
        <AuthPanel locale={locale} taxonomy={taxonomy} returnTo={returnTo} />
      </div>
    )
  }

  return (
    <div className="mx-auto w-full max-w-[1180px] px-4 py-6 sm:px-6 sm:py-10 lg:px-8">
      <DashboardHeader locale={locale} user={user} canLeaveProfile={canLeaveProfile} />
      <DashboardTabs locale={locale} tab={tab} onTabChange={onTabChange} />
      <section key={user.id ?? user.email} className="mt-6" aria-live="polite">
        {tab === 'ads' && <MyAdsPanel locale={locale} />}
        {tab === 'messages' && <MessagesPanel locale={locale} />}
        {tab === 'notifications' && <AccountNotificationsPanel locale={locale} />}
        {tab === 'profile' && (
          <ProfilePanel
            locale={locale}
            taxonomy={taxonomy}
            user={user}
            onDirtyChange={setProfileDirty}
          />
        )}
      </section>
    </div>
  )
}

export function DashboardHeader({
  locale,
  user,
  canLeaveProfile,
}: {
  locale: Locale
  user: AccountUser
  canLeaveProfile?: () => boolean
}) {
  const mk = locale === 'mk'
  const logoutMutation = useLogoutMutation()
  return (
    <header className="flex flex-col gap-4">
      <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
        <div className="flex min-w-0 items-start gap-3.5 sm:gap-4">
          <AccountAvatar
            name={user.name || user.email}
            size="lg"
            className="shadow-tag size-14 text-xl sm:size-16 sm:text-2xl"
          />
          <div className="min-w-0">
            <p className="text-cobalt text-[11px] font-extrabold tracking-[0.14em] uppercase">
              {mk ? 'Мојата сметка' : 'My account'}
            </p>
            <h1 className="font-display mt-1 text-[clamp(1.7rem,4vw,2.8rem)] leading-tight font-extrabold tracking-[-0.045em] break-words">
              {user.name || (mk ? 'Профил' : 'Profile')}
            </h1>
            <div className="text-muted mt-2 flex flex-wrap items-center gap-x-2.5 gap-y-1.5 text-xs font-semibold sm:text-sm">
              <span className="inline-flex max-w-full min-w-0 items-center gap-1.5">
                <Mail aria-hidden="true" className="text-cobalt size-3.5 shrink-0" />
                <span className="truncate">{user.email}</span>
              </span>
              {user.isVerified && (
                <span className="border-success/35 bg-mintblock/60 text-ink inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-extrabold">
                  <BadgeCheck aria-hidden="true" className="text-success size-3.5" />
                  {mk ? 'Верифициран' : 'Verified'}
                </span>
              )}
              {user.isPremium && (
                <span className="border-ink bg-butter inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-extrabold">
                  {mk ? 'Премиум' : 'Premium'}
                </span>
              )}
            </div>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            to="/$locale/post"
            params={{ locale }}
            className="border-ink bg-butter text-ink shadow-tag hover:bg-butter/85 inline-flex h-11 items-center gap-2 rounded-full border-2 px-4 text-sm font-extrabold transition-colors focus-visible:outline-offset-2"
          >
            <Plus aria-hidden="true" className="size-4" />
            {t(locale, 'nav.post')}
          </Link>
          <button
            type="button"
            onClick={() => {
              if (logoutMutation.isPending) return
              if (canLeaveProfile && !canLeaveProfile()) return
              logoutMutation.mutate()
            }}
            disabled={logoutMutation.isPending}
            className={cn(accountSecondaryButtonClass, 'h-11 px-4')}
          >
            <LogOut aria-hidden="true" className="size-4" />
            {logoutMutation.isPending
              ? mk
                ? 'Се одјавува…'
                : 'Signing out…'
              : mk
                ? 'Одјави се'
                : 'Sign out'}
          </button>
        </div>
      </div>
      {logoutMutation.isError && (
        <FormBanner tone="error">
          {mk ? 'Одјавувањето не успеа. Пробај повторно.' : 'Sign out failed. Try again.'}
        </FormBanner>
      )}
    </header>
  )
}

const TABS: ReadonlyArray<{
  id: AccountTab | 'saved'
  labelMk: string
  labelEn: string
  icon: typeof Megaphone
}> = [
  { id: 'ads', labelMk: 'Мои огласи', labelEn: 'My ads', icon: Megaphone },
  { id: 'saved', labelMk: 'Зачувани', labelEn: 'Saved', icon: BookmarkCheck },
  { id: 'messages', labelMk: 'Пораки', labelEn: 'Messages', icon: Inbox },
  { id: 'notifications', labelMk: 'Известувања', labelEn: 'Notifications', icon: Bell },
  { id: 'profile', labelMk: 'Профил', labelEn: 'Profile', icon: UserRound },
]

export function DashboardTabs({
  locale,
  tab,
  onTabChange,
  canLeaveProfile,
}: {
  locale: Locale
  tab: AccountTab
  onTabChange: (tab: AccountTab) => void
  canLeaveProfile?: () => boolean
}) {
  const mk = locale === 'mk'
  const store = useLocalStore()
  const savedCount = Object.keys(store.savedAds).length
  const messages = useAccountMessagesQuery(true)
  const unread = messages.data?.counts.total ?? 0
  const notifications = useNotificationsQuery(true)
  const unreadNotifications = notifications.data?.events.filter((event) => !event.read).length ?? 0
  return (
    <nav
      aria-label={mk ? 'Содржини на сметката' : 'Account sections'}
      className="mt-6 flex flex-wrap items-center gap-2"
    >
      {TABS.map((item) => {
        const Icon = item.icon
        const label = mk ? item.labelMk : item.labelEn
        if (item.id === 'saved') {
          return (
            <Link
              key={item.id}
              to="/$locale/saved"
              params={{ locale }}
              onClick={(event) => {
                if (canLeaveProfile && !canLeaveProfile()) event.preventDefault()
              }}
              className="border-line bg-surface text-ink hover:border-ink hover:bg-butter/40 inline-flex h-11 items-center gap-2 rounded-full border px-4 text-sm font-bold transition-[transform,background-color,border-color,color] focus-visible:outline-offset-2"
            >
              <Icon aria-hidden="true" className="size-4 shrink-0" />
              {label}
              <span className="bg-canvas text-ink/75 grid h-5 min-w-5 place-items-center rounded-full px-1 text-[11px] font-extrabold tabular-nums">
                {savedCount}
              </span>
            </Link>
          )
        }
        const itemId = item.id
        const active = tab === itemId
        const badge =
          itemId === 'messages' ? unread : itemId === 'notifications' ? unreadNotifications : 0
        return (
          <button
            key={itemId}
            type="button"
            onClick={() => {
              if (itemId === tab) return
              if (canLeaveProfile && !canLeaveProfile()) return
              onTabChange(itemId)
            }}
            aria-current={active ? 'page' : undefined}
            className={cn(
              'inline-flex h-11 items-center gap-2 rounded-full border px-4 text-sm font-bold transition-[transform,background-color,border-color,color] focus-visible:outline-offset-2',
              active
                ? 'border-ink bg-ink text-surface shadow-tag -translate-y-0.5'
                : 'border-line bg-surface text-ink hover:border-ink hover:bg-butter/40',
            )}
          >
            <Icon aria-hidden="true" className="size-4 shrink-0" />
            {label}
            {badge > 0 && (
              <span
                aria-label={
                  itemId === 'notifications'
                    ? mk
                      ? `${badge} непрочитани`
                      : `${badge} unread`
                    : itemId === 'messages'
                      ? mk
                        ? `${badge} непрочитани пораки`
                        : `${badge} unread messages`
                      : undefined
                }
                className={cn(
                  'grid h-5 min-w-5 place-items-center rounded-full px-1 text-[11px] font-extrabold tabular-nums',
                  active ? 'bg-butter text-ink' : 'border-ink bg-coral text-ink border',
                )}
              >
                {badge}
              </span>
            )}
          </button>
        )
      })}
    </nav>
  )
}
