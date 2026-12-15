import { Link, useRouterState } from '@tanstack/react-router'
import { Globe2, House, Search } from 'lucide-react'

import { BrandMark } from '#/components/BrandMark'
import type { Locale } from '#/lib/domain'
import { t } from '#/lib/i18n'

function switchLocaleHref(pathname: string, searchStr: string, next: Locale): string {
  const replaced = pathname.replace(/^\/(mk|en)(?=\/|$)/, `/${next}`)
  const base = replaced === pathname ? `/${next}` : replaced
  return `${base}${searchStr}`
}

export function SiteHeader({ locale }: { locale: Locale }) {
  const pathname = useRouterState({ select: (state) => state.location.pathname })
  const searchStr = useRouterState({ select: (state) => state.location.searchStr })
  const nextLocale: Locale = locale === 'mk' ? 'en' : 'mk'
  const otherLabel = locale === 'mk' ? 'EN' : 'МК'

  return (
    <header className="border-line/80 bg-canvas/88 sticky top-0 z-40 border-b backdrop-blur-md">
      <div className="mx-auto flex h-[68px] w-full max-w-[1320px] items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
        <div className="flex items-center gap-7">
          <BrandMark locale={locale} />
          <nav aria-label="Главна навигација" className="hidden items-center gap-1 md:flex">
            <Link
              to="/$locale"
              params={{ locale }}
              activeOptions={{ exact: true }}
              className="text-ink/80 hover:bg-surface hover:text-ink inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-sm font-semibold transition-colors"
              activeProps={{ className: 'bg-surface text-ink shadow-sm' }}
            >
              <House aria-hidden="true" className="size-4 shrink-0" />
              {t(locale, 'nav.home')}
            </Link>
            <Link
              to="/$locale/search"
              params={{ locale }}
              className="text-ink/80 hover:bg-surface hover:text-ink inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-sm font-semibold transition-colors"
              activeProps={{ className: 'bg-surface text-ink shadow-sm' }}
            >
              <Search aria-hidden="true" className="size-4 shrink-0" />
              {t(locale, 'nav.search')}
            </Link>
          </nav>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2">
          <Link
            to="/$locale/search"
            params={{ locale }}
            aria-label={t(locale, 'home.searchButton')}
            className="border-line bg-surface text-ink hover:border-ink grid size-10 place-items-center rounded-full border transition-colors md:hidden"
          >
            <Search aria-hidden="true" className="size-[18px]" />
          </Link>
          <a
            href={switchLocaleHref(pathname, searchStr, nextLocale)}
            hrefLang={nextLocale}
            lang={nextLocale}
            className="border-line bg-surface text-ink hover:border-ink inline-flex h-10 items-center gap-1.5 rounded-full border px-3 text-sm font-bold transition-colors"
          >
            <Globe2 aria-hidden="true" className="text-muted size-4" />
            {otherLabel}
          </a>
        </div>
      </div>
    </header>
  )
}
