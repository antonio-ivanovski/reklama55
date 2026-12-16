import { Outlet, createFileRoute, notFound, useRouterState } from '@tanstack/react-router'

import { SiteFooter } from '#/components/SiteFooter'
import { SiteHeader } from '#/components/SiteHeader'
import { AccountSavedSync } from '#/features/account/AccountSavedSync'
import { GlobalAgentTools } from '#/features/agent/GlobalAgentTools'
import type { Locale } from '#/lib/domain'
import { isLocale } from '#/lib/i18n'

export const Route = createFileRoute('/$locale')({
  beforeLoad: ({ params }) => {
    if (!isLocale(params.locale)) throw notFound()
  },
  component: LocaleLayout,
})

function LocaleLayout() {
  const raw = Route.useParams().locale
  const locale: Locale = isLocale(raw) ? raw : 'mk'
  const pathname = useRouterState({ select: (state) => state.location.pathname })

  return (
    <>
      <a
        href="#main"
        className="focus:border-ink focus:bg-butter focus:text-ink focus:shadow-tag sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[100] focus:inline-flex focus:h-11 focus:items-center focus:rounded-full focus:border-2 focus:px-4 focus:text-sm focus:font-extrabold"
      >
        {locale === 'mk' ? 'Прескокни до содржината' : 'Skip to content'}
      </a>
      <SiteHeader locale={locale} />
      <main id="main" tabIndex={-1} className="flex-1 focus:outline-none">
        <AccountSavedSync locale={locale} pathname={pathname} />
        <Outlet />
      </main>
      <SiteFooter locale={locale} />
      <GlobalAgentTools locale={locale} />
    </>
  )
}
