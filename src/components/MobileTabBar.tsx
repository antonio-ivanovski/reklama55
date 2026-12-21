import { Link } from '@tanstack/react-router'
import { Bookmark, CirclePlus, House, Search, UserRound, type LucideIcon } from 'lucide-react'

import { cn } from '#/lib/cn'
import type { Locale } from '#/lib/domain'
import { t } from '#/lib/i18n'

type TabRoute =
  | '/$locale'
  | '/$locale/search'
  | '/$locale/post'
  | '/$locale/saved'
  | '/$locale/account'

interface MobileTab {
  to: TabRoute
  label: string
  ariaLabel?: string
  icon: LucideIcon
  exact?: boolean
  primary?: boolean
}

const NAV_LABEL: Record<Locale, string> = {
  mk: 'Мобилна навигација',
  en: 'Mobile navigation',
}

const HIDDEN_SECTIONS = ['/ad', '/post', '/agent'] as const

function isHiddenSection(rest: string): boolean {
  if (rest === '/') return false
  return HIDDEN_SECTIONS.some((section) => rest === section || rest.startsWith(`${section}/`))
}

/** Bottom tabs stay out of ad details, posting, assistant and other fixed-CTA routes. */
export function shouldShowMobileTabBar(pathname: string): boolean {
  const match = /^\/(?:mk|en)(\/.*)?$/.exec(pathname)
  if (!match) return false
  const rest = (match[1] ?? '/').replace(/\/+$/, '') || '/'
  return !isHiddenSection(rest)
}

function isActive(pathname: string, href: string, exact = false): boolean {
  if (exact) return pathname === href || pathname === `${href}/`
  return pathname === href || pathname.startsWith(`${href}/`)
}

function tabHref(locale: Locale, to: TabRoute): string {
  return `/${locale}${to === '/$locale' ? '' : to.slice('/$locale'.length)}`
}

export function MobileTabBar({ locale, pathname }: { locale: Locale; pathname: string }) {
  if (!shouldShowMobileTabBar(pathname)) return null

  return (
    <nav
      aria-label={NAV_LABEL[locale]}
      data-mobile-tabbar
      className="border-line bg-surface/95 fixed inset-x-0 bottom-0 z-40 border-t pr-[env(safe-area-inset-right)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] backdrop-blur-md lg:hidden"
    >
      <MobileTabLinks locale={locale} pathname={pathname} />
    </nav>
  )
}

export function MobileTabLinks({
  locale,
  pathname,
  onNavigate,
}: {
  locale: Locale
  pathname: string
  onNavigate?: () => void
}) {
  const tabs: readonly MobileTab[] = [
    { to: '/$locale', label: t(locale, 'nav.home'), icon: House, exact: true },
    { to: '/$locale/search', label: t(locale, 'nav.search'), icon: Search },
    {
      to: '/$locale/post',
      label: locale === 'mk' ? 'Објави' : 'Post',
      ariaLabel: t(locale, 'nav.post'),
      icon: CirclePlus,
      primary: true,
    },
    { to: '/$locale/saved', label: t(locale, 'nav.saved'), icon: Bookmark },
    { to: '/$locale/account', label: t(locale, 'nav.account'), icon: UserRound },
  ]

  return (
    <ul className="mx-auto grid h-14 max-w-[560px] grid-cols-5">
      {tabs.map((tab) => {
        const Icon = tab.icon
        const active = isActive(pathname, tabHref(locale, tab.to), tab.exact)
        return (
          <li key={tab.to} className="min-w-0">
            <Link
              to={tab.to}
              onClick={onNavigate}
              params={{ locale }}
              activeOptions={{ exact: Boolean(tab.exact), includeSearch: false }}
              aria-label={tab.ariaLabel ?? tab.label}
              aria-current={active ? 'page' : undefined}
              className={cn(
                'relative flex h-full min-h-11 w-full flex-col items-center justify-center gap-0.5 px-1 text-[10.5px] font-bold transition-colors',
                active ? 'text-cobalt' : 'text-muted hover:text-ink',
              )}
            >
              {active && (
                <span
                  aria-hidden="true"
                  className="bg-cobalt absolute top-0 h-0.5 w-7 rounded-full"
                />
              )}
              {tab.primary ? (
                <span
                  aria-hidden="true"
                  className="bg-cobalt text-surface shadow-card grid size-8 shrink-0 place-items-center rounded-full"
                >
                  <Icon className="size-[18px]" />
                </span>
              ) : (
                <Icon aria-hidden="true" className="size-5 shrink-0" />
              )}
              <span className="max-w-full truncate">{tab.label}</span>
            </Link>
          </li>
        )
      })}
    </ul>
  )
}
