import { Link, useRouterState } from '@tanstack/react-router'
import {
  Bell,
  Bookmark,
  Bot,
  ChevronRight,
  GitCompareArrows,
  House,
  Megaphone,
  Menu,
  Search,
  UserRound,
  X,
  type LucideIcon,
} from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import { BrandMark } from '#/components/BrandMark'
import { PreferencesMenu, PreferencesPanel } from '#/components/PreferencesMenu'
import {
  useAccountSession,
  useIsClient,
  useNotificationsQuery,
} from '#/features/account/use-account'
import { cn } from '#/lib/cn'
import type { Locale } from '#/lib/domain'
import { t } from '#/lib/i18n'
import { KEYWORD_FOCUS_HASH, requestKeywordFocus } from '#/lib/search-focus'

type ShellRoute =
  | '/$locale'
  | '/$locale/search'
  | '/$locale/saved'
  | '/$locale/compare'
  | '/$locale/agent'
  | '/$locale/account'

interface NavItem {
  to: ShellRoute
  label: (locale: Locale) => string
  icon: LucideIcon
  exact?: boolean
}

const NAV_ITEMS: readonly NavItem[] = [
  { to: '/$locale', label: (locale) => t(locale, 'nav.home'), icon: House, exact: true },
  { to: '/$locale/search', label: (locale) => t(locale, 'nav.search'), icon: Search },
  { to: '/$locale/saved', label: (locale) => t(locale, 'nav.saved'), icon: Bookmark },
  {
    to: '/$locale/compare',
    label: (locale) => (locale === 'mk' ? 'Спореди' : 'Compare'),
    icon: GitCompareArrows,
  },
  { to: '/$locale/agent', label: (locale) => t(locale, 'nav.agent'), icon: Bot },
  { to: '/$locale/account', label: (locale) => t(locale, 'nav.account'), icon: UserRound },
]

/** Desktop primary navigation keeps account as a right-side utility action. */
const PRIMARY_NAV = NAV_ITEMS.filter((item) => item.to !== '/$locale/account')

const HEADER_COPY: Record<
  Locale,
  { mainNav: string; mobileNav: string; openMenu: string; closeMenu: string }
> = {
  mk: {
    mainNav: 'Главна навигација',
    mobileNav: 'Мобилна навигација',
    openMenu: 'Мени',
    closeMenu: 'Затвори мени',
  },
  en: {
    mainNav: 'Main navigation',
    mobileNav: 'Mobile navigation',
    openMenu: 'Menu',
    closeMenu: 'Close menu',
  },
}

function isNavActive(pathname: string, href: string, exact = false): boolean {
  if (exact) return pathname === href || pathname === `${href}/`
  return pathname === href || pathname.startsWith(`${href}/`)
}

function navHref(locale: Locale, to: ShellRoute): string {
  return `/${locale}${to === '/$locale' ? '' : to.slice('/$locale'.length)}`
}

