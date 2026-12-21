import { Link, useRouterState } from '@tanstack/react-router'
import { Bell, Megaphone, Menu, UserRound, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import { BrandMark } from '#/components/BrandMark'
import { MobileTabBar, MobileTabLinks, shouldShowMobileTabBar } from '#/components/MobileTabBar'
import { PreferencesMenu, PreferencesPanel, UtilityLinks } from '#/components/PreferencesMenu'
import { usePwaInstallOffer } from '#/components/PwaInstallMenu'
import {
  useAccountSession,
  useIsClient,
  useNotificationsQuery,
} from '#/features/account/use-account'
import { cn } from '#/lib/cn'
import type { Locale } from '#/lib/domain'
import { t } from '#/lib/i18n'

type DesktopRoute = '/$locale/search' | '/$locale/saved'

interface DesktopNavItem {
  to: DesktopRoute
  label: (locale: Locale) => string
}

const DESKTOP_NAV: readonly DesktopNavItem[] = [
  { to: '/$locale/search', label: (locale) => t(locale, 'nav.search') },
  { to: '/$locale/saved', label: (locale) => t(locale, 'nav.saved') },
]

const HEADER_COPY: Record<
  Locale,
  { mainNav: string; utilitiesNav: string; openMenu: string; closeMenu: string }
> = {
  mk: {
    mainNav: 'Главна навигација',
    utilitiesNav: 'Алатки',
    openMenu: 'Мени',
    closeMenu: 'Затвори мени',
  },
  en: {
    mainNav: 'Main navigation',
    utilitiesNav: 'Utilities',
    openMenu: 'Menu',
    closeMenu: 'Close menu',
  },
}

function isNavActive(pathname: string, href: string, exact = false): boolean {
  if (exact) return pathname === href || pathname === `${href}/`
  return pathname === href || pathname.startsWith(`${href}/`)
}

function navHref(locale: Locale, to: DesktopRoute): string {
  return `/${locale}${to.slice('/$locale'.length)}`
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
  const installOffer = usePwaInstallOffer()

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
    <>
      <header className="border-line bg-surface/95 sticky top-0 z-[41] border-b backdrop-blur-md">
        <div className="mx-auto flex h-16 w-full max-w-[1320px] items-center justify-between gap-2 px-4 sm:gap-4 sm:px-6 lg:px-8">
          <div className="flex min-w-0 items-center gap-3 lg:gap-5">
            <BrandMark locale={locale} />
            <nav aria-label={copy.mainNav} className="hidden items-center gap-0.5 lg:flex">
              {DESKTOP_NAV.map((item) => {
                const active = isNavActive(pathname, navHref(locale, item.to))
                return (
                  <Link
                    key={item.to}
                    to={item.to}
                    params={{ locale }}
                    aria-current={active ? 'page' : undefined}
                    className={cn(
                      'inline-flex h-9 items-center rounded-lg px-3 text-[13px] font-bold whitespace-nowrap transition-colors xl:text-sm',
                      active
                        ? 'bg-canvas text-ink'
                        : 'text-muted hover:bg-canvas/70 hover:text-ink',
                    )}
                  >
                    {item.label(locale)}
                  </Link>
                )
              })}
            </nav>
          </div>

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            {accountUser && (
              <Link
                to="/$locale/account"
                params={{ locale }}
                search={{ tab: 'notifications' }}
                aria-label={notificationsLabel}
                title={locale === 'mk' ? 'Известувања' : 'Notifications'}
                className="border-line bg-surface text-ink hover:border-ink relative grid size-11 place-items-center rounded-full border transition-colors"
              >
                <Bell aria-hidden="true" className="size-[18px]" />
                {unreadNotifications > 0 && (
                  <span
                    aria-hidden="true"
                    className="border-surface bg-signal text-surface absolute -top-1 -right-1 grid h-5 min-w-5 place-items-center rounded-full border px-1 text-[10px] font-extrabold tabular-nums"
                  >
                    {unreadNotifications > 99 ? '99+' : unreadNotifications}
                  </span>
                )}
              </Link>
            )}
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
            <Link
              to="/$locale/post"
              params={{ locale }}
              className="bg-cobalt text-surface hover:bg-cobalt-deep shadow-card hidden h-10 items-center gap-1.5 rounded-full px-4 text-[13px] font-extrabold whitespace-nowrap transition-colors lg:inline-flex xl:px-5 xl:text-sm"
            >
              <Megaphone aria-hidden="true" className="size-4 shrink-0" />
              {t(locale, 'nav.post')}
            </Link>
            <PreferencesMenu
              locale={locale}
              pathname={pathname}
              searchStr={searchStr}
              install={installOffer}
              className="hidden lg:block"
            />
            <button
              ref={menuButtonRef}
              type="button"
              aria-expanded={menuOpen}
              aria-controls="site-menu-panel"
              aria-label={menuOpen ? copy.closeMenu : copy.openMenu}
              onClick={() => setOpenPathname((current) => (current === pathname ? null : pathname))}
              className="border-line bg-surface text-ink hover:border-ink grid size-11 place-items-center rounded-full border transition-colors lg:hidden"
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
            <nav aria-label={copy.utilitiesNav}>
              {!shouldShowMobileTabBar(pathname) && (
                <MobileTabLinks locale={locale} pathname={pathname} onNavigate={closeMenu} />
              )}
              <UtilityLinks
                locale={locale}
                pathname={pathname}
                onNavigate={closeMenu}
                className="grid grid-cols-2 gap-1.5"
              />
            </nav>
            <div className="border-line mt-3 border-t pt-3">
              <PreferencesPanel
                locale={locale}
                pathname={pathname}
                searchStr={searchStr}
                install={installOffer}
              />
            </div>
          </div>
        </div>
      </header>
      <MobileTabBar locale={locale} pathname={pathname} />
    </>
  )
}