export function SiteHeader({ locale }: { locale: Locale }) {
  const pathname = useRouterState({ select: (state) => state.location.pathname })
  const searchStr = useRouterState({ select: (state) => state.location.searchStr })
  const [openPathname, setOpenPathname] = useState<string | null>(null)
  const menuButtonRef = useRef<HTMLButtonElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const copy = HEADER_COPY[locale]
  const isClient = useIsClient()
  const session = useAccountSession()
  const accountUser = isClient && session.data?.authenticated ? session.data.user : null
  const accountLabel = t(locale, 'nav.account')
  const notifications = useNotificationsQuery(Boolean(accountUser))
  const unreadNotifications = notifications.data?.events.filter((event) => !event.read).length ?? 0
  const notificationsLabel =
    locale === 'mk'
      ? unreadNotifications > 0
        ? `Известувања, ${unreadNotifications} непрочитани`
        : 'Известувања'
      : unreadNotifications > 0
        ? `Notifications, ${unreadNotifications} unread`
        : 'Notifications'

  // The menu is tied to the pathname it was opened on, so any navigation closes it.
  if (openPathname !== null && openPathname !== pathname) {
    setOpenPathname(null)
  }
  const menuOpen = openPathname === pathname

  useEffect(() => {
    if (!menuOpen) return undefined
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      setOpenPathname(null)
      menuButtonRef.current?.focus()
    }
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target
      if (!(target instanceof Node)) return
      if (panelRef.current?.contains(target) || menuButtonRef.current?.contains(target)) return
      setOpenPathname(null)
    }
    document.addEventListener('keydown', handleKeyDown)
    document.addEventListener('pointerdown', handlePointerDown)
    return () => {
      document.removeEventListener('keydown', handleKeyDown)
      document.removeEventListener('pointerdown', handlePointerDown)
    }
  }, [menuOpen])

  const closeMenu = () => setOpenPathname(null)

  return (
    <header className="border-line bg-surface/95 sticky top-0 z-40 border-b backdrop-blur-md">
      <div className="mx-auto flex h-16 w-full max-w-[1320px] items-center justify-between gap-2 px-4 sm:gap-4 sm:px-6 lg:px-8">
        <div className="flex min-w-0 items-center gap-3 lg:gap-5">
          <BrandMark locale={locale} />
          <nav aria-label={copy.mainNav} className="hidden items-center gap-0.5 lg:flex">
            {PRIMARY_NAV.map((item) => {
              const active = isNavActive(pathname, navHref(locale, item.to), item.exact)
              return (
                <Link
                  key={item.to}
                  to={item.to}
                  params={{ locale }}
                  aria-current={active ? 'page' : undefined}
                  className={cn(
                    'inline-flex h-9 items-center rounded-lg px-2.5 text-[13px] font-bold whitespace-nowrap transition-colors xl:px-3.5 xl:text-sm',
                    active ? 'bg-canvas text-ink' : 'text-muted hover:bg-canvas/70 hover:text-ink',
                  )}
                >
                  {item.label(locale)}
                </Link>
              )
            })}
          </nav>
        </div>

        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          <Link
            to="/$locale/search"
            params={{ locale }}
            hash={KEYWORD_FOCUS_HASH}
            onClick={(event) => {
              // Already on search: the link would be a no-op, so open the keyword field in place.
              if (pathname !== navHref(locale, '/$locale/search')) return
              event.preventDefault()
              requestKeywordFocus()
            }}
            aria-label={t(locale, 'home.searchButton')}
            className="border-line bg-surface text-ink hover:border-ink grid size-10 place-items-center rounded-full border transition-colors lg:hidden"
          >
            <Search aria-hidden="true" className="size-[18px]" />
          </Link>
          {accountUser && (
            <Link
              to="/$locale/account"
              params={{ locale }}
              search={{ tab: 'notifications' }}
              aria-label={notificationsLabel}
              title={locale === 'mk' ? 'Известувања' : 'Notifications'}
              className="border-line bg-surface text-ink hover:border-ink relative grid size-10 place-items-center rounded-full border transition-colors"
            >
              <Bell aria-hidden="true" className="size-[18px]" />
              {unreadNotifications > 0 && (
                <span
                  aria-hidden="true"
                  className="border-ink bg-coral text-ink absolute -top-1 -right-1 grid h-5 min-w-5 place-items-center rounded-full border px-1 text-[10px] font-extrabold tabular-nums"
                >
                  {unreadNotifications > 99 ? '99+' : unreadNotifications}
                </span>
              )}
            </Link>
          )}
          <PreferencesMenu
            locale={locale}
            pathname={pathname}
            searchStr={searchStr}
            className="hidden lg:block"
          />
          <Link
            to="/$locale/post"
            params={{ locale }}
            className="border-ink bg-butter text-ink shadow-tag hover:bg-butter/85 hidden h-10 items-center gap-1.5 rounded-full border-2 px-3.5 text-[13px] font-extrabold whitespace-nowrap transition-colors lg:inline-flex xl:px-4 xl:text-sm"
          >
            <Megaphone aria-hidden="true" className="size-4 shrink-0" />
            {t(locale, 'nav.post')}
          </Link>
          <Link
            to="/$locale/account"
            params={{ locale }}
            aria-label={accountLabel}
            title={accountUser ? accountUser.name : accountLabel}
            className="border-line bg-surface text-ink hover:border-ink hidden h-10 items-center gap-2 rounded-full border px-1.5 text-[13px] font-bold transition-colors lg:inline-flex"
          >
            {accountUser ? (
              <span
                aria-hidden="true"
                className="bg-cobalt text-surface grid size-7 place-items-center rounded-full text-[11px] font-extrabold"
              >
                {(accountUser.name.trim().charAt(0) || '?').toUpperCase()}
              </span>
            ) : (
              <span aria-hidden="true" className="grid size-7 place-items-center rounded-full">
                <UserRound className="size-4" />
              </span>
            )}
            <span className="hidden max-w-24 truncate pr-2 xl:inline">
              {accountUser ? accountUser.name : accountLabel}
            </span>
          </Link>
          <button
            ref={menuButtonRef}
            type="button"
            aria-expanded={menuOpen}
            aria-controls="site-menu-panel"
            aria-label={menuOpen ? copy.closeMenu : copy.openMenu}
            onClick={() => setOpenPathname((current) => (current === pathname ? null : pathname))}
            className="border-line bg-surface text-ink hover:border-ink grid size-10 place-items-center rounded-full border transition-colors lg:hidden"
          >
            {menuOpen ? (
              <X aria-hidden="true" className="size-[18px]" />
            ) : (
              <Menu aria-hidden="true" className="size-[18px]" />
            )}
          </button>
        </div>
      </div>

      <div
        id="site-menu-panel"
        ref={panelRef}
        hidden={!menuOpen}
        className="border-line bg-surface shadow-lift absolute inset-x-0 top-full max-h-[calc(100dvh-64px)] overflow-y-auto border-b lg:hidden"
      >
        <div className="mx-auto w-full max-w-[1320px] px-4 py-3 sm:px-6">
          <nav aria-label={copy.mobileNav}>
            <ul className="grid gap-1.5 sm:grid-cols-2">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon
                const active = isNavActive(pathname, navHref(locale, item.to), item.exact)
                return (
                  <li key={item.to}>
                    <Link
                      to={item.to}
                      params={{ locale }}
                      aria-current={active ? 'page' : undefined}
                      onClick={closeMenu}
                      className={cn(
                        'flex h-12 items-center gap-3 rounded-xl px-3 text-sm font-bold transition-colors',
                        active
                          ? 'bg-canvas text-ink'
                          : 'text-ink/80 hover:bg-canvas hover:text-ink',
                      )}
                    >
                      <span
                        aria-hidden="true"
                        className={cn(
                          'grid size-8 shrink-0 place-items-center rounded-lg border transition-colors',
                          active
                            ? 'border-ink bg-butter text-ink'
                            : 'border-line bg-canvas text-ink/80',
                        )}
                      >
                        <Icon aria-hidden="true" className="size-4" />
                      </span>
                      <span className="min-w-0 flex-1 truncate">{item.label(locale)}</span>
                      <ChevronRight
                        aria-hidden="true"
                        className={cn('size-4 shrink-0', active ? 'text-ink' : 'text-muted')}
                      />
                    </Link>
                  </li>
                )
              })}
            </ul>
          </nav>
          <Link
            to="/$locale/post"
            params={{ locale }}
            onClick={closeMenu}
            className="border-ink bg-butter text-ink shadow-tag hover:bg-butter/85 mt-2 inline-flex h-12 w-full items-center justify-center gap-2 rounded-full border-2 px-5 text-sm font-extrabold transition-colors"
          >
            <Megaphone aria-hidden="true" className="size-4 shrink-0" />
            {t(locale, 'nav.post')}
          </Link>
          {accountUser && (
            <Link
              to="/$locale/account"
              params={{ locale }}
              onClick={closeMenu}
              className="border-line bg-surface text-ink hover:border-ink mt-2 flex h-12 w-full items-center gap-2.5 rounded-xl border px-3.5 text-sm font-extrabold transition-colors"
            >
              <span
                aria-hidden="true"
                className="bg-cobalt text-surface grid size-8 shrink-0 place-items-center rounded-full text-xs font-extrabold"
              >
                {(accountUser.name.trim().charAt(0) || '?').toUpperCase()}
              </span>
              <span className="min-w-0 flex-1 truncate text-left">
                {accountUser.name}
                <span className="text-muted block truncate text-[11px] font-semibold">
                  {accountUser.email}
                </span>
              </span>
            </Link>
          )}
          <div className="border-line bg-canvas/50 mt-2 rounded-xl border p-3">
            <PreferencesPanel locale={locale} pathname={pathname} searchStr={searchStr} />
          </div>
        </div>
      </div>
    </header>
  )
}
